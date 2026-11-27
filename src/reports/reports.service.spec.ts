import { randomUUID } from 'node:crypto';
import { SendMessageCommand } from '@aws-sdk/client-sqs';
import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { validate, version } from 'uuid';
import type { GenerateReportDto } from './dto/generate-report.dto.js';
import {
  JobStatus,
  type AuditReportJob,
} from './interfaces/report.interface.js';
import {
  InMemoryIdempotencyRepository,
  IdempotencyRepository,
} from './idempotency.repository.js';
import { SQS_CLIENT } from './providers/sqs.provider.js';
import {
  InMemoryReportsRepository,
  ReportsRepository,
} from './reports.repository.js';
import { ReportsService } from './reports.service.js';

const isValidIsoTimestamp = (value: string) =>
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

describe('ReportsService', () => {
  let moduleRef: TestingModule;
  let service: ReportsService;

  // Real in-memory repository; cleared before each test.
  let repository: ReportsRepository;

  const validDto: GenerateReportDto = {
    merchantId: '550e8400-e29b-41d4-a716-446655440000',
    dateRange: {
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-31T23:59:59.999Z',
    },
  };

  // Large by default so functional tests never receive a heartbeat; the
  // heartbeat test overrides it with a short interval.
  let heartbeatMs = 1_000_000;
  let maxStreams = 1_000;
  let sent: SendMessageCommand[];
  let fakeSqs: { send: (command: SendMessageCommand) => Promise<unknown> };

  const fakeConfig = {
    getOrThrow: (key: string) => {
      if (key === 'REPORT_QUEUE_URL')
        return 'http://localhost:4566/000000000000/reports';
      if (key === 'AWS_REGION') return 'us-east-1';
      if (key === 'SSE_HEARTBEAT_MS') return heartbeatMs;
      if (key === 'SSE_MAX_STREAMS') return maxStreams;
      throw new Error(`Missing ${key}`);
    },
  };

  beforeEach(async () => {
    heartbeatMs = 1_000_000;
    maxStreams = 1_000;
    sent = [];
    fakeSqs = {
      send: async (command: SendMessageCommand) => {
        sent.push(command);
        return { MessageId: 'test', $metadata: {} };
      },
    };

    moduleRef = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: ReportsRepository, useClass: InMemoryReportsRepository },
        {
          provide: IdempotencyRepository,
          useClass: InMemoryIdempotencyRepository,
        },
        { provide: SQS_CLIENT, useValue: fakeSqs },
        { provide: ConfigService, useValue: fakeConfig },
      ],
    }).compile();

    service = moduleRef.get(ReportsService);
    repository = moduleRef.get(ReportsRepository);
    await repository.clear();
    await moduleRef.get(IdempotencyRepository).clear();
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('is defined', () => {
    expect(service).toBeDefined();
  });

  it('createReportJob persists a PENDING job and publishes { jobId, merchantId } to SQS', async () => {
    const job = await service.createReportJob(validDto);

    expect(job.status).toBe(JobStatus.PENDING);
    expect(job.merchantId).toBe(validDto.merchantId);
    expect(job.dateRange).toEqual(validDto.dateRange);
    expect(await repository.findById(job.jobId)).toEqual(job);

    expect(sent).toHaveLength(1);
    const command = sent[0];

    expect(command).toBeInstanceOf(SendMessageCommand);
    expect(command.input.QueueUrl).toBe(
      'http://localhost:4566/000000000000/reports',
    );
    expect(JSON.parse(command.input.MessageBody ?? '{}')).toEqual({
      jobId: job.jobId,
      merchantId: validDto.merchantId,
    });
  });

  it('createReportJob returns a UUID v4 jobId and ISO timestamps', async () => {
    const job = await service.createReportJob(validDto);

    expect(validate(job.jobId)).toBe(true);
    expect(version(job.jobId)).toBe(4);
    expect(isValidIsoTimestamp(job.createdAt)).toBe(true);
    expect(isValidIsoTimestamp(job.updatedAt)).toBe(true);
    expect(job.updatedAt).toBe(job.createdAt);
  });

  it('createReportJob marks the job FAILED when the SQS publish fails', async () => {
    fakeSqs.send = async () => {
      throw new Error('send failed');
    };

    await expect(service.createReportJob(validDto)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    const [failedJob] = await repository.findAll();

    expect(failedJob).toBeDefined();
    expect(failedJob.status).toBe(JobStatus.FAILED);
    expect(failedJob.errorReason).toBe('SQS_ENQUEUE_FAILED');
  });

  describe('idempotency', () => {
    it('replays the first job for a repeated key without publishing again', async () => {
      const first = await service.createReportJob(validDto, 'key-1');
      const second = await service.createReportJob(validDto, 'key-1');

      expect(second.jobId).toBe(first.jobId);
      expect(sent).toHaveLength(1);
    });

    it('rejects the same key with a different body', async () => {
      await service.createReportJob(validDto, 'key-2');

      await expect(
        service.createReportJob(
          {
            ...validDto,
            merchantId: '11111111-1111-4111-8111-111111111111',
          },
          'key-2',
        ),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(sent).toHaveLength(1);
    });

    it('releases the key when the first attempt fails, so a retry can proceed', async () => {
      fakeSqs.send = async () => {
        throw new Error('send failed');
      };

      await expect(
        service.createReportJob(validDto, 'key-3'),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);

      fakeSqs.send = async (command: SendMessageCommand) => {
        sent.push(command);
        return { MessageId: 'test', $metadata: {} };
      };

      const retried = await service.createReportJob(validDto, 'key-3');
      expect(retried.status).toBe(JobStatus.PENDING);
      expect(sent).toHaveLength(1);
    });
  });

  describe('streamJobStatus', () => {
    const makeJob = (
      overrides: Partial<AuditReportJob> = {},
    ): AuditReportJob => {
      const now = new Date().toISOString();
      return {
        jobId: randomUUID(),
        merchantId: validDto.merchantId,
        dateRange: validDto.dateRange,
        status: JobStatus.PENDING,
        createdAt: now,
        updatedAt: now,
        ...overrides,
      };
    };

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it('rejects with NotFoundException for an unknown job id', async () => {
      const findById = vi.spyOn(repository, 'findById');

      await expect(
        service.streamJobStatus('00000000-0000-4000-8000-000000000000'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(findById).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('emits the current snapshot immediately', async () => {
      const job = makeJob();
      await repository.save(job);

      const events: MessageEvent[] = [];
      const stream = await service.streamJobStatus(job.jobId);
      const subscription = stream.subscribe((event) => events.push(event));

      await vi.advanceTimersByTimeAsync(0);

      expect(events).toHaveLength(1);
      expect(events[0].data).toEqual(job);

      subscription.unsubscribe();
    });

    it('emits only when the job actually changes', async () => {
      const job = makeJob();
      await repository.save(job);

      const events: MessageEvent[] = [];
      const stream = await service.streamJobStatus(job.jobId);
      const subscription = stream.subscribe((event) => events.push(event));

      await vi.advanceTimersByTimeAsync(0);
      expect(events).toHaveLength(1);

      // Three poll ticks with an unchanged job must not emit again...
      await vi.advanceTimersByTimeAsync(6000);
      expect(events).toHaveLength(1);
      // ...while the poll itself stays alive (poll interval + heartbeat).
      expect(vi.getTimerCount()).toBe(2);

      await repository.updateStatus(job.jobId, {
        status: JobStatus.PROCESSING,
      });
      await vi.advanceTimersByTimeAsync(2000);

      expect(events).toHaveLength(2);
      expect(events[1].data).toMatchObject({ status: JobStatus.PROCESSING });

      subscription.unsubscribe();
    });

    it('sends heartbeats and clears them when the stream completes', async () => {
      heartbeatMs = 50;
      const job = makeJob({ status: JobStatus.PROCESSING });
      await repository.save(job);

      const events: MessageEvent[] = [];
      const stream = await service.streamJobStatus(job.jobId);
      const subscription = stream.subscribe((event) => events.push(event));

      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(50);

      const heartbeats = events.filter((event) => event.type === 'heartbeat');
      expect(heartbeats).toHaveLength(1);
      expect(heartbeats[0].data).toEqual({ type: 'heartbeat' });

      await repository.updateStatus(job.jobId, {
        status: JobStatus.COMPLETED,
        s3Url: 'http://localhost:4566/reports-local/reports/x.pdf',
      });
      await vi.advanceTimersByTimeAsync(2100);

      expect(events.at(-1)?.data).toMatchObject({
        status: JobStatus.COMPLETED,
      });
      // Terminal status ends the stream: heartbeat timer and poll are gone.
      expect(vi.getTimerCount()).toBe(0);

      subscription.unsubscribe();
    });

    it('refuses a stream past SSE_MAX_STREAMS and frees the slot on teardown', async () => {
      maxStreams = 1;
      const job = makeJob({ status: JobStatus.PROCESSING });
      await repository.save(job);

      const first = await service.streamJobStatus(job.jobId);
      const subscription = first.subscribe(() => {});
      await vi.advanceTimersByTimeAsync(0);

      await expect(service.streamJobStatus(job.jobId)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );

      subscription.unsubscribe();
      await vi.advanceTimersByTimeAsync(0);

      // The slot came back: a new client can stream again, and nothing leaks.
      const third = await service.streamJobStatus(job.jobId);
      const events: MessageEvent[] = [];
      const thirdSubscription = third.subscribe((event) => events.push(event));
      await vi.advanceTimersByTimeAsync(0);

      expect(events).toHaveLength(1);
      thirdSubscription.unsubscribe();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('completes after COMPLETED', async () => {
      const job = makeJob();
      await repository.save(job);

      const events: MessageEvent[] = [];
      let completed = false;
      let streamError: unknown;

      const stream = await service.streamJobStatus(job.jobId);
      stream.subscribe({
        next: (event) => events.push(event),
        error: (error) => {
          streamError = error;
        },
        complete: () => {
          completed = true;
        },
      });

      await repository.updateStatus(job.jobId, { status: JobStatus.COMPLETED });

      await vi.advanceTimersByTimeAsync(2000);

      expect(streamError).toBeUndefined();
      expect(events).toHaveLength(2);
      expect(events[0].data).toMatchObject({ status: JobStatus.PENDING });
      expect(events[1].data).toMatchObject({ status: JobStatus.COMPLETED });
      expect(completed).toBe(true);

      await vi.advanceTimersByTimeAsync(2000);

      expect(events).toHaveLength(2);
    });

    it('completes after FAILED', async () => {
      const job = makeJob();
      await repository.save(job);

      const events: MessageEvent[] = [];
      let completed = false;
      let streamError: unknown;

      const stream = await service.streamJobStatus(job.jobId);
      stream.subscribe({
        next: (event) => events.push(event),
        error: (error) => {
          streamError = error;
        },
        complete: () => {
          completed = true;
        },
      });

      await repository.updateStatus(job.jobId, {
        status: JobStatus.FAILED,
        errorReason: 'PDF_RENDER_FAILED',
      });

      await vi.advanceTimersByTimeAsync(2000);

      expect(streamError).toBeUndefined();
      expect(events).toHaveLength(2);
      expect(events[0].data).toMatchObject({ status: JobStatus.PENDING });
      expect(events[1].data).toMatchObject({
        status: JobStatus.FAILED,
        errorReason: 'PDF_RENDER_FAILED',
      });
      expect(completed).toBe(true);

      await vi.advanceTimersByTimeAsync(2000);

      expect(events).toHaveLength(2);
    });

    it('emits once and completes immediately for an already-terminal job', async () => {
      const job = makeJob({
        status: JobStatus.COMPLETED,
        s3Url: 'https://cdn.example.com/reports/job.pdf',
      });
      await repository.save(job);

      const events: MessageEvent[] = [];
      let completed = false;
      let streamError: unknown;

      const stream = await service.streamJobStatus(job.jobId);
      stream.subscribe({
        next: (event) => events.push(event),
        error: (error) => {
          streamError = error;
        },
        complete: () => {
          completed = true;
        },
      });

      expect(streamError).toBeUndefined();
      expect(events).toHaveLength(1);
      expect(events[0].data).toMatchObject({
        status: JobStatus.COMPLETED,
        s3Url: job.s3Url,
      });
      expect(completed).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('cleans up its timer/subscription when the client disconnects', async () => {
      const findById = vi.spyOn(repository, 'findById');
      const job = makeJob();
      await repository.save(job);

      const events: MessageEvent[] = [];
      const stream = await service.streamJobStatus(job.jobId);
      const subscription = stream.subscribe((event) => events.push(event));

      await vi.advanceTimersByTimeAsync(2000);

      expect(findById).toHaveBeenCalledTimes(2);
      // Poll interval + heartbeat timer.
      expect(vi.getTimerCount()).toBe(2);

      subscription.unsubscribe();

      await vi.advanceTimersByTimeAsync(10000);

      expect(findById).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does not leak listeners across many connections', async () => {
      const findById = vi.spyOn(repository, 'findById');
      const job = makeJob();
      await repository.save(job);

      for (let i = 0; i < 5; i++) {
        const stream = await service.streamJobStatus(job.jobId);
        const subscription = stream.subscribe(() => {});

        await vi.advanceTimersByTimeAsync(2000);

        subscription.unsubscribe();
      }

      expect(findById).toHaveBeenCalledTimes(10);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
