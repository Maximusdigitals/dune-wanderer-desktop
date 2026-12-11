# Dune Wanderer Desktop

Desktop-only OpenGame submission version. Gameplay is synced from the mobile playtest version; this copy contains keyboard and mouse controls only.

An open-world desert action RPG vertical slice for OpenGame Game Jam #1. You are a sandman surfing rolling dunes on a wind-powered board with a sail and a small catapult. Fetch water from oases, deliver it to camp, and beware: one oasis is a mimic with teeth.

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
- **Mouse:** move the aim point; only a small gold ring marks it, with no trajectory curve
- **Left click / hold or Space / hold:** rapid straight stone shots, one-two rhythm
- **Right click / hold:** straight fire-pot shots
- **Shift:** gust dash / dodge
- **E:** fetch water, deliver water, talk to Keeper Sef, rest and resupply
- **Q:** quest log and character sheet with stats, side missions, and relics
- **Esc:** pause
- **M:** mute

Release **W** to coast. Hold **S** to brake near an oasis, then press **E** to fetch water.


## Current slice

- One large bounded desert region (205-unit radius) with procedural rolling dunes, blue sky, bright sun, wind-blown sand, distant mesas, rocks, cacti, bones, palms, ruins, a watchtower, camp, two oases, an outpost, glass dunes, a stranded traveler, and three sand caves.
- Sand-sail movement with steering tilt, slope acceleration, wind gusts, braking, gust dash, airtime off crests, landing feedback, crashes, and sand spray.
- Water quest chain: fetch from Sun Oasis, deliver to camp, investigate Mirage Oasis, survive the giant sandworm trap oasis, fetch revealed water, and deliver it home.
- Straight, fast stone and fire-pot shots with hold-to-fire, finite ammo, stone clump pickups, damage numbers, stun/knockback effects, XP, score, and level-up choices.
- RPG layer: visible sail, handling, weapon, health, XP, and water-capacity stats that affect play; sail, board, and weapon upgrades with before and after values; quest log; Keeper Sef camp NPC; named relics from caves, side missions, and the sandworm boss; enemy loot.
- Three oases, one of them a trap: fetching from Mirage Oasis closes the pool shut and erupts a giant sandworm. Sun Oasis and Palm Oasis are safe.
- Encounters are territorial: sand maws, dune raptors, buzzards only aggro when close; the giant sandworm erupts when you try to fetch from its trap oasis, then leashes if you escape, then leash, return to their zones, and calm down if you escape. Only a hidden random minority of identical-looking cacti shoot, and only in range. Roaming tornadoes pull or throw the board.
- Optional side missions: collect 3 sun shards, collect 3 glass shards at Glass Dunes, recover the Whisper Cave relic, give supplies to the stranded traveler, pass through 3 wind rings, and ride 2 tornadoes. Each grants a named relic with a real stat effect.
- Start screen, compact transparent corner HUD, slim compass, small minimap, quest tracker, pause, restart, death/respawn, and quest-complete state. First-minute help: a gold marker over Keeper Sef, a still-at-camp prompt after 14 seconds, and a brake prompt on the approach to Sun Oasis.
- Performance-conscious instancing for rocks, cacti, dry grass, bones, and clouds; pixel ratio capped at 1.5, 1024 shadow map, cached terrain heightfield, dormant sand maws hidden until they wake, small-decor shadow culling, and resize handling.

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

- Add more water routes and camps so deliveries become a longer campaign.
- Add a second mimic variant and a buried ruin interior.
- Tune monster spawn rates and shooting feel from playtests.
- Add controller support only if it does not compromise the desktop mouse/keyboard design.
