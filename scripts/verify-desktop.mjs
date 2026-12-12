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
    if (msg.type() === 'error' && !/broker\.(hivemq\.com|emqx\.io)/.test(msg.text())) errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return { page, errors };
}

const results = {};

// Desktop start + race gameplay: countdown, sail, steer, brake, boost, mouse look.
{
  const { page, errors } = await makePage({ width: 1600, height: 900 });
  await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 45000 });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: 'screenshots/start-desktop.png' });
  // Minimal home: title, Single Player, Multiplayer, sensitivity only.
  // No level list, no lobby list, no room code on the front.
  const homeUi = await page.evaluate(() => ({
    single: !!document.getElementById('open-single'),
    multi: !!document.getElementById('open-multi'),
    sensitivity: !!document.getElementById('sensitivity-slider'),
    sensitivityValue: document.getElementById('sensitivity-value').textContent,
    levelListVisible: !!document.getElementById('level-list')?.offsetParent,
    onlineVisible: !!document.getElementById('online-list')?.offsetParent,
    codeVisible: !!document.getElementById('mp-code')?.offsetParent,
    progress: document.getElementById('home-progress').textContent,
    unlocked: window.__DUNE_WANDERER__.getUnlockedLevel(),
  }));
  // Multiplayer zone: click in to the deeper lobby screen, then back.
  await page.click('#open-multi');
  await page.waitForTimeout(400);
  const mpUi = await page.evaluate(() => ({
    create: !!document.getElementById('mp-create'),
    join: !!document.getElementById('mp-join'),
    code: !!document.getElementById('mp-code'),
    name: !!document.getElementById('mp-name'),
    online: !!document.getElementById('online-list'),
    levelSelect: document.getElementById('mp-track-select')?.options.length,
    status: document.getElementById('mp-status').textContent,
    zone: window.__DUNE_WANDERER__.getZone(),
  }));
  await page.screenshot({ path: 'screenshots/multiplayer-zone-desktop.png' });
  await page.click('#multi-screen [data-back-home]');
  // Single Player zone: tutorial unlocked, the rest locked on a fresh save.
  await page.click('#open-single');
  await page.waitForTimeout(400);
  const singleUi = await page.evaluate(() => ({
    zone: window.__DUNE_WANDERER__.getZone(),
    cards: document.querySelectorAll('.level-card').length,
    locked: document.querySelectorAll('.level-card.locked').length,
    tutorialText: document.querySelector('[data-level="tutorial-camp-run"]')?.textContent,
  }));
  await page.screenshot({ path: 'screenshots/single-player-levels-desktop.png' });
  // Locked level must not start a race.
  await page.click('[data-level="storm-grand-prix"]', { force: true }); // aria-disabled locked card
  await page.waitForTimeout(300);
  const lockedClick = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    zone: window.__DUNE_WANDERER__.getZone(),
  }));
  await page.click('[data-level="tutorial-camp-run"]');
  await page.waitForFunction(() => window.__DUNE_WANDERER__?.race.phase === 'countdown', null, { timeout: 10000 });
  const countdown = await page.evaluate(() => ({
    phase: window.__DUNE_WANDERER__?.race.phase,
    visible: !document.getElementById('countdown').classList.contains('hidden'),
  }));
  // Headless SwiftShader renders ~1 fps and dt is clamped to 0.05, so a
  // 3.2 s wall-clock countdown would take ~50 s. Fast-forward game time.
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
  await page.waitForFunction(() => window.__DUNE_WANDERER__?.race.phase === 'racing', null, { timeout: 5000 });
  const before = await page.evaluate(() => ({
    mode: window.__DUNE_WANDERER__.state.mode,
    pos: window.__DUNE_WANDERER__?.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__?.player.heading,
    speed: window.__DUNE_WANDERER__?.player.speed,
    lap: window.__DUNE_WANDERER__?.race.lap,
    gate: window.__DUNE_WANDERER__?.race.gateIndex,
  }));
  await page.keyboard.down('KeyW');
  // Hold W and fast-forward game time: the key state is live, simulate()
  // steps the boat without waiting on slow headless frames.
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(3));
  const sailing = await page.evaluate(() => ({
    pos: window.__DUNE_WANDERER__?.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__?.player.heading,
    speed: window.__DUNE_WANDERER__?.player.speed,
  }));
  const headingBeforeSteer = sailing.heading;
  await page.keyboard.down('KeyD');
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(1.5));
  await page.keyboard.up('KeyD');
  const steered = await page.evaluate(() => ({
    pos: window.__DUNE_WANDERER__?.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__?.player.heading,
    speed: window.__DUNE_WANDERER__?.player.speed,
  }));
  await page.screenshot({ path: 'screenshots/gameplay-desktop.png' });
  // Rebuild speed before braking: a hard carve (or a hazard hit) can leave
  // the boat near stopped, and braking from near-zero runs into reverse,
  // which makes an |speed| comparison meaningless. Stage a fast boat.
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(2));
  const speedBeforeBrake = await page.evaluate(() => window.__DUNE_WANDERER__?.player.speed);
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyS');
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(1.5));
  await page.keyboard.up('KeyS');
  const braked = await page.evaluate(() => ({
    pos: window.__DUNE_WANDERER__?.player.pos.toArray(),
    heading: window.__DUNE_WANDERER__?.player.heading,
    speed: window.__DUNE_WANDERER__?.player.speed,
  }));
  // Boost: Shift fires the gust dash.
  await page.keyboard.down('KeyW');
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(2));
  const speedBeforeBoost = await page.evaluate(() => window.__DUNE_WANDERER__?.player.speed);
  await page.keyboard.press('ShiftLeft');
  const boosted = await page.evaluate(() => ({
    dashT: window.__DUNE_WANDERER__?.player.dashT,
    dashCd: window.__DUNE_WANDERER__?.player.dashCd,
    speed: window.__DUNE_WANDERER__?.player.speed,
  }));
  await page.keyboard.up('KeyW');
  // Third-person chase camera: behind the character and sail, sail and
  // head visible, zoomed out. No mouse look: moving the mouse must not
  // turn the view away from the boat heading.
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.5));
  const viewBefore = await page.evaluate(() => window.__DUNE_WANDERER__.getView());
  await page.mouse.move(1200, 200, { steps: 10 });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.2));
  const viewAfter = await page.evaluate(() => window.__DUNE_WANDERER__.getView());
  // Next-gate HUD + standings are live.
  const raceHud = await page.evaluate(() => ({
    lap: document.getElementById('race-lap').textContent,
    time: document.getElementById('race-time').textContent,
    position: document.getElementById('race-position').textContent,
    nextGate: document.getElementById('race-next-gate').textContent,
    gateCount: document.getElementById('race-gate-count').textContent,
    standings: document.getElementById('standings').textContent,
    rivals: window.__DUNE_WANDERER__?.racers.length,
  }));

  const hud = await page.evaluate(() => {
    const ids = ['race-card', 'gate-card', 'compass', 'speed-card', 'minimap', 'toast', 'controls-hint'];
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

  results.desktop = { homeUi, mpUi, singleUi, lockedClick, countdown, before, sailing, steered, speedBeforeBrake, braked, speedBeforeBoost, boosted, viewBefore, viewAfter, raceHud, hud, errors };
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
    const ids = ['race-card', 'gate-card', 'compass', 'speed-card', 'minimap', 'controls-hint'];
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
      speed: window.__DUNE_WANDERER__?.player.speed,
    };
  });
  results.smallDesktop = { hud, errors };
  await page.close();
}

