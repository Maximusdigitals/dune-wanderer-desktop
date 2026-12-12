# Dune Wanderer Desktop

Desktop-only OpenGame submission version. Gameplay is synced from the mobile playtest version; this copy contains keyboard controls only.

A third-person leveling desert runner game for OpenGame Game Jam #1. You are a sandman surfing rolling dunes on a wind-powered board with a sail, camera behind the sail. The wanderer runs forward on his own along a straight track with gentle bends: change lane, jump obstacles, hit ramps, fly through gold rings, grab gold sun shards. Long straights with wide gentle bends, no laps, no tight circuits. The home screen is minimal: Single Player and Multiplayer. Single Player starts with a tutorial, then 10 levels of increasing difficulty, each a different long linear route through the landmarks (oasis run, bone field dash, ruins sprint, cave mouth run, glass dunes sprint, watchtower run, tornado plain, ridge descent, cave and crown, storm final). The tutorial runs about 35 seconds, later levels about 50 to 75 seconds. Finish a run to pass the level and unlock the next; rank, grade and score come from time, shards and rings. Progress is saved on the device and unlocked levels can be replayed. Multiplayer is a deeper zone: see who is online in the free public lobby, request a match, or join with a room code, with AI rivals filling empty slots.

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

You run forward on your own and speed builds through the level. Three lanes.

- **A / D or Left / Right:** change lane left / right
- **Space:** jump (ramps launch you higher)
- **Hold Shift or W / Up:** boost while held, drains the boost meter
- **S or Down:** slam down fast to land sooner
- **Camera:** third person, behind the character and sail, follows on its own
- **Sensitivity:** slider on the home and pause screens (40% gentle to 180% sharp, default 75%, saved)
- **R:** restart after finishing
- **Esc:** pause
- **M:** mute

This is a clean racing game: no enemies on the track and cacti never shoot. Ramps launch you into shard arcs and gold rings; flying through a ring refills boost and bursts your speed. Barrier rows always leave an open lane. Hitting a barrier, post or sand pit stumbles you and costs speed, never a life. In later levels a sand maw may erupt beside the track as a jump scare; it is visual only and never blocks the run. The finish line ends the level.

## Race online: real multiplayer, free

No account, no paid server. The game uses peer-to-peer WebRTC through the free PeerJS cloud (0.peerjs.com) for signalling only; race data flows directly between players.

- **Create room:** type your name, tap Create room, share the 4-letter code.
- **Join:** type your name and the code, tap Join.
- The host sees the lobby and taps Start race and everyone counts down to the same start time.
- Positions, heading, speed, distance along the route, lane and finish sync at 10 Hz; remote racers are interpolated locally.
- AI rivals fill every slot a real player does not take. If a player drops out mid-race, AI takes over their sail and the race goes on.
- Up to 5 racers in a room (you + 4).

If the free lobby server is down, room create/join fails with a plain message and solo racing with AI rivals still works. See `src/multiplayer.js` for the limits.


## Current slice

- One large bounded desert region (205-unit radius) with procedural rolling dunes, blue sky, bright sun, wind-blown sand, distant mesas, rocks, cacti, bones, palms, ruins, a watchtower, camp, three oases, an outpost, glass dunes, and three sand caves.
- Tutorial plus 10 levels, each a different long linear route (about 660 m to 1720 m) through the landmarks with a packed darker-sand track ribbon (carved banks, cream edge lines, stone edging, accent-coloured marker posts with pennants and rope lines, painted direction chevrons), checkered start and finish lines, a finish diamond, compass marker, minimap route, and live standings. Scenery that would sit on the racing line is hidden per level so the track stays clean. Locked levels are shown locked in the Single Player zone; finishing a run unlocks the next.
- Auto-forward three-lane running with speed building smoothly through the level, spring-smoothed lane changes, held boost with a meter, jumping, frequent ramps and ramp chains, aerial gold rings, shard arcs, sand-pit gaps, barrier rows with an open lane, rare narrow posts and tornado crossings, and a rare off-track jump-scare eruption in later levels. No track enemies, cacti never shoot. Obstacles stumble, never kill.
- Finish screen with time, rank, grade (S/A/B/C), score, shards, rings and next-level unlock.
- 4 AI sand-sail rivals running the same route with gentle rubber-banding, visible ahead and behind.
- Genuine recorded sound: real desert-wind and gust field recordings loop under the run (wind and sand spray rise with speed), with recorded splash, thud, landing crunch and musical countdown/finish hits, plus jump, collect, ring, scare and stumble voices from the same CC0 set. No synthesized beeps. Mute with M.
- Minimal home screen (Single Player, Multiplayer, sensitivity), Single Player level zone, Multiplayer lobby zone, compact transparent corner HUD with boost meter, slim compass, small minimap, pause, restart, countdown, and finish state. Third-person chase camera behind the character and sail, zoomed out, sail visible.
- Online multiplayer over free PeerJS cloud signalling (see above).
- Performance-conscious instancing for rocks, cacti, dry grass, bones, clouds, track obstacles, rings, shards and rival sails; only nearby obstacle instances animate, pixel ratio capped at 1.5, 1024 shadow map, cached terrain heightfield, small-decor shadow culling, and resize handling.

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
