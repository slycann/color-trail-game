import { describe, expect, it } from 'vitest';
import { CONFIG } from '../../src/config';
import { applyPickup, baseSpeed, currentSpeed, hardBoost, multiplier, newRun, passColorPad, resolveRow, skipRow, speedForRows, takePickupRow, targetColor, tickRun, useJump } from '../../src/game/rules';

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

  it('Jackpot: the shown color counts for the next ball only, worth 10x; then your own color is back', () => {
    const s = newRun(0);
    takePickupRow(s, 'jackpot', 2);
    expect(targetColor(s)).toBe(2);
    expect(resolveRow(s, 2)).toEqual({ result: 'jackpot', points: CONFIG.pointsPerMatch * CONFIG.jackpot.pointsMultiplier });
    expect(targetColor(s)).toBe(0);
    expect(resolveRow(s, 0).result).toBe('match');
    // With a combo going, the 10x multiplies the combo points.
    for (let i = 0; i < 10; i++) resolveRow(s, 0);
    takePickupRow(s, 'jackpot', 1);
    expect(resolveRow(s, 1).points).toBe(CONFIG.pointsPerMatch * 2 * CONFIG.jackpot.pointsMultiplier);
  });

  it('Jackpot: your own color is wrong for that one ball, and a miss costs a heart as usual', () => {
    const s = newRun(0);
    takePickupRow(s, 'jackpot', 2);
    expect(resolveRow(s, 0).result).toBe('miss');
    expect(s.lives).toBe(CONFIG.lives - 1);
    expect(s.jackpotColor).toBeNull();
  });

  it('Jump: gives jumps up to the max; jumping a row is safe, keeps the combo and uses up a waiting Jackpot', () => {
    const s = newRun(0);
    expect(useJump(s)).toBe(false);
    applyPickup(s, 'jump');
    expect(s.jumps).toBe(CONFIG.jump.charges);
    applyPickup(s, 'jump');
    expect(s.jumps).toBe(CONFIG.jump.max);
    for (let i = 0; i < 4; i++) resolveRow(s, 0);
    expect(useJump(s)).toBe(true);
    expect(s.jumps).toBe(CONFIG.jump.max - 1);
    const before = { score: s.score, combo: s.combo, lives: s.lives };
    takePickupRow(s, 'jackpot', 1);
    skipRow(s);
    expect(s).toMatchObject(before);
    expect(s.jackpotColor).toBeNull();
    expect(s.rowsPassed).toBe(6);
  });

  it('Turbo: faster for a few seconds and matches score double', () => {
    const s = newRun(0);
    applyPickup(s, 'turbo');
    expect(currentSpeed(s)).toBeCloseTo(CONFIG.speed.startMetersPerSec * CONFIG.turbo.factor);
    expect(resolveRow(s, 0).points).toBe(CONFIG.pointsPerMatch * CONFIG.turbo.pointsMultiplier);
    tickRun(s, CONFIG.turbo.seconds + 0.1);
    expect(currentSpeed(s)).toBeCloseTo(speedForRows(1));
    expect(resolveRow(s, 0).points).toBe(CONFIG.pointsPerMatch);
  });

  it('Magnet counts down one per row, however the row is passed', () => {
    const s = newRun(0);
    applyPickup(s, 'magnet');
    resolveRow(s, 0);
    resolveRow(s, 1);
    skipRow(s);
    takePickupRow(s, 'shield');
    expect(s.magnetRows).toBe(CONFIG.magnetRows - 4);
  });

  it('Easy mode speed only follows the normal ramp', () => {
    const s = newRun(0);
    for (let i = 0; i < 40; i++) resolveRow(s, 0);
    expect(hardBoost(s)).toBe(0);
    expect(currentSpeed(s)).toBeCloseTo(speedForRows(40));
  });

  it('Hard mode speeds up after every ball you hit', () => {
    const s = newRun(0, 'hard');
    expect(currentSpeed(s)).toBeCloseTo(CONFIG.speed.startMetersPerSec);
    let last = currentSpeed(s);
    for (let i = 1; i <= 10; i++) {
      resolveRow(s, 0);
      expect(currentSpeed(s)).toBeGreaterThan(last);
      last = currentSpeed(s);
    }
    expect(hardBoost(s)).toBeCloseTo(10 * CONFIG.hard.boostPerBall);
    expect(currentSpeed(s)).toBeCloseTo(speedForRows(10) + 10 * CONFIG.hard.boostPerBall);
  });

  it('Hard mode drops back to normal speed on a wrong ball, even a shielded one', () => {
    const s = newRun(0, 'hard');
    for (let i = 0; i < 20; i++) resolveRow(s, 0);
    expect(hardBoost(s)).toBeGreaterThan(0);
    resolveRow(s, 1); // wrong ball
    expect(hardBoost(s)).toBe(0);
    expect(currentSpeed(s)).toBeCloseTo(speedForRows(21));

    for (let i = 0; i < 8; i++) resolveRow(s, 0);
    applyPickup(s, 'shield');
    expect(resolveRow(s, 1).result).toBe('shielded');
    expect(hardBoost(s)).toBe(0);
  });

  it('Hard mode: power-ups and jumps keep the speed but do not add to it', () => {
    const s = newRun(0, 'hard');
    for (let i = 0; i < 6; i++) resolveRow(s, 0);
    const boost = hardBoost(s);
    takePickupRow(s, 'jump');
    skipRow(s);
    expect(hardBoost(s)).toBeCloseTo(boost);
    applyPickup(s, 'rainbow');
    resolveRow(s, 2); // any color counts during Rainbow
    expect(hardBoost(s)).toBeGreaterThan(boost);
  });

  it('Hard mode tops out', () => {
    const s = newRun(0, 'hard');
    for (let i = 0; i < 2000; i++) resolveRow(s, 0);
    expect(hardBoost(s)).toBeLessThanOrEqual(CONFIG.hard.maxBoost);
    expect(baseSpeed(s)).toBeCloseTo(CONFIG.hard.maxMetersPerSec);
    applyPickup(s, 'turbo');
    expect(currentSpeed(s)).toBeCloseTo(CONFIG.hard.maxMetersPerSec * CONFIG.turbo.factor);
  });
});
