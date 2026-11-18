import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Sse,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { generateReportSchema } from './dto/generate-report.dto.js';
import type { GenerateReportDto } from './dto/generate-report.dto.js';
import type { AuditReportJob } from './interfaces/report.interface.js';
import { ReportsService } from './reports.service.js';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  /**
   * POST /api/reports/generate
   *
   * Validation happens before the handler runs (Zod schema + global
   * StandardSchemaValidationPipe). A valid request returns 202 Accepted with
   * the PENDING job.
   */
  @Post('generate')
  @HttpCode(HttpStatus.ACCEPTED)
  generate(
    @Body({ schema: generateReportSchema }) dto: GenerateReportDto,
  ): Promise<AuditReportJob> {
    return this.reportsService.createReportJob(dto);
  }

  /**
   * GET /api/reports/:jobId/status
   *
   * TODO: [Human] Optional: validate `jobId` as a UUID with
   * `@Param('jobId', { schema: z.uuid() })` to reject malformed IDs before
   * they reach the database.
   */
  @Sse(':jobId/status')
  status(@Param('jobId') jobId: string): Promise<Observable<MessageEvent>> {
    return this.reportsService.streamJobStatus(jobId);
  }
}
