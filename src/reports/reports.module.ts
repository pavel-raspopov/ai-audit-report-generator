import { Module } from '@nestjs/common';
import { ReportWorkerService } from './report-worker.service.js';
import { ReportsController } from './reports.controller.js';
import { ReportsRepository } from './reports.repository.js';
import { ReportsService } from './reports.service.js';
import { sqsProvider } from './providers/sqs.provider.js';

@Module({
  controllers: [ReportsController],
  providers: [
    ReportsService,
    ReportsRepository,
    ReportWorkerService,
    sqsProvider,
  ],
  exports: [ReportsService],
})
export class ReportsModule {}
