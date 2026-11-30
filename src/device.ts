// Rough device, browser and OS, for the anonymous play stats. Only these coarse labels are sent.

import type { Browser, Device, Os, Platform } from '../leaderboard/src/events';

export interface DeviceHints {
  userAgent: string;
  /** navigator.maxTouchPoints */
  touchPoints: number;
  /** The shorter side of the screen, in CSS pixels. */
  screenMin: number;
}

export function detectPlatform({ userAgent: ua, touchPoints, screenMin }: DeviceHints): Platform {
  // iPads ask for the desktop site, so they look like a Mac with a touch screen.
  const iPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
  let os: Os = 'Other';
  if (iPad) os = 'iPadOS';
  else if (/iPhone|iPod/.test(ua)) os = 'iOS';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Macintosh|Mac OS X/.test(ua)) os = 'macOS';
  else if (/Windows/.test(ua)) os = 'Windows';
  else if (/Linux/.test(ua)) os = 'Linux';

  let browser: Browser = 'Other';
  if (/Edg(e|A|iOS)?\//.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/.test(ua)) browser = 'Samsung';
  else if (/Firefox\/|FxiOS/.test(ua)) browser = 'Firefox';
  else if (/Chrome\/|CriOS/.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua)) browser = 'Safari';

  let device: Device = 'computer';
  if (iPad || (os === 'Android' && !/Mobile/.test(ua))) device = 'tablet';
  else if (os === 'iOS' || os === 'Android' || (touchPoints > 0 && screenMin < 600 && os !== 'Windows' && os !== 'macOS')) device = 'phone';

  return { device, browser, os };
}

export function currentPlatform(): Platform {
  return detectPlatform({
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints || 0,
    screenMin: Math.min(screen.width, screen.height),
  });
}
