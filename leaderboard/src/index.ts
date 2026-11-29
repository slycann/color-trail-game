// Color Trail's global leaderboard: a tiny Cloudflare Worker in front of a D1 (SQLite) database.
//
//   GET  /scores?difficulty=easy|hard&limit=10   top scores for that board, best first
//   POST /scores   { initials, difficulty, score, rows, bestCombo, seconds } -> { id, rank, top }
//
// A missing difficulty means Easy, so copies of the game from before Hard mode keep working.

import { BOARD_SIZE, checkSubmission, parseDifficulty, type Difficulty } from './validate';

export interface Env {
  DB: D1Database;
  ALLOWED_ORIGIN: string;
}

/** Most entries one sender can post in 10 minutes. */
const RATE_LIMIT = 8;

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.local|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;

interface Row {
  id: number;
  initials: string;
  score: number;
  rows_passed: number;
  created_at: string;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin') ?? '';
    const cors: Record<string, string> = {};
    if (origin === env.ALLOWED_ORIGIN || LOCAL_ORIGIN.test(origin)) {
      cors['Access-Control-Allow-Origin'] = origin;
      cors['Vary'] = 'Origin';
    }
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors } });

    const url = new URL(req.url);
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' },
      });
    }
    if (url.pathname !== '/scores') return json({ error: 'Not found' }, 404);

    try {
      if (req.method === 'GET') {
        const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit')) || BOARD_SIZE));
        const difficulty = parseDifficulty(url.searchParams.get('difficulty'));
        if (!difficulty) return json({ error: 'Bad difficulty' }, 400);
        return json({ top: await top(env, difficulty, limit) });
      }
      if (req.method === 'POST') return json(...(await post(req, env)));
      return json({ error: 'Method not allowed' }, 405);
    } catch (err) {
      console.error(err);
      return json({ error: 'Server error' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

async function top(env: Env, difficulty: Difficulty, limit: number) {
  const { results } = await env.DB.prepare(
    'SELECT id, initials, score, rows_passed, created_at FROM scores WHERE difficulty = ? ORDER BY score DESC, id ASC LIMIT ?',
  )
    .bind(difficulty, limit)
    .all<Row>();
  return results.map((r) => ({ id: r.id, initials: r.initials, score: r.score, rows: r.rows_passed, date: r.created_at }));
}

async function post(req: Request, env: Env): Promise<[unknown, number]> {
  const text = await req.text();
  if (text.length > 1000) return [{ error: 'Too big' }, 413];
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return [{ error: 'Bad request' }, 400];
  }
  const check = checkSubmission(body);
  if (!check.ok) return [{ error: check.error }, 400];
  const s = check.value;

  const sender = await senderId(req);
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM scores WHERE sender = ? AND created_at > datetime('now', '-10 minutes')")
    .bind(sender)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= RATE_LIMIT) return [{ error: 'Too many scores. Try again in a few minutes.' }, 429];

  const res = await env.DB.prepare('INSERT INTO scores (initials, difficulty, score, rows_passed, best_combo, seconds, sender) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(s.initials, s.difficulty, s.score, s.rows, s.bestCombo, s.seconds, sender)
    .run();
  const id = res.meta.last_row_id;
  // Rank on that difficulty's board: everyone with a higher score, plus equal scores posted earlier.
  const ahead = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE difficulty = ? AND (score > ? OR (score = ? AND id < ?))')
    .bind(s.difficulty, s.score, s.score, id)
    .first<{ n: number }>();
  return [{ id, rank: (ahead?.n ?? 0) + 1, top: await top(env, s.difficulty, BOARD_SIZE) }, 201];
}

/** A one-way hash of the sender's IP and today's date: enough to rate-limit, not enough to identify anyone. */
async function senderId(req: Request): Promise<string> {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'local';
  const day = new Date().toISOString().slice(0, 10);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`color-trail|${day}|${ip}`));
  return [...new Uint8Array(bytes)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
