// Small settings and records kept on this device (localStorage).

import type { Difficulty } from './config';
import type { ControlMode } from './input/types';

const KEY = 'color-trail.v1';

interface SaveData {
  /** Best Easy score (Easy was the only mode before Hard was added). */
  best: number;
  bestRows: number;
  bestHard: number;
  bestRowsHard: number;
  /** Last difficulty played, picked first in the Easy / Hard popup. */
  difficulty: Difficulty;
  mode: ControlMode | null;
  muted: boolean;
  /** Last initials entered for the leaderboard. */
  initials: string;
}

const defaults: SaveData = { best: 0, bestRows: 0, bestHard: 0, bestRowsHard: 0, difficulty: 'easy', mode: null, muted: false, initials: '' };

function load(): SaveData {
  try {
    const data: SaveData = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
    if (data.difficulty !== 'easy' && data.difficulty !== 'hard') data.difficulty = 'easy';
    return data;
  } catch {
    return { ...defaults };
  }
}

export const save: SaveData & { write(): void; bestFor(d: Difficulty): { score: number; rows: number }; setBest(d: Difficulty, score: number, rows: number): void } = {
  ...load(),
  bestFor(d) {
    return d === 'hard' ? { score: this.bestHard, rows: this.bestRowsHard } : { score: this.best, rows: this.bestRows };
  },
  setBest(d, score, rows) {
    if (d === 'hard') {
      this.bestHard = score;
      this.bestRowsHard = rows;
    } else {
      this.best = score;
      this.bestRows = rows;
    }
    this.write();
  },
  write() {
    try {
      const { best, bestRows, bestHard, bestRowsHard, difficulty, mode, muted, initials } = this;
      localStorage.setItem(KEY, JSON.stringify({ best, bestRows, bestHard, bestRowsHard, difficulty, mode, muted, initials }));
    } catch {
      /* private mode etc. */
    }
  },
};
