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

async function makePage(viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return { page, errors };
}

const results = {};

// Desktop start + gameplay, movement, steering, braking, firing, quest interaction.
{
  const { page, errors } = await makePage({ width: 1600, height: 900 });
  await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: 'screenshots/start-desktop.png' });
  await page.click('#start-button');
  await page.waitForTimeout(500);
  await page.mouse.move(980, 390);
  const before = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    pos: window.__DUNE_WANDERER__.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__.player.heading,
    speed: window.__DUNE_WANDERER__.player.speed,
    stones: window.__DUNE_WANDERER__.player.stones,
    aim: window.__DUNE_WANDERER__.getAim(),
  }));
  await page.keyboard.down('KeyW');
  // Headless SwiftShader can run game time far slower than real time, so wait
  // for the actual sailing condition instead of assuming a fixed timer is enough.
  await page.waitForFunction((start) => { const p = window.__DUNE_WANDERER__.player; return p.speed > 5 && Math.hypot(p.pos.x - start[0], p.pos.z - start[2]) > 3; }, before.pos, { timeout: 45000 });
  const sailing = await page.evaluate(() => ({
    pos: window.__DUNE_WANDERER__.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__.player.heading,
    speed: window.__DUNE_WANDERER__.player.speed,
  }));
  const headingBeforeSteer = sailing.heading;
  await page.keyboard.down('KeyD');
  await page.waitForFunction((h) => Math.abs(window.__DUNE_WANDERER__.player.heading - h) > 0.25, headingBeforeSteer, { timeout: 30000 });
  await page.keyboard.up('KeyD');
  const steered = await page.evaluate(() => ({
    pos: window.__DUNE_WANDERER__.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__.player.heading,
    speed: window.__DUNE_WANDERER__.player.speed,
  }));
  await page.screenshot({ path: 'screenshots/gameplay-desktop.png' });
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyS');
  await page.waitForFunction((speed) => Math.abs(window.__DUNE_WANDERER__.player.speed) < Math.abs(speed) * 0.55, steered.speed, { timeout: 30000 });
  await page.keyboard.up('KeyS');
  const braked = await page.evaluate(() => ({
    pos: window.__DUNE_WANDERER__.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__.player.heading,
    speed: window.__DUNE_WANDERER__.player.speed,
  }));
  await page.mouse.move(1040, 360);
  await page.waitForTimeout(250);
  const aimBeforeFire = await page.evaluate(() => window.__DUNE_WANDERER__.getAim());
  await page.mouse.down({ button: 'left' });
  await page.mouse.up({ button: 'left' });
  await page.waitForTimeout(350);
  const afterFire = await page.evaluate(() => ({
    stones: window.__DUNE_WANDERER__.player.stones,
    aim: window.__DUNE_WANDERER__.getAim(),
    shooting: window.__DUNE_WANDERER__.shooting,
    projectile: window.__DUNE_WANDERER__.projectiles.filter((p) => !p.hostile).at(-1)?.vel.toArray(),
  }));
  await page.mouse.down({ button: 'left' });
  await page.waitForFunction((stones) => window.__DUNE_WANDERER__.player.stones <= stones - 2, afterFire.stones, { timeout: 30000 });
  await page.mouse.up({ button: 'left' });
  const afterHoldFire = await page.evaluate(() => ({ stones: window.__DUNE_WANDERER__.player.stones }));

  // Quest interaction: fetch at Sun Oasis, deliver at camp.
  await page.evaluate(() => {
    const game = window.__DUNE_WANDERER__;
    game.player.pos.set(-49, 3, -18);
    game.player.speed = 0;
    game.player.heading = -Math.PI / 2;
  });
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(350);
  const fetched = await page.evaluate(() => ({
    water: window.__DUNE_WANDERER__.player.water,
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
    water: window.__DUNE_WANDERER__.player.water,
    quest: window.__DUNE_WANDERER__.state.questStage,
    xp: window.__DUNE_WANDERER__.player.xp,
  }));

  await page.keyboard.press('KeyQ');
  await page.waitForTimeout(250);
  const questLog = await page.evaluate(() => ({
    open: window.__DUNE_WANDERER__.state.questLogOpen,
    visible: !document.getElementById('quest-log').classList.contains('hidden'),
    text: document.getElementById('quest-log').textContent,
    stats: window.__DUNE_WANDERER__.getStats(),
  }));
  await page.screenshot({ path: 'screenshots/rpg-quest-log-desktop.png' });
  await page.keyboard.press('KeyQ');
  const hud = await page.evaluate(() => {
    const ids = ['player-card', 'quest-card', 'compass', 'speed-card', 'minimap', 'toast', 'controls-hint'];
    const rects = {};
    for (const id of ids) {
      const el = document.getElementById(id);
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      rects[id] = {
        left: r.left, top: r.top, right: r.right, bottom: r.bottom,
        width: r.width, height: r.height,
        display: style.display, visibility: style.visibility,
      };
    }
    const cx = innerWidth / 2;
    const cy = innerHeight / 2;
    const centerCoveredBy = ids.filter((id) => {
      const r = rects[id];
      return r.display !== 'none' && r.visibility !== 'hidden' && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
    });
    const outside = ids.filter((id) => {
      const r = rects[id];
      return r.display !== 'none' && (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1);
    });
    return { viewport: { width: innerWidth, height: innerHeight }, rects, centerCoveredBy, outside };
  });

  results.desktop = { before, sailing, steered, braked, aimBeforeFire, afterFire, afterHoldFire, fetched, delivered, questLog, hud, errors };
  await page.close();
}

