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
page.on('console', (msg) => { if (msg.type() === 'error' && !/broker\.(hivemq\.com|emqx\.io)/.test(msg.text())) errors.push(`console: ${msg.text()}`); });
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
await page.goto(`${baseUrl}?autostart=1`, { waitUntil: 'networkidle', timeout: 45000 });
await page.waitForFunction(() => window.__DUNE_WANDERER__?.race.phase === 'countdown', null, { timeout: 30000 });
const countdown = await page.evaluate(() => ({
  phase: window.__DUNE_WANDERER__.race.phase,
  visible: !document.getElementById('countdown').classList.contains('hidden'),
}));
await page.screenshot({ path: 'screenshots/race-countdown-desktop.png' });
await page.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
await page.waitForFunction(() => window.__DUNE_WANDERER__?.race.phase === 'racing', null, { timeout: 5000 });

// Tutorial first, linear start-to-finish, hints teach the controls,
// finishing unlocks Level 1 and saves progress.
const tutorial = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const before = { unlocked: g.getUnlockedLevel(), track: g.getTrack().id, route: g.getRoute() };
  const hints = [];
  let guard = 0;
  while (g.race.phase === 'racing' && guard++ < 60) {
    g.player.s = Math.min(g.getRouteLength() - 20, g.player.s + 40);
    g.player.speed = 20;
    g.simulate(0.2);
    const toast = document.getElementById('toast').textContent;
    if (toast && !hints.includes(toast)) hints.push(toast);
  }
  g.player.s = g.getRouteLength() - 5;
  g.simulate(0.3);
  return {
    before, hints,
    phase: g.race.phase,
    unlocked: g.getUnlockedLevel(),
    saved: localStorage.getItem('dune-wanderer-unlocked-level'),
    unlockText: document.getElementById('finish-unlock').textContent,
    nextVisible: !document.getElementById('finish-next-button').classList.contains('hidden'),
    level1Unlocked: g.isLevelUnlocked(1),
    level2Unlocked: g.isLevelUnlocked(2),
    finishTitle: document.getElementById('finish-title').textContent,
    finishTime: document.getElementById('finish-time').textContent,
    finishScore: document.getElementById('finish-laps').textContent,
    grade: g.race.grade, score: g.race.score,
  };
});
await page.waitForTimeout(400);
await page.screenshot({ path: 'screenshots/race-finish-desktop.png' });

// All 11 levels: distinct long linear routes, no laps, start far from
// finish, ramps/rings/shards present, no track enemies, clean barrier
// lines, track surface built.
const levels = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const out = [];
  for (const track of g.tracks) {
    g.selectTrack(track.id);
    const route = g.getRoute();
    const obstacles = g.getObstacles();
    const start = route.points[0], end = route.points[route.points.length - 1];
    out.push({
      id: track.id, level: track.level, name: track.name, terrain: track.terrain,
      length: Math.round(route.length), linear: route.linear, laps: route.laps,
      startFinishGap: Math.round(Math.hypot(end[0] - start[0], end[1] - start[1])),
      routeKey: route.points.map((p) => p.join(',')).join('|'),
      baseSpeed: track.baseSpeed, aiScale: track.aiScale,
      obstacles: obstacles.length,
      types: [...new Set(obstacles.map((o) => o.type))].sort(),
      enemies: obstacles.filter((o) => ['maw', 'buzzard', 'spiker', 'rock', 'cactus'].includes(o.type)).length,
      ramps: obstacles.filter((o) => o.type === 'ramp').length,
      rings: obstacles.filter((o) => o.type === 'ring').length,
      scares: obstacles.filter((o) => o.type === 'scare').length,
      scareLateral: obstacles.filter((o) => o.type === 'scare').map((o) => Math.abs(o.lateral)),
      shards: obstacles.filter((o) => o.type === 'shard').length,
      estSeconds: Math.round(route.length / (track.baseSpeed + 2.5)),
      barrierRowsClean: (() => {
        const rows = {};
        for (const o of obstacles.filter((ob) => ob.type === 'barrier')) {
          const key = Math.round(o.s);
          rows[key] = rows[key] || new Set();
          rows[key].add(o.lane);
        }
        return Object.values(rows).every((lanes) => lanes.size <= 2);
      })(),
      cactusShooters: g.cactusSummary().shooters,
      visual: g.getTrackVisual(),
      note: document.getElementById('track-note').textContent.includes('straight run'),
    });
  }
  return out;
});

