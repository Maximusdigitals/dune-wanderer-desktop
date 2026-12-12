// Proof captures for the longer, cleaner runner: long straight,
// ramp chain into an aerial ring, clean oasis line, cave jump scare,
// finish screen.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const baseUrl = process.argv[2] || 'http://127.0.0.1:4173/';
const candidates = [
  process.env.CHROMIUM_PATH,
  `${process.env.HOME}/.cache/ms-playwright/chromium-1187/chrome-linux/chrome`,
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`,
].filter(Boolean);
const executablePath = candidates.find((c) => fs.existsSync(c));
if (!executablePath) throw new Error('No Chromium executable found. Set CHROMIUM_PATH.');

const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`${baseUrl}?mobileControls=1`, { waitUntil: 'networkidle', timeout: 45000 });
await page.waitForTimeout(1600);

async function stage(levelId, sDist, extra = '') {
  await page.evaluate(([id, s, code]) => {
    const g = window.__DUNE_WANDERER__;
    g.selectTrack(id);
    g.startGame();
    g.simulate(4);
    g.player.s = s;
    g.player.lane = 0; g.player.lateral = 0; g.player.lateralVel = 0;
    g.player.speed = 20;
    g.resetView();
    if (code) eval(code);
    g.simulate(0.7);
  }, [levelId, sDist, extra]);
  await page.waitForTimeout(700);
}

// Long clean straight on the tutorial.
await stage('tutorial-camp-run', 90);
await page.screenshot({ path: 'screenshots/proof-longer-tutorial.png' });

// Ramp chain into an aerial gold ring, mid-flight.
const ringFlight = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.selectTrack('glass-dunes-sprint');
  g.startGame();
  g.simulate(4);
  const ramp = g.getObstacles().find((o) => o.type === 'ramp');
  const ring = g.getObstacles().find((o) => o.type === 'ring' && o.s > ramp.s);
  g.player.s = ramp.s - 6;
  g.player.lane = ramp.lane; g.player.lateral = ramp.lateral; g.player.lateralVel = 0;
  g.player.speed = 24; g.player.boostMeter = 60; g.player.invulnT = 0;
  g.resetView();
  g.simulate(0.85);
  return { rampS: ramp.s, ringS: ring.s, airborne: g.player.airborne, jumpY: g.player.jumpY, rings: g.player.rings };
});
await page.waitForTimeout(500);
await page.screenshot({ path: 'screenshots/proof-ramp-ring.png' });

// Clean racing line on the oasis run.
await stage('oasis-loop', 200);
await page.screenshot({ path: 'screenshots/proof-clean-oasis.png' });

// Jump scare erupting beside the cave track.
const scareShot = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.selectTrack('cave-mouth-run');
  g.startGame();
  g.simulate(4);
  const scare = g.getObstacles().find((o) => o.type === 'scare');
  g.player.s = scare.s - 16;
  g.player.lane = scare.lateral > 0 ? 1 : -1;
  g.player.lateral = g.player.lane * 4.2; g.player.lateralVel = 0;
  g.player.speed = 21;
  g.resetView();
  g.simulate(0.55);
  return { triggered: scare.triggered, headY: scare.headGroup.position.y, lateral: scare.lateral };
});
await page.waitForTimeout(500);
await page.screenshot({ path: 'screenshots/proof-jump-scare.png' });

// Finish screen with rank, grade, shards and rings.
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.selectTrack('tutorial-camp-run');
  g.startGame();
  g.simulate(4);
  g.player.shards = 18; g.player.rings = 3;
  g.player.s = g.getRouteLength() - 16;
  g.player.speed = 24;
  g.simulate(1);
});
await page.waitForTimeout(700);
await page.screenshot({ path: 'screenshots/proof-runner-finish.png' });
const finish = await page.evaluate(() => ({
  title: document.getElementById('finish-title').textContent,
  time: document.getElementById('finish-time').textContent,
  score: document.getElementById('finish-laps').textContent,
}));
console.log(JSON.stringify({ ringFlight, scareShot, finish }, null, 2));
await browser.close();
