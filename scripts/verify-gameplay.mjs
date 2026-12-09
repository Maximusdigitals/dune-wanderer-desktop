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

const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
await page.goto(`${baseUrl}?autostart=1`, { waitUntil: 'networkidle', timeout: 45000 });
await page.waitForTimeout(1600);

const results = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const out = {};
  g.player.xpNext = 999999; // keep level-up modal from pausing deterministic checks
  const setPlayer = (x, z, heading = Math.PI, speed = 0) => {
    g.player.pos.set(x, 8, z);
    g.player.heading = heading;
    g.player.speed = speed;
    g.player.hp = g.player.maxHp;
  };

  out.worldRadius = g.worldRadius;
  setPlayer(150, 0, Math.PI / 2, 12);
  g.simulate(1);
  out.beyondOldRadius = Math.hypot(g.player.pos.x, g.player.pos.z);
  setPlayer(204, 0, Math.PI / 2, 24);
  g.simulate(1);
  out.boundaryRadius = Math.hypot(g.player.pos.x, g.player.pos.z);

  const maw = g.burrowers[0];
  setPlayer(maw.home.x + 70, maw.home.z + 70);
  g.simulate(0.5);
  out.mawFarState = maw.state;
  setPlayer(maw.home.x + 11, maw.home.z);
  g.simulate(1);
  out.mawCloseState = maw.state;
  setPlayer(maw.home.x + 85, maw.home.z + 85);
  g.simulate(14);
  out.mawAfterEscape = { state: maw.state, homeDist: Math.hypot(maw.pos.x - maw.home.x, maw.pos.z - maw.home.z) };

  out.cacti = g.cactusSummary();
  const shooter = g.cacti.find((c) => c.shooter);
  out.shooterFound = !!shooter;
  if (shooter) {
    g.projectiles.length = 0;
    shooter.cooldown = 0;
    setPlayer(shooter.x + 34, shooter.z);
    g.simulate(0.5);
    out.cactusOutOfRangeProjectiles = g.projectiles.filter((p) => p.hostile).length;
    shooter.cooldown = 0;
    setPlayer(shooter.x + 14, shooter.z);
    g.simulate(0.2);
    out.cactusCooldownAfterShot = shooter.cooldown;
  }

  const shard = g.miniMissions.shards.markers[0];
  setPlayer(shard.x, shard.z);
  g.simulate(0.2);
  out.shardsFound = g.miniMissions.shards.found;

  const ring = g.miniMissions.windRings.markers[0];
  setPlayer(ring.x, ring.z, Math.PI, 12);
  g.simulate(0.2);
  out.ringsFound = g.miniMissions.windRings.found;

  const cave = g.caves[0];
  setPlayer(cave.x + 6, cave.z + 6);
  g.interact();
  out.cave = { visited: cave.visited, rewarded: cave.rewarded, missionComplete: g.miniMissions.caveRelic.complete };

  setPlayer(g.places.traveler.x + 4, g.places.traveler.z);
  g.interact();
  out.travelerComplete = g.miniMissions.traveler.complete;

  const buzzard = g.buzzards[0];
  setPlayer(buzzard.home.x + 90, buzzard.home.z + 90);
  g.simulate(0.5);
  out.buzzardFarState = buzzard.state;
  setPlayer(buzzard.home.x + 10, buzzard.home.z);
  buzzard.pos.set(buzzard.home.x, buzzard.home.y, buzzard.home.z);
  g.simulate(0.4);
  out.buzzardCloseState = buzzard.state;
  setPlayer(buzzard.home.x + 110, buzzard.home.z + 110);
  g.simulate(8);
  out.buzzardAfterEscape = buzzard.state;

  setPlayer(g.places.mirageOasis.x + 5, g.places.mirageOasis.z, Math.PI, 0);
  g.triggerMimic();
  g.simulate(1.4);
  out.mimicChaseState = g.mimic.state;
  setPlayer(g.places.mirageOasis.x - 105, g.places.mirageOasis.z - 80);
  g.simulate(14);
  out.mimicAfterEscape = { state: g.mimic.state, homeDist: Math.hypot(g.mimic.pos.x - g.mimic.home.x, g.mimic.pos.z - g.mimic.home.z), quest: g.state.questStage };

  setPlayer(g.places.sunOasis.x + 8, g.places.sunOasis.z, Math.PI, 0);
  g.state.questStage = 0;
  g.interact();
  out.fetch = { water: g.player.water, quest: g.state.questStage };
  return out;
});

