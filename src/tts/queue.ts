import { ttsRules } from '../content/tts';

/** At most `burst` messages per member within `windowMs`; returns false (drop it) beyond that. */
export class UserLimiter {
  private readonly recent = new Map<string, number[]>();
  constructor(private readonly burst: number = ttsRules.userBurst, private readonly windowMs: number = ttsRules.userWindowMs) {}

  allow(key: string, now = Date.now()): boolean {
    const times = (this.recent.get(key) ?? []).filter((at) => now - at < this.windowMs);
    if (times.length >= this.burst) {
      this.recent.set(key, times);
      return false;
    }
    times.push(now);
    this.recent.set(key, times);
    // Forget quiet members now and then so the map doesn't grow forever
    if (this.recent.size > 5_000) for (const [k, ts] of this.recent) if (!ts.some((at) => now - at < this.windowMs)) this.recent.delete(k);
    return true;
  }
}

/**
 * A server's waiting clips. Short on purpose: when full the oldest waiting clip goes, and clips that
 * waited too long are dropped when their turn comes, so reading stays close to the chat.
 */
export class ClipQueue<T> {
  private readonly items: { item: T; at: number }[] = [];
  constructor(private readonly max: number = ttsRules.maxQueue, private readonly maxWaitMs: number = ttsRules.maxWaitMs) {}

  /** Adds a clip; returns the one dropped to make room, if any. */
  push(item: T, now = Date.now()): T | null {
    this.items.push({ item, at: now });
    return this.items.length > this.max ? this.items.shift()!.item : null;
  }

  /** The next clip still fresh enough to say; stale ones are passed to `dropped`. */
  next(now = Date.now(), dropped?: (item: T) => void): T | null {
    while (this.items.length) {
      const { item, at } = this.items.shift()!;
      if (now - at <= this.maxWaitMs) return item;
      dropped?.(item);
    }
    return null;
  }

  clear(): T[] {
    return this.items.splice(0).map((i) => i.item);
  }

  get size(): number {
    return this.items.length;
  }
}

/** At most `max` jobs at once; the rest wait their turn. */
export class Limiter {
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  constructor(private readonly max: number) {}

  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.running >= this.max) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.running++;
    try {
      return await job();
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }
}
