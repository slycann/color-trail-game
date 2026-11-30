// Anonymous play stats, sent to the game's server (leaderboard/) for the stats dashboard.
// No names, cookies or IDs: just a note when the game opens, one when a run ends, and JavaScript
// errors. Nothing is sent when the browser asks sites not to track (Global Privacy Control or
// Do Not Track), from automated browsers, or from the dev server unless it points at a local server.

import type { ErrorEvent, RunEvent, SessionEvent, StatEvent } from '../leaderboard/src/events';
import { currentPlatform } from './device';
import { SERVER_URL } from './leaderboard';

const nav = navigator as Navigator & { globalPrivacyControl?: boolean; standalone?: boolean };

const enabled =
  SERVER_URL !== '' &&
  nav.globalPrivacyControl !== true &&
  nav.doNotTrack !== '1' &&
  (import.meta.env.PROD ? !nav.webdriver : !!import.meta.env.VITE_LEADERBOARD_URL);

const platform = currentPlatform();
const MAX_ERRORS = 5;
const sentErrors = new Set<string>();

function send(e: StatEvent, leaving = false): void {
  if (!enabled) return;
  // Plain text, so the browser sends it straight away (no extra preflight request).
  const body = JSON.stringify(e);
  const url = `${SERVER_URL}/events`;
  try {
    if (leaving && nav.sendBeacon?.(url, body)) return;
    void fetch(url, { method: 'POST', body, keepalive: true, credentials: 'omit' }).catch(() => {});
  } catch {
    /* stats are best effort */
  }
}

/** The site that linked here, as a bare domain ('' for none or this site). */
function referrerDomain(): string {
  try {
    if (!document.referrer) return '';
    const host = new URL(document.referrer).hostname;
    return host === location.hostname ? '' : host;
  } catch {
    return '';
  }
}

function hasWebgl(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export const telemetry = {
  device: platform.device,

  /** Once per page load, when the game is ready (or failed to start). */
  session(loadMs: number | null): void {
    const e: SessionEvent = {
      type: 'session',
      ...platform,
      installed: matchMedia('(display-mode: standalone)').matches || nav.standalone === true,
      referrer: referrerDomain(),
      loadMs: loadMs === null ? null : Math.min(120_000, Math.max(0, Math.round(loadMs))),
      webgl: hasWebgl(),
    };
    send(e);
  },

  /** When a run ends. `leaving` uses a beacon so it survives the page closing. */
  run(e: Omit<RunEvent, 'type' | 'device'>, leaving = false): void {
    send({ type: 'run', device: platform.device, ...e }, leaving);
  },

  error(message: string, location = ''): void {
    const key = `${message}|${location}`;
    if (!message || sentErrors.has(key) || sentErrors.size >= MAX_ERRORS) return;
    sentErrors.add(key);
    const e: ErrorEvent = { type: 'error', ...platform, message: message.slice(0, 300), location: location.slice(0, 120) };
    send(e);
  },
};

/** Reports uncaught errors from the game's own code (not browser extensions). */
export function watchErrors(): void {
  const where = (file: string | undefined, line?: number, col?: number) => {
    if (!file) return '';
    try {
      const u = new URL(file, location.href);
      if (u.origin !== location.origin) return null; // someone else's script
      return `${u.pathname.split('/').pop() || u.pathname}:${line ?? 0}:${col ?? 0}`;
    } catch {
      return '';
    }
  };
  window.addEventListener('error', (e) => {
    if (!e.message || e.message === 'Script error.') return;
    const loc = where(e.filename, e.lineno, e.colno);
    if (loc === null) return;
    telemetry.error(e.message, loc);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { message?: string; stack?: string } | string | undefined;
    const message = typeof r === 'string' ? r : r?.message ?? String(r);
    const frame = typeof r === 'object' && r?.stack ? /\/([^/\s)]+:\d+:\d+)/.exec(r.stack)?.[1] ?? '' : '';
    telemetry.error(`Unhandled: ${message}`, frame);
  });
}
