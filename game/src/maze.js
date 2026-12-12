// Emberwick — Bellbound Maze (v2): seeded maze generation + pathfinding.
//
// Round-2 redesign notes (why this file looks the way it does):
// The round-1 entry hid the maze under lantern fog, so its screenshots were
// mostly black and the goal/hook never read at a glance. Three directions
// were considered for the polish:
//   A. Bright, fully-visible maze, big characters, telegraphed hunter.
//   B. Keep fog but widen the lantern radius (still screenshot-hostile).
//   C. Neon wireframe maze (readable, but generic next to other entries).
// Direction A won: the whole maze fits on one screen, every actor and goal
// is large and colour-coded, and the bell-gates + pathfinding Warden hook
// is visible in a single still frame.
//
// This module is pure logic (no DOM): a seeded PRNG, recursive-backtracker
// maze carving with braiding (loops, so the hunter can be dodged), BFS
// shortest paths, and level assembly that is *proven* fair: every level
// must be solvable with all turning gates shut AND with all gates open, so
// a bell toll can reroute the player but can never trap them.

'use strict';

// ---------------------------------------------------------------- PRNG ----
// mulberry32: tiny deterministic generator; same seed -> same maze, always.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ------------------------------------------------------------ level data --
// Six descents. Sizes stay small enough that the ENTIRE maze is on screen
// at once (the big round-2 readability fix): no camera, no fog, no minimap
// needed to understand where you are. Difficulty comes from more keys,
// more gates, a faster bell, a quicker Warden, and a second Warden late.
const LEVELS = [
  { name: 'The Gatehouse',   w: 15, h: 11, keys: 2, gates: 2, shards: 8,  bell: 16, time: 150, warden: 2.55, wardens: 1, braid: 0.10, seed: 1201,
    sky: ['#2b1b4d', '#4a2566'], wall: '#7b5ea7', wallTop: '#a586d6', floorA: '#3d2c5e', floorB: '#46346a' },
  { name: 'Cinder Rows',     w: 17, h: 11, keys: 2, gates: 3, shards: 10, bell: 14, time: 160, warden: 2.85, wardens: 1, braid: 0.12, seed: 2402,
    sky: ['#3a1408', '#5e2410'], wall: '#a85b32', wallTop: '#d98a4e', floorA: '#4d2a18', floorB: '#58321e' },
  { name: 'The Bell Vaults', w: 17, h: 13, keys: 3, gates: 4, shards: 12, bell: 13, time: 180, warden: 3.10, wardens: 1, braid: 0.14, seed: 3603,
    sky: ['#0d2b3a', '#14495e'], wall: '#2e7d8f', wallTop: '#4fb3c9', floorA: '#173d4d', floorB: '#1c4657' },
  { name: 'Ashen Galleries', w: 19, h: 13, keys: 3, gates: 5, shards: 14, bell: 12, time: 200, warden: 3.35, wardens: 1, braid: 0.16, seed: 4804,
    sky: ['#241a2e', '#3c2a4d'], wall: '#8a6fae', wallTop: '#b79ad9', floorA: '#322544', floorB: '#3a2c4f' },
  { name: 'The Twin Wardens', w: 19, h: 13, keys: 3, gates: 5, shards: 14, bell: 12, time: 210, warden: 3.15, wardens: 2, braid: 0.18, seed: 6005,
    sky: ['#2e0f1e', '#4d1832'], wall: '#a83e6b', wallTop: '#d96b97', floorA: '#421a2e', floorB: '#4b2036' },
  { name: 'Heart of Emberwick', w: 21, h: 13, keys: 4, gates: 6, shards: 16, bell: 11, time: 240, warden: 3.55, wardens: 2, braid: 0.20, seed: 7206,
    sky: ['#191038', '#2c1c5e'], wall: '#6a54c9', wallTop: '#9785e8', floorA: '#2a2060', floorB: '#32276c' },
];

const DIRS = [
  { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 },
];

const key2 = (x, y) => x + ',' + y;

