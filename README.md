# emberwick-turning-maze-v2

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/alpha-hit/emberwick-turning-maze-v2/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/alpha-hit/emberwick-turning-maze-v2/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

**Emberwick — The Bellbound Maze.** You are the lantern keeper. Grab every
🗝 sun key, escape through the ember door — but every bell toll **flips the
iron gates** (open ways slam shut, sealed ways grind open) while the horned
**Warden** hunts you by the shortest path, its next steps telegraphed as red
dots. The whole maze is always in view: no fog, no camera, no guessing
where the goal is — a compass chevron points at it, and a dash lets you
slip straight through the hunter.

## The game

- **The bell flips the maze** — turning gates (⟳) invert at every toll.
  A draining bell bar and a 2-second warning (gates shudder, banner,
  heartbeat) tell you it's coming; a gate never slams on top of anyone.
  Every level is *proven* solvable with all gates shut **and** all gates
  open: the bell reroutes you, it never traps you.
- **The Warden hunts by shortest path** — BFS re-planning four times a
  second, respecting shut gates, faster every descent, with its next six
  steps drawn as shrinking red dots so the chase is fair and readable.
  Two Wardens from level 5. Three hearts; a catch sends you back to the
  entrance, keys in hand.
- **Dash** — Space for a burst of speed with afterimages and brief
  invulnerability: dash *through* the Warden when cornered (2s cooldown,
  shown in the HUD).
- **Six seeded descents** — The Gatehouse, Cinder Rows, The Bell Vaults,
  Ashen Galleries, The Twin Wardens, Heart of Emberwick. Each has its own
  palette; bigger mazes, more keys and gates, a faster bell. Same maze
  every run: learn it, then outrun it. Level-select buttons included.
- **Score attack** — sun keys +250, ember shards +50, time + heart bonuses,
  1–3 star ratings, a lantern hint trail (H) for −25.
- **Juice** — fast movement with buffered turns, lane assist and corner
  sliding, particles, floating score text, screen shake at the toll,
  synthesized WebAudio (cast-bell partials, keys, heartbeat), pause /
  restart / mute, swipe + tap-to-dash + on-screen pad for touch.

Controls: **WASD / arrow keys** move · **Space** dash · **H** hint ·
**P** pause · **R** restart level · **M** mute · swipe or pad on touch.

## Screenshots

![Title screen over the fully-visible maze](screenshots/1-title.png)
![In the maze: keys, hint trail, turning gates, Warden telegraph dots](screenshots/2-play.png)
![The bell is about to toll — gates will flip](screenshots/3-bell.png)
![Level escaped with a 3-star rating](screenshots/4-clear.png)

## Run it

```sh
node serve.ts
# then open http://localhost:8124/ in a desktop browser
```

No build step, no dependencies, no network: `game/` is plain HTML/CSS/JS.
`node main.ts` (with `MAKEFUN_OUTPUT_DIR` set) assembles the hand-in bundle
of game + screenshots + `dossier.json`. Add `?autotest=1` to the URL to run
the built-in playtest (an autopilot collects every key, exits, gets caught,
tolls the bell) or `?shot=title|play|bell|clear` for the staged screenshot
scenes.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
