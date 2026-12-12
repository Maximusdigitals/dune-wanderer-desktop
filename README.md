# Dune Wanderer Desktop

Desktop-only OpenGame submission version. Gameplay is synced from the mobile playtest version; this copy contains keyboard and mouse controls only.

A first-person desert racing game for OpenGame Game Jam #1. You are a sandman surfing rolling dunes on a wind-powered board with a sail. Race three dune tracks — Oasis Loop (easy), Cave and Crown (technical) and Storm Grand Prix (hard) — each with its own layout, obstacle course of ramps, slaloms, boost pads and narrow posts, 3 laps and 4 AI rivals. See who is online in the free public lobby, request a match, or join with a room code. No quests, no XP, no boss: just speed, wind, and the dunes.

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
- **Mouse:** look around (first person, click to lock)
- **Shift:** boost (gust dash, 2.15 s recharge)
- **R:** restart after finishing
- **Esc:** pause
- **M:** mute

Release **W** to coast. Pass every gold gate in order — the next gate is marked with a gold diamond, a compass marker, and the minimap. Wrong way shows a warning; the gate stays open until you pass it. Hazards (rocks, spike cacti, tornadoes, sand maws, buzzards) slow you down, they never end the race. Blue tailwind rings push you faster.

## Race online — real multiplayer, free

No account, no paid server. The game uses peer-to-peer WebRTC through the free PeerJS cloud (0.peerjs.com) for signalling only; race data flows directly between players.

- **Create room:** type your name, tap Create room, share the 4-letter code.
- **Join:** type your name and the code, tap Join.
- The host sees the lobby and taps Start race — everyone counts down to the same start time.
- Positions, heading, speed, gate, lap and finish sync at 10 Hz; remote racers are interpolated locally.
- AI rivals fill every slot a real player does not take. If a player drops out mid-race, AI takes over their sail and the race goes on.
- Up to 5 racers in a room (you + 4).

If the free lobby server is down, room create/join fails with a plain message and solo racing with AI rivals still works. See `src/multiplayer.js` for the limits.


## Current slice

- One large bounded desert region (205-unit radius) with procedural rolling dunes, blue sky, bright sun, wind-blown sand, distant mesas, rocks, cacti, bones, palms, ruins, a watchtower, camp, three oases, an outpost, glass dunes, and three sand caves.
- A marked 14-gate circuit through the landmarks, with a checkered start/finish line, gold gate rings, flags, a next-gate diamond, compass marker, minimap circuit, and live standings.
- 3 laps, race timer, lap times, best lap, live position, wrong-way warning, and a finish screen with total time and rank.
- 4 AI sand-sail rivals with gentle rubber-banding, visible ahead/behind, overtaking matters.
- Sand-sail movement with steering tilt, slope acceleration, wind gusts, braking, boost, tailwind zones, airtime off crests, landing feedback, crashes, and sand spray.
- Racing hazards only: rocks and ruin blocks slow you on a crash, a hidden minority of identical-looking cacti shoot spikes, roaming tornadoes pull or throw the board, sand maws burst from the sand and slow you, buzzards circle overhead and buffet you on a dive.
- Start screen, compact transparent corner HUD, slim compass, small minimap, pause, restart, countdown, and finish state. First-person view with the sail hidden while racing so the screen stays clear.
- Online multiplayer over free PeerJS cloud signalling (see above).
- Performance-conscious instancing for rocks, cacti, dry grass, bones, clouds, gates and rival sails; pixel ratio capped at 1.5, 1024 shadow map, cached terrain heightfield, dormant sand maws hidden until they wake, small-decor shadow culling, and resize handling.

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
- Add controller support only if it does not compromise the desktop mouse/keyboard design.
