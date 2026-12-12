# Dune Wanderer Desktop

Desktop-only OpenGame submission version. Gameplay is synced from the mobile playtest version; this copy contains keyboard controls only.

A third-person leveling desert racing game for OpenGame Game Jam #1. You are a sandman surfing rolling dunes on a wind-powered board with a sail, camera behind the sail. The home screen is minimal: Single Player and Multiplayer. Single Player starts with a tutorial, then 10 levels of increasing difficulty, each a different dune circuit (oasis water run, bone field slalom, ruins tight turns, cave mouth run, glass dunes sprint, watchtower spiral, tornado plain, ridge climb, cave and crown, storm grand final). Finish a race to pass the level and unlock the next; progress is saved on the device and unlocked levels can be replayed. Multiplayer is a deeper zone: see who is online in the free public lobby, request a match, or join with a room code, with AI rivals filling empty slots.

## Run locally

```bash
npm install
npm run dev
```

Open the local Vite URL shown in the terminal.

## Build

```bash
npm run build
npm run preview
```

The production build is a static Vite site in `dist/`.

## Controls

- **W or Up:** hold to sail faster
- **A / D or Left / Right:** steer left / right and tilt the board
- **S or Down:** brake
- **Camera:** third person, behind the character and sail, follows on its own
- **Steering sensitivity:** slider on the home and pause screens (40% gentle to 180% sharp, default 75%, saved)
- **Shift:** boost (gust dash, 2.15 s recharge)
- **R:** restart after finishing
- **Esc:** pause
- **M:** mute

Release **W** to coast. Pass every gold gate in order. The next gate is marked with a gold diamond, a compass marker, and the minimap. Wrong way shows a warning; the gate stays open until you pass it. Hazards (rocks, spike cacti, tornadoes, sand maws, buzzards) slow you down, they never end the race. Blue tailwind rings push you faster.

## Race online: real multiplayer, free

No account, no paid server. The game uses peer-to-peer WebRTC through the free PeerJS cloud (0.peerjs.com) for signalling only; race data flows directly between players.

- **Create room:** type your name, tap Create room, share the 4-letter code.
- **Join:** type your name and the code, tap Join.
- The host sees the lobby and taps Start race and everyone counts down to the same start time.
- Positions, heading, speed, gate, lap and finish sync at 10 Hz; remote racers are interpolated locally.
- AI rivals fill every slot a real player does not take. If a player drops out mid-race, AI takes over their sail and the race goes on.
- Up to 5 racers in a room (you + 4).

If the free lobby server is down, room create/join fails with a plain message and solo racing with AI rivals still works. See `src/multiplayer.js` for the limits.


## Current slice

- One large bounded desert region (205-unit radius) with procedural rolling dunes, blue sky, bright sun, wind-blown sand, distant mesas, rocks, cacti, bones, palms, ruins, a watchtower, camp, three oases, an outpost, glass dunes, and three sand caves.
- Tutorial plus 10 levels, each a different marked circuit through the landmarks with a packed darker-sand track ribbon following the circuit (carved banks, cream edge lines, stone edging, marker posts with pennants and rope lines, painted direction chevrons), a checkered start/finish line, gold gate rings, flags, a next-gate diamond, compass marker, minimap circuit, and live standings. Locked levels are shown locked in the Single Player zone; finishing a race unlocks the next.
- 1 to 3 laps by level, race timer, lap times, best lap, live position, wrong-way warning, and a finish screen with total time, rank, and next-level unlock.
- 4 AI sand-sail rivals with gentle rubber-banding, visible ahead/behind, overtaking matters.
- Sand-sail movement with steering tilt, slope acceleration, wind gusts, braking, boost, tailwind zones, airtime off crests, landing feedback, crashes, and sand spray.
- Genuine recorded sound: real desert-wind and gust field recordings loop under the race (wind and sand spray rise with speed), with recorded splash, thud, landing crunch and musical gate/countdown/finish hits. No synthesized beeps. Mute with M.
- Racing hazards only: rocks and ruin blocks slow you on a crash, a hidden minority of identical-looking cacti shoot spikes, roaming tornadoes pull or throw the board, sand maws burst from the sand and slow you, buzzards circle overhead and buffet you on a dive.
- Minimal home screen (Single Player, Multiplayer, sensitivity), Single Player level zone, Multiplayer lobby zone, compact transparent corner HUD, slim compass, small minimap, pause, restart, countdown, and finish state. Third-person chase camera behind the character and sail, zoomed out, sail visible.
- Online multiplayer over free PeerJS cloud signalling (see above).
- Performance-conscious instancing for rocks, cacti, dry grass, bones, clouds, gates and rival sails; pixel ratio capped at 1.5, 1024 shadow map, cached terrain heightfield, dormant sand maws hidden until they wake, small-decor shadow culling, and resize handling.

## Sound credits

All sound effects are CC0 (public domain) recordings, trimmed, looped and loudness-matched, embedded as base64 MP3 text in `src/audio-data.js` so the static build needs no binary uploads:

- Wind, sand spray and tornado: "Dry Wind Gusts" field recording by craigsmith, Freesound sound 438869, CC0. https://freesound.org/people/craigsmith/sounds/438869/
- Boost gust: "wind_gust_short" by sqeeeek, Freesound sound 381853, CC0. https://freesound.org/people/sqeeeek/sounds/381853/
- Oasis splash: "SPLASH" by qubodup, Freesound sound 212143, CC0. https://freesound.org/people/qubodup/sounds/212143/
- Collision thuds, landing crunch, gate, countdown, go, finish, growl and scratch: Kenney Impact Sounds, Interface Sounds, Music Jingles and RPG Audio packs, CC0. https://kenney.nl/assets

CC0 does not require credit; it is given anyway.

## Desktop submission sync

This is the mobile playtest source of truth. The separate `dune-wanderer-desktop` copy is the OpenGame submission version with keyboard and mouse controls only. After every gameplay edit here, run:

```bash
node ../sync-dune-wanderer-desktop.mjs
```

Then build and verify the desktop copy. See `../SYNC.md` for the full workflow. Push either repository only after Maxwell approves.

## Sync workflow

This directory is generated from `../dune-wanderer`, the mobile playtest source of truth. After every gameplay edit there, run:

```bash
node ../sync-dune-wanderer-desktop.mjs
npm run build
npm run verify:desktop
npm run verify:gameplay
```

The sync copies gameplay and strips the touch-control layer. Do not hand-edit synced gameplay files here; make gameplay changes in the mobile source, then sync again. Push either repository only after Maxwell approves.

## Next steps

- Tune rival speeds and rubber-banding from playtests.
- Add a second circuit or reverse direction.
- Tune boost recharge and tailwind placement from race times.
- Add controller support only if it does not compromise the desktop keyboard design.
