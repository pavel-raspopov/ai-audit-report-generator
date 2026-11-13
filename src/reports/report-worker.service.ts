import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { ReportJobMessage } from './interfaces/report-job-message.interface.js';
import { ReportsRepository } from './reports.repository.js';

@Injectable()
export class ReportWorkerService {
  private readonly logger = new Logger(ReportWorkerService.name);

  constructor(private readonly reportsRepository: ReportsRepository) {}

  /**
   * Task 3 (part 1): receive messages from SQS.
   *
   * TODO: [Human] Pick ONE consumption strategy and delete the other notes:
   *
   * A. `sqs-consumer` (recommended for production):
   *    - `Consumer.create({ queueUrl, handleMessage: (msg) => this.processJob(JSON.parse(msg.Body)) })`
   *    - Start it in `onModuleInit`, stop it in `onModuleDestroy`.
   *    - Attach `error`, `processing_error` and `timeout_error` handlers.
   *
   * B. Keep this `@Interval` poller:
   *    - `ReceiveMessageCommand({ QueueUrl, MaxNumberOfMessages: 10, WaitTimeSeconds: 20 })`.
   *    - For each message call `processJob(...)`, then `DeleteMessageCommand`.
   *    - Long polling avoids tight loops; do not poll faster than necessary.
   *
   * Do not run both strategies at the same time. Whatever you choose, the
   * consumer must be idempotent: SQS delivers at-least-once.
   */
  @Interval(5_000)
  async pollQueue(): Promise<void> {
    // TODO: [Human] Replace this no-op stub with the SQS consumer above.
  }

  /**
   * Task 3 (part 2): process one job.
   *
   * TODO: [Human] Implement the worker pipeline. Steps:
   * 1. Load the job by `message.jobId`; if missing, log and return (let SQS
   *    redeliver / route to a DLQ instead of crashing the consumer).
   * 2. `updateStatus(jobId, { status: JobStatus.PROCESSING })`.
   * 3. Mock PDF generation: `await new Promise((r) => setTimeout(r, 3000))`
   *    and produce a `Buffer`. Replace with the real renderer later.
   * 4. Upload with `PutObjectCommand` from `@aws-sdk/client-s3`:
   *    `{ Bucket, Key: `reports/${jobId}.pdf`, Body: buffer, ContentType: 'application/pdf' }`.
   *    Derive the public URL from the response/bucket config.
   * 5. `updateStatus(jobId, { status: JobStatus.COMPLETED, s3Url })`.
   * 6. Delete the SQS message only AFTER the DB update succeeds.
   * 7. On any failure: `updateStatus(jobId, { status: JobStatus.FAILED, errorReason })`
   *    and decide whether to rethrow (retry/DLQ) or swallow (poison message).
   * 8. If SSE uses EventEmitter2, emit `report.completed` / `report.failed`
   *    after the DB update so open streams wake up immediately.
   * 9. Make it idempotent: skip jobs already COMPLETED; do not re-upload or
   *    overwrite a terminal state on duplicate delivery.
   */
  async processJob(message: ReportJobMessage): Promise<void> {
    this.logger.debug(
      `Received report job ${message.jobId} (worker not implemented)`,
    );
  }
}
