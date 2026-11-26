import { Global, Module } from '@nestjs/common';
import { redisProvider } from './providers/redis.provider.js';

/**
 * Providers every module may need without importing them one by one.
 * `REDIS_CLIENT` lives here so `ThrottlerModule.forRootAsync` can inject it.
 */
@Global()
@Module({
  providers: [redisProvider],
  exports: [redisProvider],
})
export class CommonModule {}
