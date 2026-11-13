import type { SendMessageCommand } from '@aws-sdk/client-sqs';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { SQS_CLIENT } from './../src/reports/providers/sqs.provider.js';
import { ReportsRepository } from './../src/reports/reports.repository.js';

describe('Reports (e2e)', () => {
  let app: INestApplication<App>;
  const sent: SendMessageCommand[] = [];

  const fakeSqs = {
    send: async (command: SendMessageCommand) => {
      sent.push(command);
      return { MessageId: 'test', $metadata: {} };
    },
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SQS_CLIENT)
      .useValue(fakeSqs)
      .compile();

    app = moduleFixture.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();
  });

  beforeEach(async () => {
    sent.length = 0;
    await app.get(ReportsRepository).clear();
  });

  afterAll(async () => {
    await app.close();
  });

  it('POST /api/reports/generate rejects an invalid body with 400', () => {
    return request(app.getHttpServer())
      .post('/api/reports/generate')
      .send({ merchantId: 'not-a-uuid' })
      .expect(400);
  });

  it('POST /api/reports/generate returns 202 and enqueues a job', async () => {
    const payload = {
      merchantId: '550e8400-e29b-41d4-a716-446655440000',
      dateRange: {
        from: '2026-11-11T00:00:00.000Z',
        to: '2026-11-12T00:00:00.000Z',
      },
    };

    const response = await request(app.getHttpServer())
      .post('/api/reports/generate')
      .send(payload)
      .expect(202);

    expect(response.body).toMatchObject({
      merchantId: payload.merchantId,
      status: 'PENDING',
    });

    expect(sent).toHaveLength(1);
    expect(JSON.parse(sent[0].input.MessageBody ?? '{}')).toEqual({
      jobId: response.body.jobId,
      merchantId: payload.merchantId,
    });
  });

  it.todo('GET /api/reports/:jobId/status streams status over SSE');
});
