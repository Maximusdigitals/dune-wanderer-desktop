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

// Countdown starts immediately on autostart.
await page.waitForFunction(() => window.__DUNE_WANDERER__?.race.phase === 'countdown', null, { timeout: 10000 });
const countdown = await page.evaluate(() => ({
  phase: window.__DUNE_WANDERER__?.race.phase,
  countdownVisible: !document.getElementById('countdown').classList.contains('hidden'),
  countdownText: document.getElementById('countdown').textContent,
}));
await page.screenshot({ path: 'screenshots/race-countdown-desktop.png' });
// Headless SwiftShader renders ~1 fps and dt is clamped to 0.05, so a
// 3.2 s wall-clock countdown would take ~50 s. Fast-forward game time.
await page.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
await page.waitForFunction(() => window.__DUNE_WANDERER__?.race.phase === 'racing', null, { timeout: 5000 });
await page.waitForTimeout(800);


// Tutorial first: fresh progress unlocks only the tutorial, finishing
// it (any rank) passes the level and unlocks Level 1, saved on device.
const tutorialResults = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const before = { unlocked: g.getUnlockedLevel(), track: g.getTrack().id, saved: localStorage.getItem('dune-wanderer-unlocked-level') };
  let guard = 0;
  while (g.race.phase === 'racing' && guard++ < 30) {
    const gate = g.gates[g.race.gateIndex];
    g.player.pos.set(gate.x, 8, gate.z);
    g.player.speed = 0;
    g.simulate(0.15);
  }
  return {
    before,
    phase: g.race.phase,
    unlocked: g.getUnlockedLevel(),
    saved: localStorage.getItem('dune-wanderer-unlocked-level'),
    unlockText: document.getElementById('finish-unlock').textContent,
    nextVisible: !document.getElementById('finish-next-button').classList.contains('hidden'),
    nextText: document.getElementById('finish-next-button').textContent,
    level1Unlocked: g.isLevelUnlocked(1),
    level2Unlocked: g.isLevelUnlocked(2),
  };
});

// Levels: tutorial plus 10 levels, each a distinct dune circuit with
// its own terrain, gates, laps, AI speed and obstacle course.
const trackResults = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const out = { tracks: [] };
  for (const track of g.tracks) {
    g.selectTrack(track.id);
    const obstacles = g.getObstacles();
    out.tracks.push({
      id: track.id, level: track.level, name: track.name, terrain: track.terrain,
      gates: g.gates.length, laps: track.laps, aiScale: track.aiScale,
      gateRadius: track.gateRadius, style: track.obstacleStyle,
      circuit: track.gates.map((gate) => `${gate.x},${gate.z}`).join('|'),
      obstacles: obstacles.length,
      types: [...new Set(obstacles.map((o) => o.type))].sort(),
      visual: g.getTrackVisual(),
      selected: document.querySelector(`[data-level="${track.id}"]`)?.classList.contains('selected'),
      note: document.getElementById('track-note').textContent.includes(track.name),
    });
  }
  // Obstacle effects on the hard track: ramp launches, boost pad boosts,
  // slalom rock slows. Stage the player on each obstacle at speed.
  g.selectTrack('storm-grand-prix');
  g.startGame();
  g.simulate(4); // countdown -> racing
  const stage = (type, speed) => {
    const o = g.getObstacles().find((ob) => ob.type === type);
    o.cd = 0;
    g.player.pos.set(o.x, 8, o.z);
    g.player.heading = o.heading;
    g.player.speed = speed;
    g.player.airborne = false;
    g.player.slowT = 0;
    g.simulate(0.15);
    return o;
  };
  stage('ramp', 18);
  out.ramp = { airborne: g.player.airborne, vy: g.player.vy };
  g.player.airborne = false; g.player.vy = 0;
  const speedBeforePad = 10;
  stage('boost', speedBeforePad);
  out.boostPad = { speed: g.player.speed, dashT: g.player.dashT };
  stage('rock', 18);
  out.rockSlow = { slowT: g.player.slowT, speed: g.player.speed };
  return out;
});

