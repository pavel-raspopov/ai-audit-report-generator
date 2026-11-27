import { createHash, randomUUID } from 'node:crypto';
import { SendMessageCommand } from '@aws-sdk/client-sqs';
import type { SQSClient } from '@aws-sdk/client-sqs';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  concat,
  distinctUntilChanged,
  filter,
  interval,
  map,
  Observable,
  of,
  switchMap,
  takeWhile,
} from 'rxjs';
import type { GenerateReportDto } from './dto/generate-report.dto.js';
import type { ReportJobMessage } from './dto/report-job-message.schema.js';
import { IdempotencyRepository } from './idempotency.repository.js';
import {
  JobStatus,
  type AuditReportJob,
} from './interfaces/report.interface.js';
import { SQS_CLIENT } from './providers/sqs.provider.js';
import { ReportsRepository } from './reports.repository.js';

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);
  private activeStreams = 0;

  constructor(
    @Inject(SQS_CLIENT) private readonly sqsClient: SQSClient,
    private readonly config: ConfigService,
    private readonly reportsRepository: ReportsRepository,
    private readonly idempotency: IdempotencyRepository,
  ) {}

  /**
   * Creates a PENDING report job and publishes it to SQS.
   *
   * With an `Idempotency-Key`, the key is claimed atomically first: a replay
   * returns the job the first request produced, and the same key with a
   * different body is a 409 instead of a second job.
   */
  async createReportJob(
    dto: GenerateReportDto,
    idempotencyKey?: string,
  ): Promise<AuditReportJob> {
    if (idempotencyKey === undefined) {
      return this.createJobAndPublish(dto);
    }

    const claim = await this.idempotency.begin(
      idempotencyKey,
      hashRequest(dto),
    );

    if (claim.status === 'conflict') {
      throw new ConflictException(
        claim.reason === 'different-payload'
          ? 'Idempotency-Key was already used with a different request body'
          : 'A request with this Idempotency-Key is still in progress',
      );
    }

    if (claim.status === 'replay') {
      const existing = await this.reportsRepository.findById(claim.jobId);
      if (existing !== null) {
        return existing;
      }

      // The key claims a job the store does not have: treat it as in flight
      // rather than inventing a second job for the same key.
      throw new ConflictException(
        'A request with this Idempotency-Key is still in progress',
      );
    }

    try {
      const job = await this.createJobAndPublish(dto);
      await this.idempotency.complete(idempotencyKey, job.jobId);
      return job;
    } catch (error) {
      // Release the claim so the client's retry is not answered with 409
      // forever because the first attempt failed.
      await this.idempotency.release(idempotencyKey).catch(() => undefined);
      throw error;
    }
  }

  private async createJobAndPublish(
    dto: GenerateReportDto,
  ): Promise<AuditReportJob> {
    const now = new Date().toISOString();
    const job: AuditReportJob = {
      jobId: randomUUID(),
      merchantId: dto.merchantId,
      dateRange: dto.dateRange,
      status: JobStatus.PENDING,
      createdAt: now,
      updatedAt: now,
    };

    await this.reportsRepository.save(job);

    try {
      await this.sqsClient.send(
        new SendMessageCommand({
          QueueUrl: this.config.getOrThrow<string>('REPORT_QUEUE_URL'),
          MessageBody: JSON.stringify({
            jobId: job.jobId,
            merchantId: job.merchantId,
          } satisfies ReportJobMessage),
        }),
      );
    } catch (error) {
      this.logger.error(
        `Failed to enqueue report job ${job.jobId}`,
        error instanceof Error ? error.stack : undefined,
      );

      try {
        await this.reportsRepository.updateStatus(job.jobId, {
          status: JobStatus.FAILED,
          errorReason: 'SQS_ENQUEUE_FAILED',
        });
      } catch (statusError) {
        this.logger.error(
          `Failed to mark job ${job.jobId} as FAILED`,
          statusError instanceof Error ? statusError.stack : undefined,
        );
      }

      throw new ServiceUnavailableException('Could not enqueue report job');
    }

    return job;
  }

  private isTerminal(status: JobStatus): boolean {
    return status === JobStatus.COMPLETED || status === JobStatus.FAILED;
  }

  /**
   * Task 2: stream job status over SSE.
   *
   * The job is loaded before the stream starts, so an unknown id is a real
   * 404 (Nest cannot change the status once the stream has started). On
   * subscribe the snapshot is emitted immediately, then the job is polled
   * every 2s. COMPLETED/FAILED is emitted, the stream completes, and the
   * interval is torn down. A job that is already terminal on connect
   * completes before `poll$` is ever subscribed, so no timer is created.
   */
  async streamJobStatus(jobId: string): Promise<Observable<MessageEvent>> {
    const job = await this.reportsRepository.findById(jobId);
    if (job === null) {
      throw new NotFoundException();
    }

    const poll$ = interval(2000).pipe(
      switchMap(() => this.reportsRepository.findById(jobId)),
      // The in-memory repository never deletes jobs; if real persistence
      // returns null, drop it and keep polling instead of emitting null.
      filter(Boolean),
    );

    const heartbeatMs = this.config.getOrThrow<number>('SSE_HEARTBEAT_MS');
    const maxStreams = this.config.getOrThrow<number>('SSE_MAX_STREAMS');

    // Checked before the Observable is returned, so Nest can still answer a
    // real 503 (once `@Sse` starts writing, the status code is already sent).
    // The slot is released in the observable's teardown, i.e. on completion or
    // client disconnect. Nest subscribes immediately after the handler returns;
    // a stream that were never subscribed would hold a slot until restart.
    if (this.activeStreams >= maxStreams) {
      throw new ServiceUnavailableException(
        'Too many concurrent status streams',
      );
    }
    this.activeStreams += 1;

    const events$ = concat(of(job), poll$).pipe(
      distinctUntilChanged(
        (prev, curr) =>
          prev.status === curr.status && prev.updatedAt === curr.updatedAt,
      ),
      takeWhile((job) => !this.isTerminal(job.status), true),
      map((job) => ({ data: job })),
    );

    /**
     * The heartbeat is a separate SSE `event: heartbeat` message, because
     * `EventSource`/proxies drop a connection that stays silent and Nest's
     * `@Sse` cannot emit a bare `: comment` line. Teardown clears the timer, so
     * a completed or disconnected stream leaves nothing running.
     */
    return new Observable<MessageEvent>((subscriber) => {
      const timer = setInterval(() => {
        subscriber.next({ type: 'heartbeat', data: { type: 'heartbeat' } });
      }, heartbeatMs);
      timer.unref?.();

      const subscription = events$.subscribe(subscriber);

      return () => {
        clearInterval(timer);
        subscription.unsubscribe();
        this.activeStreams -= 1;
      };
    });
  }

  /** Read model used by the SSE endpoint (and future REST endpoints). */
  async getJob(jobId: string): Promise<AuditReportJob | null> {
    return this.reportsRepository.findById(jobId);
  }
}

/** Stable hash of the parts of the request that change the job's meaning. */
function hashRequest(dto: GenerateReportDto): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        merchantId: dto.merchantId,
        dateRange: { from: dto.dateRange.from, to: dto.dateRange.to },
      }),
    )
    .digest('hex');
}