// Smaller desktop window: HUD and start screen should still fit.
{
  const { page, errors } = await makePage({ width: 1024, height: 640 });
  await page.goto(`${baseUrl}?autostart=1`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1600);
  await page.mouse.move(650, 300);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(900);
  await page.keyboard.up('KeyW');
  await page.screenshot({ path: 'screenshots/gameplay-desktop-small.png' });
  const hud = await page.evaluate(() => {
    const ids = ['player-card', 'quest-card', 'compass', 'speed-card', 'minimap', 'controls-hint'];
    const rects = {};
    for (const id of ids) {
      const r = document.getElementById(id).getBoundingClientRect();
      rects[id] = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    }
    const cx = innerWidth / 2;
    const cy = innerHeight / 2;
    return {
      viewport: { width: innerWidth, height: innerHeight },
      rects,
      centerCoveredBy: ids.filter((id) => cx >= rects[id].left && cx <= rects[id].right && cy >= rects[id].top && cy <= rects[id].bottom),
      outside: ids.filter((id) => rects[id].left < -1 || rects[id].top < -1 || rects[id].right > innerWidth + 1 || rects[id].bottom > innerHeight + 1),
      speed: window.__DUNE_WANDERER__.player.speed,
      aim: window.__DUNE_WANDERER__.getAim(),
    };
  });
  results.smallDesktop = { hud, errors };
  await page.close();
}

await browser.close();
console.log(JSON.stringify(results, null, 2));

const failures = [];
const d = results.desktop;
if (d.before.mode !== 'playing') failures.push('game did not enter playing mode');
if (!(d.sailing.speed > 5)) failures.push(`W did not build clear sail speed: ${d.sailing.speed}`);
const moved = Math.hypot(d.sailing.pos[0] - d.before.pos[0], d.sailing.pos[2] - d.before.pos[2]);
if (!(moved > 3)) failures.push(`boat did not move enough under W: ${moved}`);
if (!(Math.abs(d.steered.heading - d.sailing.heading) > 0.25)) failures.push('D steering did not change heading enough');
if (!(Math.abs(d.braked.speed) < Math.abs(d.steered.speed) * 0.55)) failures.push(`S braking did not slow boat enough: ${d.steered.speed} -> ${d.braked.speed}`);
if (d.aimBeforeFire.guideVisible || !d.aimBeforeFire.markerVisible) failures.push('aim curve should be hidden and marker visible');
if (!(d.afterFire.stones === d.before.stones - 1)) failures.push('mouse click did not consume one stone');
if (!(d.afterHoldFire.stones <= d.afterFire.stones - 2)) failures.push('holding mouse did not rapid fire');
if (d.afterFire.shooting.stoneReload !== 0.31 || d.afterFire.shooting.gravity !== 0) failures.push('shooting rate/gravity constants wrong');
if (d.fetched.water !== 100 || d.fetched.quest !== 1) failures.push('fetch water quest step failed');
if (d.delivered.water !== 0 || d.delivered.quest !== 2) failures.push('deliver water quest step failed');
if (!d.questLog.open || !d.questLog.visible || !d.questLog.text.includes('Main quest') || !d.questLog.text.includes('Relics')) failures.push('desktop Q quest log failed');
if (!(d.questLog.stats.sailSpeed >= 24 && d.questLog.stats.weaponDamage >= 30 && d.questLog.stats.waterCapacity >= 100)) failures.push('desktop RPG stats missing');
if (d.hud.centerCoveredBy.length) failures.push(`HUD covers center: ${d.hud.centerCoveredBy.join(', ')}`);
if (d.hud.outside.length) failures.push(`HUD outside viewport: ${d.hud.outside.join(', ')}`);
if (results.smallDesktop.hud.centerCoveredBy.length) failures.push(`small desktop HUD covers center: ${results.smallDesktop.hud.centerCoveredBy.join(', ')}`);
if (results.smallDesktop.hud.outside.length) failures.push(`small desktop HUD outside viewport: ${results.smallDesktop.hud.outside.join(', ')}`);
const allErrors = [...d.errors, ...results.smallDesktop.errors];
if (allErrors.length) failures.push(`browser errors: ${allErrors.join(' | ')}`);
if (failures.length) {
  console.error(`FAILURES:\n- ${failures.join('\n- ')}`);
  process.exitCode = 2;
}