// Runner mechanics on the storm level: auto-forward, lane change,
// jump, held boost, ring boost, jump scare, obstacle stumble, shard
// pickup, ramp launch, AI rivals run and finish.
const mechanics = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const out = {};
  g.selectTrack('storm-grand-prix');
  g.startGame();
  g.simulate(4); // countdown -> racing
  // Auto-forward with no input held.
  const s0 = g.player.s;
  g.simulate(2);
  out.autoForward = { from: s0, to: g.player.s, speed: g.player.speed };
  // Lane change left then right.
  g.player.lane = 0; g.player.lateral = 0;
  out.laneLeft = g.laneChange(-1);
  g.simulate(0.5);
  out.afterLeft = { lane: g.player.lane, lateral: g.player.lateral };
  out.laneRight = g.laneChange(1); g.laneChange(1);
  g.simulate(0.5);
  out.afterRight = { lane: g.player.lane, lateral: g.player.lateral };
  out.laneClamp = g.laneChange(1); // already far right
  // Jump.
  g.player.lane = 0; g.player.airborne = false; g.player.jumpY = 0; g.player.vy = 0;
  out.jumpFired = g.playerJump();
  g.simulate(0.25);
  out.jumpAir = { airborne: g.player.airborne, jumpY: g.player.jumpY };
  g.simulate(1);
  out.jumpLanded = { airborne: g.player.airborne, jumpY: g.player.jumpY };
  const stage = (type, extra = {}) => {
    const o = g.getObstacles().find((ob) => ob.type === type && ob.active);
    if (!o) return null;
    o.cd = 0;
    g.player.s = o.s - 1;
    g.player.lane = o.lane;
    g.player.lateral = o.lateral;
    g.player.speed = extra.speed ?? 22;
    g.player.airborne = !!extra.airborne;
    g.player.jumpY = extra.jumpY ?? 0;
    g.player.vy = extra.vy ?? 0;
    g.player.invulnT = 0; g.player.stumbleT = 0;
    g.player.boostMeter = extra.meter ?? 80;
    return o;
  };
  // Shard pickup.
  const shardsBefore = g.player.shards;
  stage('shard');
  const shard = g.getObstacles().find((ob) => ob.type === 'shard' && !ob.active);
  g.simulate(0.12);
  out.shardPickup = { before: shardsBefore, after: g.player.shards, hidden: !!shard };
  // Aerial ring: fly through it for boost meter and a speed burst.
  const ring = stage('ring', { airborne: true, jumpY: 2.4, vy: 1, speed: 20, meter: 30 });
  g.player.s = ring.s;
  const ringBefore = { rings: g.player.rings, meter: g.player.boostMeter, speed: g.player.speed };
  g.simulate(0.05);
  out.ringBoost = { active: ring.active, before: ringBefore, rings: g.player.rings, meter: g.player.boostMeter, speed: g.player.speed };
  // Jump scare beside the track: triggers, erupts, never slows the run.
  const scare = g.getObstacles().find((ob) => ob.type === 'scare');
  g.player.airborne = false; g.player.jumpY = 0; g.player.vy = 0;
  g.player.lane = 0; g.player.lateral = 0; g.player.invulnT = 0; g.player.stumbleT = 0;
  g.player.s = scare.s - 10; g.player.speed = 22;
  const scareSpeedBefore = g.player.speed;
  g.simulate(0.4);
  out.jumpScare = { triggered: scare.triggered, lateral: scare.lateral, headY: scare.headGroup.position.y, stumbleT: g.player.stumbleT, speedBefore: scareSpeedBefore, speed: g.player.speed, phase: g.race.phase };
  // Barrier stumble grounded, cleared when jumping high.
  const barrier = stage('barrier', { speed: 20 });
  g.player.s = barrier.s;
  g.simulate(0.05);
  out.barrierStumble = { stumbleT: g.player.stumbleT };
  const barrier2 = g.getObstacles().find((ob) => ob.type === 'barrier' && ob.active && ob !== barrier);
  g.player.s = barrier2.s; g.player.lane = barrier2.lane; g.player.lateral = barrier2.lateral;
  g.player.airborne = true; g.player.jumpY = 2.2; g.player.vy = 2; g.player.invulnT = 0; g.player.stumbleT = 0;
  g.simulate(0.05);
  out.barrierJumpClear = { stumbleT: g.player.stumbleT };
  // Ramp launch.
  const ramp = stage('ramp', { speed: 20 });
  g.player.s = ramp.s;
  g.simulate(0.05);
  out.ramp = { airborne: g.player.airborne, vy: g.player.vy };
  // Boost pad.
  g.player.airborne = false; g.player.jumpY = 0;
  const pad = stage('boost', { speed: 14, meter: 20 });
  g.player.s = pad.s;
  g.simulate(0.05);
  out.boostPad = { speed: g.player.speed, meter: g.player.boostMeter };
  // AI rivals run the route and finish at the line.
  const aiBefore = g.racers.map((r) => r.s);
  g.simulate(3);
  out.aiMoved = g.racers.map((r, i) => Math.round(r.s - aiBefore[i]));
  for (const r of g.racers) { r.s = g.getRouteLength() - 14; r.speed = 24; }
  g.simulate(1);
  out.aiFinished = g.racers.map((r) => r.finished);
  out.position = g.race.position;
  out.performance = g.getPerformance();
  return out;
});