const results = await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  const out = {};
  const setPlayer = (x, z, heading = Math.PI, speed = 0) => {
    g.player.pos.set(x, 8, z);
    g.player.heading = heading;
    g.player.speed = speed;
  };

  out.worldRadius = g.worldRadius;
  setPlayer(150, 0, Math.PI / 2, 12);
  g.simulate(1);
  out.beyondOldRadius = Math.hypot(g.player.pos.x, g.player.pos.z);
  setPlayer(204, 0, Math.PI / 2, 24);
  g.simulate(1);
  out.boundaryRadius = Math.hypot(g.player.pos.x, g.player.pos.z);

  // Timer runs.
  const t0 = g.race.raceTime;
  g.simulate(1);
  out.timer = { before: t0, after: g.race.raceTime };

  // AI rivals move on their own and advance gates.
  const aiBefore = g.racers.map((r) => ({ x: r.pos.x, z: r.pos.z, gate: r.gateIndex, lap: r.lap }));
  g.simulate(4);
  out.aiMoved = g.racers.map((r, i) => ({
    moved: Math.hypot(r.pos.x - aiBefore[i].x, r.pos.z - aiBefore[i].z),
    gate: r.gateIndex, lap: r.lap,
  }));
  out.aiProgress = g.racers.map((r) => g.racerProgress(r));
  out.playerProgress = g.playerProgress();

  // AI rivals finish: park them at the Start/Finish line (gate 0, the lap
  // line) on lap 3; crossing it finishes their race.
  const finishGate = g.gates[0];
  for (const r of g.racers) {
    r.lap = 3;
    r.gateIndex = 0;
    r.pos.set(finishGate.x, 8, finishGate.z);
    r.speed = 20;
  }
  g.simulate(1);
  out.aiFinished = g.racers.map((r) => ({ finished: r.finished, finishTime: r.finishTime }));

  // Wrong way: face away from the next gate at speed. Stage the player in
  // open ground just south of the next gate: the drifted position from the
  // earlier tests sits at the rim, and the boundary turn would swing the
  // boat back toward the gate mid-test.
  const nextGate = g.gates[g.race.gateIndex];
  setPlayer(nextGate.x, nextGate.z - 32, Math.PI, 0);
  const awayHeading = Math.atan2(-(nextGate.x - g.player.pos.x), -(nextGate.z - g.player.pos.z));
  setPlayer(g.player.pos.x, g.player.pos.z, awayHeading, 20);
  g.simulate(1.6);
  out.wrongWayOn = g.race.wrongWay;
  const towardHeading = Math.atan2(nextGate.x - g.player.pos.x, nextGate.z - g.player.pos.z);
  setPlayer(g.player.pos.x, g.player.pos.z, towardHeading, 20);
  g.simulate(0.5);
  out.wrongWayOff = g.race.wrongWay;

  // Boost (Shift / BOOST): dash timer and speed jump.
  g.player.dashCd = 0;
  const speedBeforeBoost = 12;
  g.player.speed = speedBeforeBoost;
  g.gustDash();
  out.boost = { dashT: g.player.dashT, dashCd: g.player.dashCd, speed: g.player.speed };

  // Tailwind gust zone.
  const zone = g.gustZones[0];
  setPlayer(zone.x, zone.z, Math.PI, 10);
  g.simulate(0.2);
  out.gustZone = g.player.inGustZone;

  // Sand maw hazard: wakes close, slows the board on contact.
  const maw = g.burrowers[0];
  setPlayer(maw.home.x + 70, maw.home.z + 70);
  g.simulate(0.5);
  out.mawFarState = maw.state;
  setPlayer(maw.home.x + 11, maw.home.z);
  g.simulate(1);
  out.mawCloseState = maw.state;
  g.player.speed = 18;
  g.player.slowT = 0;
  setPlayer(maw.pos.x + 1, maw.pos.z, Math.PI, 18);
  g.simulate(0.3);
  out.mawSlow = { slowT: g.player.slowT, speed: g.player.speed };

  // Cactus spike hazard: shooter fires in range, spike slows the board.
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

  // Gates advance in order; out-of-order gates are ignored (missed gate).
  // Gate 0 (Start/Finish) is the lap line, crossed last each lap, so the
  // spawn next gate is Bone Field: work from the live next gate.
  out.gateCount = g.gates.length;
  out.gateIndexStart = g.race.gateIndex;
  const skipGate = g.gates[(g.race.gateIndex + 3) % g.gates.length];
  setPlayer(skipGate.x, skipGate.z, Math.PI, 0);
  g.simulate(0.2);
  out.gateIndexAfterSkip = g.race.gateIndex;
  const nextGateTest = g.gates[g.race.gateIndex];
  setPlayer(nextGateTest.x, nextGateTest.z, Math.PI, 0);
  g.simulate(0.2);
  out.gateIndexAfterNext = g.race.gateIndex;
  const followingGate = g.gates[g.race.gateIndex];
  setPlayer(followingGate.x, followingGate.z, Math.PI, 0);
  g.simulate(0.2);
  out.gateIndexAfterFollowing = g.race.gateIndex;

  // Lap increments: ride the next gates in race order until the lap ticks
  // over (crossing Start/Finish), 3 times; the third crossing finishes.
  out.lapStart = g.race.lap;
  for (let lap = 0; lap < 3; lap++) {
    const lapBefore = g.race.lap;
    let guard = 0;
    while (g.race.lap === lapBefore && g.race.phase === 'racing' && guard++ < 20) {
      const gate = g.gates[g.race.gateIndex];
      setPlayer(gate.x, gate.z, Math.PI, 0);
      g.simulate(0.15);
    }
    out[`lapAfterLoop${lap}`] = { lap: g.race.lap, gateIndex: g.race.gateIndex, phase: g.race.phase, mode: g.state.mode };
    if (g.race.phase === 'finished') break;
  }
  out.finish = {
    phase: g.race.phase,
    mode: g.state.mode,
    finished: g.race.finished,
    finishTime: g.race.finishTime,
    lapTimes: g.race.lapTimes,
    bestLap: g.race.bestLap,
    screenVisible: !document.getElementById('finish-screen').classList.contains('hidden'),
    title: document.getElementById('finish-title').textContent,
    timeText: document.getElementById('finish-time').textContent,
    lapsText: document.getElementById('finish-laps').textContent,
    standings: document.getElementById('finish-standings').textContent,
  };
  out.performance = g.getPerformance();
  return out;
});

