import { Module } from '@nestjs/common';
import { DynamoDbIdempotencyRepository } from './dynamodb-idempotency.repository.js';
import { DynamoDbReportsRepository } from './dynamodb-reports.repository.js';
import { IdempotencyRepository } from './idempotency.repository.js';
import { ReportWorkerService } from './report-worker.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsRepository } from './reports.repository.js';
import { ReportsService } from './reports.service.js';
import { dynamoDbProvider } from './providers/dynamodb.provider.js';
import { s3Provider } from './providers/s3.provider.js';
import { sqsProvider } from './providers/sqs.provider.js';

@Module({
  controllers: [ReportsController],
  providers: [
    ReportsService,
    { provide: ReportsRepository, useClass: DynamoDbReportsRepository },
    {
      provide: IdempotencyRepository,
      useClass: DynamoDbIdempotencyRepository,
    },
    ReportWorkerService,
    sqsProvider,
    s3Provider,
    dynamoDbProvider,
  ],
  exports: [ReportsService],
})
export class ReportsModule {}
