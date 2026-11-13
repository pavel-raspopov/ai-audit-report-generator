/**
 * SQS message contract between the API (producer) and the worker (consumer).
 *
 * NOTE: The message intentionally carries only identifiers. The worker is
 * expected to load the rest of the job (including the requested date range)
 * from the database. The date range is now stored on the job.
 */
export interface ReportJobMessage {
  jobId: string;
  merchantId: string;
}
