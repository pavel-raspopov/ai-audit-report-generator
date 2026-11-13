import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { validate, version } from 'uuid';
import type { GenerateReportDto } from './dto/generate-report.dto.js';
import { JobStatus } from './interfaces/report.interface.js';
import { SQS_CLIENT } from './providers/sqs.provider.js';
import { ReportsRepository } from './reports.repository.js';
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

  let sent: SendMessageCommand[];
  let fakeSqs: { send: (command: SendMessageCommand) => Promise<unknown> };

  const fakeConfig = {
    getOrThrow: (key: string) => {
      if (key === 'REPORT_QUEUE_URL')
        return 'http://localhost:4566/000000000000/reports';
      if (key === 'AWS_REGION') return 'us-east-1';
      throw new Error(`Missing ${key}`);
    },
  };

  beforeEach(async () => {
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
        ReportsRepository,
        { provide: SQS_CLIENT, useValue: fakeSqs },
        { provide: ConfigService, useValue: fakeConfig },
      ],
    }).compile();

    service = moduleRef.get(ReportsService);
    repository = moduleRef.get(ReportsRepository);
    await repository.clear();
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

  it.todo('streamJobStatus emits the current snapshot immediately');
  it.todo('streamJobStatus completes after COMPLETED or FAILED');
  it.todo(
    'streamJobStatus cleans up its timer/subscription when the client disconnects',
  );
  it.todo('streamJobStatus does not leak listeners across many connections');
});
