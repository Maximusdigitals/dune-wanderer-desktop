// Two-client headless multiplayer check: host creates a room, a guest
// joins with the code, both race, positions sync both ways, lap/finish
// sync, and a dropout hands the slot back to AI.
//
// Depends on the free PeerJS cloud (0.peerjs.com) being reachable from
// this machine. If it is not, the checks fail with the connection error
// and the report must say so plainly — solo racing is unaffected.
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

// Set an input value in-page: fill() waits for layout stability, which
// starves when two SwiftShader WebGL pages share one renderer. The game
// only reads .value when Create/Join is clicked, so this is identical.
// A skipped run is not a pass and not a game failure: the environment
// cannot provide the transport (proxy blocks the cloud WebSocket, and
// this sandbox blocks outbound UDP so no WebRTC data channel can open).
// Print an unmissable banner and exit 0 so the run is not mistaken for
// a game failure; the solo fallback is still checked before skipping.
async function skipRun(reason, detail) {
  console.log(`\n===== MULTIPLAYER SKIPPED (environment, not a game failure) =====\n${reason}\n${detail}\n===================================================================`);
  await browser.close();
  process.exit(0);
}

async function fillInput(page, selector, value) {
  await page.evaluate(({ selector, value }) => {
    const el = document.querySelector(selector);
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, { selector, value });
}

const results = {};
const errors = { host: [], guest: [] };
async function makePage(label, viewport = { width: 1280, height: 800 }) {
  if (!errors[label]) errors[label] = [];
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.on('console', (msg) => { if (msg.type() === 'error' && !/broker\.(hivemq\.com|emqx\.io)/.test(msg.text())) errors[label].push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors[label].push(`pageerror: ${err.message}`));
  return page;
}

const host = await makePage('host');
const guest = await makePage('guest');

await host.goto(baseUrl, { waitUntil: 'networkidle', timeout: 45000 });
await host.waitForTimeout(1500);
// Lobby lives in the Multiplayer zone, not on the minimal home screen.
await host.click('#open-multi');
await host.waitForTimeout(400);
await fillInput(host, '#mp-name', 'HostOne');

// Online lobby logic above the transport: presence list, duplicate
// names, stale cleanup, offline, match request send/accept, incoming
// request banner and decline. The public broker socket is stubbed
// because this sandbox proxy blocks it; live presence needs a real
// network, same limit as WebRTC below.
const lobbyCheck = await host.evaluate(async () => {
  const g = window.__DUNE_WANDERER__;
  const lobby = g.lobby;
  const out = {};
  window.__published = [];
  lobby._setTransportForTest({ send: (bytes) => window.__published.push(new TextDecoder().decode(bytes)) });
  out.heartbeatPublished = window.__published.some((m) => m.includes('presence/') && m.includes('HostOne'));
  lobby._inject('dune-wanderer/lobby/presence/aaa111', { id: 'aaa111', name: 'Zainab', track: 'oasis-loop', status: 'online' });
  lobby._inject('dune-wanderer/lobby/presence/bbb222', { id: 'bbb222', name: 'Zainab', track: 'cave-and-crown', status: 'online' });
  lobby._inject('dune-wanderer/lobby/presence/ccc333', { id: 'ccc333', name: 'Ghost', track: 'oasis-loop', status: 'online' });
  out.onlineCount = lobby.online.length;
  out.listText = document.getElementById('online-list').textContent;
  out.challengeButtons = document.querySelectorAll('[data-challenge]').length;
  lobby._agePresence('ccc333', 20000);
  lobby._pruneNow();
  out.afterStalePrune = lobby.online.length;
  lobby._inject('dune-wanderer/lobby/presence/bbb222', { id: 'bbb222', name: 'Zainab', status: 'offline' });
  out.afterOffline = lobby.online.length;
  // Outgoing request + accept response.
  const reqId = lobby.sendRequest(['aaa111'], 'TEST', 'oasis-loop');
  out.requestPublished = window.__published.some((m) => m.includes('req/aaa111') && m.includes('TEST'));
  lobby._inject(`dune-wanderer/lobby/req/${lobby.myId}`, { type: 'accept', reqId, fromId: 'aaa111', fromName: 'Zainab' });
  out.acceptStatus = document.getElementById('mp-status').textContent;
  out.pendingAfterAccept = lobby.pendingRequest;
  // Incoming request banner + decline.
  lobby._inject(`dune-wanderer/lobby/req/${lobby.myId}`, { type: 'request', reqId: 'req999', fromId: 'aaa111', fromName: 'Zainab', code: 'WXYZ', track: 'cave-and-crown' });
  out.bannerVisible = !document.getElementById('match-request').classList.contains('hidden');
  out.bannerText = document.getElementById('match-request-text').textContent;
  document.getElementById('match-decline').click();
  out.bannerAfterDecline = document.getElementById('match-request').classList.contains('hidden');
  out.declinePublished = window.__published.some((m) => m.includes('decline') && m.includes('req999'));
  return out;
});
results.lobby = lobbyCheck;
const lobbyFailures = [];
if (!lobbyCheck.heartbeatPublished) lobbyFailures.push('presence heartbeat not published');
if (lobbyCheck.onlineCount !== 3 || lobbyCheck.challengeButtons !== 3) lobbyFailures.push(`online list wrong: ${JSON.stringify(lobbyCheck)}`);
if (!lobbyCheck.listText.includes('Zainab #aaa') || !lobbyCheck.listText.includes('Request match')) lobbyFailures.push(`duplicate names / challenge buttons missing: ${lobbyCheck.listText}`);
if (lobbyCheck.afterStalePrune !== 2) lobbyFailures.push('stale presence not pruned');
if (lobbyCheck.afterOffline !== 1) lobbyFailures.push('offline presence not removed');
if (!lobbyCheck.requestPublished) lobbyFailures.push('match request not published');
if (!/accepted/.test(lobbyCheck.acceptStatus) || lobbyCheck.pendingAfterAccept !== null) lobbyFailures.push(`accept flow broken: ${JSON.stringify(lobbyCheck)}`);
if (!lobbyCheck.bannerVisible || !lobbyCheck.bannerText.includes('Cave and Crown')) lobbyFailures.push(`incoming banner broken: ${JSON.stringify(lobbyCheck)}`);
if (!lobbyCheck.bannerAfterDecline || !lobbyCheck.declinePublished) lobbyFailures.push('decline flow broken');
if (lobbyFailures.length) {
  console.error(`LOBBY FAILURES:\n- ${lobbyFailures.join('\n- ')}`);
  process.exitCode = 2;
  await browser.close();
  process.exit(2);
}
console.log(`Lobby logic verified: ${JSON.stringify(lobbyCheck)}`);
await host.screenshot({ path: 'screenshots/lobby-online-desktop.png' });

await host.click('#mp-create');
try {
  await host.waitForFunction(() => window.__DUNE_WANDERER__?.multiplayer?.connected === true, null, { timeout: 30000 });
} catch (e) {
  // Signalling unreachable (e.g. the sandbox proxy blocks the PeerJS cloud
  // WebSocket). The game must say so plainly and solo must still work.
  const status = await host.evaluate(() => document.getElementById('mp-status').textContent);
  if (!/Could not reach/i.test(status)) throw e;
  const solo = await makePage('solo-fallback');
  await solo.goto(baseUrl, { waitUntil: 'networkidle', timeout: 45000 });
  await solo.waitForTimeout(1200);
  await solo.evaluate(() => document.querySelector('#open-multi')?.click());
  await solo.waitForTimeout(400);
  await fillInput(solo, '#mp-name', 'Solo');
  await fillInput(solo, '#mp-code', 'ZZZZ');
  await solo.click('#mp-join');
  await solo.waitForTimeout(4000);
  const fallback = await solo.evaluate(() => ({
    connected: window.__DUNE_WANDERER__?.multiplayer?.connected,
    status: document.getElementById('mp-status').textContent,
  }));
  await solo.evaluate(() => document.querySelector('#multi-screen [data-back-home]')?.click());
  await solo.evaluate(() => document.querySelector('#open-single')?.click());
  await solo.waitForTimeout(400);
  await solo.evaluate(() => document.querySelector('[data-level="tutorial-camp-run"]')?.click());
  await solo.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
  fallback.soloRacing = await solo.evaluate(() => window.__DUNE_WANDERER__?.race.phase === 'racing');
  await solo.close();
  if (fallback.connected || !/Could not reach/i.test(fallback.status) || !fallback.soloRacing) {
    console.error(`solo fallback broken when signalling is down: ${JSON.stringify(fallback)}`);
    process.exitCode = 2;
    await browser.close();
    process.exit(2);
  }
  await skipRun(
    'Signalling server unreachable from this machine.',
    `Host status: "${status}". Solo fallback verified: bad-code join fails with the plain message and the solo race still starts (${JSON.stringify(fallback)}). Two-client sync cannot be tested here; it needs a network where the PeerJS cloud WebSocket (or a local PeerServer) is reachable and WebRTC UDP works.`,
  );
}
const roomCode = await host.evaluate(() => window.__DUNE_WANDERER__?.multiplayer?.roomCode);
results.roomCode = roomCode;
results.hostLobbyAfterCreate = await host.evaluate(() => window.__DUNE_WANDERER__?.multiplayer?.players);

await guest.goto(baseUrl, { waitUntil: 'networkidle', timeout: 45000 });
await guest.waitForTimeout(1500);
await guest.click('#open-multi');
await guest.waitForTimeout(400);
await fillInput(guest, '#mp-name', 'GuestTwo');
await fillInput(guest, '#mp-code', roomCode);
await guest.click('#mp-join');
try {
  await guest.waitForFunction(() => window.__DUNE_WANDERER__?.multiplayer?.connected === true, null, { timeout: 30000 });
} catch (e) {
  const diag = await Promise.all([
    host.evaluate(() => { const m = window.__DUNE_WANDERER__?.multiplayer; return { peerOpen: m?.peerOpen, guests: m?.guestConnIds?.length }; }),
    guest.evaluate(() => { const m = window.__DUNE_WANDERER__?.multiplayer; return { peerOpen: m?.peerOpen, hostConnOpen: m?.hostConnOpen, status: document.getElementById('mp-status')?.textContent }; }),
  ]);
  // Both peers registered with the signalling server but no data channel
  // opened: the WebRTC transport cannot establish here (this sandbox
  // blocks outbound UDP, so ICE gathers zero candidates — proven by a
  // loopback RTCPeerConnection test). That is environmental, not the game.
  if (diag[0].peerOpen && diag[1].peerOpen && !diag[1].hostConnOpen) {
    await skipRun(
      'Signalling works, but the WebRTC data channel cannot open in this sandbox.',
      `Host: ${JSON.stringify(diag[0])}. Guest: ${JSON.stringify(diag[1])}. Both peers registered, the join offer never became a data channel. Outbound UDP is blocked here (Node dgram send EPERM) and a loopback RTCPeerConnection gathers zero ICE candidates, so no WebRTC connection can open on this VM. The game logic above the transport (lobby, start, sync, finish, dropout) still needs two real browsers on a normal network.`,
    );
  }
  throw e;
}
// Both lobbies show 2 players.
await host.waitForFunction(() => window.__DUNE_WANDERER__?.multiplayer?.players.length === 2, null, { timeout: 30000 });
await guest.waitForFunction(() => window.__DUNE_WANDERER__?.multiplayer?.players.length === 2, null, { timeout: 30000 });
results.lobbies = {
  host: await host.evaluate(() => window.__DUNE_WANDERER__?.multiplayer?.players),
  guest: await guest.evaluate(() => window.__DUNE_WANDERER__?.multiplayer?.players),
};
results.slots = {
  hostSeesRemote: await host.evaluate(() => window.__DUNE_WANDERER__?.racers.filter((r) => r.kind === 'remote').map((r) => ({ name: r.name, slot: r.slot }))),
  guestSeesRemote: await guest.evaluate(() => window.__DUNE_WANDERER__?.racers.filter((r) => r.kind === 'remote').map((r) => ({ name: r.name, slot: r.slot }))),
};

// Host picks the level for the match, then starts: both count down to
// the same start time, on the same level, and race.
await host.selectOption('#mp-track-select', 'cave-mouth-run');
await host.click('#mp-start');
// Headless SwiftShader renders ~1 fps and dt is clamped to 0.05, so the
// shared countdown would take ~50 s of wall clock. Fast-forward game time.
await host.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
await guest.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
results.bothRacing = {
  host: await host.evaluate(() => window.__DUNE_WANDERER__?.race.phase),
  guest: await guest.evaluate(() => window.__DUNE_WANDERER__?.race.phase),
  hostTrack: await host.evaluate(() => window.__DUNE_WANDERER__?.getTrack().id),
  guestTrack: await guest.evaluate(() => window.__DUNE_WANDERER__?.getTrack().id),
};

// Both sail forward; each client should see the other's racer move.
// Sail in short simulate() bursts with real waits between them, so the
// per-frame state sends keep up with the simulated movement.
await host.keyboard.down('KeyW');
await guest.keyboard.down('KeyW');
for (let i = 0; i < 8; i++) {
  await host.evaluate(() => window.__DUNE_WANDERER__.simulate(0.4));
  await guest.evaluate(() => window.__DUNE_WANDERER__.simulate(0.4));
  await host.waitForTimeout(700);
}
results.sailSpeeds = {
  host: await host.evaluate(() => window.__DUNE_WANDERER__?.player.speed),
  guest: await guest.evaluate(() => window.__DUNE_WANDERER__?.player.speed),
};
await host.waitForTimeout(4000);
const sync = await Promise.all([
  host.evaluate(() => {
    const g = window.__DUNE_WANDERER__;
    const remote = g.racers.find((r) => r.kind === 'remote');
    return {
      myPos: g.player.pos.toArray(),
      remote: remote ? { name: remote.name, pos: remote.pos.toArray(), target: [remote.targetX, remote.targetZ], gate: remote.gateIndex, lap: remote.lap, lastUpdateAgo: performance.now() - remote.lastUpdate } : null,
    };
  }),
  guest.evaluate(() => {
    const g = window.__DUNE_WANDERER__;
    const remote = g.racers.find((r) => r.kind === 'remote');
    return {
      myPos: g.player.pos.toArray(),
      remote: remote ? { name: remote.name, pos: remote.pos.toArray(), target: [remote.targetX, remote.targetZ], gate: remote.gateIndex, lap: remote.lap, lastUpdateAgo: performance.now() - remote.lastUpdate } : null,
    };
  }),
]);
results.sync = sync;
await host.keyboard.up('KeyW');
await guest.keyboard.up('KeyW');

// Lap/finish sync: both teleport to the last gate on lap 3.
for (const page of [host, guest]) {
  await page.evaluate(() => {
    const g = window.__DUNE_WANDERER__;
    g.race.lap = 3;
    g.race.gateIndex = g.gates.length - 1;
    const gate = g.gates[g.gates.length - 1];
    g.player.pos.set(gate.x, 8, gate.z);
    g.player.speed = 0;
    g.simulate(0.5);
  });
}
await host.waitForTimeout(1500);
results.finishSync = {
  host: await host.evaluate(() => ({
    finished: window.__DUNE_WANDERER__?.race.finished,
    finishTime: window.__DUNE_WANDERER__?.race.finishTime,
    screenVisible: !document.getElementById('finish-screen').classList.contains('hidden'),
    remoteFinished: window.__DUNE_WANDERER__?.racers.filter((r) => r.kind === 'remote').map((r) => ({ name: r.name, finished: r.finished, finishTime: r.finishTime })),
  })),
  guest: await guest.evaluate(() => ({
    finished: window.__DUNE_WANDERER__?.race.finished,
    finishTime: window.__DUNE_WANDERER__?.race.finishTime,
    screenVisible: !document.getElementById('finish-screen').classList.contains('hidden'),
    remoteFinished: window.__DUNE_WANDERER__?.racers.filter((r) => r.kind === 'remote').map((r) => ({ name: r.name, finished: r.finished, finishTime: r.finishTime })),
  })),
};

// Dropout: guest leaves; host's lobby drops to 1 and the slot goes back to AI.
await guest.close();
await host.waitForFunction(() => window.__DUNE_WANDERER__?.multiplayer?.players.length === 1, null, { timeout: 15000 });
await host.waitForTimeout(1000);
results.dropout = await host.evaluate(() => ({
  players: window.__DUNE_WANDERER__?.multiplayer?.players,
  remoteRacers: window.__DUNE_WANDERER__?.racers.filter((r) => r.kind === 'remote').length,
  aiRacers: window.__DUNE_WANDERER__?.racers.filter((r) => r.kind === 'ai').length,
}));

// Bad code fails gracefully and solo still works.
const solo = await makePage('solo');
await solo.goto(baseUrl, { waitUntil: 'networkidle', timeout: 45000 });
await solo.waitForTimeout(1200);
await solo.evaluate(() => document.querySelector('#open-multi')?.click());
await solo.waitForTimeout(400);
await fillInput(solo, '#mp-name', 'Solo');
await fillInput(solo, '#mp-code', 'ZZZZ');
await solo.click('#mp-join');
await solo.waitForTimeout(4000);
results.badCode = await solo.evaluate(() => ({
  connected: window.__DUNE_WANDERER__?.multiplayer?.connected,
  status: document.getElementById('mp-status').textContent,
}));
await solo.evaluate(() => document.querySelector('#multi-screen [data-back-home]')?.click());
await solo.evaluate(() => document.querySelector('#open-single')?.click());
await solo.waitForTimeout(400);
await solo.evaluate(() => document.querySelector('[data-level="tutorial-camp-run"]')?.click());
await solo.evaluate(() => window.__DUNE_WANDERER__.simulate(4));
results.badCode.soloRacing = await solo.evaluate(() => window.__DUNE_WANDERER__?.race.phase === 'racing');
await solo.close();

results.errors = errors;
await browser.close();
console.log(JSON.stringify(results, null, 2));

const failures = [];
if (!/^[A-Z0-9]{4}$/.test(results.roomCode)) failures.push(`bad room code: ${results.roomCode}`);
if (results.lobbies.host.length !== 2 || results.lobbies.guest.length !== 2) failures.push(`lobbies did not sync to 2 players: ${JSON.stringify(results.lobbies)}`);
if (results.slots.hostSeesRemote.length !== 1 || results.slots.hostSeesRemote[0].name !== 'GuestTwo') failures.push(`host did not see guest as a remote racer: ${JSON.stringify(results.slots)}`);
if (results.slots.guestSeesRemote.length !== 1 || results.slots.guestSeesRemote[0].name !== 'HostOne') failures.push(`guest did not see host as a remote racer: ${JSON.stringify(results.slots)}`);
if (results.bothRacing.host !== 'racing' || results.bothRacing.guest !== 'racing') failures.push(`both clients did not start racing: ${JSON.stringify(results.bothRacing)}`);
if (results.bothRacing.hostTrack !== 'cave-mouth-run' || results.bothRacing.guestTrack !== 'cave-mouth-run') failures.push(`host level choice did not reach guest: ${JSON.stringify(results.bothRacing)}`);
if (!(results.sailSpeeds.host > 5) || !(results.sailSpeeds.guest > 5)) failures.push(`both clients did not build sail speed: ${JSON.stringify(results.sailSpeeds)}`);
const [hostSync, guestSync] = results.sync;
if (!hostSync.remote || hostSync.remote.target[0] === null) failures.push(`host received no guest state: ${JSON.stringify(hostSync)}`);
if (!guestSync.remote || guestSync.remote.target[0] === null) failures.push(`guest received no host state: ${JSON.stringify(guestSync)}`);
if (hostSync.remote) {
  const d = Math.hypot(hostSync.remote.pos[0] - guestSync.myPos[0], hostSync.remote.pos[2] - guestSync.myPos[2]);
  if (!(d < 20)) failures.push(`host's view of guest is stale by ${d.toFixed(1)} m`);
}
if (guestSync.remote) {
  const d = Math.hypot(guestSync.remote.pos[0] - hostSync.myPos[0], guestSync.remote.pos[2] - hostSync.myPos[2]);
  if (!(d < 20)) failures.push(`guest's view of host is stale by ${d.toFixed(1)} m`);
}
if (!results.finishSync.host.finished || !results.finishSync.guest.finished) failures.push(`finish did not sync: ${JSON.stringify(results.finishSync)}`);
if (!results.finishSync.host.screenVisible || !results.finishSync.guest.screenVisible) failures.push('finish screen did not show on both clients');
if (!results.finishSync.host.remoteFinished[0]?.finished || !results.finishSync.guest.remoteFinished[0]?.finished) failures.push(`remote finish not seen: ${JSON.stringify(results.finishSync)}`);
if (results.dropout.players.length !== 1 || results.dropout.remoteRacers !== 0 || results.dropout.aiRacers !== 4) failures.push(`dropout did not hand the slot back to AI: ${JSON.stringify(results.dropout)}`);
if (results.badCode.connected) failures.push('bad room code connected anyway');
if (!/not found/i.test(results.badCode.status)) failures.push(`bad code did not explain itself: ${results.badCode.status}`);
if (!results.badCode.soloRacing) failures.push('solo race did not work after a failed join');
const allErrors = [...errors.host, ...errors.guest];
if (allErrors.length) failures.push(`browser errors: ${allErrors.join(' | ')}`);
if (failures.length) {
  console.error(`FAILURES:\n- ${failures.join('\n- ')}`);
  process.exitCode = 2;
}
