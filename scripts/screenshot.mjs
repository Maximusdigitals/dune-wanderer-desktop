import { chromium } from 'playwright-core';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:4173/?autostart=1&screenshot=1';
const out = process.argv[3] || 'screenshots/gameplay.png';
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
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
await page.waitForTimeout(2500);
const before = await page.evaluate(() => ({
  mode: window.__DUNE_WANDERER__?.state.mode,
  pos: window.__DUNE_WANDERER__?.player.pos.toArray(),
  speed: window.__DUNE_WANDERER__?.player.speed,
  quest: window.__DUNE_WANDERER__?.state.questStage,
}));
await page.mouse.move(900, 360);
await page.keyboard.down('KeyW');
await page.waitForTimeout(900);
await page.keyboard.up('KeyW');
await page.keyboard.press('Space');
await page.waitForTimeout(700);
const after = await page.evaluate(() => ({
  mode: window.__DUNE_WANDERER__?.state.mode,
  pos: window.__DUNE_WANDERER__?.player.pos.toArray(),
  speed: window.__DUNE_WANDERER__?.player.speed,
  stones: window.__DUNE_WANDERER__?.player.stones,
  quest: window.__DUNE_WANDERER__?.state.questStage,
}));
await page.screenshot({ path: out, fullPage: false });
await page.evaluate(() => {
  const game = window.__DUNE_WANDERER__;
  game.player.pos.set(-49, 3, -18);
  game.player.speed = 0;
  game.player.heading = -Math.PI / 2;
});
await page.keyboard.press('KeyE');
await page.waitForTimeout(350);
const fetched = await page.evaluate(() => ({
  water: window.__DUNE_WANDERER__?.player.water,
  quest: window.__DUNE_WANDERER__.state.questStage,
}));
await page.evaluate(() => {
  const game = window.__DUNE_WANDERER__;
  game.player.pos.set(0, 4, 64);
  game.player.speed = 0;
});
await page.keyboard.press('KeyE');
await page.waitForTimeout(350);
const delivered = await page.evaluate(() => ({
  water: window.__DUNE_WANDERER__?.player.water,
  quest: window.__DUNE_WANDERER__.state.questStage,
  xp: window.__DUNE_WANDERER__?.player.xp,
}));
const mimic = await page.evaluate(() => {
  const game = window.__DUNE_WANDERER__;
  game.player.pos.set(43, 4, -31);
  game.player.heading = Math.atan2(58 - 43, -42 + 31);
  game.player.speed = 10;
  game.triggerMimic();
  return { state: game.mimic.state, hp: game.mimic.hp, quest: game.state.questStage };
});
await page.waitForTimeout(3400);
await page.mouse.move(800, 360);
await page.keyboard.press('Space');
await page.waitForTimeout(2400);
const mimicAfter = await page.evaluate(() => ({
  state: window.__DUNE_WANDERER__.mimic.state,
  hp: window.__DUNE_WANDERER__.mimic.hp,
  quest: window.__DUNE_WANDERER__.state.questStage,
  playerHp: window.__DUNE_WANDERER__?.player.hp,
}));
await page.screenshot({ path: 'screenshots/mimic.png', fullPage: false });
await browser.close();
console.log(JSON.stringify({ url, out, before, after, fetched, delivered, mimic, mimicAfter, errors }, null, 2));
if (errors.length) process.exitCode = 2;