// Held boost with a real key: hold Shift, speed and meter respond.
const heldBoost = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.selectTrack('oasis-loop');
  g.startGame();
  g.simulate(4);
  g.simulate(2);
  g.player.invulnT = 10; // isolate boost from obstacle stumbles
  g.player.boostMeter = 95;
  return { speed: g.player.speed, meter: g.player.boostMeter, s: g.player.s };
});
await page.keyboard.down('ShiftLeft');
await page.evaluate(() => window.__DUNE_WANDERER__.simulate(1.5));
const heldBoostAfter = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  return { speed: g.player.speed, meter: g.player.boostMeter, boosting: g.player.boosting };
});
await page.keyboard.up('ShiftLeft');
// Keyboard lane + jump.
await page.keyboard.press('KeyA');
await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.4));
const keyLane = await page.evaluate(() => window.__DUNE_WANDERER__.player.lane);
await page.keyboard.press('Space');
await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.2));
const keyJump = await page.evaluate(() => ({ airborne: window.__DUNE_WANDERER__.player.airborne, jumpY: window.__DUNE_WANDERER__.player.jumpY }));

// Genuine recorded audio incl jump/collect/ring/scare/stumble voices.
await page.waitForFunction(() => window.__DUNE_WANDERER__.getAudioStats().loaded.length >= 14, null, { timeout: 15000 });
const audio = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.audio.jump(); g.audio.collect(3); g.audio.ring(); g.audio.scare(); g.audio.stumble();
  g.player.pos.set(g.places.sunOasis.x, 8, g.places.sunOasis.z);
  g.player.speed = 18; g.player.airborne = false; g.audio.splashCd = 0;
  g.audio.update(0.016);
  return g.getAudioStats();
});
await page.keyboard.press('KeyM');
const muted = await page.evaluate(() => window.__DUNE_WANDERER__.getAudioStats());
await page.keyboard.press('KeyM');
const unmuted = await page.evaluate(() => window.__DUNE_WANDERER__.getAudioStats());

const results = { countdown, tutorial, levels, mechanics, heldBoost, heldBoostAfter, keyLane, keyJump, audio, muted, unmuted, errors };
await browser.close();
console.log(JSON.stringify(results, null, 2));

