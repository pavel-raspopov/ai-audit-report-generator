import { z } from 'zod';

/**
 * Request contract for POST /api/reports/generate.
 *
 * Nest 12 validates this via `@Body({ schema: generateReportSchema })` plus the
 * global `StandardSchemaValidationPipe` registered in `main.ts`.
 */
export const generateReportSchema = z
  .object({
    merchantId: z.uuid(),
    dateRange: z
      .object({
        from: z.iso.datetime(),
        to: z.iso.datetime(),
      })
      .refine((range) => Date.parse(range.from) <= Date.parse(range.to), {
        message: 'dateRange.from must be before or equal to dateRange.to',
        path: ['from'],
      }),
  })
  .strict();

export type GenerateReportDto = z.infer<typeof generateReportSchema>;