// Finish-screen screenshot (race already finished in the evaluate above).
await page.waitForTimeout(500);
await page.screenshot({ path: 'screenshots/race-finish-desktop.png' });

// Cactus spike is delayed; stage in range and wait for the real timeout.
// The lap loop above finished the race, so restart it first: updateCacti
// only shoots while the mode is 'playing'.
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  g.startGame();
  g.simulate(4);
  const shooter = g.cacti.find((c) => c.shooter);
  g.projectiles.length = 0;
  shooter.cooldown = 0;
  g.player.pos.set(shooter.x + 14, 8, shooter.z);
  g.player.speed = 0;
  g.simulate(0.2);
});
await page.waitForFunction(() => window.__DUNE_WANDERER__.projectiles.filter((p) => p.hostile).length > 0, null, { timeout: 5000 });
results.cactusInRangeProjectiles = await page.evaluate(() => window.__DUNE_WANDERER__.projectiles.filter((p) => p.hostile).length);

// Genuine recorded audio: every clip decodes, wind/sand loops start,
// event clips fire on boost/gate/countdown, mute silences the master.
await page.waitForFunction(() => window.__DUNE_WANDERER__.getAudioStats().loaded.length >= 14, null, { timeout: 15000 });
const audioResults = await page.evaluate(async () => {
  const g = window.__DUNE_WANDERER__;
  g.selectTrack('oasis-loop');
  g.startGame();
  g.simulate(1); // countdown beeps fire
  const duringCountdown = g.getAudioStats();
  g.simulate(3); // GO
  g.player.dashCd = 0;
  g.gustDash();
  g.audio.gate(); g.audio.hurt(); g.audio.land(12); g.audio.roar();
  // Oasis splash: skim Sun Oasis water at speed through the mix update.
  g.player.pos.set(g.places.sunOasis.x, 8, g.places.sunOasis.z);
  g.player.speed = 18; g.player.airborne = false;
  g.audio.splashCd = 0;
  g.audio.update(0.016);
  const afterEvents = g.getAudioStats();
  return { duringCountdown, afterEvents };
});
await page.keyboard.press('KeyM');
const mutedStats = await page.evaluate(() => window.__DUNE_WANDERER__.getAudioStats());
await page.keyboard.press('KeyM');
const unmutedStats = await page.evaluate(() => window.__DUNE_WANDERER__.getAudioStats());
results.audio = { ...audioResults, mutedStats, unmutedStats };
results.countdown = countdown;
results.tracks = trackResults;
results.tutorial = tutorialResults;
results.errors = errors;
await browser.close();
console.log(JSON.stringify(results, null, 2));

