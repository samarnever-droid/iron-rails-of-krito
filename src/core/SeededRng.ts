/**
 * Deterministic Mulberry32 PRNG for gameplay, VFX, and audio pitch variance.
 * Replaces all Math.random() calls so QA test hooks (`seed(n)`) produce reproducible runs.
 */
export class SeededRng {
  private state: number;
  private initialSeed: number;

  constructor(seed = 1337) {
    this.initialSeed = seed >>> 0;
    this.state = this.initialSeed || 0x9e3779b9;
  }

  setSeed(seed: number): void {
    const normalized = Math.floor(seed) >>> 0;
    this.initialSeed = normalized;
    this.state = normalized || 0x9e3779b9;
  }

  getSeed(): number {
    return this.initialSeed;
  }

  reset(): void {
    this.state = this.initialSeed || 0x9e3779b9;
  }

  /** Returns a float uniformly distributed in [0, 1). */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns a float uniformly distributed in [min, max). */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Returns a signed float uniformly distributed in [-1, 1). */
  signed(): number {
    return this.next() * 2 - 1;
  }

  /** Returns an integer uniformly distributed in [min, max] (inclusive). */
  int(min: number, max: number): number {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (hi <= lo) return lo;
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  /** Returns true with probability p in [0, 1]. */
  chance(p: number): boolean {
    if (p <= 0) return false;
    if (p >= 1) return true;
    return this.next() < p;
  }

  /** Picks a random element from a non-empty readonly array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('SeededRng.pick called with an empty array');
    }
    return items[Math.floor(this.next() * items.length)];
  }

  /** Derives an independent deterministic child stream from a string or numeric salt. */
  fork(salt: string | number): SeededRng {
    let h = (this.initialSeed ^ 0x811c9dc5) >>> 0;
    const str = String(salt);
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return new SeededRng(h || 1);
  }
}

/** Shared root RNG instance resettable via window.__THREE_GAME_TEST_HOOKS__.seed(n). */
export const gameRng = new SeededRng(1337);

const childStreams = new Map<string, SeededRng>();

/** Gets or creates a named sub-stream that resets whenever `reseedAllRng(seed)` is called. */
export function getNamedRng(channel: string): SeededRng {
  let rng = childStreams.get(channel);
  if (!rng) {
    rng = gameRng.fork(channel);
    childStreams.set(channel, rng);
  }
  return rng;
}

/** Reseeds the root RNG and every registered named channel deterministically. */
export function reseedAllRng(seed: number): void {
  gameRng.setSeed(seed);
  for (const [channel, rng] of childStreams.entries()) {
    rng.setSeed(gameRng.fork(channel).getSeed());
  }
}
