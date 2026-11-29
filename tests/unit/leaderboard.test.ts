import { describe, expect, it } from 'vitest';
import { checkInitials, checkSubmission, parseDifficulty } from '../../leaderboard/src/validate';

const ok = { initials: 'abc', score: 1500, rows: 80, bestCombo: 40, seconds: 70 };

describe('leaderboard checks', () => {
  it('initials are exactly three letters, any case, and not on the blocked list', () => {
    expect(checkInitials('abc')).toBeNull();
    expect(checkInitials(' Zed ')).toBeNull();
    expect(checkInitials('AB')).not.toBeNull();
    expect(checkInitials('ABCD')).not.toBeNull();
    expect(checkInitials('A1C')).not.toBeNull();
    expect(checkInitials('ÅBC')).not.toBeNull();
    expect(checkInitials('ass')).toBe('Please pick other initials');
    expect(checkInitials(42)).not.toBeNull();
  });

  it('accepts a real-looking run and cleans up the initials', () => {
    const r = checkSubmission(ok);
    expect(r).toEqual({ ok: true, value: { ...ok, initials: 'ABC', difficulty: 'easy' } });
  });

  it('each difficulty has its own board; a missing one means Easy', () => {
    expect(checkSubmission({ ...ok, difficulty: 'hard' })).toEqual({ ok: true, value: { ...ok, initials: 'ABC', difficulty: 'hard' } });
    expect(checkSubmission({ ...ok, difficulty: 'easy' }).ok).toBe(true);
    expect(checkSubmission({ ...ok, difficulty: 'insane' }).ok).toBe(false);
    expect(parseDifficulty(undefined)).toBe('easy');
    expect(parseDifficulty(null)).toBe('easy');
    expect(parseDifficulty('hard')).toBe('hard');
    expect(parseDifficulty('HARD')).toBeNull();
  });

  it('Hard mode allows a faster pace than Easy', () => {
    const fast = { ...ok, rows: 300, score: 3000, bestCombo: 100, seconds: 60 }; // 5 rows a second: too fast for Easy, fine for Hard
    expect(checkSubmission(fast).ok).toBe(false);
    expect(checkSubmission({ ...fast, difficulty: 'hard' }).ok).toBe(true);
    expect(checkSubmission({ ...fast, rows: 400, score: 4000, difficulty: 'hard' }).ok).toBe(false);
  });

  it('rejects scores the game could not produce', () => {
    expect(checkSubmission({ ...ok, score: 0 }).ok).toBe(false);
    expect(checkSubmission({ ...ok, score: 12.5 }).ok).toBe(false);
    expect(checkSubmission({ ...ok, score: '1500' }).ok).toBe(false);
    expect(checkSubmission({ ...ok, score: 80 * 200 + 2001 }).ok).toBe(false); // too many points for 80 rows
    expect(checkSubmission({ ...ok, rows: 400, score: 400, seconds: 60 }).ok).toBe(false); // faster than top speed
    expect(checkSubmission({ ...ok, bestCombo: 81 }).ok).toBe(false); // combo longer than the run
    expect(checkSubmission({ ...ok, seconds: 0 }).ok).toBe(false);
    expect(checkSubmission(null).ok).toBe(false);
  });
});
