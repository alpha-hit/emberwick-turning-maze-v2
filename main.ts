// Emberwick — Bellbound Maze: hand-in program for the make.fun maze bounty.
//
// The entry is a static browser game under game/ (no build step, no network,
// no external assets). Running this file copies game/ and screenshots/ into
// the output directory and writes dossier.json describing the entry, so the
// grader can serve the game exactly as it ships.
//
// Local check:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play it:      node serve.ts   (then open the printed URL)

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const title = 'Emberwick — Bellbound Maze';

function listFiles(dir: string, prefix = ''): { path: string; bytes: number }[] {
  const found: { path: string; bytes: number }[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) found.push(...listFiles(full, rel));
    else found.push({ path: rel, bytes: statSync(full).size });
  }
  return found;
}

console.log(`${title}: preparing hand-in in ${out}`);

const problems: string[] = [];
for (const needed of ['game/index.html', 'game/src/game.js', 'game/src/maze.js', 'game/src/audio.js']) {
  if (!existsSync(join(here, needed))) problems.push(`${needed} is missing.`);
}

const shotsDir = join(here, 'screenshots');
const shots = existsSync(shotsDir)
  ? readdirSync(shotsDir).filter((n) => /\.(png|jpe?g)$/i.test(n)).sort()
  : [];
if (shots.length < 3) problems.push(`Judging needs at least 3 screenshots, found ${shots.length}.`);
if (shots.length > 4) problems.push(`Judging accepts at most 4 screenshots, found ${shots.length}.`);
for (const wanted of ['1-title', '2-play', '3-bell', '4-clear']) {
  const found = shots.find((n) => n.startsWith(wanted));
  if (!found) problems.push(`Missing the ${wanted} screenshot scene.`);
  else if (statSync(join(shotsDir, found)).size < 10000) {
    problems.push(`Screenshot ${found} is suspiciously small — retake it.`);
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`Emberwick hand-in refused: ${problem}`);
  process.exitCode = 1;
} else {
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  cpSync(shotsDir, join(out, 'screenshots'), { recursive: true });

  const dossier = {
    title,
    tagline: 'Grab every sun key and escape — but every bell toll flips the iron gates while the Warden hunts you by the shortest path.',
    kind: 'browser-game',
    entry: 'game/index.html',
    screenshots: shots.map((n) => `screenshots/${n}`),
    controls: 'WASD / arrow keys move, Space dash, H hint, P pause, R restart, M mute; swipe/tap or on-screen pad on touch',
    howToPlay: [
      'Collect every sun key in the level, then reach the ember door before the timer runs out.',
      'Every bell toll flips the turning gates: open ways slam shut, sealed ways grind open (2s warning first).',
      'The Warden hunts by the shortest path and telegraphs its next steps as red dots; dash through it or dodge.',
      'Ember shards are worth +50, sun keys +250, and H lights a hint trail for -25.',
    ],
    levels: 6,
    hooks: [
      'Bell-flipped turning gates (2s shudder warning, never slam on an occupant)',
      'Warden hunts by BFS shortest path and telegraphs its next steps',
      'Dash through the hunter; compass chevron always points at the goal',
      'Whole maze always in view; every level proven solvable gates-shut and gates-open',
    ],
    deterministic: true,
    network: false,
    files: listFiles(join(out, 'game'), 'game'),
  };
  writeFileSync(join(out, 'dossier.json'), JSON.stringify(dossier, null, 2) + '\n');
  console.log(`${title}: wrote ${dossier.files.length} game files and ${shots.length} screenshots to ${out}`);
  console.log(`${title}: open game/index.html in a desktop browser to play.`);
}
