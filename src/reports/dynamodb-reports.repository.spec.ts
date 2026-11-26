import {
  ConditionalCheckFailedException,
  GetItemCommand,
  PutItemCommand,
  ScanCommand,
  UpdateItemCommand,
} from '@aws-sdk/client-dynamodb';
import type { AttributeValue } from '@aws-sdk/client-dynamodb';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { DynamoDbReportsRepository } from './dynamodb-reports.repository.js';
import { JobStatus } from './interfaces/report.interface.js';
import type { AuditReportJob } from './interfaces/report.interface.js';
import { DYNAMODB_CLIENT } from './providers/dynamodb.provider.js';
import { ReportsRepository } from './reports.repository.js';

const TABLE = 'reports-jobs';
const JOB_ID = '5f2b7c1e-2b7e-4c39-9a1d-4b4c2f1e8a01';
const MERCHANT_ID = '550e8400-e29b-41d4-a716-446655440000';

const requiredConfig: Record<string, string> = {
  AWS_REGION: 'us-east-1',
  REPORT_TABLE_NAME: TABLE,
};

/** Maps the domain object to the DynamoDB item shape the repository stores. */
function toDynamoItem(job: AuditReportJob): Record<string, AttributeValue> {
  const item: Record<string, AttributeValue> = {
    jobId: { S: job.jobId },
    merchantId: { S: job.merchantId },
    dateRange: {
      M: {
        from: { S: job.dateRange.from },
        to: { S: job.dateRange.to },
      },
    },
    status: { S: job.status },
    createdAt: { S: job.createdAt },
    updatedAt: { S: job.updatedAt },
  };

  if (job.s3Url !== undefined) {
    item.s3Url = { S: job.s3Url };
  }
  if (job.errorReason !== undefined) {
    item.errorReason = { S: job.errorReason };
  }

  return item;
}

describe('DynamoDbReportsRepository', () => {
  let repository: ReportsRepository;
  let commands: unknown[];
  let getItemResponse: { Item?: Record<string, AttributeValue> };
  let scanResponse: { Items?: Record<string, AttributeValue>[] };
  let updateItemResponse: { Attributes?: Record<string, AttributeValue> };
  let updateItemError: Error | undefined;

  const job = (overrides: Partial<AuditReportJob> = {}): AuditReportJob => ({
    jobId: JOB_ID,
    merchantId: MERCHANT_ID,
    dateRange: {
      from: '2026-11-11T00:00:00.000Z',
      to: '2026-11-12T00:00:00.000Z',
    },
    status: JobStatus.PENDING,
    createdAt: '2026-11-11T00:00:00.000Z',
    updatedAt: '2026-11-11T00:00:00.000Z',
    ...overrides,
  });

  beforeEach(async () => {
    commands = [];
    getItemResponse = {};
    scanResponse = { Items: [] };
    updateItemResponse = {};
    updateItemError = undefined;

    const config = {
      getOrThrow: (key: string): string => {
        const value = requiredConfig[key];
        if (value === undefined) {
          throw new Error(`Missing required config: ${key}`);
        }
        return value;
      },
    };

    const client = {
      send: async (command: unknown) => {
        commands.push(command);

        if (command instanceof GetItemCommand) {
          return getItemResponse;
        }
        if (command instanceof ScanCommand) {
          return scanResponse;
        }
        if (command instanceof UpdateItemCommand) {
          if (updateItemError !== undefined) {
            throw updateItemError;
          }
          return updateItemResponse;
        }
        return {};
      },
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        DynamoDbReportsRepository,
        { provide: ReportsRepository, useExisting: DynamoDbReportsRepository },
        { provide: DYNAMODB_CLIENT, useValue: client },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();

    repository = moduleRef.get(ReportsRepository);
  });

  it('save writes the whole job with PutItem', async () => {
    const entity = job();

    const saved = await repository.save(entity);

    expect(saved).toBe(entity);
    expect(commands).toHaveLength(1);
    const put = commands[0] as PutItemCommand;
    expect(put).toBeInstanceOf(PutItemCommand);
    expect(put.input.TableName).toBe(TABLE);
    expect(put.input.Item).toEqual(toDynamoItem(entity));
  });

  it('findById returns null when the item does not exist', async () => {
    expect(await repository.findById(JOB_ID)).toBeNull();

    const get = commands[0] as GetItemCommand;
    expect(get).toBeInstanceOf(GetItemCommand);
    expect(get.input).toMatchObject({
      TableName: TABLE,
      Key: { jobId: { S: JOB_ID } },
    });
  });

  it('findById maps the stored item back to a job', async () => {
    const entity = job({
      status: JobStatus.COMPLETED,
      s3Url: `http://localhost:4566/reports-local/reports/${JOB_ID}.pdf`,
    });
    getItemResponse = { Item: toDynamoItem(entity) };

    expect(await repository.findById(JOB_ID)).toEqual(entity);
  });

  it('updateStatus patches status, updatedAt and an optional s3Url', async () => {
    const s3Url = `http://localhost:4566/reports-local/reports/${JOB_ID}.pdf`;
    updateItemResponse = {
      Attributes: toDynamoItem(
        job({ status: JobStatus.COMPLETED, s3Url, updatedAt: 'later' }),
      ),
    };

    const updated = await repository.updateStatus(JOB_ID, {
      status: JobStatus.COMPLETED,
      s3Url,
    });

    const update = commands[0] as UpdateItemCommand;
    expect(update).toBeInstanceOf(UpdateItemCommand);
    expect(update.input.TableName).toBe(TABLE);
    expect(update.input.Key).toEqual({ jobId: { S: JOB_ID } });
    expect(update.input.UpdateExpression).toContain('SET');
    expect(update.input.ConditionExpression).toContain('attribute_exists');
    expect(update.input.ReturnValues).toBe('ALL_NEW');
    // `status` is a DynamoDB reserved word: it must be aliased.
    expect(update.input.ExpressionAttributeNames).toMatchObject({
      '#status': 'status',
    });
    expect(updated).toMatchObject({ status: JobStatus.COMPLETED, s3Url });
  });

  it('updateStatus returns null when the job does not exist', async () => {
    updateItemError = new ConditionalCheckFailedException({
      message: 'The conditional request failed',
      $metadata: {},
    });

    expect(
      await repository.updateStatus(JOB_ID, { status: JobStatus.FAILED }),
    ).toBeNull();
  });

  it('findAll maps every scanned item', async () => {
    const first = job();
    const second = job({ jobId: 'aaaaaaaa-bbbb-4000-8000-cccccccccccc' });
    scanResponse = { Items: [toDynamoItem(first), toDynamoItem(second)] };

    expect(await repository.findAll()).toEqual([first, second]);
  });
});
