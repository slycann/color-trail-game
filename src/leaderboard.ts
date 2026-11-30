// Talks to the global leaderboard server (leaderboard/ in this repo, a Cloudflare Worker).

import type { Difficulty } from './config';
import { BOARD_SIZE, type Submission } from '../leaderboard/src/validate';

export { BOARD_SIZE, checkInitials } from '../leaderboard/src/validate';

/** The live server (leaderboard and play stats). A dev build can point elsewhere with VITE_LEADERBOARD_URL=http://127.0.0.1:8787 */
const LIVE_URL = 'https://color-trail-leaderboard.color-trail-leaderboard.workers.dev';
export const SERVER_URL: string = (import.meta.env.VITE_LEADERBOARD_URL as string | undefined) ?? LIVE_URL;
const BASE = SERVER_URL;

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

/** The top scores for each difficulty (Easy and Hard have separate boards). */
class Leaderboard {
  /** The latest top scores per board, or null if they couldn't be loaded. */
  tops: Record<Difficulty, Entry[] | null> = { easy: null, hard: null };
  private pending: Partial<Record<Difficulty, Promise<Entry[] | null>>> = {};
  onChange: () => void = () => {};

  get enabled(): boolean {
    return BASE !== '';
  }

  top(d: Difficulty): Entry[] | null {
    return this.tops[d];
  }

  refresh(d: Difficulty): Promise<Entry[] | null> {
    if (!this.enabled) return Promise.resolve(null);
    this.pending[d] ??= call<{ top: Entry[] }>(`/scores?difficulty=${d}&limit=${BOARD_SIZE}`)
      .then((r) => r.top)
      .catch(() => this.tops[d]) // keep the last good list when offline
      .then((top) => {
        this.tops[d] = top;
        delete this.pending[d];
        this.onChange();
        return top;
      });
    return this.pending[d];
  }

  refreshAll(): Promise<unknown> {
    return Promise.all([this.refresh('easy'), this.refresh('hard')]);
  }

  /** True if this score would make that board's top list (as last loaded). */
  qualifies(d: Difficulty, score: number): boolean {
    const t = this.tops[d];
    if (!t || score <= 0) return false;
    return t.length < BOARD_SIZE || score > t[t.length - 1].score;
  }

  /** Where this score would land in that board's last loaded list (1 = top). */
  rankFor(d: Difficulty, score: number): number {
    return (this.tops[d] ?? []).filter((e) => e.score >= score).length + 1;
  }

  async submit(s: Submission): Promise<SubmitResult> {
    const res = await call<SubmitResult>('/scores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
    this.tops[s.difficulty] = res.top;
    this.onChange();
    return res;
  }
}

export const board = new Leaderboard();
