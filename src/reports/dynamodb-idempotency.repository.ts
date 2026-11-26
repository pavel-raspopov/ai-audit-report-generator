import {
  GetItemCommand,
  PutItemCommand,
  UpdateItemCommand,
} from '@aws-sdk/client-dynamodb';
import type {
  AttributeValue,
  DynamoDBClient,
  GetItemCommandInput,
  PutItemCommandInput,
  UpdateItemCommandInput,
} from '@aws-sdk/client-dynamodb';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DYNAMODB_CLIENT } from './providers/dynamodb.provider.js';
import {
  IdempotencyRepository,
  type IdempotencyClaim,
} from './idempotency.repository.js';

const TTL_SECONDS = 24 * 60 * 60;

/**
 * DynamoDB-backed idempotency keys: one item per key, PK `key`.
 *
 * `begin` is a conditional `PutItem` (`attribute_not_exists(#key)`), which is
 * the atomic claim: exactly one of two concurrent requests can create the item.
 * The item carries a `expiresAt` epoch-seconds attribute, so DynamoDB TTL
 * removes finished keys without a cleanup job.
 */
@Injectable()
export class DynamoDbIdempotencyRepository extends IdempotencyRepository {
  private readonly logger = new Logger(DynamoDbIdempotencyRepository.name);

  constructor(
    @Inject(DYNAMODB_CLIENT) private readonly client: DynamoDBClient,
    private readonly config: ConfigService,
  ) {
    super();
  }

  async begin(key: string, requestHash: string): Promise<IdempotencyClaim> {
    const input: PutItemCommandInput = {
      TableName: this.tableName(),
      Item: {
        key: { S: key },
        requestHash: { S: requestHash },
        createdAt: { S: new Date().toISOString() },
        expiresAt: { N: String(Math.floor(Date.now() / 1000) + TTL_SECONDS) },
      },
      ConditionExpression: 'attribute_not_exists(#key)',
      ExpressionAttributeNames: { '#key': 'key' },
    };

    try {
      await this.client.send(new PutItemCommand(input));
      return { status: 'claimed' };
    } catch (error) {
      if (!isConditionalCheckFailed(error)) {
        throw error;
      }
    }

    const existing = await this.read(key);
    if (existing === undefined) {
      // The record expired between the failed put and this read: treat it as a
      // concurrent request rather than creating a second job.
      return { status: 'conflict', reason: 'in-flight' };
    }
    if (existing.requestHash !== requestHash) {
      return { status: 'conflict', reason: 'different-payload' };
    }
    if (existing.jobId !== undefined) {
      return { status: 'replay', jobId: existing.jobId };
    }

    return { status: 'conflict', reason: 'in-flight' };
  }

  async complete(key: string, jobId: string): Promise<void> {
    const input: UpdateItemCommandInput = {
      TableName: this.tableName(),
      Key: { key: { S: key } },
      UpdateExpression: 'SET #jobId = :jobId',
      ConditionExpression: 'attribute_exists(#key)',
      ExpressionAttributeNames: { '#key': 'key', '#jobId': 'jobId' },
      ExpressionAttributeValues: { ':jobId': { S: jobId } },
    };

    await this.client.send(new UpdateItemCommand(input));
  }

  async release(key: string): Promise<void> {
    const input: UpdateItemCommandInput = {
      TableName: this.tableName(),
      Key: { key: { S: key } },
      UpdateExpression: 'REMOVE #key',
      ExpressionAttributeNames: { '#key': 'key' },
    };

    await this.client.send(new UpdateItemCommand(input));
  }

  async clear(): Promise<void> {
    // Only used by tests through the in-memory implementation; kept for the
    // contract, scanning a whole table to delete it is not production code.
    this.logger.warn('clear() is not implemented for DynamoDB');
  }

  private async read(
    key: string,
  ): Promise<{ requestHash: string; jobId?: string } | undefined> {
    const input: GetItemCommandInput = {
      TableName: this.tableName(),
      Key: { key: { S: key } },
      ConsistentRead: true,
    };

    const response = await this.client.send(new GetItemCommand(input));
    const item: Record<string, AttributeValue> | undefined = response.Item;
    if (item === undefined) {
      return undefined;
    }

    return {
      requestHash: item.requestHash.S!,
      ...(item.jobId?.S !== undefined && { jobId: item.jobId.S }),
    };
  }

  private tableName(): string {
    return this.config.getOrThrow<string>('IDEMPOTENCY_TABLE_NAME');
  }
}

function isConditionalCheckFailed(error: unknown): boolean {
  return (
    error instanceof Error && error.name === 'ConditionalCheckFailedException'
  );
}
