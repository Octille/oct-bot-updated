import { ttsRules } from '../content/tts';

/** One message per member per cooldown; returns false (drop it) when they're too fast. */
export class UserLimiter {
  private readonly last = new Map<string, number>();
  constructor(private readonly cooldownMs: number = ttsRules.userCooldownMs) {}

  allow(key: string, now = Date.now()): boolean {
    const prev = this.last.get(key);
    if (prev !== undefined && now - prev < this.cooldownMs) return false;
    this.last.set(key, now);
    // Forget old entries now and then so the map doesn't grow forever
    if (this.last.size > 5_000) for (const [k, at] of this.last) if (now - at >= this.cooldownMs) this.last.delete(k);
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
