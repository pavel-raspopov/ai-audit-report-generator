import { Injectable } from '@nestjs/common';
import type {
  AuditReportJob,
  ReportJobPatch,
} from './interfaces/report.interface.js';

/**
 * Storage contract for job state.
 *
 * All reads and writes of `AuditReportJob` go through this class, so the
 * service and the worker never know which store is behind it:
 * `DynamoDbReportsRepository` at runtime, `InMemoryReportsRepository` in tests.
 */
export abstract class ReportsRepository {
  abstract save(job: AuditReportJob): Promise<AuditReportJob>;

  abstract findById(jobId: string): Promise<AuditReportJob | null>;

  abstract findAll(): Promise<AuditReportJob[]>;

  abstract updateStatus(
    jobId: string,
    patch: ReportJobPatch,
  ): Promise<AuditReportJob | null>;

  /** Test helper: empties the store between tests. */
  abstract clear(): Promise<void>;
}

/**
 * Mock persistence layer backed by an in-memory Map.
 *
 * Used only by tests (unit specs and the e2e suite, which override the
 * repository provider). It is NOT storage: state is lost on restart and is not
 * shared between processes.
 */
@Injectable()
export class InMemoryReportsRepository extends ReportsRepository {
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

  async clear(): Promise<void> {
    this.jobs.clear();
  }
}
