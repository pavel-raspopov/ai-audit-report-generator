import { Test, TestingModule } from '@nestjs/testing';
import { EMPTY } from 'rxjs';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

describe('ReportsController', () => {
  let controller: ReportsController;

  const reportsService = {
    createReportJob: async () => {
      throw new Error('not implemented');
    },
    streamJobStatus: () => EMPTY,
  } as unknown as ReportsService;

  beforeEach(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [ReportsController],
      providers: [{ provide: ReportsService, useValue: reportsService }],
    }).compile();

    controller = moduleRef.get(ReportsController);
  });

  it('is defined', () => {
    expect(controller).toBeDefined();
  });

  it.todo('POST /api/reports/generate returns 202 with the created job');
  it.todo('POST /api/reports/generate rejects an invalid body with 400 (Zod)');
  it.todo('GET /api/reports/:jobId/status streams SSE MessageEvents');
  it.todo('GET /api/reports/:jobId/status completes on COMPLETED/FAILED');
});
