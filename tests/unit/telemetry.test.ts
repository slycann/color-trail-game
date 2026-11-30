import { describe, expect, it } from 'vitest';
import { checkEvent, cleanReferrer } from '../../leaderboard/src/events';
import { detectPlatform } from '../../src/device';

const UA = {
  iPhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iPadDesktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  androidPhone: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidTablet: 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  iPhoneFirefox: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
};

describe('device detection', () => {
  it('tells phones, tablets and computers apart', () => {
    expect(detectPlatform({ userAgent: UA.iPhone, touchPoints: 5, screenMin: 390 })).toEqual({ device: 'phone', browser: 'Safari', os: 'iOS' });
    expect(detectPlatform({ userAgent: UA.iPadDesktop, touchPoints: 5, screenMin: 820 })).toEqual({ device: 'tablet', browser: 'Safari', os: 'iPadOS' });
    expect(detectPlatform({ userAgent: UA.iPadDesktop, touchPoints: 0, screenMin: 900 })).toEqual({ device: 'computer', browser: 'Safari', os: 'macOS' });
    expect(detectPlatform({ userAgent: UA.macChrome, touchPoints: 0, screenMin: 900 })).toEqual({ device: 'computer', browser: 'Chrome', os: 'macOS' });
    expect(detectPlatform({ userAgent: UA.winEdge, touchPoints: 10, screenMin: 1080 })).toEqual({ device: 'computer', browser: 'Edge', os: 'Windows' });
    expect(detectPlatform({ userAgent: UA.androidPhone, touchPoints: 5, screenMin: 412 })).toEqual({ device: 'phone', browser: 'Chrome', os: 'Android' });
    expect(detectPlatform({ userAgent: UA.androidTablet, touchPoints: 5, screenMin: 800 })).toEqual({ device: 'tablet', browser: 'Chrome', os: 'Android' });
    expect(detectPlatform({ userAgent: UA.iPhoneFirefox, touchPoints: 5, screenMin: 390 }).browser).toBe('Firefox');
  });
});

const run = {
  type: 'run',
  difficulty: 'hard',
  controls: 'touch',
  device: 'phone',
  score: 640,
  rows: 40,
  bestCombo: 30,
  seconds: 41.27,
  ended: 'over',
  topSpeed: 21.37,
  fps: 58,
  pickups: { jump: 2, magnet: 1 },
  jackpotHits: 0,
  jumps: 1,
  qualified: true,
};

describe('play stats checks', () => {
  it('accepts a run and rounds its numbers', () => {
    const r = checkEvent(run);
    expect(r.ok).toBe(true);
    if (r.ok && r.value.type === 'run') {
      expect(r.value.seconds).toBe(41.3);
      expect(r.value.topSpeed).toBe(21.4);
      expect(r.value.pickups).toEqual({ jump: 2, magnet: 1 });
    }
  });

  it('only keeps known power-ups and plausible numbers', () => {
    const r = checkEvent({ ...run, pickups: { jump: 2, rocket: 9, magnet: -1, shield: 1.5 }, fps: 0 });
    expect(r.ok && r.value.type === 'run' && r.value.pickups).toEqual({ jump: 2 });
    expect(r.ok && r.value.type === 'run' && r.value.fps).toBeNull();
    expect(checkEvent({ ...run, score: -1 }).ok).toBe(false);
    expect(checkEvent({ ...run, controls: 'joystick' }).ok).toBe(false);
    expect(checkEvent({ ...run, ended: 'exploded' }).ok).toBe(false);
    expect(checkEvent({ ...run, difficulty: 'insane' }).ok).toBe(false);
  });

  it('sessions keep only coarse labels and a bare referrer domain', () => {
    const s = { type: 'session', device: 'phone', browser: 'Safari', os: 'iOS', installed: false, webgl: true, loadMs: 1234, referrer: 'WWW.Example.com' };
    const r = checkEvent(s);
    expect(r).toEqual({ ok: true, value: { ...s, referrer: 'example.com' } });
    expect(checkEvent({ ...s, browser: 'Netscape' }).ok).toBe(false);
    expect(checkEvent({ ...s, os: '<script>' }).ok).toBe(false);
    expect(cleanReferrer('https://evil.com/path?x')).toBe('');
    expect(cleanReferrer('a b.com')).toBe('');
    expect(cleanReferrer('localhost')).toBe('');
    expect(cleanReferrer('news.ycombinator.com')).toBe('news.ycombinator.com');
  });

  it('errors are trimmed and need a message', () => {
    const e = { type: 'error', device: 'computer', browser: 'Chrome', os: 'macOS', message: '  boom\n  at x  ', location: 'index.js:1:2' };
    expect(checkEvent(e)).toEqual({ ok: true, value: { ...e, message: 'boom at x' } });
    expect(checkEvent({ ...e, message: '   ' }).ok).toBe(false);
    expect(checkEvent({ ...e, message: 'x'.repeat(1000) }).ok && true).toBe(true);
  });

  it('rejects anything else', () => {
    expect(checkEvent(null).ok).toBe(false);
    expect(checkEvent({ type: 'purchase' }).ok).toBe(false);
  });
});
