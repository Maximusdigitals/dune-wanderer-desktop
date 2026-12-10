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
await page.mouse.move(800, 250);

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

  out.oases = g.oases;
  g.player.water = 0;
  setPlayer(g.places.palmOasis.x + 5, g.places.palmOasis.z, Math.PI, 0);
  g.interact();
  out.palmFetch = { water: g.player.water, mimicState: g.mimic.state };
  setPlayer(g.places.mirageOasis.x + 5, g.places.mirageOasis.z, Math.PI, 0);
  g.interact();
  out.trapClosingState = g.mimic.state;
  g.simulate(1.2);
  out.mimicEruptingState = g.mimic.state;
  g.simulate(1.4);
  out.mimicChaseState = g.mimic.state;
  setPlayer(g.places.mirageOasis.x - 105, g.places.mirageOasis.z - 80);
  g.simulate(14);
  out.mimicAfterEscape = { state: g.mimic.state, homeDist: Math.hypot(g.mimic.pos.x - g.mimic.home.x, g.mimic.pos.z - g.mimic.home.z), quest: g.state.questStage };

  // Retrigger after escape, defeat the worm with a straight shot, then clean water.
  setPlayer(g.places.mirageOasis.x + 5, g.places.mirageOasis.z, Math.PI, 0);
  g.interact();
  g.simulate(2.6);
  out.sandwormRetriggerState = g.mimic.state;
  g.mimic.hp = 20;
  g.player.stones = 20;
  g.player.reload = 0;
  setPlayer(g.places.mirageOasis.x, g.places.mirageOasis.z + 27, Math.PI, 0);
  g.simulate(0.8);
  out.sandwormShotFired = g.fireCatapult(false);
  g.simulate(0.6);
  out.sandwormDefeat = { dead: g.mimic.dead, quest: g.state.questStage };
  g.player.water = 0;
  setPlayer(g.places.mirageOasis.x + 5, g.places.mirageOasis.z, Math.PI, 0);
  g.interact();
  out.fetch = { water: g.player.water, quest: g.state.questStage };

  // Straight fast shooting, one-two rate, finite ammo and stone clump pickup.
  g.projectiles.length = 0;
  g.player.stones = 50;
  g.player.reload = 0;
  setPlayer(0, 45, Math.PI, 0);
  g.simulate(0.5);
  const shotStartStones = g.player.stones;
  let shots = 0;
  let firstVel = null;
  let firstProjectile = null;
  let velYAfter = null;
  for (let i = 0; i < 30; i++) {
    if (g.fireCatapult(false)) {
      shots++;
      const projectile = g.projectiles.filter((p) => !p.hostile).at(-1);
      if (!firstVel && projectile) { firstVel = projectile.vel.toArray(); firstProjectile = projectile; }
    }
    g.simulate(0.05);
    if (i === 0 && firstProjectile) velYAfter = firstProjectile.vel.y;
  }
  out.shooting = { shotsIn2s: shots, stonesUsed: shotStartStones - g.player.stones, firstVel, velYAfter, constants: g.shooting, guideVisible: g.getAim().guideVisible };
  g.player.stones = 0;
  setPlayer(-18, 42, Math.PI, 0);
  g.simulate(0.25);
  out.stonePickup = g.player.stones;

  // RPG layer: stats, quest log, NPC, relics, upgrades, boss reward.
  const statsBeforeUpgrade = g.getStats();
  g.chooseUpgrade('sail');
  g.chooseUpgrade('hull');
  g.chooseUpgrade('catapult');
  setPlayer(g.places.camp.x + 4, g.places.camp.z - 6, Math.PI, 0);
  g.player.water = 0;
  g.player.hp = 40;
  g.interact();
  const questLogOpen = g.toggleQuestLog(true);
  out.rpg = {
    statsBeforeUpgrade,
    stats: g.getStats(),
    questLogOpen,
    questLogText: document.getElementById('quest-log').textContent,
    npcTalks: g.state.npcTalks,
    hpAfterNpc: g.player.hp,
    bossRewardClaimed: g.state.bossRewardClaimed,
    performance: g.getPerformance(),
  };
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
await page.waitForTimeout(450);
results.cactusInRangeProjectiles = await page.evaluate(() => window.__DUNE_WANDERER__.projectiles.filter((p) => p.hostile).length);

