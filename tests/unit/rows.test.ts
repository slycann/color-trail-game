import { describe, expect, it } from 'vitest';
import { CONFIG, POWER_KINDS } from '../../src/config';
import { NO_BALL, RowPlanner, colorCountForRow, levelForRow } from '../../src/game/rows';

const ROWS = 600;

function plan(seed: number, startColor = 0) {
  const p = new RowPlanner(seed, startColor);
  return Array.from({ length: ROWS }, () => p.next());
}

describe('RowPlanner', () => {
  it('every row has exactly one ball of the color the player has there', () => {
    for (let seed = 1; seed <= 60; seed++) {
      let color = seed % 3;
      for (const row of plan(seed, color)) {
        if (row.colorChange) color = row.colorChange.color;
        expect(row.targetColor).toBe(color);
        expect(row.balls).toHaveLength(CONFIG.lanes);
        expect(row.balls.filter((c) => c === color)).toHaveLength(1);
        expect(row.balls[row.matchLane]).toBe(color);
      }
    }
  });

  it('the color only changes at a color pad, after exactly `everyRows` balls, with an empty stretch around the pad', () => {
    const every = CONFIG.colorChange.everyRows;
    for (let seed = 1; seed <= 20; seed++) {
      let prevColor = 0;
      let sinceChange = 0;
      for (const row of plan(seed)) {
        if (row.colorChange) {
          expect(sinceChange).toBe(every);
          expect(row.colorChange.color).not.toBe(prevColor);
          expect(row.slotsBefore).toBe(CONFIG.colorChange.gapSlots);
          expect(row.pickup).toBeUndefined();
          sinceChange = 0;
        } else {
          expect(row.targetColor).toBe(prevColor);
          expect(row.slotsBefore).toBe(1);
        }
        prevColor = row.targetColor;
        sinceChange++;
      }
    }
  });

  it('ball and pad colors stay within the colors unlocked for that row', () => {
    for (const row of plan(7)) {
      expect(row.colorCount).toBe(colorCountForRow(row.index));
      for (const c of row.balls) if (c !== NO_BALL) expect(c).toBeLessThan(row.colorCount);
      if (row.colorChange) expect(row.colorChange.color).toBeLessThan(row.colorCount);
    }
  });

  it('first rows never ask for a two-lane jump and have no power-ups', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rows = plan(seed).slice(0, CONFIG.easyRows);
      for (let i = 1; i < rows.length; i++) expect(Math.abs(rows[i].matchLane - rows[i - 1].matchLane)).toBeLessThan(2);
      for (const r of rows) expect(r.pickup).toBeUndefined();
    }
  });

  it('power-ups sit in a row in place of a wrong-color ball, never two rows in a row', () => {
    let count = 0;
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      const rows = plan(seed);
      rows.forEach((r, i) => {
        if (!r.pickup) {
          expect(r.balls).not.toContain(NO_BALL);
          return;
        }
        count++;
        kinds.add(r.pickup.kind);
        expect(r.pickup.lane).not.toBe(r.matchLane);
        expect(r.balls[r.pickup.lane]).toBe(NO_BALL);
        expect(r.balls.filter((c) => c === NO_BALL)).toHaveLength(1);
        expect(rows[i - 1]?.pickup).toBeUndefined();
      });
    }
    expect(count).toBeGreaterThan(700); // about 1 row in 7 across 6,000 rows
    expect([...kinds].sort()).toEqual([...POWER_KINDS].sort());
  });

  it('after a Jackpot there is exactly one ball of the Jackpot color too, within reach, and never a color pad', () => {
    let jackpots = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const rows = plan(seed);
      rows.forEach((r, i) => {
        const prev = rows[i - 1];
        if (prev?.pickup?.kind === 'jackpot') {
          jackpots++;
          const jc = prev.pickup.color!;
          expect(jc).not.toBe(prev.targetColor);
          expect(r.colorChange).toBeUndefined();
          expect(r.pickup).toBeUndefined();
          expect(r.jackpot).toEqual({ color: jc, lane: r.balls.indexOf(jc) });
          expect(r.balls.filter((c) => c === jc)).toHaveLength(1);
          expect(r.balls.filter((c) => c === r.targetColor)).toHaveLength(1);
          expect(Math.abs(r.jackpot!.lane - prev.pickup.lane)).toBeLessThanOrEqual(1);
        } else {
          expect(r.jackpot).toBeUndefined();
        }
      });
    }
    expect(jackpots).toBeGreaterThan(100);
  });

  it('is repeatable for the same seed', () => {
    expect(plan(42)).toEqual(plan(42));
  });

  it('levels and color unlocks follow the config', () => {
    expect(levelForRow(0)).toBe(1);
    expect(levelForRow(CONFIG.rowsPerLevel)).toBe(2);
    expect(colorCountForRow(0)).toBe(3);
    expect(colorCountForRow(40)).toBe(4);
    expect(colorCountForRow(100)).toBe(5);
  });
});