// Cactus spike is delayed for readability; stage in range and wait for the real timeout.
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const shooter = g.cacti.find((c) => c.shooter);
  g.projectiles.length = 0;
  shooter.cooldown = 0;
  g.player.pos.set(shooter.x + 14, 8, shooter.z);
  g.player.speed = 0;
  g.simulate(0.2);
});
await page.waitForTimeout(700);
results.cactusInRangeProjectiles = await page.evaluate(() => window.__DUNE_WANDERER__.projectiles.filter((p) => p.hostile).length);

// Expanded-world landmark screenshot.
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const p = g.places.emberOutpost;
  g.player.pos.set(p.x - 26, 10, p.z + 26);
  g.player.heading = Math.atan2(p.x - g.player.pos.x, p.z - g.player.pos.z);
  g.player.speed = 0;
  g.simulate(0.5);
  document.getElementById('location-label').textContent = 'Ember Outpost';
  document.getElementById('location-label').classList.add('show');
  document.getElementById('toast').classList.add('hidden');
  document.getElementById('mimic-card').classList.add('hidden');
});
await page.waitForTimeout(600);
await page.screenshot({ path: 'screenshots/expanded-world-desktop.png' });
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const cave = g.caves[2];
  g.player.pos.set(cave.x + 20, 9, cave.z + 20);
  g.player.heading = Math.atan2(cave.x - g.player.pos.x, cave.z - g.player.pos.z);
  g.player.speed = 0;
  g.simulate(0.5);
  document.getElementById('toast').classList.add('hidden');
  document.getElementById('mimic-card').classList.add('hidden');
});
await page.waitForTimeout(600);
await page.screenshot({ path: 'screenshots/sand-cave-desktop.png' });

results.errors = errors;
await browser.close();
console.log(JSON.stringify(results, null, 2));

const failures = [];
if (results.worldRadius < 190) failures.push(`world radius too small: ${results.worldRadius}`);
if (!(results.beyondOldRadius > 112)) failures.push('could not travel beyond old radius 112');
if (!(results.boundaryRadius <= results.worldRadius + 0.5)) failures.push('expanded boundary did not hold');
if (results.mawFarState !== 'dormant') failures.push(`sand maw aggroed from far: ${results.mawFarState}`);
if (!['emerging', 'chase', 'leap'].includes(results.mawCloseState)) failures.push(`sand maw did not aggro close: ${results.mawCloseState}`);
if (results.mawAfterEscape.state !== 'dormant' || results.mawAfterEscape.homeDist > 3) failures.push(`sand maw did not return home/dormant: ${JSON.stringify(results.mawAfterEscape)}`);
const ratio = results.cacti.shooters / results.cacti.total;
if (!(ratio > 0.12 && ratio < 0.45)) failures.push(`cactus shooter ratio not a hidden minority: ${ratio}`);
if (results.cactusOutOfRangeProjectiles !== 0) failures.push('cactus shot out of range');
if (!(results.cactusCooldownAfterShot > 2)) failures.push('cactus in range did not enter cooldown');
if (!(results.cactusInRangeProjectiles > 0)) failures.push('cactus in range did not fire spike');
if (results.shardsFound < 1) failures.push('sun shard mini mission did not collect');
if (results.ringsFound < 1) failures.push('wind ring mini mission did not collect');
if (!results.cave.visited || !results.cave.rewarded || !results.cave.missionComplete) failures.push('cave relic mini mission failed');
if (!results.travelerComplete) failures.push('traveler mini mission failed');
if (results.buzzardFarState !== 'roost') failures.push(`buzzard aggroed from far: ${results.buzzardFarState}`);
if (!['circle', 'dive', 'climb'].includes(results.buzzardCloseState)) failures.push(`buzzard did not aggro close: ${results.buzzardCloseState}`);
if (!['return', 'roost'].includes(results.buzzardAfterEscape)) failures.push(`buzzard did not deaggro/return: ${results.buzzardAfterEscape}`);
if (results.mimicChaseState !== 'chase') failures.push(`mimic did not chase: ${results.mimicChaseState}`);
if (!['return', 'calm'].includes(results.mimicAfterEscape.state)) failures.push(`mimic did not leash/return: ${JSON.stringify(results.mimicAfterEscape)}`);
if (results.fetch.water !== 100 || results.fetch.quest !== 1) failures.push('water fetch failed');
if (errors.length) failures.push(`browser errors: ${errors.join(' | ')}`);
if (failures.length) {
  console.error(`FAILURES:\n- ${failures.join('\n- ')}`);
  process.exitCode = 2;
}
