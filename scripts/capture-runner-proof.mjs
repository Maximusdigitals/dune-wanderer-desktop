// Proof captures for the linear runner build: tutorial track, lane
// change + jump, enemy defeat, oasis and cave linear levels, finish.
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
    g.player.lane = 0; g.player.lateral = 0;
    g.player.speed = 18;
    g.resetView();
    if (code) eval(code);
    g.simulate(0.7);
  }, [levelId, sDist, extra]);
  await page.waitForTimeout(700);
}

await stage('tutorial-camp-run', 55);
await page.screenshot({ path: 'screenshots/proof-runner-tutorial.png' });

// Lane change + jump mid-air.
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.laneChange(1);
  g.playerJump();
  g.simulate(0.35);
});
await page.waitForTimeout(500);
await page.screenshot({ path: 'screenshots/proof-runner-lane-jump.png' });

// Enemy defeat by boosting through a maw.
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const maw = g.getObstacles().find((o) => o.type === 'maw' && o.active);
  g.player.s = maw.s - 9;
  g.player.lane = maw.lane; g.player.lateral = maw.lateral;
  g.player.speed = 38; g.player.boostMeter = 90; g.player.invulnT = 0; maw.cd = 0;
  g.resetView();
  g.simulate(0.45);
});
await page.waitForTimeout(500);
await page.screenshot({ path: 'screenshots/proof-runner-enemy-defeat.png' });
const defeats = await page.evaluate(() => window.__DUNE_WANDERER__.player.defeats);

await stage('oasis-loop', 120);
await page.screenshot({ path: 'screenshots/proof-runner-oasis.png' });

await stage('cave-mouth-run', 150);
await page.screenshot({ path: 'screenshots/proof-runner-cave.png' });

// Finish screen with rank/grade/score.
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.selectTrack('tutorial-camp-run');
  g.startGame();
  g.simulate(4);
  g.player.shards = 14; g.player.defeats = 2;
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
console.log(JSON.stringify({ defeats, finish }, null, 2));
await browser.close();
