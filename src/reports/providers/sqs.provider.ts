import { SQSClient } from '@aws-sdk/client-sqs';
import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const SQS_CLIENT = Symbol('SQS_CLIENT');

export const sqsProvider: Provider = {
  provide: SQS_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const endpoint = config.get<string>('AWS_ENDPOINT_URL');

    return new SQSClient({
      region: config.getOrThrow<string>('AWS_REGION'),
      ...(endpoint ? { endpoint } : {}),
    });
  },
};
