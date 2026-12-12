// Proof capture: track select, lobby online list + match request, and
// each track's obstacle course. Real renders; game time advanced with
// simulate(). Online players are injected through the lobby test seam
// because this sandbox blocks the public broker socket.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const url = process.argv[2] || 'http://127.0.0.1:4173/';
const frameDir = '/tmp/tracks-frames';
const candidates = [
  process.env.CHROMIUM_PATH,
  `${process.env.HOME}/.cache/ms-playwright/chromium-1187/chrome-linux/chrome`,
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell`,
].filter(Boolean);
const executablePath = candidates.find((c) => fs.existsSync(c));
if (!executablePath) throw new Error('No Chromium executable found.');
fs.rmSync(frameDir, { recursive: true, force: true });
fs.mkdirSync(frameDir, { recursive: true });

const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (err) => errors.push(err.message));
await page.goto(url, { waitUntil: 'networkidle', timeout: 45000 });
await page.waitForTimeout(1800);

let frame = 0;
const snap = async (path) => {
  await page.screenshot({ path: path || `${frameDir}/f${String(frame).padStart(3, '0')}.png` });
  if (!path) frame++;
};

// Track select + lobby with online players and an incoming request.
await page.evaluate(() => {
  const g = window.__DUNE_WANDERER__;
  document.getElementById('mp-name').value = 'Maxwell';
  g.lobby._setTransportForTest({ send: () => {} });
  g.lobby._inject('dune-wanderer/lobby/presence/aaa111', { id: 'aaa111', name: 'Zainab', track: 'oasis-loop', status: 'online' });
  g.lobby._inject('dune-wanderer/lobby/presence/bbb222', { id: 'bbb222', name: 'Tunde', track: 'storm-grand-prix', status: 'online' });
  g.lobby._inject(`dune-wanderer/lobby/req/${g.lobby.myId}`, { type: 'request', reqId: 'cap1', fromId: 'aaa111', fromName: 'Zainab', code: 'WXYZ', track: 'cave-and-crown' });
  document.getElementById('online-box').scrollIntoView();
});
await page.waitForTimeout(500);
await snap('screenshots/lobby-online-desktop.png');
await snap(); await snap();
await page.evaluate(() => document.getElementById('match-decline').click());

// Each track: select, start, sail toward first obstacles.
for (const trackId of ['oasis-loop', 'cave-and-crown', 'storm-grand-prix']) {
  await page.evaluate((id) => {
    const g = window.__DUNE_WANDERER__;
    document.getElementById('start-screen').classList.remove('hidden');
    document.getElementById('finish-screen').classList.add('hidden');
    g.selectTrack(id);
    g.startGame();
    g.simulate(4);
    // Stage just before a ramp on the racing line, at speed.
    const ramp = g.getObstacles().find((o) => o.type === 'ramp');
    g.player.pos.set(ramp.x - Math.sin(ramp.heading) * 26, 8, ramp.z - Math.cos(ramp.heading) * 26);
    g.player.heading = ramp.heading;
    g.player.speed = 22;
  }, trackId);
  await page.keyboard.down('KeyW');
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => window.__DUNE_WANDERER__.simulate(0.45));
    await snap();
  }
  await page.keyboard.up('KeyW');
  await snap(`screenshots/track-${trackId}.png`);
  await page.evaluate(() => { window.__DUNE_WANDERER__.state.mode = 'start'; });
}

await browser.close();
execSync(`ffmpeg -y -framerate 4 -i ${frameDir}/f%03d.png -c:v libx264 -pix_fmt yuv420p -vf scale=960:600 screenshots/tracks-lobby-clip.mp4`, { stdio: 'pipe' });
console.log(JSON.stringify({ frames: frame, errors }));
if (errors.length) process.exitCode = 2;
