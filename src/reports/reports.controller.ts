import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Sse,
  UseGuards,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { Observable } from 'rxjs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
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
   * Requires a bearer token with the `reports:write` scope, is rate limited
   * (see `ThrottlerGuard` in `AppModule`), and accepts an optional
   * `Idempotency-Key` header: the same key replays the original job instead of
   * creating a second one.
   */
  @Post('generate')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(ThrottlerGuard, JwtAuthGuard)
  generate(
    @Body({ schema: generateReportSchema }) dto: GenerateReportDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<AuditReportJob> {
    return this.reportsService.createReportJob(dto, idempotencyKey);
  }

  /**
   * GET /api/reports/:jobId/status
   *
   * Deliberately unauthenticated: the job id is an unguessable UUID and the
   * browser's `EventSource` cannot send an `Authorization` header. Throttling
   * is skipped because the stream is long-lived.
   */
  @Sse(':jobId/status')
  @SkipThrottle()
  status(@Param('jobId') jobId: string): Promise<Observable<MessageEvent>> {
    return this.reportsService.streamJobStatus(jobId);
  }
}
