import { PutObjectCommand } from '@aws-sdk/client-s3';
import type { S3Client } from '@aws-sdk/client-s3';
import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
} from '@aws-sdk/client-sqs';
import type { Message, SQSClient } from '@aws-sdk/client-sqs';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { reportJobMessageSchema } from './dto/report-job-message.schema.js';
import type { ReportJobMessage } from './dto/report-job-message.schema.js';
import { JobStatus } from './interfaces/report.interface.js';
import { S3_CLIENT } from './providers/s3.provider.js';
import { SQS_CLIENT } from './providers/sqs.provider.js';
import { ReportsRepository } from './reports.repository.js';

@Injectable()
export class ReportWorkerService {
  private readonly logger = new Logger(ReportWorkerService.name);
  private isPolling = false;

  constructor(
    @Inject(SQS_CLIENT) private readonly sqsClient: SQSClient,
    @Inject(S3_CLIENT) private readonly s3Client: S3Client,
    private readonly config: ConfigService,
    private readonly reportsRepository: ReportsRepository,
  ) {}

  /**
   * Task 3 (part 1): receive messages from SQS.
   *
   * Scheduled polling, not `sqs-consumer`. `WaitTimeSeconds: 2` keeps the poll
   * short so it cannot overlap `@Interval(5_000)`, and `isPolling` guards
   * re-entry because `@Interval` does not await the previous run.
   *
   * One message per poll: the mock render takes 3s and the queue's default
   * visibility timeout is 30s, so a batch of 10 would let the last message
   * become visible again while it was still being processed.
   */
  @Interval(5_000)
  async pollQueue(): Promise<void> {
    if (this.isPolling) {
      return;
    }

    const queueUrl = this.config.getOrThrow<string>('REPORT_QUEUE_URL');

    try {
      this.isPolling = true;

      const response = await this.sqsClient.send(
        new ReceiveMessageCommand({
          QueueUrl: queueUrl,
          MaxNumberOfMessages: 1,
          WaitTimeSeconds: 2,
        }),
      );

      for (const message of response.Messages ?? []) {
        const body = this.readMessageBody(message);

        if (body === null) {
          // Poison message: it cannot be attributed to a job, so there is
          // nothing to mark FAILED. Drop it instead of redelivering it forever
          // (this queue has no dead-letter queue).
          await this.deleteMessage(queueUrl, message);
          continue;
        }

        try {
          await this.processJob(body);
        } catch (error) {
          // Only infrastructure failures reach here; `processJob` handles its
          // own pipeline errors and marks the job FAILED. Leave the message on
          // the queue so SQS redelivers it rather than losing the job.
          this.logger.error(
            `Failed to process SQS message ${message.MessageId}`,
            error instanceof Error ? error.stack : undefined,
          );
          continue;
        }

        await this.deleteMessage(queueUrl, message);
      }
    } catch (error) {
      this.logger.error(
        `SQS poll failed for ${queueUrl}`,
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      this.isPolling = false;
    }
  }

  /** Parses and validates a message body; `null` means it must be dropped. */
  private readMessageBody(message: Message): ReportJobMessage | null {
    if (message.Body === undefined) {
      this.logger.warn(
        `SQS message ${message.MessageId} has no body, dropping it`,
      );
      return null;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(message.Body);
    } catch {
      this.logger.warn(
        `SQS message ${message.MessageId} is not valid JSON, dropping it`,
      );
      return null;
    }

    const parsed = reportJobMessageSchema.safeParse(payload);
    if (!parsed.success) {
      this.logger.warn(
        `SQS message ${message.MessageId} does not match the report job contract, dropping it`,
      );
      return null;
    }

    return parsed.data;
  }

  /**
   * Deletes a handled message.
   *
   * `DeleteMessage` returns no payload: success is the promise resolving, and
   * every failure rejects. So a failure here is logged and left to the
   * visibility timeout instead of aborting the rest of the batch.
   */
  private async deleteMessage(
    queueUrl: string,
    message: Message,
  ): Promise<void> {
    if (message.ReceiptHandle === undefined) {
      this.logger.error(
        `SQS message ${message.MessageId} has no receipt handle, leaving it on the queue`,
      );
      return;
    }

    try {
      await this.sqsClient.send(
        new DeleteMessageCommand({
          QueueUrl: queueUrl,
          ReceiptHandle: message.ReceiptHandle,
        }),
      );
    } catch (error) {
      this.logger.error(
        `Failed to delete SQS message ${message.MessageId}`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  private isTerminal(status: JobStatus): boolean {
    return status === JobStatus.COMPLETED || status === JobStatus.FAILED;
  }

  /**
   * Task 3 (part 2): process one job.
   *
   * Skips a missing job (so a poison message does not wedge the poller) and a
   * job that is already terminal (SQS delivers at-least-once). Otherwise:
   * PROCESSING, render a mock PDF, upload it to S3, COMPLETED with a public
   * URL. On any failure the job is marked FAILED with an `errorReason` and the
   * error is swallowed, so the message is deleted instead of redelivered.
   */
  async processJob(message: ReportJobMessage): Promise<void> {
    const job = await this.reportsRepository.findById(message.jobId);
    if (job === null) {
      this.logger.warn(
        `Report job ${message.jobId} not found, skipping the message`,
      );
      return;
    }

    if (this.isTerminal(job.status)) {
      this.logger.warn(
        `Report job ${message.jobId} is duplicated with status ${job.status}, skipping the job`,
      );
      return;
    }

    try {
      await this.reportsRepository.updateStatus(message.jobId, {
        status: JobStatus.PROCESSING,
      });

      const bucket = this.config.getOrThrow<string>('REPORT_BUCKET');
      const key = `reports/${message.jobId}.pdf`;

      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: await this.renderMockPdf(message.jobId),
          ContentType: 'application/pdf',
        }),
      );

      await this.reportsRepository.updateStatus(message.jobId, {
        status: JobStatus.COMPLETED,
        s3Url: this.buildS3Url(bucket, key),
      });
    } catch (error) {
      this.logger.error(
        `Failed to process job ${job.jobId} on worker`,
        error instanceof Error ? error.stack : undefined,
      );

      try {
        await this.reportsRepository.updateStatus(job.jobId, {
          status: JobStatus.FAILED,
          errorReason: 'WORKER_PROCESSING_FAILED',
        });
      } catch (statusError) {
        this.logger.error(
          `Failed to mark job ${job.jobId} as FAILED`,
          statusError instanceof Error ? statusError.stack : undefined,
        );
      }
    }
  }

  /** Mock renderer: stands in for the real PDF pipeline. */
  private async renderMockPdf(jobId: string): Promise<Buffer> {
    await new Promise<void>((resolve) => setTimeout(resolve, 3000));
    return Buffer.from(`Mock report for job ${jobId}\n`, 'utf8');
  }

  /**
   * Public object URL.
   *
   * `S3_PUBLIC_BASE_URL` wins when set (LocalStack, a CDN, a custom domain);
   * otherwise fall back to the AWS virtual-hosted-style URL, where the bucket
   * is a subdomain of the S3 endpoint instead of a path segment.
   */
  private buildS3Url(bucket: string, key: string): string {
    const baseUrl = this.config
      .get<string>('S3_PUBLIC_BASE_URL')
      ?.replace(/\/+$/, '');

    if (baseUrl) {
      return `${baseUrl}/${key}`;
    }

    const region = this.config.getOrThrow<string>('AWS_REGION');
    return `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
  }
}
