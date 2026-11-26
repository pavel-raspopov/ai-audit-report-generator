import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ScheduleModule } from '@nestjs/schedule';
import { z } from 'zod';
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
