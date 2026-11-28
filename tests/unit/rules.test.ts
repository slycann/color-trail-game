import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { applyPickup, currentSpeed, multiplier, newRun, passColorPad, resolveRow, speedForRows, takePickupRow, tickRun } from '../../src/game/rules';

describe('rules', () => {
  it('matching scores points and builds the combo multiplier', () => {
    const s = newRun(0);
    for (let i = 0; i < 9; i++) expect(resolveRow(s, 0).result).toBe('match');
    expect(s.score).toBe(90);
    expect(resolveRow(s, 0).points).toBe(20); // 10th in a row → x2
    expect(multiplier(24)).toBe(2);
    expect(multiplier(25)).toBe(3);
    expect(multiplier(50)).toBe(4);
    expect(s.bestCombo).toBe(10);
  });

  it('a miss costs a life and resets the combo; three misses end the run', () => {
    const s = newRun(0);
    resolveRow(s, 0);
    expect(resolveRow(s, 1).result).toBe('miss');
    expect(s.lives).toBe(CONFIG.lives - 1);
    expect(s.combo).toBe(0);
    resolveRow(s, 2);
    expect(s.over).toBe(false);
    resolveRow(s, 1);
    expect(s.lives).toBe(0);
    expect(s.over).toBe(true);
  });

  it('a shield absorbs exactly one miss and keeps the combo', () => {
    const s = newRun(0);
    resolveRow(s, 0);
    applyPickup(s, 'shield');
    expect(resolveRow(s, 1).result).toBe('shielded');
    expect(s.lives).toBe(CONFIG.lives);
    expect(s.combo).toBe(1);
    expect(resolveRow(s, 1).result).toBe('miss');
    expect(s.lives).toBe(CONFIG.lives - 1);
  });

  it('rainbow makes any ball count for a set number of rows', () => {
    const s = newRun(0);
    applyPickup(s, 'rainbow');
    for (let i = 0; i < CONFIG.rainbowRows; i++) expect(resolveRow(s, 2).result).toBe('rainbow');
    expect(resolveRow(s, 2).result).toBe('miss');
  });

  it('taking a power-up instead of a ball is safe: keeps lives and combo, scores nothing, counts as a row', () => {
    const s = newRun(0);
    for (let i = 0; i < 12; i++) resolveRow(s, 0);
    const before = { score: s.score, combo: s.combo, lives: s.lives };
    expect(takePickupRow(s, 'shield')).toBe(0);
    expect(s.shield).toBe(true);
    expect(s).toMatchObject(before);
    expect(s.rowsPassed).toBe(13);
    // Taking a fresh Rainbow while one is running restarts it at the full count.
    applyPickup(s, 'rainbow');
    resolveRow(s, 2);
    takePickupRow(s, 'rainbow');
    expect(s.rainbowRows).toBe(CONFIG.rainbowRows);
  });

  it('color pads change the color that counts as a match', () => {
    const s = newRun(0);
    passColorPad(s, 2);
    expect(resolveRow(s, 2).result).toBe('match');
    expect(resolveRow(s, 0).result).toBe('miss');
  });

  it('hearts add a life up to the max, then turn into points', () => {
    const s = newRun(0);
    expect(applyPickup(s, 'heart')).toBe(CONFIG.heartBonusPoints);
    resolveRow(s, 1);
    expect(applyPickup(s, 'heart')).toBe(0);
    expect(s.lives).toBe(CONFIG.maxLives);
  });

  it('speed ramps up smoothly and never passes the cap; slow-mo slows it for a while', () => {
    const start = CONFIG.speed.startMetersPerSec;
    const cap = CONFIG.speed.maxMetersPerSec;
    expect(speedForRows(0)).toBeCloseTo(start);
    let prev = 0;
    for (let r = 0; r < 5000; r += 25) {
      const v = speedForRows(r);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v).toBeLessThanOrEqual(cap);
      prev = v;
    }
    const s = newRun(0);
    applyPickup(s, 'slowmo');
    expect(currentSpeed(s)).toBeCloseTo(start * CONFIG.slowmo.factor);
    tickRun(s, CONFIG.slowmo.seconds + 0.1);
    expect(currentSpeed(s)).toBeCloseTo(start);
  });
});
