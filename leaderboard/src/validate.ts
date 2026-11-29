// Checks for leaderboard entries. Pure functions, shared by the server (the real check)
// and the game (instant feedback while typing initials).

export const BOARD_SIZE = 10;

/** Each difficulty has its own board. */
export type Difficulty = 'easy' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'hard'];

/** Reads a difficulty from a request; anything missing means Easy (older versions of the game only had Easy). */
export function parseDifficulty(raw: unknown): Difficulty | null {
  if (raw === undefined || raw === null || raw === '') return 'easy';
  return raw === 'easy' || raw === 'hard' ? raw : null;
}

/** Three-letter words we don't show on a public board. */
const BLOCKED = new Set([
  'ASS', 'AZZ', 'ANL', 'BJS', 'CNT', 'COC', 'COK', 'CUM', 'DIC', 'DIK', 'DIX', 'FAG', 'FAP', 'FCK', 'FKN', 'FKU', 'FUC',
  'FUK', 'FUQ', 'FUX', 'HOE', 'JIZ', 'KKK', 'KNT', 'KUM', 'KYS', 'NAZ', 'NGR', 'NIG', 'PIS', 'RPE', 'SEX', 'SHT', 'SLT',
  'SUC', 'SUK', 'TIT', 'TWT', 'VAG', 'WHR', 'WOP', 'XXX',
]);

export function normalizeInitials(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

/** Returns an error message, or null if the initials are fine. */
export function checkInitials(raw: unknown): string | null {
  const s = normalizeInitials(raw);
  if (!/^[A-Z]{3}$/.test(s)) return 'Use three letters, A to Z';
  if (BLOCKED.has(s)) return 'Please pick other initials';
  return null;
}

export interface Submission {
  initials: string;
  difficulty: Difficulty;
  score: number;
  rows: number;
  bestCombo: number;
  /** Seconds of actual play (not counting pauses or the countdown). */
  seconds: number;
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/**
 * Checks a score sent by the game. It can't stop a determined cheater (the game runs on their
 * device), but it throws out anything the game couldn't actually produce.
 */
export function checkSubmission(body: unknown): { ok: true; value: Submission } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Bad request' };
  const b = body as Record<string, unknown>;
  const bad = checkInitials(b.initials);
  if (bad) return { ok: false, error: bad };
  const difficulty = parseDifficulty(b.difficulty);
  if (!difficulty) return { ok: false, error: 'Bad difficulty' };
  if (!isInt(b.score, 1, 10_000_000)) return { ok: false, error: 'Bad score' };
  if (!isInt(b.rows, 1, 100_000)) return { ok: false, error: 'Bad rows' };
  if (!isInt(b.bestCombo, 0, b.rows)) return { ok: false, error: 'Bad combo' };
  if (typeof b.seconds !== 'number' || !(b.seconds > 0) || b.seconds > 86_400) return { ok: false, error: 'Bad time' };
  // Most points a row can give: a Jackpot at x4 combo during Turbo is 800, a normal match at most 80.
  // Real runs average well under 100 per row, so this only catches made-up numbers.
  if (b.score > b.rows * 200 + 2000) return { ok: false, error: 'Score not possible' };
  // Top speed with Turbo: under 4 rows a second in Easy, under 5 in Hard.
  if (b.rows > b.seconds * (difficulty === 'hard' ? 5 : 4) + 20) return { ok: false, error: 'Too fast' };
  return { ok: true, value: { initials: normalizeInitials(b.initials), difficulty, score: b.score, rows: b.rows, bestCombo: b.bestCombo, seconds: b.seconds } };
}
