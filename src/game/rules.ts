// Scoring, lives, combo and power-up timers. Pure logic, no graphics.

import { CONFIG, type ColorId, type PowerKind } from '../config';

export interface RunState {
  score: number;
  combo: number;
  bestCombo: number;
  lives: number;
  rowsPassed: number;
  matches: number;
  misses: number;
  color: ColorId;
  shield: boolean;
  /** Rows left where any ball counts as a match. */
  rainbowRows: number;
  /** Seconds of slow motion left. */
  slowmoTime: number;
  over: boolean;
}

export type RowResult = 'match' | 'rainbow' | 'shielded' | 'miss' | 'pickup';

export function newRun(color: ColorId): RunState {
  return {
    score: 0,
    combo: 0,
    bestCombo: 0,
    lives: CONFIG.lives,
    rowsPassed: 0,
    matches: 0,
    misses: 0,
    color,
    shield: false,
    rainbowRows: 0,
    slowmoTime: 0,
    over: false,
  };
}

export function multiplier(combo: number): number {
  for (const step of CONFIG.comboSteps) if (combo >= step.at) return step.mult;
  return 1;
}

/** Rolling over a ball: updates the run and says what happened. */
export function resolveRow(s: RunState, ballColor: ColorId): { result: RowResult; points: number } {
  s.rowsPassed++;
  const rainbow = s.rainbowRows > 0;
  if (rainbow) s.rainbowRows--;
  if (ballColor === s.color || rainbow) {
    s.combo++;
    s.bestCombo = Math.max(s.bestCombo, s.combo);
    s.matches++;
    const points = CONFIG.pointsPerMatch * multiplier(s.combo);
    s.score += points;
    return { result: ballColor === s.color ? 'match' : 'rainbow', points };
  }
  if (s.shield) {
    s.shield = false;
    return { result: 'shielded', points: 0 };
  }
  s.misses++;
  s.combo = 0;
  s.lives = Math.max(0, s.lives - 1);
  if (s.lives === 0) s.over = true;
  return { result: 'miss', points: 0 };
}

/**
 * Rolling over a power-up instead of a ball: safe (no heart lost, combo kept) but no points for
 * that row. Returns bonus points (a heart with full lives turns into points).
 */
export function takePickupRow(s: RunState, kind: PowerKind): number {
  s.rowsPassed++;
  if (s.rainbowRows > 0) s.rainbowRows--;
  return applyPickup(s, kind);
}

export function passColorPad(s: RunState, color: ColorId): void {
  s.color = color;
}

/** Applies a power-up. Returns bonus points (a heart with full lives turns into points). */
export function applyPickup(s: RunState, kind: PowerKind): number {
  switch (kind) {
    case 'rainbow':
      s.rainbowRows = CONFIG.rainbowRows;
      return 0;
    case 'shield':
      s.shield = true;
      return 0;
    case 'slowmo':
      s.slowmoTime = CONFIG.slowmo.seconds;
      return 0;
    case 'heart':
      if (s.lives < CONFIG.maxLives) {
        s.lives++;
        return 0;
      }
      s.score += CONFIG.heartBonusPoints;
      return CONFIG.heartBonusPoints;
  }
}

export function tickRun(s: RunState, dt: number): void {
  if (s.slowmoTime > 0) s.slowmoTime = Math.max(0, s.slowmoTime - dt);
}

/** Target speed in meters per second after `rowsPassed` rows (before slow motion). */
export function speedForRows(rowsPassed: number): number {
  const { startMetersPerSec: start, maxMetersPerSec: max, rampRows } = CONFIG.speed;
  return start + (max - start) * (1 - Math.exp(-rowsPassed / rampRows));
}

export function currentSpeed(s: RunState): number {
  return speedForRows(s.rowsPassed) * (s.slowmoTime > 0 ? CONFIG.slowmo.factor : 1);
}

export function levelOf(s: RunState): number {
  return Math.floor(s.rowsPassed / CONFIG.rowsPerLevel) + 1;
}
