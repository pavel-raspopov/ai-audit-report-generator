import type { SendMessageCommand } from '@aws-sdk/client-sqs';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { JobStatus } from './../src/reports/interfaces/report.interface.js';
import { SQS_CLIENT } from './../src/reports/providers/sqs.provider.js';
import {
  InMemoryReportsRepository,
  ReportsRepository,
} from './../src/reports/reports.repository.js';

const payload = {
  merchantId: '550e8400-e29b-41d4-a716-446655440000',
  dateRange: {
    from: '2026-11-11T00:00:00.000Z',
    to: '2026-11-12T00:00:00.000Z',
  },
};

interface SseEvent {
  id?: string;
  data: string;
}

interface SseStream {
  status: number;
  contentType: string | null;
  /** Next event, or `null` once the server ends the response. */
  next: (timeoutMs?: number) => Promise<SseEvent | null>;
  close: () => void;
}

function parseEvent(block: string): SseEvent | null {
  let id: string | undefined;
  let data: string | undefined;

  for (const line of block.split('\n')) {
    if (line.startsWith('data:')) {
      data = line.slice('data:'.length).trim();
    } else if (line.startsWith('id:')) {
      id = line.slice('id:'.length).trim();
    }
  }

  return data === undefined ? null : { id, data };
}

/**
 * Opens a real SSE connection and parses events off the socket, so the tests
 * assert what a browser's `EventSource` would actually see.
 */
async function openSse(url: string): Promise<SseStream> {
  const controller = new AbortController();
  const response = await fetch(url, {
    headers: { accept: 'text/event-stream' },
    signal: controller.signal,
  });
  const contentType = response.headers.get('content-type');
  const close = () => controller.abort();

  if (!response.body) {
    return {
      status: response.status,
      contentType,
      next: async () => null,
      close,
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';

  const next = async (timeoutMs = 5_000): Promise<SseEvent | null> => {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      const boundary = pending.indexOf('\n\n');
      if (boundary !== -1) {
        const block = pending.slice(0, boundary);
        pending = pending.slice(boundary + 2);
        const event = parseEvent(block);
        if (event) {
          return event;
        }
        continue;
      }

      const chunk =
        await Promise.race<ReadableStreamReadResult<Uint8Array> | null>([
          reader
            .read()
            .catch(() => ({ done: true, value: undefined }) as const),
          new Promise<null>((resolve) =>
            setTimeout(() => resolve(null), Math.max(1, deadline - Date.now())),
          ),
        ]);

      if (chunk === null) {
        throw new Error('Timed out waiting for an SSE event');
      }
      if (chunk.done) {
        return null;
      }
      pending += decoder.decode(chunk.value, { stream: true });
    }

    throw new Error('Timed out waiting for an SSE event');
  };

  return { status: response.status, contentType, next, close };
}

describe('Reports (e2e)', () => {
  let app: INestApplication<App>;
  let baseUrl: string;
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
      // The e2e suite never needs LocalStack: keep job state in memory.
      .overrideProvider(ReportsRepository)
      .useClass(InMemoryReportsRepository)
      .compile();

    app = moduleFixture.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();

    // SSE tests need a real socket: supertest buffers the whole response.
    await app.listen(0, '127.0.0.1');
    const address = (
      app.getHttpServer() as unknown as Server
    ).address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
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

  it('GET /api/reports/:jobId/status streams status over SSE', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/reports/generate')
      .send(payload)
      .expect(202);
    const jobId = response.body.jobId as string;

    const stream = await openSse(`${baseUrl}/api/reports/${jobId}/status`);

    try {
      expect(stream.status).toBe(200);
      expect(stream.contentType).toContain('text/event-stream');

      const snapshot = await stream.next();
      expect(snapshot).not.toBeNull();
      expect(JSON.parse(snapshot?.data ?? '{}')).toMatchObject({
        jobId,
        status: JobStatus.PENDING,
      });

      const s3Url = `http://localhost:4566/reports/${jobId}.pdf`;
      await app
        .get(ReportsRepository)
        .updateStatus(jobId, { status: JobStatus.COMPLETED, s3Url });

      const terminal = await stream.next();
      expect(terminal).not.toBeNull();
      expect(JSON.parse(terminal?.data ?? '{}')).toMatchObject({
        jobId,
        status: JobStatus.COMPLETED,
        s3Url,
      });

      // The observable completes on a terminal status; the response must end
      // too, or the client sits on a stream that will never emit again.
      expect(await stream.next()).toBeNull();
    } finally {
      stream.close();
    }
  });

  it('GET /api/reports/:jobId/status sends FAILED as a normal terminal event', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/reports/generate')
      .send(payload)
      .expect(202);
    const jobId = response.body.jobId as string;

    const stream = await openSse(`${baseUrl}/api/reports/${jobId}/status`);

    try {
      expect(stream.status).toBe(200);
      await stream.next();

      await app.get(ReportsRepository).updateStatus(jobId, {
        status: JobStatus.FAILED,
        errorReason: 'PDF_RENDER_FAILED',
      });

      const terminal = await stream.next();
      expect(terminal).not.toBeNull();
      expect(JSON.parse(terminal?.data ?? '{}')).toMatchObject({
        jobId,
        status: JobStatus.FAILED,
        errorReason: 'PDF_RENDER_FAILED',
      });

      expect(await stream.next()).toBeNull();
    } finally {
      stream.close();
    }
  });

  it('GET /api/reports/:jobId/status answers 404 for an unknown job, not a stream', async () => {
    const response = await fetch(
      `${baseUrl}/api/reports/00000000-0000-4000-8000-000000000000/status`,
      { headers: { accept: 'text/event-stream' } },
    );

    expect(response.status).toBe(404);
    expect(response.headers.get('content-type') ?? '').not.toContain(
      'text/event-stream',
    );

    const body = (await response.json()) as { statusCode?: number };
    expect(body.statusCode).toBe(404);
  });
});
