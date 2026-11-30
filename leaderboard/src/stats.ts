// Anonymous play stats: storing what the game sends (POST /events) and summing it up for the
// password-protected dashboard (GET /stats/data).

import { checkEvent, type StatEvent } from './events';

export interface StatsEnv {
  DB: D1Database;
  /** Password for the dashboard. Set with `npx wrangler secret put STATS_KEY`. */
  STATS_KEY?: string;
}

/** Most rows one visitor can add per table in 10 minutes. */
const LIMITS = { sessions: 30, runs: 60, errors: 10 } as const;

/** Raw stats are kept this long, then deleted by the nightly cleanup. */
export const KEEP_DAYS = 180;

const BOTS = /bot|crawl|spider|slurp|headless|lighthouse|preview/i;

export async function sha256Hex(text: string, bytes = 32): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].slice(0, bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Stores one stats event. Returns an HTTP status (the game ignores the answer).
 * `local` is true for the dev server, which may run headless browsers in tests.
 */
export async function recordEvent(req: Request, env: StatsEnv, local: boolean): Promise<number> {
  const ua = req.headers.get('User-Agent') ?? '';
  if (!local && BOTS.test(ua)) return 204;
  const text = await req.text();
  if (text.length > 4000) return 413;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return 400;
  }
  const check = checkEvent(body);
  if (!check.ok) return 400;
  const e: StatEvent = check.value;

  const day = new Date().toISOString().slice(0, 10);
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
  // Tells players apart within one day only: the day is part of the hash, and nothing else is kept.
  const visitor = await sha256Hex(`color-trail|visitor|${day}|${ip}|${ua}`, 12);
  const country = ((req.cf as { country?: string } | undefined)?.country ?? '').slice(0, 2).toUpperCase();

  const table = e.type === 'session' ? 'sessions' : e.type === 'run' ? 'runs' : 'errors';
  const recent = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE visitor = ? AND created_at > datetime('now', '-10 minutes')`)
    .bind(visitor)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= LIMITS[table]) return 429;

  if (e.type === 'session') {
    await env.DB.prepare(
      'INSERT INTO sessions (day, visitor, country, device, browser, os, installed, referrer, load_ms, webgl) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(day, visitor, country, e.device, e.browser, e.os, e.installed ? 1 : 0, e.referrer, e.loadMs, e.webgl ? 1 : 0)
      .run();
  } else if (e.type === 'run') {
    await env.DB.prepare(
      `INSERT INTO runs (day, visitor, difficulty, controls, device, score, rows_passed, best_combo, seconds, ended, top_speed, fps, pickups, jackpot_hits, jumps, qualified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(day, visitor, e.difficulty, e.controls, e.device, e.score, e.rows, e.bestCombo, e.seconds, e.ended, e.topSpeed, e.fps, JSON.stringify(e.pickups), e.jackpotHits, e.jumps, e.qualified ? 1 : 0)
      .run();
  } else {
    await env.DB.prepare('INSERT INTO errors (day, visitor, message, location, device, browser, os) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(day, visitor, e.message, e.location, e.device, e.browser, e.os)
      .run();
  }
  return 204;
}

/** Deletes stats older than KEEP_DAYS and wrong-password records older than a day. Runs nightly. */
export async function cleanup(env: StatsEnv): Promise<void> {
  const cutoff = `-${KEEP_DAYS} days`;
  await env.DB.batch([
    ...['sessions', 'runs', 'errors'].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE day < date('now', ?)`).bind(cutoff)),
    env.DB.prepare(`DELETE FROM login_fails WHERE created_at < datetime('now', '-1 day')`),
  ]);
}

/** Shortest dashboard password the server accepts. */
export const MIN_KEY_LENGTH = 4;
/** Wrong passwords allowed from one place in an hour, so a short password can't be found by trying them all. */
export const MAX_LOGIN_FAILS = 10;

/** The network an address belongs to: the whole IPv4 address, or the first half (/64) of an IPv6 one. */
export function loginNetwork(ip: string): string {
  if (!ip.includes(':')) return ip;
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1); // IPv4 written as IPv6
  const [head, tail] = ip.toLowerCase().split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

/** Checks the dashboard password. Returns an error message, or null if it's right. */
export async function checkStatsKey(req: Request, env: StatsEnv): Promise<{ status: number; error: string } | null> {
  const want = env.STATS_KEY ?? '';
  if (want.length < MIN_KEY_LENGTH) {
    return { status: 503, error: `The stats password is not set up yet (it needs at least ${MIN_KEY_LENGTH} characters).` };
  }
  const who = await sha256Hex(`color-trail|login|${loginNetwork(req.headers.get('CF-Connecting-IP') ?? 'local')}`, 12);
  const fails = await env.DB.prepare(`SELECT COUNT(*) AS n FROM login_fails WHERE who = ? AND created_at > datetime('now', '-1 hour')`)
    .bind(who)
    .first<{ n: number }>();
  if ((fails?.n ?? 0) >= MAX_LOGIN_FAILS) return { status: 429, error: 'Too many wrong passwords. Wait an hour and try again.' };
  const got = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  // Compare hashes in constant time, so the answer time doesn't hint at the password.
  const [a, b] = await Promise.all([got, want].map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
  const same = (crypto.subtle as SubtleCrypto & { timingSafeEqual(a: ArrayBuffer, b: ArrayBuffer): boolean }).timingSafeEqual(a, b);
  if (same) return null;
  await env.DB.prepare('INSERT INTO login_fails (who) VALUES (?)').bind(who).run();
  return { status: 401, error: 'Wrong password' };
}

// ---------------------------------------------------------------------------------------------
// Dashboard data

export const SCORE_BUCKETS = ['0–99', '100–249', '250–499', '500–999', '1K–2K', '2K–5K', '5K+'];
const SCORE_CASE = `CASE WHEN score < 100 THEN 0 WHEN score < 250 THEN 1 WHEN score < 500 THEN 2 WHEN score < 1000 THEN 3
  WHEN score < 2000 THEN 4 WHEN score < 5000 THEN 5 ELSE 6 END`;
export const LENGTH_BUCKETS = ['Under 30 s', '30–60 s', '1–2 min', '2–5 min', '5–10 min', '10 min+'];
const LENGTH_CASE = `CASE WHEN seconds < 30 THEN 0 WHEN seconds < 60 THEN 1 WHEN seconds < 120 THEN 2 WHEN seconds < 300 THEN 3
  WHEN seconds < 600 THEN 4 ELSE 5 END`;
export const SPEED_BUCKETS = ['Under 15', '15–20', '20–25', '25–30', '30–35', '35+'];
const SPEED_CASE = `CASE WHEN top_speed < 15 THEN 0 WHEN top_speed < 20 THEN 1 WHEN top_speed < 25 THEN 2 WHEN top_speed < 30 THEN 3
  WHEN top_speed < 35 THEN 4 ELSE 5 END`;

type Count = { k: string; n: number };

const counts = (n: number) => new Array<number>(n).fill(0);

export async function statsData(env: StatsEnv, days: number) {
  const today = new Date().toISOString().slice(0, 10);
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const q = (sql: string) => env.DB.prepare(sql).bind(since);
  const byPlayers = (col: string) => q(`SELECT ${col} AS k, COUNT(DISTINCT day || visitor) AS n FROM sessions WHERE day >= ?1 GROUP BY k ORDER BY n DESC LIMIT 20`);
  const byRuns = (col: string) => q(`SELECT ${col} AS k, COUNT(*) AS n FROM runs WHERE day >= ?1 GROUP BY k ORDER BY n DESC`);

  const res = await env.DB.batch([
    /* 0 */ q('SELECT day, COUNT(DISTINCT visitor) AS players, COUNT(*) AS sessions FROM sessions WHERE day >= ?1 GROUP BY day'),
    /* 1 */ q("SELECT day, SUM(difficulty = 'easy') AS easy, SUM(difficulty = 'hard') AS hard FROM runs WHERE day >= ?1 GROUP BY day"),
    /* 2 */ byPlayers('device'),
    /* 3 */ byPlayers('browser'),
    /* 4 */ byPlayers('os'),
    /* 5 */ byPlayers('country'),
    /* 6 */ byPlayers('referrer'),
    /* 7 */ byPlayers('installed'),
    /* 8 */ byRuns('controls'),
    /* 9 */ byRuns('ended'),
    /* 10 */ q(`SELECT difficulty, COUNT(*) AS runs, AVG(score) AS avgScore, MAX(score) AS best, AVG(seconds) AS avgSeconds, AVG(rows_passed) AS avgRows,
               MAX(top_speed) AS topSpeed, SUM(qualified) AS qualified, SUM(jackpot_hits) AS jackpotHits, SUM(jumps) AS jumps
               FROM runs WHERE day >= ?1 GROUP BY difficulty`),
    /* 11 */ q(`SELECT difficulty, ${SCORE_CASE} AS b, COUNT(*) AS n FROM runs WHERE day >= ?1 AND ended = 'over' GROUP BY difficulty, b`),
    /* 12 */ q(`SELECT ${LENGTH_CASE} AS b, COUNT(*) AS n FROM runs WHERE day >= ?1 GROUP BY b`),
    /* 13 */ q(`SELECT ${SPEED_CASE} AS b, COUNT(*) AS n FROM runs WHERE day >= ?1 AND difficulty = 'hard' GROUP BY b`),
    /* 14 */ q('SELECT j.key AS k, SUM(j.value) AS n FROM runs, json_each(runs.pickups) AS j WHERE runs.day >= ?1 GROUP BY j.key ORDER BY n DESC'),
    /* 15 */ q('SELECT device, COUNT(fps) AS runs, AVG(fps) AS avgFps, SUM(fps < 45) AS slow FROM runs WHERE day >= ?1 AND fps IS NOT NULL GROUP BY device'),
    /* 16 */ q('SELECT device, COUNT(*) AS sessions, AVG(load_ms) AS avgLoad, SUM(webgl = 0) AS noWebgl FROM sessions WHERE day >= ?1 GROUP BY device'),
    /* 17 */ q('SELECT difficulty, COUNT(*) AS n FROM scores WHERE created_at >= ?1 GROUP BY difficulty'),
    /* 18 */ q(`SELECT message, location, COUNT(*) AS n, MAX(created_at) AS last, GROUP_CONCAT(DISTINCT browser) AS browsers
               FROM errors WHERE day >= ?1 GROUP BY message, location ORDER BY n DESC LIMIT 25`),
  ]);
  const rows = <T>(i: number) => (res[i].results ?? []) as T[];

  // Every day in the range, oldest first, with zeros where nothing happened.
  const players = new Map(rows<{ day: string; players: number; sessions: number }>(0).map((r) => [r.day, r]));
  const runs = new Map(rows<{ day: string; easy: number; hard: number }>(1).map((r) => [r.day, r]));
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    daily.push({ day, players: players.get(day)?.players ?? 0, sessions: players.get(day)?.sessions ?? 0, easy: runs.get(day)?.easy ?? 0, hard: runs.get(day)?.hard ?? 0 });
  }

  const scores = { easy: counts(SCORE_BUCKETS.length), hard: counts(SCORE_BUCKETS.length) };
  for (const r of rows<{ difficulty: 'easy' | 'hard'; b: number; n: number }>(11)) scores[r.difficulty][r.b] = r.n;
  const lengths = counts(LENGTH_BUCKETS.length);
  for (const r of rows<{ b: number; n: number }>(12)) lengths[r.b] = r.n;
  const speeds = counts(SPEED_BUCKETS.length);
  for (const r of rows<{ b: number; n: number }>(13)) speeds[r.b] = r.n;

  const fps = new Map(rows<{ device: string; runs: number; avgFps: number; slow: number }>(15).map((r) => [r.device, r]));
  const perf = rows<{ device: string; sessions: number; avgLoad: number | null; noWebgl: number }>(16).map((s) => ({
    device: s.device,
    sessions: s.sessions,
    avgLoadMs: s.avgLoad === null ? null : Math.round(s.avgLoad),
    noWebgl: s.noWebgl,
    runs: fps.get(s.device)?.runs ?? 0,
    avgFps: fps.get(s.device) ? Math.round(fps.get(s.device)!.avgFps) : null,
    slowRuns: fps.get(s.device)?.slow ?? 0,
  }));

  return {
    days,
    since,
    today,
    keepDays: KEEP_DAYS,
    daily,
    modes: rows<{ difficulty: string; runs: number; avgScore: number; best: number; avgSeconds: number; avgRows: number; topSpeed: number; qualified: number; jackpotHits: number; jumps: number }>(10),
    saved: rows<{ difficulty: string; n: number }>(17),
    breakdown: {
      device: rows<Count>(2),
      browser: rows<Count>(3),
      os: rows<Count>(4),
      country: rows<Count>(5),
      referrer: rows<Count>(6),
      installed: rows<Count>(7),
      controls: rows<Count>(8),
      ended: rows<Count>(9),
    },
    scores: { buckets: SCORE_BUCKETS, ...scores },
    lengths: { buckets: LENGTH_BUCKETS, counts: lengths },
    speeds: { buckets: SPEED_BUCKETS, counts: speeds },
    pickups: rows<Count>(14),
    perf,
    errors: rows<{ message: string; location: string; n: number; last: string; browsers: string }>(18),
  };
}
