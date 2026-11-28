// Renders public/icons/icon.svg to the PNG sizes the manifest and Apple devices need.
// Usage: npm run icons   (needs Playwright's Chromium: npx playwright install chromium)
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../public/icons/', import.meta.url));
const svg = await readFile(dir + 'icon.svg', 'utf8');
const sizes = [
  ['icon-192.png', 192, true],
  ['icon-512.png', 512, true],
  ['apple-touch-icon.png', 180, false], // iOS rounds the corners itself, so fill the square
];
// Use the full Chromium build if the headless shell for this Playwright version isn't downloaded.
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined }).catch(() => chromium.launch({ channel: 'chrome' }));
const page = await browser.newPage();
for (const [name, size, rounded] of sizes) {
  const body = rounded ? svg : svg.replace('rx="112"', 'rx="0"');
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${body.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: dir + name, omitBackground: true });
  console.log('wrote', name);
}
await browser.close();
