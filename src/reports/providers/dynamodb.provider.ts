import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const DYNAMODB_CLIENT = Symbol('DYNAMODB_CLIENT');

export const dynamoDbProvider: Provider = {
  provide: DYNAMODB_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const endpoint = config.get<string>('AWS_ENDPOINT_URL');

    return new DynamoDBClient({
      region: config.getOrThrow<string>('AWS_REGION'),
      // LocalStack only: point the SDK at the local endpoint.
      ...(endpoint ? { endpoint } : {}),
    });
  },
};
