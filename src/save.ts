// Small settings and records kept on this device (localStorage).

import type { ControlMode } from './input/types';

const KEY = 'color-trail.v1';

interface SaveData {
  best: number;
  bestRows: number;
  mode: ControlMode | null;
  muted: boolean;
}

const defaults: SaveData = { best: 0, bestRows: 0, mode: null, muted: false };

function load(): SaveData {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...defaults };
  }
}

export const save: SaveData & { write(): void } = {
  ...load(),
  write() {
    try {
      const { best, bestRows, mode, muted } = this;
      localStorage.setItem(KEY, JSON.stringify({ best, bestRows, mode, muted }));
    } catch {
      /* private mode etc. */
    }
  },
};