// ------------------------------------------------------------- carving ----
// Grid of tiles: 1 = wall, 0 = floor. Carve on odd coordinates, then braid:
// knock through a fraction of interior walls that separate two floors, so
// the maze has loops and route choices instead of one forced corridor.
function carveMaze(rng, w, h, braid) {
  const grid = Array.from({ length: h }, () => Array(w).fill(1));
  const stack = [{ x: 1, y: 1 }];
  grid[1][1] = 0;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = DIRS
      .map((d) => ({ x: cur.x + d.x * 2, y: cur.y + d.y * 2, wx: cur.x + d.x, wy: cur.y + d.y }))
      .filter((n) => n.x > 0 && n.y > 0 && n.x < w - 1 && n.y < h - 1 && grid[n.y][n.x] === 1);
    if (!options.length) { stack.pop(); continue; }
    const next = options[Math.floor(rng() * options.length)];
    grid[next.wy][next.wx] = 0;
    grid[next.y][next.x] = 0;
    stack.push({ x: next.x, y: next.y });
  }
  // Braid: open loops so a hunted player always has a dodge.
  const candidates = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (grid[y][x] !== 1) continue;
      const horiz = grid[y][x - 1] === 0 && grid[y][x + 1] === 0;
      const vert = grid[y - 1][x] === 0 && grid[y + 1][x] === 0;
      if (horiz !== vert) candidates.push({ x, y });
    }
  }
  shuffle(rng, candidates);
  const open = Math.floor(candidates.length * braid);
  for (let i = 0; i < open; i++) grid[candidates[i].y][candidates[i].x] = 0;
  return grid;
}

// ----------------------------------------------------------------- BFS ----
// Shortest path over floor tiles. `blocked` is a Set of "x,y" gate tiles
// currently shut. Returns array of {x,y} from (sx,sy) exclusive to target
// inclusive, or null when unreachable.
function bfsPath(grid, w, h, sx, sy, tx, ty, blocked) {
  if (sx === tx && sy === ty) return [];
  const prev = new Map();
  const seen = new Set([key2(sx, sy)]);
  const queue = [{ x: sx, y: sy }];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const d of DIRS) {
      const nx = cur.x + d.x, ny = cur.y + d.y;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (grid[ny][nx] === 1) continue;
      const k = key2(nx, ny);
      if (seen.has(k)) continue;
      if (blocked && blocked.has(k) && !(nx === tx && ny === ty)) continue;
      seen.add(k);
      prev.set(k, cur);
      if (nx === tx && ny === ty) {
        const path = [];
        let node = { x: nx, y: ny };
        while (!(node.x === sx && node.y === sy)) {
          path.push(node);
          node = prev.get(key2(node.x, node.y));
        }
        return path.reverse();
      }
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}

// Distance field from a source tile (for placing keys/exit far apart).
function bfsDistances(grid, w, h, sx, sy, blocked) {
  const dist = Array.from({ length: h }, () => Array(w).fill(-1));
  const queue = [{ x: sx, y: sy }];
  dist[sy][sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const d of DIRS) {
      const nx = cur.x + d.x, ny = cur.y + d.y;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (grid[ny][nx] === 1 || dist[ny][nx] !== -1) continue;
      if (blocked && blocked.has(key2(nx, ny))) continue;
      dist[ny][nx] = dist[cur.y][cur.x] + 1;
      queue.push({ x: nx, y: ny });
    }
  }
  return dist;
}

function floorTiles(grid, w, h) {
  const tiles = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (grid[y][x] === 0) tiles.push({ x, y });
  }
  return tiles;
}

