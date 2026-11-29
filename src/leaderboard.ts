// Talks to the global leaderboard server (leaderboard/ in this repo, a Cloudflare Worker).

import { BOARD_SIZE, type Submission } from '../leaderboard/src/validate';

export { BOARD_SIZE, checkInitials } from '../leaderboard/src/validate';

/** The live server. A dev build can point elsewhere with VITE_LEADERBOARD_URL=http://127.0.0.1:8787 */
const LIVE_URL = 'https://color-trail-leaderboard.color-trail-leaderboard.workers.dev';
const BASE: string = (import.meta.env.VITE_LEADERBOARD_URL as string | undefined) ?? LIVE_URL;

export interface Entry {
  id: number;
  initials: string;
  score: number;
  rows: number;
  /** UTC, "YYYY-MM-DD HH:MM:SS". */
  date: string;
}

export interface SubmitResult {
  id: number;
  rank: number;
  top: Entry[];
}

async function call<T>(path: string, init?: RequestInit, ms = 7000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(BASE + path, { ...init, signal: ctl.signal });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(data.error || `Leaderboard error ${res.status}`);
    return data;
  } catch (err) {
    if ((err as Error).name === 'AbortError' || err instanceof TypeError) throw new Error("Couldn't reach the leaderboard. Check your connection and try again.");
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

class Leaderboard {
  /** The latest top scores, or null if they couldn't be loaded. */
  top: Entry[] | null = null;
  private pending: Promise<Entry[] | null> | null = null;
  onChange: (top: Entry[] | null) => void = () => {};

  get enabled(): boolean {
    return BASE !== '';
  }

  refresh(): Promise<Entry[] | null> {
    if (!this.enabled) return Promise.resolve(null);
    this.pending ??= call<{ top: Entry[] }>(`/scores?limit=${BOARD_SIZE}`)
      .then((d) => d.top)
      .catch(() => this.top) // keep the last good list when offline
      .then((top) => {
        this.top = top;
        this.pending = null;
        this.onChange(top);
        return top;
      });
    return this.pending;
  }

  /** True if this score would make the top list (as last loaded). */
  qualifies(score: number): boolean {
    const t = this.top;
    if (!t || score <= 0) return false;
    return t.length < BOARD_SIZE || score > t[t.length - 1].score;
  }

  /** Where this score would land in the last loaded list (1 = top). */
  rankFor(score: number): number {
    return (this.top ?? []).filter((e) => e.score >= score).length + 1;
  }

  async submit(s: Submission): Promise<SubmitResult> {
    const res = await call<SubmitResult>('/scores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
    this.top = res.top;
    this.onChange(res.top);
    return res;
  }
}

export const board = new Leaderboard();
