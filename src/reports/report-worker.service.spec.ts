import { Test, TestingModule } from '@nestjs/testing';
import { ReportWorkerService } from './report-worker.service.js';
import { ReportsRepository } from './reports.repository.js';

describe('ReportWorkerService', () => {
  let worker: ReportWorkerService;

  const repository = {
    save: async (job: unknown) => job,
    findById: async () => null,
    updateStatus: async () => null,
  } as unknown as ReportsRepository;

  beforeEach(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        ReportWorkerService,
        { provide: ReportsRepository, useValue: repository },
      ],
    }).compile();

    worker = moduleRef.get(ReportWorkerService);
  });

  it('is defined', () => {
    expect(worker).toBeDefined();
  });

  it.todo('pollQueue receives messages from SQS and hands them to processJob');
  it.todo(
    'processJob moves the job PENDING -> PROCESSING -> COMPLETED with s3Url',
  );
  it.todo('processJob uploads the PDF buffer with PutObjectCommand');
  it.todo(
    'processJob marks the job FAILED with errorReason when the S3 upload fails',
  );
  it.todo('processJob deletes the SQS message only after the DB update');
  it.todo('processJob is idempotent for duplicate SQS deliveries');
  it.todo('processJob skips jobs that are already COMPLETED');
});
