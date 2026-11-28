// Plans the rows of balls, color pads and power-ups, one row at a time.
// Pure logic, no graphics.
//
// Rules:
// - Every row has exactly one ball of the color the player will have when they get there.
// - Some rows have a power-up in place of one of the wrong-color balls, so the player chooses
//   between the right color and the power-up.
// - The player's color only changes at a color pad: a glowing strip across all three lanes,
//   in the middle of an empty stretch of road after every `colorChange.everyRows` rows.
// - A Jackpot power-up switches the player's color for the next row only. The row after a Jackpot
//   has exactly one ball of the Jackpot color as well as exactly one of the player's own color,
//   so there is exactly one right ball whether they took the Jackpot or not.

import { CONFIG, type ColorId, type PowerKind } from '../config';
import { Rng } from './rng';

/** Marks the lane in `balls` where a power-up sits instead of a ball. */
export const NO_BALL = -1;

export interface RowPlan {
  index: number;
  level: number;
  /** Colors in play at this row. Ball colors are always < colorCount. */
  colorCount: number;
  /** Row spacings between the previous row and this one: 1 normally, more when a color pad sits in the gap. */
  slotsBefore: number;
  /** A color pad in the middle of the gap before this row. Rolling over it sets the player's color. */
  colorChange?: { color: ColorId };
  /** A power-up in this row, in place of a wrong-color ball. balls[lane] is NO_BALL. `color` is set for a Jackpot. */
  pickup?: { kind: PowerKind; lane: number; color?: ColorId };
  /** The row right after a Jackpot power-up: the one ball of the Jackpot color. Counts only if the Jackpot was taken. */
  jackpot?: { color: ColorId; lane: number };
  /** The player's color when they reach this row (after any pad before it). */
  targetColor: ColorId;
  /** Ball colors, left to right (NO_BALL where the power-up is). Exactly one equals targetColor. */
  balls: ColorId[];
  /** Index of the matching ball. */
  matchLane: number;
}

export function levelForRow(index: number): number {
  return Math.floor(index / CONFIG.rowsPerLevel) + 1;
}

export function colorCountForRow(index: number): number {
  let count: number = CONFIG.colorsUnlock[0].count;
  for (const step of CONFIG.colorsUnlock) if (index >= step.row) count = step.count;
  return count;
}

export class RowPlanner {
  private rng: Rng;
  private index = 0;
  private color: ColorId;
  private rowsInColor = 0;
  private lastMatchLane = -1;
  private lastHadPickup = false;
  /** Set when this row has a Jackpot power-up: the next row needs a ball of that color. */
  private pendingJackpot: { color: ColorId; pickupLane: number } | null = null;

  constructor(seed: number, startColor: ColorId = 0) {
    this.rng = new Rng(seed);
    this.color = startColor;
  }

  next(): RowPlan {
    const i = this.index++;
    const rng = this.rng;
    const level = levelForRow(i);
    const colorCount = colorCountForRow(i);
    const plan: RowPlan = { index: i, level, colorCount, slotsBefore: 1, targetColor: this.color, balls: [], matchLane: 1 };

    // 1. Color pad: after `everyRows` balls of one color, an empty stretch with a pad in the middle.
    const every = CONFIG.colorChange.everyRows;
    if (every > 0 && this.rowsInColor >= every) {
      this.color = this.otherColor(this.color, colorCount);
      this.rowsInColor = 0;
      plan.colorChange = { color: this.color };
      plan.slotsBefore = CONFIG.colorChange.gapSlots;
      this.lastMatchLane = -1; // the break resets lane position: any lane is fair after it
    }
    this.rowsInColor++;
    plan.targetColor = this.color;

    // 2. Balls: exactly one matches. Avoid too many two-lane jumps in a row.
    let lane = rng.int(0, CONFIG.lanes - 1);
    if (this.lastMatchLane >= 0 && Math.abs(lane - this.lastMatchLane) === 2) {
      const t = Math.min(1, i / (CONFIG.rowsPerLevel * 4));
      const keep = i < CONFIG.easyRows ? 0 : CONFIG.twoLaneJumpChance.start + (CONFIG.twoLaneJumpChance.end - CONFIG.twoLaneJumpChance.start) * t;
      if (!rng.chance(keep)) lane = 1;
    }
    this.lastMatchLane = lane;
    plan.matchLane = lane;
    for (let l = 0; l < CONFIG.lanes; l++) {
      plan.balls.push(l === lane ? this.color : this.otherColor(this.color, colorCount));
    }

    // 3. After a Jackpot: one ball of the Jackpot color, no more than one lane from the power-up,
    //    and the third ball neither color.
    if (this.pendingJackpot) {
      const { color: jc, pickupLane } = this.pendingJackpot;
      this.pendingJackpot = null;
      const jl = rng.pick([0, 1, 2].filter((l) => l !== lane && Math.abs(l - pickupLane) <= 1));
      const third = [0, 1, 2].find((l) => l !== lane && l !== jl)!;
      plan.balls[jl] = jc;
      plan.balls[third] = this.otherColor(this.color, colorCount, jc);
      plan.jackpot = { color: jc, lane: jl };
    }

    // 4. Sometimes a power-up replaces one of the wrong-color balls (not right after a color pad,
    //    and never two rows in a row).
    if (!plan.colorChange && !this.lastHadPickup && i >= CONFIG.pickups.firstRow && rng.chance(CONFIG.pickups.chance)) {
      const others = [0, 1, 2].filter((l) => l !== lane);
      const pickLane = rng.pick(others);
      // A Jackpot needs a normal row after it, so not right before a color pad.
      const nextIsPad = every > 0 && this.rowsInColor >= every;
      const weights = { ...CONFIG.pickups.weights };
      if (nextIsPad) weights.jackpot = 0;
      const kind = rng.weighted(weights);
      plan.pickup = { kind, lane: pickLane };
      if (kind === 'jackpot') {
        const color = this.otherColor(this.color, colorCount);
        plan.pickup.color = color;
        this.pendingJackpot = { color, pickupLane: pickLane };
      }
      plan.balls[pickLane] = NO_BALL;
    }
    this.lastHadPickup = !!plan.pickup;
    return plan;
  }

  /** A random color other than `not` (and other than `alsoNot`, if given). */
  private otherColor(not: ColorId, colorCount: number, alsoNot?: ColorId): ColorId {
    const options: ColorId[] = [];
    for (let c = 0; c < colorCount; c++) if (c !== not && c !== alsoNot) options.push(c);
    return this.rng.pick(options);
  }
}