// --------------------------------------------------------- level build ----
// Assemble one level and prove it fair. Gate placement is greedy: a gate
// is accepted only if, with ALL accepted gates shut, the player can still
// reach every key and the exit (and the same with all gates open, which is
// the plain maze). Gates prefer corridor tiles (2 floor neighbours) away
// from the start, so flipping them genuinely reroutes the run.
function buildLevel(index) {
  const spec = LEVELS[index];
  const rng = mulberry32(spec.seed);
  const { w, h } = spec;
  const grid = carveMaze(rng, w, h, spec.braid);
  const floors = floorTiles(grid, w, h);

  const start = { x: 1, y: h - 2 };
  grid[start.y][start.x] = 0;
  const fromStart = bfsDistances(grid, w, h, start.x, start.y, null);

  // Exit: the reachable floor farthest from the start (a real journey).
  let exit = start, best = -1;
  for (const t of floors) {
    const d = fromStart[t.y][t.x];
    if (d > best) { best = d; exit = t; }
  }

  // Keys: greedily far from start, exit, and each other (spread the hunt).
  const keys = [];
  const keyCandidates = shuffle(rng, floors.filter(
    (t) => fromStart[t.y][t.x] >= 6 && !(t.x === exit.x && t.y === exit.y)));
  keyCandidates.sort((a, b) => fromStart[b.y][b.x] - fromStart[a.y][a.x]);
  for (const t of keyCandidates) {
    if (keys.length >= spec.keys) break;
    const spread = keys.every((k) => Math.abs(k.x - t.x) + Math.abs(k.y - t.y) >= 6);
    if (spread) keys.push({ x: t.x, y: t.y, taken: false });
  }
  // Fallback if the spread rule starved us on a small maze.
  for (const t of keyCandidates) {
    if (keys.length >= spec.keys) break;
    if (!keys.some((k) => k.x === t.x && k.y === t.y)) keys.push({ x: t.x, y: t.y, taken: false });
  }

  const reserved = new Set([
    key2(start.x, start.y), key2(exit.x, exit.y),
    ...keys.map((k) => key2(k.x, k.y)),
  ]);

  // Turning gates, fairness-validated one at a time.
  const gates = [];
  const gateCandidates = shuffle(rng, floors.filter((t) => {
    if (reserved.has(key2(t.x, t.y))) return false;
    if (fromStart[t.y][t.x] < 4) return false;
    const neighbours = DIRS.filter((d) => grid[t.y + d.y] && grid[t.y + d.y][t.x + d.x] === 0).length;
    return neighbours === 2; // corridor tile: flipping it matters
  }));
  const solvableWith = (blocked) => {
    const dist = bfsDistances(grid, w, h, start.x, start.y, blocked);
    if (dist[exit.y][exit.x] < 0) return false;
    return keys.every((k) => dist[k.y][k.x] >= 0);
  };
  for (const t of gateCandidates) {
    if (gates.length >= spec.gates) break;
    const trial = new Set([...gates.map((g) => key2(g.x, g.y)), key2(t.x, t.y)]);
    if (solvableWith(trial)) {
      // Alternate starting states so the first toll opens some, shuts some.
      gates.push({ x: t.x, y: t.y, open: gates.length % 2 === 0 });
    }
  }

  // Ember shards: score pickups on leftover floors, away from the start.
  const shardPool = shuffle(rng, floors.filter(
    (t) => !reserved.has(key2(t.x, t.y)) && fromStart[t.y][t.x] >= 3 &&
      !gates.some((g) => g.x === t.x && g.y === t.y)));
  const shards = shardPool.slice(0, spec.shards)
    .map((t) => ({ x: t.x, y: t.y, taken: false, phase: rng() * Math.PI * 2 }));

  // Warden spawns: far from the player start, spread from each other.
  const wardenPool = floors
    .filter((t) => fromStart[t.y][t.x] >= Math.floor(best * 0.55) && !reserved.has(key2(t.x, t.y)))
    .sort((a, b) => fromStart[b.y][b.x] - fromStart[a.y][a.x]);
  const wardenSpawns = [];
  for (const t of wardenPool) {
    if (wardenSpawns.length >= spec.wardens) break;
    if (wardenSpawns.every((s) => Math.abs(s.x - t.x) + Math.abs(s.y - t.y) >= 7)) {
      wardenSpawns.push({ x: t.x, y: t.y });
    }
  }
  while (wardenSpawns.length < spec.wardens) wardenSpawns.push({ x: exit.x, y: exit.y });

  return {
    index, spec, w, h, grid, start, exit, keys, gates, shards,
    wardenSpawns,
    fairShut: solvableWith(new Set(gates.map((g) => key2(g.x, g.y)))),
    fairOpen: solvableWith(new Set()),
  };
}

// Blocked-tile set for the gates' current state (for BFS callers).
function shutGateSet(level) {
  return new Set(level.gates.filter((g) => !g.open).map((g) => key2(g.x, g.y)));
}

// Node (playtest / fairness check) gets the same pure logic the game uses.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LEVELS, buildLevel, bfsPath, bfsDistances, shutGateSet, mulberry32 };
}
