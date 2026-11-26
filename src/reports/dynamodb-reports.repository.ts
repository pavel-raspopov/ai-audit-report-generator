import {
  DeleteItemCommand,
  GetItemCommand,
  PutItemCommand,
  ScanCommand,
  UpdateItemCommand,
} from '@aws-sdk/client-dynamodb';
import type {
  AttributeValue,
  DynamoDBClient,
  GetItemCommandInput,
  PutItemCommandInput,
  ScanCommandInput,
  UpdateItemCommandInput,
} from '@aws-sdk/client-dynamodb';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AuditReportJob,
  JobStatus,
  ReportJobPatch,
} from './interfaces/report.interface.js';
import { DYNAMODB_CLIENT } from './providers/dynamodb.provider.js';
import { ReportsRepository } from './reports.repository.js';

/**
 * DynamoDB-backed job storage.
 *
 * One item per job, keyed by `jobId`. `updateStatus` is a conditional update:
 * it only writes when the item exists, which is also the hook for the future
 * claim/lease (add `OR #updatedAt < :lease` when a second worker exists).
 */
@Injectable()
export class DynamoDbReportsRepository extends ReportsRepository {
  private readonly logger = new Logger(DynamoDbReportsRepository.name);

  constructor(
    @Inject(DYNAMODB_CLIENT) private readonly client: DynamoDBClient,
    private readonly config: ConfigService,
  ) {
    super();
  }

  async save(job: AuditReportJob): Promise<AuditReportJob> {
    const input: PutItemCommandInput = {
      TableName: this.tableName(),
      Item: this.toItem(job),
    };

    await this.client.send(new PutItemCommand(input));

    return job;
  }

  async findById(jobId: string): Promise<AuditReportJob | null> {
    const input: GetItemCommandInput = {
      TableName: this.tableName(),
      Key: { jobId: { S: jobId } },
      // The SSE stream and the worker both read right after a write.
      ConsistentRead: true,
    };

    const response = await this.client.send(new GetItemCommand(input));

    return response.Item === undefined ? null : this.fromItem(response.Item);
  }

  async findAll(): Promise<AuditReportJob[]> {
    const input: ScanCommandInput = {
      TableName: this.tableName(),
    };

    const response = await this.client.send(new ScanCommand(input));

    // Scan is paginated via LastEvaluatedKey, which is ignored here: the table
    // stays small and findAll is only used by tests and manual inspection.
    return (response.Items ?? []).map((item) => this.fromItem(item));
  }

  async updateStatus(
    jobId: string,
    patch: ReportJobPatch,
  ): Promise<AuditReportJob | null> {
    const names: Record<string, string> = { '#updatedAt': 'updatedAt' };
    const values: Record<string, AttributeValue> = {
      ':updatedAt': { S: new Date().toISOString() },
    };
    const sets: string[] = ['#updatedAt = :updatedAt'];

    if (patch.status !== undefined) {
      names['#status'] = 'status';
      values[':status'] = { S: patch.status };
      sets.push('#status = :status');
    }

    if (patch.s3Url !== undefined) {
      names['#s3Url'] = 's3Url';
      values[':s3Url'] = { S: patch.s3Url };
      sets.push('#s3Url = :s3Url');
    }

    if (patch.errorReason !== undefined) {
      names['#errorReason'] = 'errorReason';
      values[':errorReason'] = { S: patch.errorReason };
      sets.push('#errorReason = :errorReason');
    }

    const input: UpdateItemCommandInput = {
      TableName: this.tableName(),
      Key: { jobId: { S: jobId } },
      UpdateExpression: `SET ${sets.join(', ')}`,
      // Only write to a job that exists; never create a partial item.
      ConditionExpression: 'attribute_exists(jobId)',
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
      ReturnValues: 'ALL_NEW',
    };

    try {
      const response = await this.client.send(new UpdateItemCommand(input));

      return response.Attributes === undefined
        ? null
        : this.fromItem(response.Attributes);
    } catch (error) {
      // Checked by name: LocalStack and the SDK do not always agree on the
      // class identity of this error.
      if (
        error instanceof Error &&
        error.name === 'ConditionalCheckFailedException'
      ) {
        return null;
      }

      this.logger.error(
        `Failed to update item ${jobId} in DynamoDB`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  async clear(): Promise<void> {
    const keys: Record<string, AttributeValue>[] = [];
    let lastKey: Record<string, AttributeValue> | undefined;

    // Collect every key first, then delete: deleting while paginating with
    // ExclusiveStartKey can skip items.
    do {
      const scan = await this.client.send(
        new ScanCommand({
          TableName: this.tableName(),
          ProjectionExpression: 'jobId',
          ExclusiveStartKey: lastKey,
        }),
      );

      keys.push(...(scan.Items ?? []));
      lastKey = scan.LastEvaluatedKey;
    } while (lastKey !== undefined);

    for (let i = 0; i < keys.length; i += 25) {
      await Promise.all(
        keys
          .slice(i, i + 25)
          .map((key) =>
            this.client.send(
              new DeleteItemCommand({ TableName: this.tableName(), Key: key }),
            ),
          ),
      );
    }
  }

  /** Reads the table on every call so a bad env fails loudly, not silently. */
  private tableName(): string {
    return this.config.getOrThrow<string>('REPORT_TABLE_NAME');
  }

  private toItem(job: AuditReportJob): Record<string, AttributeValue> {
    return {
      jobId: { S: job.jobId },
      merchantId: { S: job.merchantId },
      status: { S: job.status },
      createdAt: { S: job.createdAt },
      updatedAt: { S: job.updatedAt },
      dateRange: {
        M: { from: { S: job.dateRange.from }, to: { S: job.dateRange.to } },
      },
      // DynamoDB rejects undefined, so only write the optional fields when set.
      ...(job.s3Url !== undefined && { s3Url: { S: job.s3Url } }),
      ...(job.errorReason !== undefined && {
        errorReason: { S: job.errorReason },
      }),
    };
  }

  private fromItem(item: Record<string, AttributeValue>): AuditReportJob {
    return {
      jobId: item.jobId.S!,
      merchantId: item.merchantId.S!,
      status: item.status.S as JobStatus,
      createdAt: item.createdAt.S!,
      updatedAt: item.updatedAt.S!,
      dateRange: {
        from: item.dateRange.M!.from.S!,
        to: item.dateRange.M!.to.S!,
      },
      ...(item.s3Url?.S !== undefined && { s3Url: item.s3Url.S }),
      ...(item.errorReason?.S !== undefined && {
        errorReason: item.errorReason.S,
      }),
    };
  }
}
