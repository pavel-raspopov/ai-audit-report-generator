import { z } from 'zod';

/**
 * SQS message contract between the API (producer) and the worker (consumer).
 *
 * NOTE: the message intentionally carries only identifiers. The worker loads
 * the rest of the job (including the requested date range) from the database.
 *
 * Validated with Zod at the consumer: `JSON.parse` returns `any`, so a missing
 * or renamed field would otherwise reach the worker as `undefined`.
 */
export const reportJobMessageSchema = z.object({
  jobId: z.uuid(),
  merchantId: z.uuid(),
});

export type ReportJobMessage = z.infer<typeof reportJobMessageSchema>;
