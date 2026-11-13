import { generateReportSchema } from './generate-report.dto.js';

const validPayload = {
  merchantId: '550e8400-e29b-41d4-a716-446655440000',
  dateRange: {
    from: '2026-01-01T00:00:00.000Z',
    to: '2026-01-31T23:59:59.999Z',
  },
};

describe('generateReportSchema', () => {
  it('accepts a valid payload', () => {
    expect(generateReportSchema.safeParse(validPayload).success).toBe(true);
  });

  it('rejects a non-UUID merchantId', () => {
    const result = generateReportSchema.safeParse({
      ...validPayload,
      merchantId: 'merchant-123',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a missing dateRange', () => {
    const result = generateReportSchema.safeParse({
      merchantId: validPayload.merchantId,
    });

    expect(result.success).toBe(false);
  });

  it('rejects a reversed date range', () => {
    const result = generateReportSchema.safeParse({
      ...validPayload,
      dateRange: {
        from: validPayload.dateRange.to,
        to: validPayload.dateRange.from,
      },
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown fields', () => {
    const result = generateReportSchema.safeParse({
      ...validPayload,
      unexpected: true,
    });

    expect(result.success).toBe(false);
  });
});
