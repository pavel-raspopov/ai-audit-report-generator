import { PutObjectCommand } from '@aws-sdk/client-s3';
import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
} from '@aws-sdk/client-sqs';
import type { Message } from '@aws-sdk/client-sqs';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { JobStatus } from './interfaces/report.interface.js';
import type {
  AuditReportJob,
  ReportJobPatch,
} from './interfaces/report.interface.js';
import { ReportWorkerService } from './report-worker.service.js';
import { S3_CLIENT } from './providers/s3.provider.js';
import { SQS_CLIENT } from './providers/sqs.provider.js';
import { ReportsRepository } from './reports.repository.js';

const QUEUE_URL = 'http://localhost:4566/000000000000/reports';
const BUCKET = 'reports-local';
const PUBLIC_BASE_URL = 'http://localhost:4566/reports-local';
const JOB_ID = '5f2b7c1e-2b7e-4c39-9a1d-4b4c2f1e8a01';
const MERCHANT_ID = '550e8400-e29b-41d4-a716-446655440000';

/** Keys the worker is allowed to read at runtime. Mirrors `ConfigService`. */
const requiredConfig: Record<string, string> = {
  AWS_REGION: 'us-east-1',
  REPORT_BUCKET: BUCKET,
  REPORT_QUEUE_URL: QUEUE_URL,
};

interface WorkerOptions {
  /** Fake `S3_PUBLIC_BASE_URL`; omit to exercise the AWS URL fallback. */
  publicBaseUrl?: string;
  /** Makes the fake S3 client reject, like an upload failure. */
  s3Fails?: boolean;
  /** Messages the fake SQS returns from `ReceiveMessageCommand`. */
  messages?: Message[];
  /** Makes the fake repository reject, like an unreachable database. */
  findByIdFails?: boolean;
}

