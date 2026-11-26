import { StandardSchemaValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getOptionsToken, ThrottlerStorageService } from '@nestjs/throttler';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import type { App } from 'supertest/types.js';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import {
  InMemoryIdempotencyRepository,
  IdempotencyRepository,
} from './../src/reports/idempotency.repository.js';
import { SQS_CLIENT } from './../src/reports/providers/sqs.provider.js';
import {
  InMemoryReportsRepository,
  ReportsRepository,
} from './../src/reports/reports.repository.js';

const JWT_SECRET = 'e2e-only-secret-that-is-at-least-32-chars';

const payload = {
  merchantId: '550e8400-e29b-41d4-a716-446655440000',
  dateRange: {
    from: '2026-11-11T00:00:00.000Z',
    to: '2026-11-12T00:00:00.000Z',
  },
};

/**
 * Rate limiting gets its own app instance: throttler counters live per module,
 * so a small limit here cannot leak into the functional suite.
 */
describe('Reports rate limiting (e2e)', () => {
  let app: INestApplication<App>;
  let token: string;

  beforeAll(async () => {
    const options: ThrottlerModuleOptions = {
      throttlers: [{ name: 'default', limit: 2, ttl: 60_000 }],
      storage: new ThrottlerStorageService(),
    };

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getOptionsToken())
      .useValue(options)
      .overrideProvider(SQS_CLIENT)
      .useValue({ send: async () => ({ MessageId: 'test', $metadata: {} }) })
      .overrideProvider(ReportsRepository)
      .useClass(InMemoryReportsRepository)
      .overrideProvider(IdempotencyRepository)
      .useClass(InMemoryIdempotencyRepository)
      .compile();

    app = moduleFixture.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();

    token = await app
      .get(JwtService)
      .signAsync(
        { sub: 'merchant-1', scope: 'reports:write' },
        { secret: JWT_SECRET },
      );
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 429 once the limit is exceeded', async () => {
    const post = () =>
      request(app.getHttpServer())
        .post('/api/reports/generate')
        .set('authorization', `Bearer ${token}`)
        .send(payload);

    await post().expect(202);
    await post().expect(202);
    await post().expect(429);
  });
});
