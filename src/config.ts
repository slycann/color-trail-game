// Every tunable number in the game lives here, so the feel can be tweaked in one place.

export interface BallColor {
  name: string;
  hex: number;
  css: string;
}

/** Ball colors in unlock order. The first `colorsUnlock[0].count` are in play from the start. */
export const COLORS: readonly BallColor[] = [
  { name: 'Red', hex: 0xff2d55, css: '#ff2d55' },
  { name: 'Blue', hex: 0x2f86ff, css: '#2f86ff' },
  { name: 'Yellow', hex: 0xffd02a, css: '#ffd02a' },
  { name: 'Green', hex: 0x2ee07a, css: '#2ee07a' },
  { name: 'Purple', hex: 0xb455ff, css: '#b455ff' },
];

/** Index into COLORS. */
export type ColorId = number;

export type PowerKind = 'rainbow' | 'shield' | 'slowmo' | 'heart' | 'jump' | 'jackpot' | 'turbo' | 'magnet';

export const POWER_KINDS: readonly PowerKind[] = ['rainbow', 'shield', 'slowmo', 'heart', 'jump', 'jackpot', 'turbo', 'magnet'];

/** Easy is the classic game. Hard speeds up after every ball you hit and drops back to normal speed on a wrong ball. */
export type Difficulty = 'easy' | 'hard';

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'hard'];

export const CONFIG = {
  lanes: 3,
  laneWidth: 2.1, // meters between lane centers
  roadMargin: 0.45, // road beyond the outer lane centers + half a lane
  ballRadius: 0.62,
  playerRadius: 0.72,

  /** Meters between rows of balls. Rows come at this steady spacing; speed decides how often. */
  rowSpacing: 10,
  /** Where row 0 sits, measured from the start of a run. Leaves room for the countdown. */
  firstRowAt: 44,
  /** How far ahead of the player rows are spawned (fog hides the far end). */
  viewAhead: 135,

  /** How fast the ball rolls. Rows are 10 m apart, so 10.4 m/s is about one row per second. */
  speed: {
    startMetersPerSec: 10.4,
    maxMetersPerSec: 28,
    /** Rows it takes to cover ~63% of the way from start to max speed (smooth ease). 136 rows x 10 m = 1360 m. */
    rampRows: 136,
    menuMetersPerSec: 7,
  },

  /**
   * Hard mode: every ball you hit adds speed on top of the normal ramp. A wrong ball (even one a
   * Shield blocks) drops you back to normal speed, the speed Easy would be going at that point.
   */
  hard: {
    boostPerBall: 0.25, // m/s added per ball hit in a row
    maxBoost: 18, // most extra speed, m/s
    maxMetersPerSec: 34, // top speed before Turbo / Slow-mo
    slowDownRate: 4, // how quickly it eases back to normal after a wrong ball (Easy eases at 2.5)
  },

  lives: 3,
  maxLives: 3,
  pointsPerMatch: 10,
  heartBonusPoints: 50, // heart picked up with full lives
  /** Combo thresholds, highest first. */
  comboSteps: [
    { at: 50, mult: 4 },
    { at: 25, mult: 3 },
    { at: 10, mult: 2 },
  ],

  rowsPerLevel: 50,
  /** Number of colors in play from a given row on. */
  colorsUnlock: [
    { row: 0, count: 3 },
    { row: 40, count: 4 },
    { row: 100, count: 5 },
  ],
  /** In the first rows the matching ball is never two lanes away from the last one. */
  easyRows: 4,
  /** When the match is two lanes away from the last row's match, keep it with this chance (else use the middle). */
  twoLaneJumpChance: { start: 0.55, end: 0.25 },

  /**
   * Your color only changes at a color pad. After `everyRows` balls, the road has a short empty
   * stretch (`gapSlots` row spacings long) with a glowing pad across all three lanes in the middle.
   */
  colorChange: { everyRows: 15, gapSlots: 3, previewMeters: 90 },
  /** Power-ups replace a wrong-color ball in about 1 row in 6 or 7 (never in the first rows, never two rows in a row). */
  pickups: {
    firstRow: 5,
    chance: 0.18,
    weights: { rainbow: 3, shield: 3, slowmo: 2, heart: 2, jump: 3, jackpot: 3, turbo: 2, magnet: 2 } as Record<PowerKind, number>,
  },
  rainbowRows: 5,
  slowmo: { factor: 0.6, seconds: 5 },
  /** Jump: hop over the next row (it counts as safe, like a power-up row). */
  jump: {
    charges: 3, // jumps per power-up
    max: 5, // most you can hold
    reach: 12.5, // the next row must be at most this many meters ahead to jump it
    landPast: 2, // land this far past the row
  },
  /** Jackpot: your color switches to the one shown on the power-up for the next ball only. */
  jackpot: { pointsMultiplier: 10 },
  /** Turbo: faster for a few seconds, but matches score more. */
  turbo: { factor: 1.3, seconds: 6, pointsMultiplier: 2 },
  /** Magnet: for this many rows, the ball of your color rolls into your lane. */
  magnetRows: 6,

  track: {
    sampleStep: 0.5, // meters between path samples
    /** Curvature (1/turn radius) at the start of a run and at full difficulty. */
    curvatureStart: 1 / 80,
    curvatureMax: 1 / 36,
    curvatureFullAt: 2600, // meters
    curvatureWavelength: 75,
    /** Rolling hills: steepest grade (0.16 = 16%) and how far apart they are, plus smaller bumps on top. */
    slopeMax: 0.16,
    slopeWavelength: 100,
    bumpMax: 0.05,
    bumpWavelength: 38,
    bankPerCurvature: 10,
    maxBank: 0.24,
    straightStart: 60, // meters of straight road at the very beginning
    textureRepeat: 6, // meters per repeat of the lane-dash texture
  },

  camera: {
    back: 8,
    height: 4.3,
    lookAhead: 16,
    lookHeight: 0.4,
    followLateral: 0.4,
    fovLandscape: 60,
    /** Minimum horizontal field of view, so all 3 lanes fit on a portrait phone. */
    minHorizontalFov: 66,
    maxFov: 96,
  },

  fog: { near: 42, far: 150 },
} as const;

export const ROAD_HALF_WIDTH = CONFIG.laneWidth * 1.5 + CONFIG.roadMargin;

/** Lateral offset of a lane's center from the road's center line. Lane 0 is left. */
export function laneOffset(lane: number): number {
  return (lane - 1) * CONFIG.laneWidth;
}