describe('ReportWorkerService', () => {
  let worker: ReportWorkerService;
  let job: AuditReportJob;
  let patches: ReportJobPatch[];
  let s3Commands: PutObjectCommand[];
  let sqsCommands: unknown[];
  let timeline: string[];

  /** Builds a fresh worker with stateful fakes. */
  const createWorker = async (options: WorkerOptions = {}): Promise<void> => {
    const {
      publicBaseUrl,
      s3Fails = false,
      messages = [],
      findByIdFails = false,
    } = options;

    const now = new Date().toISOString();
    job = {
      jobId: JOB_ID,
      merchantId: MERCHANT_ID,
      dateRange: {
        from: '2026-11-11T00:00:00.000Z',
        to: '2026-11-12T00:00:00.000Z',
      },
      status: JobStatus.PENDING,
      createdAt: now,
      updatedAt: now,
    };
    patches = [];
    s3Commands = [];
    sqsCommands = [];
    timeline = [];

    const config = {
      getOrThrow: (key: string): string => {
        const value = requiredConfig[key];
        if (value === undefined) {
          throw new Error(`Missing required config: ${key}`);
        }
        return value;
      },
      get: (key: string): string | undefined =>
        key === 'S3_PUBLIC_BASE_URL' ? publicBaseUrl : undefined,
    };

    // Stateful in-memory stand-in: `updateStatus` records every patch so the
    // test can assert the ORDER of transitions, not just the final status.
    const repository = {
      findById: async (): Promise<AuditReportJob> => {
        if (findByIdFails) {
          throw new Error('Database unavailable');
        }
        return job;
      },
      updateStatus: async (
        _jobId: string,
        patch: ReportJobPatch,
      ): Promise<AuditReportJob> => {
        patches.push(patch);
        job = { ...job, ...patch };
        return job;
      },
    };

    const sqs = {
      send: async (command: unknown) => {
        sqsCommands.push(command);
        timeline.push(
          command instanceof ReceiveMessageCommand ? 'receive' : 'delete',
        );
        if (command instanceof ReceiveMessageCommand) {
          return { Messages: messages, $metadata: {} };
        }
        return { $metadata: {} };
      },
    };

    const s3 = {
      send: async (command: PutObjectCommand) => {
        if (s3Fails) {
          throw new Error('S3 upload failed');
        }
        s3Commands.push(command);
        timeline.push('put');
        return { $metadata: {} };
      },
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        ReportWorkerService,
        { provide: ReportsRepository, useValue: repository },
        { provide: SQS_CLIENT, useValue: sqs },
        { provide: S3_CLIENT, useValue: s3 },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();

    worker = moduleRef.get(ReportWorkerService);
  };

  /** A well-formed queue message for the fixture job. */
  const queueMessage = (overrides: Partial<Message> = {}): Message => ({
    MessageId: 'msg-1',
    ReceiptHandle: 'receipt-1',
    Body: JSON.stringify({ jobId: JOB_ID, merchantId: MERCHANT_ID }),
    ...overrides,
  });

  beforeEach(async () => {
    await createWorker({ publicBaseUrl: PUBLIC_BASE_URL });
  });

  it('is defined', () => {
    expect(worker).toBeDefined();
  });

  it('processJob moves the job PENDING -> PROCESSING -> COMPLETED with s3Url', async () => {
    const { jobId, merchantId } = job;

    await worker.processJob({ jobId, merchantId });

    // Exactly two writes, in this order: a job that jumps straight to
    // COMPLETED would satisfy a naive "ends as COMPLETED" check.
    expect(patches).toHaveLength(2);
    expect(patches[0]).toMatchObject({ status: JobStatus.PROCESSING });
    expect(patches[1]).toMatchObject({
      status: JobStatus.COMPLETED,
      s3Url: `${PUBLIC_BASE_URL}/reports/${jobId}.pdf`,
    });

    expect(s3Commands).toHaveLength(1);
    const putObject = s3Commands[0];
    expect(putObject).toBeInstanceOf(PutObjectCommand);
    expect(putObject.input).toMatchObject({
      Bucket: BUCKET,
      Key: `reports/${jobId}.pdf`,
      ContentType: 'application/pdf',
    });
    expect(putObject.input.Body).toBeDefined();

    expect(job.status).toBe(JobStatus.COMPLETED);
  });

  it('processJob builds the virtual-hosted AWS URL when no base URL is set', async () => {
    await createWorker({});
    const { jobId, merchantId } = job;

    await worker.processJob({ jobId, merchantId });

    expect(patches[1]).toMatchObject({
      status: JobStatus.COMPLETED,
      s3Url: `https://${BUCKET}.s3.us-east-1.amazonaws.com/reports/${jobId}.pdf`,
    });
  });

  it('processJob marks the job FAILED with an errorReason when the upload fails', async () => {
    await createWorker({ publicBaseUrl: PUBLIC_BASE_URL, s3Fails: true });
    const { jobId, merchantId } = job;

    // Swallow policy: the worker must not rethrow, or the poller would keep
    // redelivering the same poison message forever.
    await expect(
      worker.processJob({ jobId, merchantId }),
    ).resolves.toBeUndefined();

    expect(patches).toHaveLength(2);
    expect(patches[0]).toMatchObject({ status: JobStatus.PROCESSING });
    expect(patches[1]).toMatchObject({
      status: JobStatus.FAILED,
      errorReason: 'WORKER_PROCESSING_FAILED',
    });
    // Never claim success on a failed upload.
    expect(patches.some((patch) => patch.status === JobStatus.COMPLETED)).toBe(
      false,
    );
    expect(s3Commands).toHaveLength(0);
    expect(job.status).toBe(JobStatus.FAILED);
  });

  it('processJob is idempotent for a duplicate delivery of a completed job', async () => {
    const { jobId, merchantId } = job;

    await worker.processJob({ jobId, merchantId });
    await worker.processJob({ jobId, merchantId });

    // The second delivery must not re-upload or rewrite a terminal job.
    expect(s3Commands).toHaveLength(1);
    expect(patches).toHaveLength(2);
    expect(job.status).toBe(JobStatus.COMPLETED);
  });

  it('pollQueue processes a message, then deletes it with its receipt handle', async () => {
    await createWorker({
      publicBaseUrl: PUBLIC_BASE_URL,
      messages: [queueMessage()],
    });

    await worker.pollQueue();

    // One timeline across both clients: receive, upload, then delete.
    expect(timeline).toEqual(['receive', 'put', 'delete']);

    const receive = sqsCommands[0] as ReceiveMessageCommand;
    expect(receive.input).toMatchObject({
      QueueUrl: QUEUE_URL,
      MaxNumberOfMessages: 1,
      WaitTimeSeconds: 2,
    });

    const remove = sqsCommands[1] as DeleteMessageCommand;
    expect(remove.input).toMatchObject({
      QueueUrl: QUEUE_URL,
      ReceiptHandle: 'receipt-1',
    });

    expect(job.status).toBe(JobStatus.COMPLETED);
  });

  it('pollQueue deletes the message of a job that failed processing', async () => {
    await createWorker({
      publicBaseUrl: PUBLIC_BASE_URL,
      messages: [queueMessage()],
      s3Fails: true,
    });

    await worker.pollQueue();

    // FAILED is terminal: processJob resolved, so retrying the message cannot
    // change the outcome and the message is deleted instead of looping.
    expect(job.status).toBe(JobStatus.FAILED);
    expect(
      sqsCommands.filter((c) => c instanceof DeleteMessageCommand),
    ).toHaveLength(1);
  });

  it('pollQueue leaves the message on the queue when the job cannot be loaded', async () => {
    await createWorker({
      publicBaseUrl: PUBLIC_BASE_URL,
      messages: [queueMessage()],
      findByIdFails: true,
    });

    await worker.pollQueue();

    // Nothing marked the job terminal, so the message must be redelivered.
    expect(
      sqsCommands.filter((c) => c instanceof DeleteMessageCommand),
    ).toHaveLength(0);
  });

  it('pollQueue drops a message that does not match the job contract', async () => {
    await createWorker({
      publicBaseUrl: PUBLIC_BASE_URL,
      messages: [
        queueMessage({ MessageId: 'msg-bad', Body: '{"jobId":"not-a-uuid"}' }),
      ],
    });

    await worker.pollQueue();

    // Zod rejects the body before any processing; the message is dropped so it
    // cannot be redelivered forever (no dead-letter queue here).
    expect(s3Commands).toHaveLength(0);
    expect(patches).toHaveLength(0);
    expect(
      sqsCommands.filter((c) => c instanceof DeleteMessageCommand),
    ).toHaveLength(1);
    expect(job.status).toBe(JobStatus.PENDING);
  });
});
