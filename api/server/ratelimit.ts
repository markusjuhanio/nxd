// api/server/ratelimit.ts — in-memory sliding-window rate limiter for
// the public report endpoint. Keys and timestamps live only in this
// process's memory and are never written to disk, so rate-limit data
// has no retention.
export interface RateLimiter {
  allow: (key: string, nowMs: number) => boolean;
}

export interface RateLimiterOptions {
  max: number;
  windowMs: number;
}

// a full sweep runs only when the map grows past this — normal traffic
// keeps a handful of keys, so the per-call filter stays cheap
const SWEEP_THRESHOLD = 4096;

export const createRateLimiter = (opts: RateLimiterOptions): RateLimiter => {
  const hits = new Map<string, number[]>();

  const sweep = (nowMs: number) => {
    for (const [key, times] of hits) {
      const live = times.filter((t) => nowMs - t < opts.windowMs);
      if (live.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, live);
      }
    }
  };

  return {
    allow: (key, nowMs) => {
      const live = (hits.get(key) ?? []).filter(
        (t) => nowMs - t < opts.windowMs,
      );
      if (live.length >= opts.max) {
        hits.set(key, live);
        return false;
      }
      live.push(nowMs);
      hits.set(key, live);
      if (hits.size > SWEEP_THRESHOLD) {
        sweep(nowMs);
      }
      return true;
    },
  };
};
