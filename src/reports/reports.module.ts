import { Module } from '@nestjs/common';
import { ReportWorkerService } from './report-worker.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsRepository } from './reports.repository.js';
import { ReportsService } from './reports.service.js';
import { sqsProvider } from './providers/sqs.provider.js';
import { s3Provider } from './providers/s3.provider.js';

@Module({
  controllers: [ReportsController],
  providers: [
    ReportsService,
    ReportsRepository,
    ReportWorkerService,
    sqsProvider,
    s3Provider,
  ],
  exports: [ReportsService],
})
export class ReportsModule {}
