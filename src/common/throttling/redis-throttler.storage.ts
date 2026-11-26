import { Inject, Injectable } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../providers/redis.provider.js';

/**
 * Redis-backed rate-limit counters, so the limit is shared by every instance.
 *
 * A fixed-window approximation of the built-in in-memory storage: hits live in
 * a sorted set scored by their expiry, so expired hits are pruned the same way
 * the default storage prunes its array. Blocking uses a second key with a PX
 * expiry.
 *
 * Deliberately not a Lua script: two concurrent requests can both pass
 * `zcard` before either `zadd`s, which allows a small overshoot at the
 * boundary. A Lua script or `INCR`-based counter closes that; for now the
 * simpler shape is worth the documented imprecision.
 */
/** Shape returned by `ThrottlerStorage.increment` (not exported by the package). */
interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const now = Date.now();
    const hitsKey = `throttle:${throttlerName}:${key}`;
    const blockKey = `throttle-block:${throttlerName}:${key}`;
    const timeToExpire = Math.ceil(ttl / 1000);

    const blockedFor = await this.redis.pttl(blockKey);
    if (blockedFor > 0) {
      return {
        totalHits: await this.redis.zcard(hitsKey),
        timeToExpire,
        isBlocked: true,
        timeToBlockExpire: Math.ceil(blockedFor / 1000),
      };
    }

    await this.redis.zremrangebyscore(hitsKey, 0, now);
    const hits = await this.redis.zcard(hitsKey);

    if (hits >= limit) {
      if (blockDuration > 0) {
        await this.redis.set(blockKey, '1', 'PX', blockDuration);
      }
      return {
        totalHits: hits,
        timeToExpire,
        isBlocked: true,
        timeToBlockExpire: Math.ceil(Math.max(blockDuration, 0) / 1000),
      };
    }

    // Score = expiry; the member must be unique within the same millisecond.
    await this.redis.zadd(hitsKey, now + ttl, `${now}-${Math.random()}`);
    await this.redis.pexpire(hitsKey, ttl);

    return {
      totalHits: hits + 1,
      timeToExpire,
      isBlocked: false,
      timeToBlockExpire: 0,
    };
  }
}