const failures = [];
if (countdown.phase !== 'countdown' || !countdown.countdownVisible) failures.push(`countdown did not show: ${JSON.stringify(countdown)}`);
if (results.worldRadius < 190) failures.push(`world radius too small: ${results.worldRadius}`);
if (!(results.beyondOldRadius > 112)) failures.push('could not travel beyond old radius 112');
if (!(results.boundaryRadius <= results.worldRadius + 0.5)) failures.push('expanded boundary did not hold');
if (!(results.timer.after > results.timer.before + 0.5)) failures.push(`race timer did not run: ${JSON.stringify(results.timer)}`);
if (!results.aiMoved.every((a) => a.moved > 5)) failures.push(`AI rivals did not move: ${JSON.stringify(results.aiMoved)}`);
if (!results.aiMoved.some((a) => a.gate > 0 || a.lap > 1)) failures.push(`AI rivals did not advance gates: ${JSON.stringify(results.aiMoved)}`);
if (!results.aiFinished.every((a) => a.finished && a.finishTime !== null)) failures.push(`AI rivals did not finish: ${JSON.stringify(results.aiFinished)}`);
if (!results.wrongWayOn) failures.push('wrong-way did not trigger heading away from the next gate');
if (results.wrongWayOff) failures.push('wrong-way did not clear heading toward the next gate');
if (!(results.boost.dashT > 0.2 && results.boost.speed > 12)) failures.push(`boost did not fire: ${JSON.stringify(results.boost)}`);
if (!results.gustZone) failures.push('gust zone did not register');
if (results.mawFarState !== 'dormant') failures.push(`sand maw aggroed from far: ${results.mawFarState}`);
if (!['emerging', 'chase', 'leap'].includes(results.mawCloseState)) failures.push(`sand maw did not aggro close: ${results.mawCloseState}`);
if (!(results.mawSlow.slowT > 0)) failures.push(`sand maw contact did not slow the board: ${JSON.stringify(results.mawSlow)}`);
const ratio = results.cacti.shooters / results.cacti.total;
if (!(ratio > 0.12 && ratio < 0.45)) failures.push(`cactus shooter ratio not a hidden minority: ${ratio}`);
if (results.cactusOutOfRangeProjectiles !== 0) failures.push('cactus shot out of range');
if (!(results.cactusCooldownAfterShot > 2)) failures.push('cactus in range did not enter cooldown');
if (!(results.cactusInRangeProjectiles > 0)) failures.push('cactus in range did not fire spike');
const tut = results.tutorial;
if (tut.before.unlocked !== 0 || tut.before.track !== 'tutorial-camp-run') failures.push(`tutorial is not first: ${JSON.stringify(tut.before)}`);
if (tut.phase !== 'finished' || tut.unlocked !== 1 || tut.saved !== '1') failures.push(`finishing tutorial did not unlock Level 1 and save: ${JSON.stringify(tut)}`);
if (!tut.unlockText.includes('unlocked') || !tut.nextVisible || !tut.level1Unlocked || tut.level2Unlocked) failures.push(`unlock UI wrong: ${JSON.stringify(tut)}`);
if (results.tracks.tracks.length !== 11) failures.push(`level count wrong (want tutorial + 10): ${results.tracks.tracks.length}`);
if (new Set(results.tracks.tracks.map((t) => t.circuit)).size !== 11) failures.push('level circuits are not all distinct');
if (new Set(results.tracks.tracks.map((t) => t.terrain)).size < 10) failures.push('level terrains are not distinct');
for (let i = 1; i < results.tracks.tracks.length; i++) {
  if (!(results.tracks.tracks[i].aiScale > results.tracks.tracks[i - 1].aiScale)) failures.push(`AI difficulty does not increase at level ${i}`);
}
for (const t of results.tracks.tracks) {
  if (!(t.gates >= 4 && t.laps >= 1 && t.laps <= 3 && t.obstacles >= 4 && t.selected && t.note)) failures.push(`level incomplete: ${JSON.stringify(t)}`);
  if (!t.types.includes('boost')) failures.push(`level ${t.id} missing boost pads`);
  if (['posts','mixed'].includes(t.style) && !t.types.includes('post')) failures.push(`level ${t.id} missing narrow posts`);
}
if (!results.tracks.ramp.airborne) failures.push(`ramp did not launch: ${JSON.stringify(results.tracks.ramp)}`);
if (!(results.tracks.boostPad.speed > 10)) failures.push(`boost pad did not boost: ${JSON.stringify(results.tracks.boostPad)}`);
if (!(results.tracks.rockSlow.slowT > 0)) failures.push(`slalom rock did not slow: ${JSON.stringify(results.tracks.rockSlow)}`);
if (results.gateCount !== 14) failures.push(`gate count wrong: ${results.gateCount}`);
if (results.gateIndexAfterSkip !== results.gateIndexStart) failures.push(`out-of-order gate counted: ${results.gateIndexStart} -> ${results.gateIndexAfterSkip}`);
if (results.gateIndexAfterNext !== results.gateIndexStart + 1) failures.push(`next gate did not advance: ${JSON.stringify({ start: results.gateIndexStart, after: results.gateIndexAfterNext })}`);
if (results.gateIndexAfterFollowing !== results.gateIndexStart + 2) failures.push(`following gate did not advance in order: ${results.gateIndexAfterFollowing}`);
if (results.finish.phase !== 'finished' || results.finish.mode !== 'finished' || !results.finish.finished) failures.push(`finish did not trigger: ${JSON.stringify(results.finish)}`);
if (!results.finish.screenVisible || !results.finish.title || !results.finish.timeText.includes('Total time')) failures.push(`finish screen incomplete: ${JSON.stringify(results.finish)}`);
if (!(results.finish.lapTimes.length === 3)) failures.push(`lap times wrong: ${JSON.stringify(results.finish.lapTimes)}`);
if (!(results.finish.bestLap > 0)) failures.push('best lap missing');
if (!(results.performance.pixelRatio <= 1.5)) failures.push(`pixel ratio cap too high: ${results.performance.pixelRatio}`);
for (const t of results.tracks.tracks) {
  const v = t.visual;
  if (!v || v.levelId !== t.id || !(v.ribbonVertices > 300) || !(v.borderStones > 24) || !(v.markerPosts > 10) || !(v.pennants > 10) || !(v.ropeSegments > 20) || !(v.chevrons > 3)) {
    failures.push(`track surface missing on ${t.id}: ${JSON.stringify(v)}`);
  }
}
const au = results.audio;
if (au.afterEvents.loaded.length < 14 || au.afterEvents.errors.length) failures.push(`audio clips did not all decode: ${JSON.stringify(au.afterEvents)}`);
if (!au.afterEvents.loops.includes('wind') || !au.afterEvents.loops.includes('sand')) failures.push(`wind/sand loops not running: ${JSON.stringify(au.afterEvents.loops)}`);
for (const clip of ['beep', 'go', 'boost', 'gate', 'splash']) {
  if (!au.afterEvents.playCounts[clip]) failures.push(`audio event ${clip} never fired: ${JSON.stringify(au.afterEvents.playCounts)}`);
}
if (!(au.afterEvents.playCounts.thud || au.afterEvents.playCounts.thud2)) failures.push('collision thud never fired');
if (!au.mutedStats.muted || au.mutedStats.masterGain !== 0) failures.push(`mute did not silence master: ${JSON.stringify(au.mutedStats)}`);
if (au.unmutedStats.muted || !(au.unmutedStats.masterGain > 0)) failures.push(`unmute did not restore master: ${JSON.stringify(au.unmutedStats)}`);
if (errors.length) failures.push(`browser errors: ${errors.join(' | ')}`);
if (failures.length) {
  console.error(`FAILURES:\n- ${failures.join('\n- ')}`);
  process.exitCode = 2;
}
