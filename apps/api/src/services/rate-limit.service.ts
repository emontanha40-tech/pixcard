import type { Redis } from 'ioredis';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class RedisRateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = 'pixcard',
  ) {}

  async check(params: {
    scope: string;
    key: string;
    limit: number;
    windowSeconds: number;
  }): Promise<RateLimitResult> {
    const redisKey = `${this.prefix}:rl:${params.scope}:${params.key}`;
    const current = await this.redis.incr(redisKey);
    if (current === 1) {
      await this.redis.expire(redisKey, params.windowSeconds);
    }
    const ttl = Math.max(1, await this.redis.ttl(redisKey));
    const allowed = current <= params.limit;
    return {
      allowed,
      remaining: Math.max(0, params.limit - current),
      retryAfterSeconds: allowed ? 0 : ttl,
    };
  }
}
