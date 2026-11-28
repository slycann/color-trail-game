// Small seeded random number generator (mulberry32), so runs and tests are repeatable.

export class Rng {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0 || 0x9e3779b9;
  }

  /** Float in [0, 1). */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }

  /** Picks a key with probability proportional to its weight. */
  weighted<K extends string>(weights: Record<K, number>): K {
    const keys = Object.keys(weights) as K[];
    let total = 0;
    for (const k of keys) total += weights[k];
    let r = this.next() * total;
    for (const k of keys) {
      r -= weights[k];
      if (r < 0) return k;
    }
    return keys[keys.length - 1];
  }
}

/** Smooth 1D value noise in [-1, 1], generated lazily from a seeded Rng. */
export class Noise1D {
  private values: number[] = [];
  constructor(private rng: Rng) {}

  private lattice(i: number): number {
    while (this.values.length <= i) this.values.push(this.rng.next() * 2 - 1);
    return this.values[i];
  }

  at(x: number): number {
    const xx = Math.max(0, x);
    const i = Math.floor(xx);
    const f = xx - i;
    const t = f * f * (3 - 2 * f);
    const a = this.lattice(i);
    const b = this.lattice(i + 1);
    return a + (b - a) * t;
  }
}
