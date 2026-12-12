import { chromium } from 'playwright-core';
import fs from 'node:fs';

const baseUrl = process.argv[2] || 'http://127.0.0.1:4173/';
const candidates = [
  process.env.CHROMIUM_PATH,
  `${process.env.HOME}/.cache/ms-playwright/chromium-1187/chrome-linux/chrome`,
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`,
].filter(Boolean);
const executablePath = candidates.find((candidate) => fs.existsSync(candidate));
if (!executablePath) throw new Error('No Chromium executable found. Set CHROMIUM_PATH.');

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'],
});

const results = [];
for (const viewport of [
  { width: 1366, height: 768 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 },
]) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error' && !/broker\.(hivemq\.com|emqx\.io)/.test(msg.text())) errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(`${baseUrl}?autostart=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1500);
  await page.keyboard.down('KeyW');
  const sample = await page.evaluate(() => new Promise((resolve) => {
    const frames = [];
    let last = performance.now();
    const start = last;
    function tick(now) {
      frames.push(now - last);
      last = now;
      if (now - start < 5000) requestAnimationFrame(tick);
      else {
        frames.shift();
        const sorted = [...frames].sort((a, b) => a - b);
        const avgMs = frames.reduce((sum, value) => sum + value, 0) / frames.length;
        resolve({
          frames: frames.length,
          seconds: (now - start) / 1000,
          fps: 1000 / avgMs,
          avgMs,
          p95Ms: sorted[Math.floor(sorted.length * 0.95)] || avgMs,
          worstMs: sorted.at(-1) || avgMs,
          performance: window.__DUNE_WANDERER__.getPerformance(),
          speed: window.__DUNE_WANDERER__?.player.speed,
        });
      }
    }
    requestAnimationFrame(tick);
  }));
  await page.keyboard.up('KeyW');
  results.push({ viewport, ...sample, errors });
  await page.close();
}

await browser.close();
console.log(JSON.stringify({
  renderer: 'Headless Chromium SwiftShader CPU rendering. This is not a real average laptop GPU FPS result.',
  results,
}, null, 2));

const failures = [];
for (const result of results) {
  if (result.errors.length) failures.push(`${result.viewport.width}x${result.viewport.height} errors: ${result.errors.join('; ')}`);
  if (!(result.performance.pixelRatio <= 1.5)) failures.push(`${result.viewport.width}x${result.viewport.height} pixel ratio too high`);
  if (!(result.performance.drawCalls <= 700)) failures.push(`${result.viewport.width}x${result.viewport.height} draw calls too high: ${result.performance.drawCalls}`);
  if (!(result.performance.triangles <= 320000)) failures.push(`${result.viewport.width}x${result.viewport.height} triangles too high: ${result.performance.triangles}`);
}
if (failures.length) {
  console.error(`PERFORMANCE CHECK FAILED\n${failures.join('\n')}`);
  process.exit(1);
}