await browser.close();
console.log(JSON.stringify(results, null, 2));

const failures = [];
const d = results.desktop;
if (!d.homeUi.single || !d.homeUi.multi || !d.homeUi.sensitivity) failures.push(`minimal home missing doors/sensitivity: ${JSON.stringify(d.homeUi)}`);
if (d.homeUi.levelListVisible || d.homeUi.onlineVisible || d.homeUi.codeVisible) failures.push(`home is not minimal, lists showing up front: ${JSON.stringify(d.homeUi)}`);
if (d.homeUi.unlocked !== 0) failures.push(`fresh save should start at tutorial: ${JSON.stringify(d.homeUi)}`);
if (!d.mpUi.create || !d.mpUi.join || !d.mpUi.code || !d.mpUi.name || !d.mpUi.online || d.mpUi.levelSelect !== 11 || d.mpUi.zone !== 'multi') failures.push(`multiplayer zone incomplete: ${JSON.stringify(d.mpUi)}`);
if (d.singleUi.zone !== 'single' || d.singleUi.cards !== 11 || d.singleUi.locked !== 10) failures.push(`single player zone wrong: ${JSON.stringify(d.singleUi)}`);
if (d.lockedClick.mode === 'playing') failures.push('locked level started a race');
if (d.countdown.phase !== 'countdown' || !d.countdown.visible) failures.push(`desktop countdown missing: ${JSON.stringify(d.countdown)}`);
if (d.before.mode !== 'playing') failures.push('game did not enter playing mode');
if (!(d.sailing.speed > 5)) failures.push(`W did not build clear sail speed: ${d.sailing.speed}`);
const moved = Math.hypot(d.sailing.pos[0] - d.before.pos[0], d.sailing.pos[2] - d.before.pos[2]);
if (!(moved > 3)) failures.push(`boat did not move enough under W: ${moved}`);
if (!(Math.abs(d.steered.heading - d.sailing.heading) > 0.25)) failures.push('D steering did not change heading enough');
if (!(d.speedBeforeBrake > 6)) failures.push(`brake test staging failed, boat not fast before braking: ${d.speedBeforeBrake}`);
if (!(d.braked.speed < d.speedBeforeBrake * 0.6)) failures.push(`S braking did not slow boat enough: ${d.speedBeforeBrake} -> ${d.braked.speed}`);
if (!(d.boosted.dashT > 0.2 && d.boosted.dashCd > 0)) failures.push(`Shift boost did not fire: ${JSON.stringify(d.boosted)}`);
if (d.viewBefore.mode !== 'third-person' || !d.viewBefore.sailVisible || !d.viewBefore.headVisible) failures.push(`not third person with sail/head visible: ${JSON.stringify(d.viewBefore)}`);
if (!(d.viewBefore.distance > 10 && d.viewBefore.behind > 0.75)) failures.push(`chase camera not behind and zoomed out: ${JSON.stringify(d.viewBefore)}`);
if (Math.abs(d.viewAfter.yaw - d.viewAfter.heading) > 0.6) failures.push(`mouse moved the camera off the boat heading: ${JSON.stringify(d.viewAfter)}`);
if (d.raceHud.rivals !== 4) failures.push(`expected 4 AI rivals, got ${d.raceHud.rivals}`);
if (!d.raceHud.lap.includes('Lap 1') || !/Gate \d+ \/ 4/.test(d.raceHud.gateCount)) failures.push(`race HUD wrong: ${JSON.stringify(d.raceHud)}`);
if (!d.raceHud.standings.includes('You') || !d.raceHud.standings.includes('Amber')) failures.push(`standings missing racers: ${d.raceHud.standings}`);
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
