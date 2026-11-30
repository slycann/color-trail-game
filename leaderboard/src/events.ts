// Checks for the anonymous play stats the game sends. Pure functions, shared by the server
// (the real check) and the game (so both agree on the allowed values).

export const DEVICES = ['phone', 'tablet', 'computer'] as const;
export const BROWSERS = ['Safari', 'Chrome', 'Firefox', 'Edge', 'Samsung', 'Opera', 'Other'] as const;
export const OSES = ['iOS', 'iPadOS', 'macOS', 'Windows', 'Android', 'ChromeOS', 'Linux', 'Other'] as const;
export const CONTROLS = ['keyboard', 'mouse', 'touch', 'gamepad'] as const;
export const ENDINGS = ['over', 'quit', 'restart', 'left'] as const;
export const POWER_UPS = ['rainbow', 'shield', 'slowmo', 'heart', 'jump', 'jackpot', 'turbo', 'magnet'] as const;

export type Device = (typeof DEVICES)[number];
export type Browser = (typeof BROWSERS)[number];
export type Os = (typeof OSES)[number];
export type Controls = (typeof CONTROLS)[number];
export type Ending = (typeof ENDINGS)[number];
export type PowerUp = (typeof POWER_UPS)[number];

export interface Platform {
  device: Device;
  browser: Browser;
  os: Os;
}

/** Sent once per page load. */
export interface SessionEvent extends Platform {
  type: 'session';
  installed: boolean;
  /** Domain of the site they came from, or '' (typed the address, bookmark, same site). */
  referrer: string;
  loadMs: number | null;
  webgl: boolean;
}

/** Sent when a run ends, however it ends. */
export interface RunEvent {
  type: 'run';
  difficulty: 'easy' | 'hard';
  controls: Controls;
  device: Device;
  score: number;
  rows: number;
  bestCombo: number;
  seconds: number;
  ended: Ending;
  /** Fastest speed reached, m/s. */
  topSpeed: number;
  fps: number | null;
  pickups: Partial<Record<PowerUp, number>>;
  jackpotHits: number;
  jumps: number;
  /** Made that difficulty's top 10. */
  qualified: boolean;
}

export interface ErrorEvent extends Platform {
  type: 'error';
  message: string;
  /** file:line, without the site address. */
  location: string;
}

export type StatEvent = SessionEvent | RunEvent | ErrorEvent;

type Result = { ok: true; value: StatEvent } | { ok: false; error: string };

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);
const int = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const num = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Keeps just a plausible domain name ("www." dropped), or ''. */
export function cleanReferrer(v: unknown): string {
  if (typeof v !== 'string') return '';
  const host = v.trim().toLowerCase().replace(/^www\./, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) && host.length <= 100 ? host : '';
}

function platform(b: Record<string, unknown>): Platform | null {
  if (!oneOf(DEVICES, b.device) || !oneOf(BROWSERS, b.browser) || !oneOf(OSES, b.os)) return null;
  return { device: b.device, browser: b.browser, os: b.os };
}

export function checkEvent(body: unknown): Result {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Bad request' };
  const b = body as Record<string, unknown>;
  switch (b.type) {
    case 'session': {
      const p = platform(b);
      if (!p) return { ok: false, error: 'Bad platform' };
      if (typeof b.installed !== 'boolean' || typeof b.webgl !== 'boolean') return { ok: false, error: 'Bad session' };
      const loadMs = int(b.loadMs, 0, 120_000) ? b.loadMs : null;
      return { ok: true, value: { type: 'session', ...p, installed: b.installed, webgl: b.webgl, referrer: cleanReferrer(b.referrer), loadMs } };
    }
    case 'run': {
      if (b.difficulty !== 'easy' && b.difficulty !== 'hard') return { ok: false, error: 'Bad difficulty' };
      if (!oneOf(CONTROLS, b.controls) || !oneOf(DEVICES, b.device) || !oneOf(ENDINGS, b.ended)) return { ok: false, error: 'Bad run' };
      if (!int(b.score, 0, 10_000_000) || !int(b.rows, 0, 100_000) || !int(b.bestCombo, 0, 100_000) || !num(b.seconds, 0, 86_400)) return { ok: false, error: 'Bad numbers' };
      if (!num(b.topSpeed, 0, 200) || !int(b.jackpotHits, 0, 100_000) || !int(b.jumps, 0, 100_000) || typeof b.qualified !== 'boolean') return { ok: false, error: 'Bad numbers' };
      const fps = int(b.fps, 1, 1000) ? b.fps : null;
      const pickups: Partial<Record<PowerUp, number>> = {};
      if (b.pickups && typeof b.pickups === 'object') {
        for (const [k, v] of Object.entries(b.pickups as Record<string, unknown>)) {
          if (oneOf(POWER_UPS, k) && int(v, 1, 100_000)) pickups[k] = v;
        }
      }
      return {
        ok: true,
        value: {
          type: 'run',
          difficulty: b.difficulty,
          controls: b.controls,
          device: b.device,
          score: b.score,
          rows: b.rows,
          bestCombo: b.bestCombo,
          seconds: Math.round(b.seconds * 10) / 10,
          ended: b.ended,
          topSpeed: Math.round(b.topSpeed * 10) / 10,
          fps,
          pickups,
          jackpotHits: b.jackpotHits,
          jumps: b.jumps,
          qualified: b.qualified,
        },
      };
    }
    case 'error': {
      const p = platform(b);
      const message = clean(b.message, 300);
      if (!p || !message) return { ok: false, error: 'Bad error' };
      return { ok: true, value: { type: 'error', ...p, message, location: clean(b.location, 120) } };
    }
    default:
      return { ok: false, error: 'Unknown event' };
  }
}
