import { randomUUID } from 'node:crypto';
import { SendMessageCommand } from '@aws-sdk/client-sqs';
import type { SQSClient } from '@aws-sdk/client-sqs';
import {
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
  filter,
  interval,
  map,
  Observable,
  of,
  switchMap,
  takeWhile,
} from 'rxjs';
import type { GenerateReportDto } from './dto/generate-report.dto.js';
import type { ReportJobMessage } from './interfaces/report-job-message.interface.js';
import {
  JobStatus,
  type AuditReportJob,
} from './interfaces/report.interface.js';
import { SQS_CLIENT } from './providers/sqs.provider.js';
import { ReportsRepository } from './reports.repository.js';

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    @Inject(SQS_CLIENT) private readonly sqsClient: SQSClient,
    private readonly config: ConfigService,
    private readonly reportsRepository: ReportsRepository,
  ) {}

  /**
   * Creates a PENDING report job and publishes it to SQS.
   *
   * Persists before publishing so the worker can load the job by id.
   * If publishing fails, marks the job FAILED and returns HTTP 503.
   */
  async createReportJob(dto: GenerateReportDto): Promise<AuditReportJob> {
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

    return concat(of(job), poll$).pipe(
      takeWhile((job) => !this.isTerminal(job.status), true),
      map((job) => ({ data: job })),
    );
  }

  /** Read model used by the SSE endpoint (and future REST endpoints). */
  async getJob(jobId: string): Promise<AuditReportJob | null> {
    return this.reportsRepository.findById(jobId);
  }
}
