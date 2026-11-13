import { Injectable } from '@nestjs/common';
import type {
  AuditReportJob,
  ReportJobPatch,
} from './interfaces/report.interface.js';

/**
 * Mock persistence layer backed by an in-memory Map.
 *
 * This exists so the API, worker and SSE endpoint can share job state while
 * the business logic is being written. It is NOT production storage: state is
 * lost on restart and is not shared between processes.
 *
 * TODO: [Human] Replace this with a real repository (TypeORM, Prisma,
 * DynamoDB, etc.) and keep the same method signatures so services do not
 * change. All reads/writes of job state should go through this class.
 */
@Injectable()
export class ReportsRepository {
  private readonly jobs = new Map<string, AuditReportJob>();

  async save(job: AuditReportJob): Promise<AuditReportJob> {
    this.jobs.set(job.jobId, job);
    return job;
  }

  async findById(jobId: string): Promise<AuditReportJob | null> {
    return this.jobs.get(jobId) ?? null;
  }

  async findAll(): Promise<AuditReportJob[]> {
    return [...this.jobs.values()];
  }

  async updateStatus(
    jobId: string,
    patch: ReportJobPatch,
  ): Promise<AuditReportJob | null> {
    const existing = this.jobs.get(jobId);
    if (!existing) {
      return null;
    }

    const updated: AuditReportJob = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.jobs.set(jobId, updated);
    return updated;
  }

  /** Test helper. TODO: [Human] Remove when real persistence lands. */
  async clear(): Promise<void> {
    this.jobs.clear();
  }
}
