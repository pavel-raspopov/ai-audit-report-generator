export enum JobStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

export interface ReportDateRange {
  from: string;
  to: string;
}

export interface AuditReportJob {
  jobId: string; // UUID
  merchantId: string;
  dateRange: ReportDateRange;
  status: JobStatus;
  s3Url?: string;
  errorReason?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Fields that may change after a job is created.
 * Used by the repository's partial update method.
 */
export type ReportJobPatch = Partial<
  Pick<AuditReportJob, 'status' | 's3Url' | 'errorReason'>
>;
