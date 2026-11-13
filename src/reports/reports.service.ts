import { randomUUID } from 'node:crypto';
import { SendMessageCommand } from '@aws-sdk/client-sqs';
import type { SQSClient } from '@aws-sdk/client-sqs';
import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Observable } from 'rxjs';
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

  /**
   * Task 2: stream job status over SSE.
   *
   * TODO: [Human] Implement the SSE stream. Steps:
   * 1. Load the job and decide what to do when it does not exist (Nest cannot
   *    change the HTTP status once the stream has started, so check first).
   * 2. Choose ONE update mechanism:
   *    a. Poll: `interval(2000).pipe(switchMap(() => repository.findById(jobId)))`.
   *    b. Events: `EventEmitter2` emits `report.completed` / `report.failed`
   *       from the worker; map those to this Observable.
   * 3. Map each job snapshot to `MessageEvent`: `{ data: job }`.
   * 4. Emit the terminal state (COMPLETED or FAILED) and call
   *    `subscriber.complete()` so EventSource closes the connection.
   * 5. CRITICAL: handle client disconnect. In the teardown function, clear
   *    every timer and unsubscribe every inner subscription:
   *    `return () => { clearInterval(timer); pollSub?.unsubscribe(); }`.
   *    Without this, each disconnected client leaks a timer/subscription.
   * 6. Optional: emit an immediate PENDING/PROCESSING snapshot so the client
   *    does not wait 2 seconds for the first event.
   */
  streamJobStatus(_jobId: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>(() => {
      // TODO: [Human] Implement polling/EventEmitter2 and terminal emission.
      return () => {
        // TODO: [Human] Cleanup: clear timers, unsubscribe inner subscriptions,
        // and remove any EventEmitter2 listeners registered above.
      };
    });
  }

  /** Read model used by the SSE endpoint (and future REST endpoints). */
  async getJob(jobId: string): Promise<AuditReportJob | null> {
    return this.reportsRepository.findById(jobId);
  }
}
