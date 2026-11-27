import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule, ThrottlerStorageService } from '@nestjs/throttler';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { CommonModule } from './common/common.module.js';
import { REDIS_CLIENT } from './common/providers/redis.provider.js';
import { RedisThrottlerStorage } from './common/throttling/redis-throttler.storage.js';
import { ReportsModule } from './reports/reports.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: z.object({
        PORT: z.coerce.number().default(3000),
        AWS_REGION: z.string().min(1).default('us-east-1'),
        REPORT_QUEUE_URL: z.url(),
        AWS_ENDPOINT_URL: z.url().optional(),
        REPORT_BUCKET: z.string().min(1),
        S3_PUBLIC_BASE_URL: z.url().optional(),
        REPORT_TABLE_NAME: z.string().min(1),
        IDEMPOTENCY_TABLE_NAME: z.string().min(1),
        JWT_SECRET: z.string().min(32),
        JWT_ISSUER: z.string().optional(),
        JWT_AUDIENCE: z.string().optional(),
        REDIS_URL: z.url(),
        THROTTLE_STORAGE: z.enum(['redis', 'memory']).default('redis'),
        THROTTLE_LIMIT: z.coerce.number().int().positive().default(10),
        THROTTLE_TTL_SECONDS: z.coerce.number().int().positive().default(60),
        SSE_HEARTBEAT_MS: z.coerce.number().int().positive().default(15000),
        SSE_MAX_STREAMS: z.coerce.number().int().positive().default(100),
      }),
    }),
    CommonModule,
    // Verification only: the guard passes the secret per request, so no secret
    // is baked into the module.
    JwtModule.register({ global: true }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, REDIS_CLIENT],
      useFactory: (
        config: ConfigService,
        redis: Redis,
      ): ThrottlerModuleOptions => ({
        throttlers: [
          {
            name: 'default',
            limit: config.getOrThrow<number>('THROTTLE_LIMIT'),
            // Throttler ttl is milliseconds.
            ttl: config.getOrThrow<number>('THROTTLE_TTL_SECONDS') * 1000,
          },
        ],
        // Redis shares the counter across instances; memory is the hermetic
        // option for the test suite.
        storage:
          config.getOrThrow<string>('THROTTLE_STORAGE') === 'redis'
            ? new RedisThrottlerStorage(redis)
            : new ThrottlerStorageService(),
      }),
    }),
    // Used by the worker if you choose the EventEmitter2 SSE strategy.
    EventEmitterModule.forRoot(),
    // Used by the worker's @Interval poller.
    ScheduleModule.forRoot(),
    ReportsModule,
  ],
})
export class AppModule {}