const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };
check(countdown.phase === 'countdown' && countdown.visible, `countdown: ${JSON.stringify(countdown)}`);
check(tutorial.before.unlocked === 0 && tutorial.before.track === 'tutorial-camp-run', `tutorial first: ${JSON.stringify(tutorial.before)}`);
check(tutorial.before.route.linear && tutorial.before.route.laps === 0 && tutorial.before.route.length > 600, `tutorial route not linear: ${JSON.stringify(tutorial.before.route)}`);
check(tutorial.hints.length >= 3, `tutorial hints missing: ${JSON.stringify(tutorial.hints)}`);
check(tutorial.phase === 'finished' && tutorial.unlocked === 1 && tutorial.saved === '1', `tutorial unlock: ${JSON.stringify(tutorial)}`);
check(tutorial.unlockText.includes('unlocked') && tutorial.nextVisible && tutorial.level1Unlocked && !tutorial.level2Unlocked, `unlock UI: ${JSON.stringify(tutorial)}`);
check(/Grade [SABC]/.test(tutorial.finishTime) && tutorial.finishScore.includes('shards'), `finish rank/score: ${tutorial.finishTime} | ${tutorial.finishScore}`);
check(levels.length === 11, `level count ${levels.length}`);
check(new Set(levels.map((l) => l.routeKey)).size === 11, 'level routes not distinct');
check(new Set(levels.map((l) => l.terrain)).size >= 10, 'terrains not distinct');
for (let i = 1; i < levels.length; i++) {
  check(levels[i].aiScale > levels[i - 1].aiScale, `AI difficulty flat at ${levels[i].id}`);
  check(levels[i].baseSpeed > levels[i - 1].baseSpeed, `speed flat at ${levels[i].id}`);
}
for (const l of levels) {
  check(l.linear && l.laps === 0 && l.length > 600 && l.startFinishGap > 55, `route not long/linear/open: ${JSON.stringify(l)}`);
  const minSec = l.level === 0 ? 28 : 44, maxSec = l.level === 0 ? 42 : 92;
  check(l.estSeconds >= minSec && l.estSeconds <= maxSec, `level time out of range: ${l.id} ${l.estSeconds}s`);
  check(l.enemies === 0 && l.cactusShooters === 0, `enemies or shooting cacti present: ${l.id}`);
  check(l.ramps >= 5 && l.rings >= 4 && l.shards >= 30 && l.types.includes('barrier') && l.types.includes('boost'), `course incomplete: ${l.id} ramps=${l.ramps} rings=${l.rings} ${l.types}`);
  check(l.barrierRowsClean, `barrier row walls every lane: ${l.id}`);
  if (l.level >= 4) check(l.scares >= 1 && l.scareLateral.every((v) => v > 11), `jump scare missing or on track: ${l.id}`);
  else check(l.scares === 0, `jump scare too early: ${l.id}`);
  check(l.note, `track note missing straight run: ${l.id}`);
  const v = l.visual;
  check(v && v.linear && v.ribbonVertices > 300 && v.borderStones > 24 && v.markerPosts > 10 && v.chevrons > 3, `track surface: ${l.id} ${JSON.stringify(v)}`);
}
const m = mechanics;
check(m.autoForward.to > m.autoForward.from + 25 && m.autoForward.speed > 14, `auto-forward: ${JSON.stringify(m.autoForward)}`);
check(m.laneLeft && m.afterLeft.lane === -1 && m.afterLeft.lateral < -3, `lane left: ${JSON.stringify(m.afterLeft)}`);
check(m.afterRight.lane === 1 && m.afterRight.lateral > 3, `lane right: ${JSON.stringify(m.afterRight)}`);
check(m.laneClamp === false, 'lane clamp failed');
check(m.jumpFired && m.jumpAir.airborne && m.jumpAir.jumpY > 1, `jump: ${JSON.stringify(m.jumpAir)}`);
check(!m.jumpLanded.airborne && m.jumpLanded.jumpY === 0, `landing: ${JSON.stringify(m.jumpLanded)}`);
check(m.shardPickup.after > m.shardPickup.before, `shard pickup: ${JSON.stringify(m.shardPickup)}`);
check(!m.ringBoost.active && m.ringBoost.rings > m.ringBoost.before.rings && m.ringBoost.meter > m.ringBoost.before.meter && m.ringBoost.speed > m.ringBoost.before.speed, `ring boost: ${JSON.stringify(m.ringBoost)}`);
check(m.jumpScare.triggered && Math.abs(m.jumpScare.lateral) > 11 && m.jumpScare.headY > -3.4 && m.jumpScare.stumbleT === 0 && m.jumpScare.phase === 'racing', `jump scare: ${JSON.stringify(m.jumpScare)}`);
check(m.barrierStumble.stumbleT > 0, `barrier stumble: ${JSON.stringify(m.barrierStumble)}`);
check(m.barrierJumpClear.stumbleT === 0, `barrier jump clear: ${JSON.stringify(m.barrierJumpClear)}`);
check(m.ramp.airborne && m.ramp.vy > 8, `ramp: ${JSON.stringify(m.ramp)}`);
check(m.boostPad.speed > 14 && m.boostPad.meter > 20, `boost pad: ${JSON.stringify(m.boostPad)}`);
check(m.aiMoved.every((d) => d > 20), `AI rivals did not run: ${JSON.stringify(m.aiMoved)}`);
check(m.aiFinished.every(Boolean), `AI rivals did not finish: ${JSON.stringify(m.aiFinished)}`);
check(heldBoostAfter.boosting && heldBoostAfter.speed > heldBoost.speed + 3 && heldBoostAfter.meter < heldBoost.meter, `held boost: ${JSON.stringify({ heldBoost, heldBoostAfter })}`);
check(keyLane === -1, `keyboard lane: ${keyLane}`);
check(keyJump.airborne && keyJump.jumpY > 0.5, `keyboard jump: ${JSON.stringify(keyJump)}`);
check(audio.loaded.length >= 14 && !audio.errors.length, `audio decode: ${JSON.stringify(audio)}`);
check(audio.loops.includes('wind') && audio.loops.includes('sand'), `audio loops: ${JSON.stringify(audio.loops)}`);
for (const clip of ['boost', 'gate', 'thud', 'splash']) check(audio.playCounts[clip] > 0, `audio clip ${clip} never fired`);
check(muted.muted && muted.masterGain === 0 && !unmuted.muted && unmuted.masterGain > 0, 'mute toggle failed');
check(m.performance.pixelRatio <= 1.5, `pixel ratio ${m.performance.pixelRatio}`);
if (errors.length) failures.push(`browser errors: ${errors.join(' | ')}`);
if (failures.length) {
  console.error(`FAILURES:\n- ${failures.join('\n- ')}`);
  process.exitCode = 2;
}