await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.player.pos.set(-4, 8, 54);
  g.player.heading = Math.PI + 0.18;
  g.player.speed = 0;
  g.toggleQuestLog(true);
  g.simulate(0.35);
  document.getElementById('toast').classList.add('hidden');
  document.getElementById('mimic-card').classList.add('hidden');
  document.getElementById('location-label').classList.remove('show');
});
await page.waitForTimeout(600);
await page.screenshot({ path: 'screenshots/rpg-relics-desktop.png' });
await page.evaluate(() => window.__DUNE_WANDERER__.toggleQuestLog(false));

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
  document.getElementById('location-label').classList.remove('show');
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
  document.getElementById('location-label').classList.remove('show');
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
if (results.oases.length !== 3 || results.oases.filter((o) => o.trap).length !== 1) failures.push(`oasis trap ratio wrong: ${JSON.stringify(results.oases)}`);
if (results.palmFetch.water !== 100 || results.palmFetch.mimicState !== 'dormant') failures.push('safe Palm Oasis fetch failed or triggered trap');
if (results.trapClosingState !== 'closing') failures.push(`trap oasis did not close: ${results.trapClosingState}`);
if (results.mimicEruptingState !== 'erupting') failures.push(`sandworm did not erupt: ${results.mimicEruptingState}`);
if (results.mimicChaseState !== 'chase') failures.push(`sandworm did not chase: ${results.mimicChaseState}`);
if (!['return', 'calm'].includes(results.mimicAfterEscape.state)) failures.push(`mimic did not leash/return: ${JSON.stringify(results.mimicAfterEscape)}`);
if (results.sandwormRetriggerState !== 'chase') failures.push(`sandworm did not retrigger after escape: ${results.sandwormRetriggerState}`);
if (!results.sandwormShotFired || !results.sandwormDefeat.dead || results.sandwormDefeat.quest !== 4) failures.push(`sandworm defeat path failed: ${JSON.stringify(results.sandwormDefeat)}`);
if (results.fetch.water !== 100 || results.fetch.quest !== 5) failures.push('clean water fetch after sandworm failed');
if (!(results.shooting.shotsIn2s >= 6 && results.shooting.shotsIn2s <= 7)) failures.push(`one-two fire rate wrong: ${results.shooting.shotsIn2s} shots in 2s`);
if (results.shooting.stonesUsed !== results.shooting.shotsIn2s) failures.push('ammo did not decrease per shot');
const shotSpeed = Math.hypot(...results.shooting.firstVel);
if (Math.abs(shotSpeed - 92) > 0.5) failures.push(`straight shot speed wrong: ${shotSpeed}`);
if (Math.abs(results.shooting.velYAfter - results.shooting.firstVel[1]) > 0.001) failures.push('player shot gained gravity drop');
if (results.shooting.guideVisible) failures.push('dotted aim curve still visible');
if (results.stonePickup !== 10) failures.push(`stone clump pickup failed: ${results.stonePickup}`);
if (!results.rpg.questLogOpen || !results.rpg.questLogText.includes('Quest Log') || !results.rpg.questLogText.includes('Wormheart Sigil')) failures.push('RPG quest log/relic display failed');
if (!(results.rpg.stats.sailSpeed > results.rpg.statsBeforeUpgrade.sailSpeed)) failures.push('sail upgrade did not raise sail stat');
if (!(results.rpg.stats.waterCapacity > results.rpg.statsBeforeUpgrade.waterCapacity)) failures.push('board upgrade did not raise water capacity');
if (!(results.rpg.stats.weaponDamage > results.rpg.statsBeforeUpgrade.weaponDamage)) failures.push('weapon upgrade did not raise weapon stat');
if (results.rpg.stats.upgrades.sail !== 1 || results.rpg.stats.upgrades.board !== 1 || results.rpg.stats.upgrades.weapon !== 1) failures.push('upgrade counts wrong');
if (results.rpg.npcTalks < 1 || !(results.rpg.hpAfterNpc > 40)) failures.push('camp NPC talk/heal failed');
if (!results.rpg.bossRewardClaimed || !results.rpg.stats.relics.some((r) => r.id === 'wormheart-sigil')) failures.push('sandworm boss reward missing');
if (!results.rpg.stats.relics.some((r) => r.id === 'whisper-relic') || !results.rpg.stats.relics.some((r) => r.id === 'route-map')) failures.push('cave/traveler relics missing');
if (!(results.rpg.performance.pixelRatio <= 1.5)) failures.push(`pixel ratio cap too high: ${results.rpg.performance.pixelRatio}`);
if (errors.length) failures.push(`browser errors: ${errors.join(' | ')}`);
if (failures.length) {
  console.error(`FAILURES:\n- ${failures.join('\n- ')}`);
  process.exitCode = 2;
}
