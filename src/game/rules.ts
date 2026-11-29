// Scoring, lives, combo and power-up timers. Pure logic, no graphics.

import { CONFIG, type ColorId, type Difficulty, type PowerKind } from '../config';

export interface RunState {
  difficulty: Difficulty;
  /** Hard mode: balls hit since the last wrong one. Each adds speed. */
  boostBalls: number;
  score: number;
  combo: number;
  bestCombo: number;
  lives: number;
  rowsPassed: number;
  matches: number;
  misses: number;
  /** Your color (set by color pads). */
  color: ColorId;
  shield: boolean;
  /** Rows left where any ball counts as a match. */
  rainbowRows: number;
  /** Seconds of slow motion left. */
  slowmoTime: number;
  /** Jumps you're holding. */
  jumps: number;
  /** Jackpot: the color that counts for the very next row only (worth 10x), or null. */
  jackpotColor: ColorId | null;
  /** Seconds of turbo left. */
  turboTime: number;
  /** Rows left where the ball of your color rolls into your lane. */
  magnetRows: number;
  over: boolean;
}

export type RowResult = 'match' | 'jackpot' | 'rainbow' | 'shielded' | 'miss';

export function newRun(color: ColorId, difficulty: Difficulty = 'easy'): RunState {
  return {
    difficulty,
    boostBalls: 0,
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
    jumps: 0,
    jackpotColor: null,
    turboTime: 0,
    magnetRows: 0,
    over: false,
  };
}

export function multiplier(combo: number): number {
  for (const step of CONFIG.comboSteps) if (combo >= step.at) return step.mult;
  return 1;
}

/** The color that counts as a match at the next row. */
export function targetColor(s: RunState): ColorId {
  return s.jackpotColor ?? s.color;
}

/** Bookkeeping for every row you pass, however you pass it. Row-based power-ups count down. */
function passRow(s: RunState): void {
  s.rowsPassed++;
  if (s.rainbowRows > 0) s.rainbowRows--;
  if (s.magnetRows > 0) s.magnetRows--;
  s.jackpotColor = null;
}

/** Rolling over a ball: updates the run and says what happened. */
export function resolveRow(s: RunState, ballColor: ColorId): { result: RowResult; points: number } {
  const rainbow = s.rainbowRows > 0;
  const jackpot = s.jackpotColor;
  const target = targetColor(s);
  passRow(s);
  if (ballColor === target || rainbow) {
    s.combo++;
    s.bestCombo = Math.max(s.bestCombo, s.combo);
    s.matches++;
    if (s.difficulty === 'hard') s.boostBalls++;
    const hitJackpot = jackpot !== null && ballColor === jackpot;
    let points = CONFIG.pointsPerMatch * multiplier(s.combo);
    if (hitJackpot) points *= CONFIG.jackpot.pointsMultiplier;
    if (s.turboTime > 0) points *= CONFIG.turbo.pointsMultiplier;
    s.score += points;
    return { result: hitJackpot ? 'jackpot' : ballColor === target ? 'match' : 'rainbow', points };
  }
  // Hard mode: any wrong ball drops you back to normal speed, even one the Shield blocks.
  s.boostBalls = 0;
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
export function takePickupRow(s: RunState, kind: PowerKind, color?: ColorId): number {
  passRow(s);
  return applyPickup(s, kind, color);
}

/** Jumping over a row: safe, keeps the combo, scores nothing. A Jackpot waiting for that row is lost. */
export function skipRow(s: RunState): void {
  passRow(s);
}

/** Spends one jump. Returns false if you have none. */
export function useJump(s: RunState): boolean {
  if (s.jumps <= 0) return false;
  s.jumps--;
  return true;
}

export function passColorPad(s: RunState, color: ColorId): void {
  s.color = color;
}

/**
 * Applies a power-up. `color` is the Jackpot color (Jackpot only).
 * Returns bonus points (a heart with full lives turns into points).
 */
export function applyPickup(s: RunState, kind: PowerKind, color?: ColorId): number {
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
    case 'jump':
      s.jumps = Math.min(CONFIG.jump.max, s.jumps + CONFIG.jump.charges);
      return 0;
    case 'jackpot':
      if (color !== undefined) s.jackpotColor = color;
      return 0;
    case 'turbo':
      s.turboTime = CONFIG.turbo.seconds;
      return 0;
    case 'magnet':
      s.magnetRows = CONFIG.magnetRows;
      return 0;
  }
}

export function tickRun(s: RunState, dt: number): void {
  if (s.slowmoTime > 0) s.slowmoTime = Math.max(0, s.slowmoTime - dt);
  if (s.turboTime > 0) s.turboTime = Math.max(0, s.turboTime - dt);
}

/** Target speed in meters per second after `rowsPassed` rows (before slow motion and turbo). */
export function speedForRows(rowsPassed: number): number {
  const { startMetersPerSec: start, maxMetersPerSec: max, rampRows } = CONFIG.speed;
  return start + (max - start) * (1 - Math.exp(-rowsPassed / rampRows));
}

/** Extra speed Hard mode adds for the balls you've hit in a row (0 in Easy). */
export function hardBoost(s: RunState): number {
  if (s.difficulty !== 'hard') return 0;
  const { boostPerBall, maxBoost, maxMetersPerSec } = CONFIG.hard;
  const base = speedForRows(s.rowsPassed);
  return Math.max(0, Math.min(s.boostBalls * boostPerBall, maxBoost, maxMetersPerSec - base));
}

/** Speed before slow motion and turbo: the normal ramp, plus Hard mode's boost. */
export function baseSpeed(s: RunState): number {
  return speedForRows(s.rowsPassed) + hardBoost(s);
}

export function currentSpeed(s: RunState): number {
  return baseSpeed(s) * (s.slowmoTime > 0 ? CONFIG.slowmo.factor : 1) * (s.turboTime > 0 ? CONFIG.turbo.factor : 1);
}

export function levelOf(s: RunState): number {
  return Math.floor(s.rowsPassed / CONFIG.rowsPerLevel) + 1;
}
