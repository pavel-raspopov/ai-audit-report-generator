import { S3Client } from '@aws-sdk/client-s3';
import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const S3_CLIENT = Symbol('S3_CLIENT');

export const s3Provider: Provider = {
  provide: S3_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const endpoint = config.get<string>('AWS_ENDPOINT_URL');

    return new S3Client({
      region: config.getOrThrow<string>('AWS_REGION'),
      ...(endpoint ? { endpoint } : {}),
      ...(endpoint ? { forcePathStyle: true } : {}),
    });
  },
};
