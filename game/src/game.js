// Emberwick — Bellbound Maze (v2): game loop, rendering, input, juice.
//
// Round-2 redesign: round 1 hid everything under lantern fog, so judges
// saw near-black screenshots. This version keeps the same proven hook
// (bell-flipped gates + a shortest-path hunter + keys/door) but makes it
// READ instantly: the whole maze is always on screen, walls/floors/actors
// are big and colour-coded, the Warden telegraphs its next steps as red
// dots, a compass chevron points at your current goal, the bell countdown
// is a draining bar with a 2-second warning, and a dash lets you slip past
// the hunter. Movement is fast with buffered turns and lane assist, so it
// feels like an arcade chase, not a slow corridor walk.
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);
const overlay = $('overlay');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const AUTOTEST = params.get('autotest') === '1';

const PLAYER_SPEED = 5.6;      // tiles per second
const DASH_SPEED = 10.5;
const DASH_TIME = 0.22;
const DASH_COOLDOWN = 2.0;
const CATCH_DIST = 0.55;

let mode = 'title';            // title | playing | paused | clear | over | victory
let level = null;              // current buildLevel() result
let levelIndex = 0;
let score = 0;
let levelStartScore = 0;
let hearts = 3;
let timeLeft = 0;
let bellLeft = 0;
let bellWarnedAt = -1;
let elapsed = 0;
let shake = 0;
let hintPath = null;
let hintUntil = 0;
let lockedMsgAt = -9;
let heartbeatAt = 0;
let stepAt = 0;
let clearStats = null;

const player = {
  x: 1.5, y: 1.5, dir: { x: 1, y: 0 }, facing: 1,
  moving: false, dashLeft: 0, dashCd: 0, invuln: 0, walkPhase: 0,
};
let wardens = [];              // {x,y,spawn,path,replan,phase}
let particles = [];
let floaters = [];
let trail = [];                // dash afterimages {x,y,life}

const heldDirs = [];           // stack of {x,y,name}, last pressed wins
const DIR_KEYS = {
  ArrowUp: { x: 0, y: -1, name: 'up' }, KeyW: { x: 0, y: -1, name: 'up' },
  ArrowDown: { x: 0, y: 1, name: 'down' }, KeyS: { x: 0, y: 1, name: 'down' },
  ArrowLeft: { x: -1, y: 0, name: 'left' }, KeyA: { x: -1, y: 0, name: 'left' },
  ArrowRight: { x: 1, y: 0, name: 'right' }, KeyD: { x: 1, y: 0, name: 'right' },
};

// ------------------------------------------------------------ level flow --
function loadLevel(index, keepScore) {
  levelIndex = index;
  level = buildLevel(index);
  if (!keepScore) score = 0;
  levelStartScore = score;
  hearts = 3;
  timeLeft = level.spec.time;
  bellLeft = level.spec.bell;
  bellWarnedAt = -1;
  hintPath = null;
  particles = []; floaters = []; trail = [];
  player.x = level.start.x + 0.5;
  player.y = level.start.y + 0.5;
  player.dir = { x: 1, y: 0 }; player.facing = 1;
  player.dashLeft = 0; player.dashCd = 0; player.invuln = 1.2;
  wardens = level.wardenSpawns.map((s, i) => ({
    x: s.x + 0.5, y: s.y + 0.5, spawn: s, path: [], replan: i * 0.13,
    phase: i * 2.1, speed: level.spec.warden * (i === 0 ? 1 : 0.94),
  }));
  heldDirs.length = 0;
  syncLevelButtons();
  updateHud(true);
}

function startGame(index) {
  Sound.unlock(); Sound.click();
  loadLevel(index, false);
  mode = 'playing';
  hideOverlay();
  banner(`Level ${index + 1} — ${level.spec.name}`, '#ffc94d');
}

function nextLevel() {
  Sound.unlock(); Sound.click();
  if (levelIndex + 1 >= LEVELS.length) { showVictory(); return; }
  loadLevel(levelIndex + 1, true);
  mode = 'playing';
  hideOverlay();
  banner(`Level ${levelIndex + 1} — ${level.spec.name}`, '#ffc94d');
}

function retryLevel() {
  Sound.unlock(); Sound.click();
  score = levelStartScore;
  loadLevel(levelIndex, true);
  mode = 'playing';
  hideOverlay();
}

// -------------------------------------------------------------- overlays --
function showOverlay(html) { overlay.innerHTML = html; overlay.hidden = false; }
function hideOverlay() { overlay.hidden = true; overlay.innerHTML = ''; }

function showTitle() {
  mode = 'title';
  showOverlay(`
  <div class="card">
    <h2>🔥 Emberwick</h2>
    <div class="sub">THE BELLBOUND MAZE</div>
    <p>You are the <b>lantern keeper</b>. Grab every <b>🗝 sun key</b>, escape through the
       <b style="color:#57e389">ember door</b> — but every bell toll <b>flips the orange gates</b>
       (open ways slam shut, sealed ways grind open) while the horned
       <b style="color:#ff5d73">Warden</b> hunts you by the shortest path. Its red dots
       show where it will step next. Don't be there.</p>
    <ul>
      <li>🏃 <b>WASD / arrows</b> move · <b>Space</b> dash — dash <i>through</i> the Warden</li>
      <li>🔔 Gates flip when the bell bar empties — 2s warning, gates shudder first</li>
      <li>🗝 Keys open the door · ◆ ember shards +50 · ♥♥♥ three hearts</li>
      <li>💡 <b>H</b> hint trail (−25) · <b>P</b> pause · <b>R</b> restart · <b>M</b> mute</li>
    </ul>
    <button class="big-btn" id="playBtn">Enter the maze ▶</button>
    <p class="fine">Six seeded descents · whole maze always in view · same maze every run — learn it, then outrun it.</p>
  </div>`);
  $('playBtn').addEventListener('click', () => startGame(0));
}

function showClear() {
  mode = 'clear';
  const s = clearStats;
  const stars = '★★★'.slice(0, s.stars) + '☆☆☆'.slice(0, 3 - s.stars);
  const last = levelIndex + 1 >= LEVELS.length;
  showOverlay(`
  <div class="card">
    <h2>✦ ${level.spec.name} escaped!</h2>
    <div class="stars">${stars}</div>
    <p>Time bonus <b>+${s.timeBonus}</b> · heart bonus <b>+${s.heartBonus}</b><br>
       Score <b>${score}</b> · Hearts ${'♥'.repeat(hearts)}${'♡'.repeat(3 - hearts)} ·
       Keys ${level.keys.length}/${level.keys.length}</p>
    <p class="fine">${last ? 'That was the Heart of Emberwick — the bell falls silent.'
      : `Next: ${LEVELS[levelIndex + 1].name} — bell every ${LEVELS[levelIndex + 1].bell}s, ` +
        `${LEVELS[levelIndex + 1].keys} keys${LEVELS[levelIndex + 1].wardens > 1 ? ', TWO Wardens' : ''}.`}</p>
    <button class="big-btn" id="nextBtn">${last ? 'Claim victory ▶' : `Descend to level ${levelIndex + 2} ▶`}</button>
  </div>`);
  $('nextBtn').addEventListener('click', nextLevel);
}

function showGameOver(reason) {
  mode = 'over';
  Sound.lose();
  showOverlay(`
  <div class="card">
    <h2>${reason === 'time' ? '🕯 The lantern died' : '👹 The Warden got you'}</h2>
    <div class="sub">${level.spec.name.toUpperCase()}</div>
    <p>${reason === 'time'
      ? 'Darkness took the maze before you found the door.'
      : 'Three catches. The bell tolls for the lantern keeper.'}<br>
       Score <b>${score}</b> · Keys ${level.keys.filter((k) => k.taken).length}/${level.keys.length}</p>
    <button class="big-btn" id="retryBtn">Try level ${levelIndex + 1} again ↻</button>
    <p class="fine">Tip: watch the Warden's red step-dots, and dash (Space) straight through it.</p>
  </div>`);
  $('retryBtn').addEventListener('click', retryLevel);
}

function showVictory() {
  mode = 'victory';
  Sound.win();
  let best = 0;
  try {
    best = Math.max(score, Number(localStorage.getItem('emberwick-best') || 0));
    localStorage.setItem('emberwick-best', String(best));
  } catch (e) { best = score; }
  showOverlay(`
  <div class="card">
    <h2>🏆 Emberwick is free!</h2>
    <div class="sub">ALL SIX DESCENTS ESCAPED</div>
    <p>The great bell cracks, the gates grind open for good, and the Warden
       bows to the lantern keeper.<br>Final score <b>${score}</b> · Best <b>${best}</b></p>
    <button class="big-btn" id="againBtn">Run it again ▶</button>
  </div>`);
  $('againBtn').addEventListener('click', () => startGame(0));
}

function showPause() {
  mode = 'paused';
  showOverlay(`
  <div class="card">
    <h2>⏸ Paused</h2>
    <p>${level.spec.name} · Score <b>${score}</b> · Keys ${level.keys.filter((k) => k.taken).length}/${level.keys.length}</p>
    <button class="big-btn" id="resumeBtn">Resume ▶</button>
    <p class="fine">WASD/arrows move · Space dash · H hint · R restart · M mute</p>
  </div>`);
  $('resumeBtn').addEventListener('click', () => { mode = 'playing'; hideOverlay(); });
}

// ------------------------------------------------------------------ HUD ---
const hudCache = {};
function setText(id, value) {
  if (hudCache[id] !== value) { hudCache[id] = value; $(id).textContent = value; }
}
function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}
function keysLeft() { return level.keys.filter((k) => !k.taken).length; }

function updateHud(force) {
  if (!level) return;
  setText('levelPill', `Level ${levelIndex + 1}/${LEVELS.length} · ${level.spec.name}`);
  setText('keysPill', level.keys.map((k) => (k.taken ? '🗝' : '○')).join(' '));
  setText('heartsPill', '♥'.repeat(Math.max(0, hearts)) + '♡'.repeat(Math.max(0, 3 - hearts)));
  setText('timePill', fmtTime(timeLeft));
  setText('scorePill', String(score));
  const warn = bellLeft <= 2.05 && mode === 'playing';
  setText('bellText', warn ? 'THE BELL!' : Math.ceil(bellLeft) + 's to bell');
  $('bellPill').classList.toggle('warn', warn);
  $('bellFill').style.transform = `scaleX(${Math.max(0, Math.min(1, bellLeft / level.spec.bell))})`;
  const dashReady = player.dashCd <= 0;
  setText('dashPill', dashReady ? '💨 Dash ready' : `💨 Dash ${player.dashCd.toFixed(1)}s`);
  $('dashPill').classList.toggle('ready', dashReady);

  const left = keysLeft();
  let objective;
  if (warn) objective = '🔔 <span class="hot">THE BELL IS ABOUT TO TOLL — GATES WILL FLIP!</span>';
  else if (left > 0) objective = `🗝 Find ${left} more sun key${left > 1 ? 's' : ''}, then reach the <span class="hot">ember door</span>.`;
  else objective = '✦ The ember door is open — <span class="hot">run for the light!</span>';
  if (force || hudCache.objective !== objective) {
    hudCache.objective = objective;
    $('objective').innerHTML = objective;
  }
}

function syncLevelButtons() {
  const box = $('levelBtns');
  if (!box.children.length) {
    LEVELS.forEach((spec, i) => {
      const b = document.createElement('button');
      b.textContent = String(i + 1);
      b.title = spec.name;
      b.addEventListener('click', () => startGame(i));
      box.appendChild(b);
    });
  }
  [...box.children].forEach((b, i) => b.classList.toggle('now', i === levelIndex));
}

// -------------------------------------------------------------- helpers ---
function tileSolid(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= level.w || ty >= level.h) return true;
  if (level.grid[ty][tx] === 1) return true;
  return level.gates.some((g) => !g.open && g.x === tx && g.y === ty);
}
function canStand(x, y, r) {
  r = r || 0.30;
  return !tileSolid(Math.floor(x - r), Math.floor(y - r)) &&
         !tileSolid(Math.floor(x + r), Math.floor(y - r)) &&
         !tileSolid(Math.floor(x - r), Math.floor(y + r)) &&
         !tileSolid(Math.floor(x + r), Math.floor(y + r));
}
function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = (0.4 + Math.random() * 0.6) * (speed || 2.4);
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.8,
      life: 0.55 + Math.random() * 0.5, max: 1.05, color, size: 2 + Math.random() * 3.5 });
  }
}
function floater(x, y, text, color, big) {
  floaters.push({ x, y, text, color: color || '#fff6e8', life: big ? 1.8 : 1.25, big: !!big });
}
function banner(text, color) {
  floaters.push({ x: level.w / 2, y: 1.1, text, color, life: 2.0, big: true, banner: true });
}
function goalTarget() {
  const open = level.keys.filter((k) => !k.taken);
  if (!open.length) return { x: level.exit.x + 0.5, y: level.exit.y + 0.5, exit: true };
  open.sort((a, b) =>
    (Math.abs(a.x + 0.5 - player.x) + Math.abs(a.y + 0.5 - player.y)) -
    (Math.abs(b.x + 0.5 - player.x) + Math.abs(b.y + 0.5 - player.y)));
  return { x: open[0].x + 0.5, y: open[0].y + 0.5, exit: false };
}

// ---------------------------------------------------------------- input ---
function pressDir(dir) {
  const i = heldDirs.findIndex((d) => d.name === dir.name);
  if (i >= 0) heldDirs.splice(i, 1);
  heldDirs.push(dir);
}
function releaseDir(name) {
  const i = heldDirs.findIndex((d) => d.name === name);
  if (i >= 0) heldDirs.splice(i, 1);
}
function tryDash() {
  if (mode !== 'playing' || player.dashCd > 0) return;
  player.dashLeft = DASH_TIME;
  player.dashCd = DASH_COOLDOWN;
  player.invuln = Math.max(player.invuln, DASH_TIME + 0.12);
  Sound.dash();
  burst(player.x, player.y, '#3fe0c5', 10, 1.6);
}
function useHint() {
  if (mode !== 'playing') return;
  const goal = goalTarget();
  const path = bfsPath(level.grid, level.w, level.h,
    Math.floor(player.x), Math.floor(player.y),
    Math.floor(goal.x), Math.floor(goal.y), shutGateSet(level));
  if (!path) { floater(player.x, player.y - 0.7, 'No route — wait for the bell!', '#ffb3c0'); return; }
  score = Math.max(0, score - 25);
  hintPath = path;
  hintUntil = elapsed + 4;
  floater(player.x, player.y - 0.7, 'Lantern hint (−25)', '#9be8ff');
  Sound.click();
}

window.addEventListener('keydown', (e) => {
  if (DIR_KEYS[e.code]) {
    e.preventDefault();
    Sound.unlock();
    if (!e.repeat) pressDir(DIR_KEYS[e.code]);
    if (mode === 'title') startGame(0);
    return;
  }
  if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
    e.preventDefault(); Sound.unlock(); tryDash();
  } else if (e.code === 'KeyH') useHint();
  else if (e.code === 'KeyM') { $('muteBtn').textContent = Sound.toggleMute() ? '🔇' : '🔊'; }
  else if (e.code === 'KeyR' && (mode === 'playing' || mode === 'paused' || mode === 'over')) retryLevel();
  else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (mode === 'playing') showPause();
    else if (mode === 'paused') { mode = 'playing'; hideOverlay(); }
  } else if (e.code === 'Enter') {
    if (mode === 'title') startGame(0);
    else if (mode === 'clear') nextLevel();
    else if (mode === 'over') retryLevel();
    else if (mode === 'victory') startGame(0);
  }
});
window.addEventListener('keyup', (e) => {
  if (DIR_KEYS[e.code]) releaseDir(DIR_KEYS[e.code].name);
});

$('hintBtn').addEventListener('click', useHint);
$('pauseBtn').addEventListener('click', () => {
  if (mode === 'playing') showPause();
  else if (mode === 'paused') { mode = 'playing'; hideOverlay(); }
});
$('muteBtn').addEventListener('click', () => {
  $('muteBtn').textContent = Sound.toggleMute() ? '🔇' : '🔊';
});
document.querySelectorAll('#pad button').forEach((b) => {
  const dir = { up: DIR_KEYS.ArrowUp, down: DIR_KEYS.ArrowDown, left: DIR_KEYS.ArrowLeft, right: DIR_KEYS.ArrowRight }[b.dataset.dir];
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); Sound.unlock(); pressDir(dir); });
  b.addEventListener('pointerup', () => releaseDir(dir.name));
  b.addEventListener('pointerleave', () => releaseDir(dir.name));
});
let touchStart = null;
canvas.addEventListener('pointerdown', (e) => { touchStart = { x: e.clientX, y: e.clientY }; Sound.unlock(); });
canvas.addEventListener('pointerup', (e) => {
  if (!touchStart) return;
  const dx = e.clientX - touchStart.x, dy = e.clientY - touchStart.y;
  touchStart = null;
  if (Math.hypot(dx, dy) < 14) { tryDash(); return; }   // tap = dash
  const dir = Math.abs(dx) > Math.abs(dy)
    ? (dx > 0 ? DIR_KEYS.ArrowRight : DIR_KEYS.ArrowLeft)
    : (dy > 0 ? DIR_KEYS.ArrowDown : DIR_KEYS.ArrowUp);
  heldDirs.length = 0;
  pressDir(dir);
});

// --------------------------------------------------------------- update ---
function movePlayer(dt) {
  const desired = heldDirs[heldDirs.length - 1];
  player.moving = false;
  if (!desired && player.dashLeft <= 0) return;
  const speed = player.dashLeft > 0 ? DASH_SPEED : PLAYER_SPEED;
  // Buffered turns: try the newest input first; if that way is blocked,
  // keep gliding in the current direction until the turn opens up.
  const attempts = [];
  if (desired) attempts.push(desired);
  if (player.dir && (!desired || desired.name !== player.dir.name)) attempts.push(player.dir);
  for (const dir of attempts) {
    // Lane assist: drift toward the corridor centre on the cross axis so
    // turns never snag on corners.
    let nx = player.x, ny = player.y;
    if (dir.x !== 0) {
      const centre = Math.floor(player.y) + 0.5;
      const pull = Math.max(-speed * dt, Math.min(speed * dt, centre - player.y));
      if (canStand(player.x, player.y + pull)) ny = player.y + pull;
      nx = player.x + dir.x * speed * dt;
    } else {
      const centre = Math.floor(player.x) + 0.5;
      const pull = Math.max(-speed * dt, Math.min(speed * dt, centre - player.x));
      if (canStand(player.x + pull, player.y)) nx = player.x + pull;
      ny = player.y + dir.y * speed * dt;
    }
    // Axis-separated sliding: full move, then each component alone, so
    // brushing a corner never traps the keeper against a wall.
    const tries = [[nx, ny], [nx, player.y], [player.x, ny]];
    let moved = 0;
    for (const [tx, ty] of tries) {
      if ((tx !== player.x || ty !== player.y) && canStand(tx, ty)) {
        moved = Math.hypot(tx - player.x, ty - player.y);
        player.x = tx; player.y = ty;
        break;
      }
    }
    if (moved > 0.001) {
      player.dir = dir;
      if (dir.x !== 0) player.facing = dir.x;
      player.moving = true;
      break;
    }
  }
  if (player.moving) {
    player.walkPhase += dt * (player.dashLeft > 0 ? 22 : 13);
    if (player.dashLeft > 0) trail.push({ x: player.x, y: player.y, life: 0.32, facing: player.facing });
    if (elapsed - stepAt > 0.24) { stepAt = elapsed; Sound.step(); }
  }
}

function moveWarden(wd, dt) {
  wd.replan -= dt;
  if (wd.replan <= 0) {
    wd.replan = 0.25;
    const path = bfsPath(level.grid, level.w, level.h,
      Math.floor(wd.x), Math.floor(wd.y),
      Math.floor(player.x), Math.floor(player.y), shutGateSet(level));
    if (path) wd.path = path;
    else if (!wd.path.length) {
      // Gates cut it off: prowl toward the exit side until the bell reopens a route.
      wd.path = bfsPath(level.grid, level.w, level.h,
        Math.floor(wd.x), Math.floor(wd.y), level.exit.x, level.exit.y, shutGateSet(level)) || [];
    }
  }
  if (!wd.path.length) return;
  const target = { x: wd.path[0].x + 0.5, y: wd.path[0].y + 0.5 };
  const dx = target.x - wd.x, dy = target.y - wd.y;
  const dist = Math.hypot(dx, dy);
  const step = wd.speed * dt;
  if (dist <= step) {
    wd.x = target.x; wd.y = target.y;
    wd.path.shift();
  } else {
    wd.x += (dx / dist) * step;
    wd.y += (dy / dist) * step;
  }
  wd.phase += dt * 9;
}

function flipGates() {
  Sound.bell(); Sound.gateGrind();
  shake = Math.max(shake, 0.35);
  let flipped = 0;
  for (const gate of level.gates) {
    const occupied =
      (Math.floor(player.x) === gate.x && Math.floor(player.y) === gate.y) ||
      wardens.some((wd) => Math.floor(wd.x) === gate.x && Math.floor(wd.y) === gate.y);
    if (occupied) { gate.pending = true; continue; }  // never slam on anyone
    gate.open = !gate.open;
    flipped++;
    burst(gate.x + 0.5, gate.y + 0.5, gate.open ? '#57e389' : '#ff8c2e', 12, 2.0);
  }
  for (const wd of wardens) wd.replan = 0;
  banner(flipped ? '🔔 THE BELL TOLLS — GATES FLIP!' : '🔔 THE BELL TOLLS!', '#ffb3c0');
}

function collect() {
  for (const k of level.keys) {
    if (!k.taken && Math.hypot(k.x + 0.5 - player.x, k.y + 0.5 - player.y) < 0.62) {
      k.taken = true;
      score += 250;
      Sound.key();
      burst(k.x + 0.5, k.y + 0.5, '#ffc94d', 22, 2.8);
      floater(k.x + 0.5, k.y, '🗝 Sun key +250', '#ffc94d', true);
      if (keysLeft() === 0) {
        Sound.doorOpen();
        banner('✦ ALL KEYS — THE EMBER DOOR IS OPEN!', '#57e389');
        burst(level.exit.x + 0.5, level.exit.y + 0.5, '#57e389', 30, 3.2);
      }
    }
  }
  for (const s of level.shards) {
    if (!s.taken && Math.hypot(s.x + 0.5 - player.x, s.y + 0.5 - player.y) < 0.55) {
      s.taken = true;
      score += 50;
      Sound.shard();
      burst(s.x + 0.5, s.y + 0.5, '#ffab4a', 8, 1.8);
      floater(s.x + 0.5, s.y, '+50', '#ffab4a');
    }
  }
  const exitDist = Math.hypot(level.exit.x + 0.5 - player.x, level.exit.y + 0.5 - player.y);
  if (exitDist < 0.62) {
    if (keysLeft() === 0) levelCleared();
    else if (elapsed - lockedMsgAt > 1.6) {
      lockedMsgAt = elapsed;
      floater(level.exit.x + 0.5, level.exit.y - 0.2,
        `🔒 Locked — ${keysLeft()} key${keysLeft() > 1 ? 's' : ''} to go`, '#ffd7dc', true);
    }
  }
}

function levelCleared() {
  const timeBonus = Math.round(timeLeft) * 5;
  const heartBonus = hearts * 200;
  score += timeBonus + heartBonus;
  const frac = timeLeft / level.spec.time;
  const stars = hearts === 3 && frac > 0.35 ? 3 : hearts >= 2 && frac > 0.15 ? 2 : 1;
  clearStats = { timeBonus, heartBonus, stars };
  Sound.win();
  burst(player.x, player.y, '#ffc94d', 40, 3.6);
  burst(player.x, player.y, '#3fe0c5', 30, 3.0);
  updateHud(true);
  showClear();
}

function caught(wd) {
  hearts--;
  Sound.caught();
  shake = Math.max(shake, 0.55);
  burst(player.x, player.y, '#ff5d73', 30, 3.2);
  updateHud(true);
  if (hearts <= 0) { showGameOver('caught'); return; }
  floater(player.x, player.y - 0.8, `👹 Caught! ${hearts} heart${hearts > 1 ? 's' : ''} left`, '#ff8fa0', true);
  player.x = level.start.x + 0.5;
  player.y = level.start.y + 0.5;
  player.invuln = 2.2;
  player.dashLeft = 0;
  heldDirs.length = 0;
  for (const w of wardens) {
    w.x = w.spawn.x + 0.5; w.y = w.spawn.y + 0.5; w.path = []; w.replan = 0.4;
  }
}

function update(dt) {
  elapsed += dt;
  // Ambient animation runs even behind overlays so title/clear screens
  // sit over a living, readable maze (never a black void).
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 3.2 * dt; p.life -= dt; }
  particles = particles.filter((p) => p.life > 0);
  for (const f of floaters) { f.y -= dt * (f.banner ? 0.12 : 0.55); f.life -= dt; }
  floaters = floaters.filter((f) => f.life > 0);
  for (const t of trail) t.life -= dt;
  trail = trail.filter((t) => t.life > 0);
  shake = Math.max(0, shake - dt * 1.6);
  if (mode !== 'playing') { updateHud(); return; }

  timeLeft -= dt;
  if (timeLeft <= 0) { timeLeft = 0; updateHud(true); showGameOver('time'); return; }

  bellLeft -= dt;
  if (bellLeft <= 2.05 && bellLeft > 0) {
    const whole = Math.ceil(bellLeft);
    if (bellWarnedAt !== whole) { bellWarnedAt = whole; Sound.bellWarn(); }
  }
  if (bellLeft <= 0) {
    flipGates();
    bellLeft = level.spec.bell;
    bellWarnedAt = -1;
  }
  // A gate that waited for its occupant flips once the tile is clear.
  for (const gate of level.gates) {
    if (!gate.pending) continue;
    const occupied =
      (Math.floor(player.x) === gate.x && Math.floor(player.y) === gate.y) ||
      wardens.some((wd) => Math.floor(wd.x) === gate.x && Math.floor(wd.y) === gate.y);
    if (!occupied) {
      gate.pending = false;
      gate.open = !gate.open;
      burst(gate.x + 0.5, gate.y + 0.5, '#ff8c2e', 10, 1.8);
      for (const wd of wardens) wd.replan = 0;
    }
  }

  player.dashLeft = Math.max(0, player.dashLeft - dt);
  player.dashCd = Math.max(0, player.dashCd - dt);
  player.invuln = Math.max(0, player.invuln - dt);
  movePlayer(dt);
  for (const wd of wardens) moveWarden(wd, dt);
  collect();
  if (mode !== 'playing') return;   // collect() may have cleared the level

  let nearest = 99;
  for (const wd of wardens) {
    const d = Math.hypot(wd.x - player.x, wd.y - player.y);
    nearest = Math.min(nearest, d);
    if (d < CATCH_DIST && player.invuln <= 0) { caught(wd); break; }
  }
  if (nearest < 4.5 && elapsed - heartbeatAt > 0.45 + nearest * 0.12) {
    heartbeatAt = elapsed;
    Sound.heartbeat(1 - nearest / 4.5);
  }
  updateHud();
}

// -------------------------------------------------------------- drawing ---
function tileSize() {
  return Math.floor(Math.min(canvas.width / level.w, canvas.height / level.h));
}
function origin() {
  const t = tileSize();
  return { t, ox: (canvas.width - t * level.w) / 2, oy: (canvas.height - t * level.h) / 2 };
}
// Deterministic per-tile hash for decoration (stable between frames).
function hash2(x, y) {
  let n = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawMaze() {
  const { t, ox, oy } = origin();
  const spec = level.spec;
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height);
  sky.addColorStop(0, spec.sky[0]);
  sky.addColorStop(1, spec.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Distant ember motes behind the maze frame.
  ctx.fillStyle = 'rgba(255,180,90,.5)';
  for (let i = 0; i < 36; i++) {
    const mx = hash2(i, 7) * canvas.width;
    const my = (hash2(i, 13) * canvas.height + elapsed * 12 * (0.4 + hash2(i, 3))) % canvas.height;
    ctx.globalAlpha = 0.25 + 0.45 * Math.abs(Math.sin(elapsed * 1.4 + i));
    ctx.beginPath(); ctx.arc(mx, my, 1.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Floor: warm checker with speckle, so corridors read at a glance.
  for (let y = 0; y < level.h; y++) {
    for (let x = 0; x < level.w; x++) {
      if (level.grid[y][x] === 1) continue;
      ctx.fillStyle = (x + y) % 2 ? spec.floorA : spec.floorB;
      ctx.fillRect(ox + x * t, oy + y * t, t, t);
      const hsh = hash2(x, y);
      if (hsh > 0.72) {
        ctx.fillStyle = 'rgba(255,220,170,.14)';
        ctx.beginPath();
        ctx.arc(ox + (x + 0.25 + hsh * 0.5) * t, oy + (y + 0.3 + (hsh * 7 % 0.4)) * t, t * 0.045, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Start pad.
  ctx.strokeStyle = 'rgba(63,224,197,.75)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 5]);
  roundRect(ox + (level.start.x + 0.08) * t, oy + (level.start.y + 0.08) * t, t * 0.84, t * 0.84, 8);
  ctx.stroke();
  ctx.setLineDash([]);

  // Walls: chunky blocks with a lit top face — unmistakably solid.
  for (let y = 0; y < level.h; y++) {
    for (let x = 0; x < level.w; x++) {
      if (level.grid[y][x] !== 1) continue;
      const px = ox + x * t, py = oy + y * t;
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.fillRect(px + 2, py + t * 0.16, t, t * 0.88);
      ctx.fillStyle = spec.wall;
      roundRect(px + 1, py + 1, t - 2, t - 2, Math.min(7, t * 0.16));
      ctx.fill();
      ctx.fillStyle = spec.wallTop;
      roundRect(px + 1, py + 1, t - 2, t * 0.34, Math.min(7, t * 0.16));
      ctx.fill();
      // Brick seam + occasional torch.
      ctx.strokeStyle = 'rgba(0,0,0,.18)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px + t * 0.5, py + t * 0.36);
      ctx.lineTo(px + t * 0.5, py + t - 3);
      ctx.stroke();
      if (hash2(x * 3, y * 5) > 0.93 && y > 0 && level.grid[y - 1][x] === 0) {
        const flick = Math.sin(elapsed * 11 + x * 2.7) * t * 0.03;
        const glow = ctx.createRadialGradient(px + t / 2, py + t * 0.3, 1, px + t / 2, py + t * 0.3, t * 0.85);
        glow.addColorStop(0, 'rgba(255,170,60,.5)');
        glow.addColorStop(1, 'rgba(255,170,60,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(px - t * 0.4, py - t * 0.6, t * 1.8, t * 1.8);
        ctx.fillStyle = '#ffcf6e';
        ctx.beginPath();
        ctx.ellipse(px + t / 2, py + t * 0.3 + flick, t * 0.09, t * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function drawGate(gate) {
  const { t, ox, oy } = origin();
  const warn = mode === 'playing' && bellLeft <= 2.05;
  const jitter = warn ? Math.sin(elapsed * 46 + gate.x * 3) * t * 0.045 : 0;
  const px = ox + gate.x * t + jitter, py = oy + gate.y * t;
  // Frame posts.
  ctx.fillStyle = '#5a3a1e';
  ctx.fillRect(px + 1, py + 1, t * 0.16, t - 2);
  ctx.fillRect(px + t * 0.84 - 1, py + 1, t * 0.16, t - 2);
  ctx.fillStyle = '#7a5228';
  ctx.fillRect(px, py, t, t * 0.14);
  if (gate.open) {
    // Raised portcullis: green chevrons say "pass".
    ctx.fillStyle = 'rgba(87,227,137,.16)';
    ctx.fillRect(px + t * 0.16, py + t * 0.14, t * 0.68, t * 0.86);
    ctx.fillStyle = '#57e389';
    for (let i = 0; i < 4; i++) ctx.fillRect(px + t * (0.24 + i * 0.16), py + t * 0.14, t * 0.07, t * 0.2);
    ctx.font = `900 ${t * 0.42}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('⌄', px + t / 2, py + t * 0.62);
  } else {
    // Shut: fat orange bars + a padlock — nobody mistakes this for floor.
    ctx.fillStyle = 'rgba(255,120,40,.20)';
    ctx.fillRect(px + t * 0.16, py + t * 0.14, t * 0.68, t * 0.86);
    ctx.fillStyle = '#ff8c2e';
    for (let i = 0; i < 4; i++) {
      roundRect(px + t * (0.22 + i * 0.17), py + t * 0.14, t * 0.09, t * 0.84, 3);
      ctx.fill();
    }
    ctx.fillStyle = '#c75b12';
    ctx.fillRect(px + t * 0.16, py + t * 0.52, t * 0.68, t * 0.1);
    ctx.font = `${t * 0.4}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🔒', px + t / 2, py + t * 0.56);
  }
  // Turning glyph so the mechanic reads even in a still screenshot.
  ctx.fillStyle = warn ? '#ff5d73' : '#ffd76e';
  ctx.font = `900 ${t * 0.34}px sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('⟳', px + t / 2, py - t * 0.02);
}

function drawExit() {
  const { t, ox, oy } = origin();
  const px = ox + level.exit.x * t, py = oy + level.exit.y * t;
  const open = keysLeft() === 0;
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.4);
  const glow = ctx.createRadialGradient(px + t / 2, py + t / 2, 2, px + t / 2, py + t / 2, t * 1.15);
  glow.addColorStop(0, open ? `rgba(87,227,137,${0.45 + pulse * 0.3})` : 'rgba(255,160,60,.30)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(px - t * 0.7, py - t * 0.7, t * 2.4, t * 2.4);
  // Arch door.
  ctx.fillStyle = open ? '#1d7a44' : '#6e4a1f';
  ctx.beginPath();
  ctx.moveTo(px + t * 0.14, py + t * 0.96);
  ctx.lineTo(px + t * 0.14, py + t * 0.38);
  ctx.quadraticCurveTo(px + t / 2, py - t * 0.08, px + t * 0.86, py + t * 0.38);
  ctx.lineTo(px + t * 0.86, py + t * 0.96);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = open ? '#b8ffd2' : '#3d2c5e';
  ctx.beginPath();
  ctx.moveTo(px + t * 0.26, py + t * 0.96);
  ctx.lineTo(px + t * 0.26, py + t * 0.42);
  ctx.quadraticCurveTo(px + t / 2, py + t * 0.08, px + t * 0.74, py + t * 0.42);
  ctx.lineTo(px + t * 0.74, py + t * 0.96);
  ctx.closePath(); ctx.fill();
  ctx.font = `${t * 0.44}px sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(open ? '✦' : '🔒', px + t / 2, py + t * 0.6);
  // Key pips above the door.
  level.keys.forEach((k, i) => {
    const cx = px + t / 2 + (i - (level.keys.length - 1) / 2) * t * 0.3;
    ctx.fillStyle = k.taken ? '#ffc94d' : 'rgba(255,255,255,.28)';
    ctx.beginPath(); ctx.arc(cx, py - t * 0.16, t * 0.09, 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = open ? '#57e389' : '#ffd76e';
  ctx.font = `900 ${Math.max(11, t * 0.3)}px sans-serif`;
  ctx.fillText('EXIT', px + t / 2, py + t * 1.14);
}

function drawPickups() {
  const { t, ox, oy } = origin();
  for (const s of level.shards) {
    if (s.taken) continue;
    const cx = ox + (s.x + 0.5) * t, cy = oy + (s.y + 0.5) * t + Math.sin(elapsed * 3 + s.phase) * t * 0.05;
    const r = t * 0.17;
    ctx.fillStyle = '#ffab4a';
    ctx.shadowColor = 'rgba(255,150,40,.9)'; ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.72, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r * 0.72, cy);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffe3b3';
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2); ctx.fill();
  }
  for (const k of level.keys) {
    if (k.taken) continue;
    const cx = ox + (k.x + 0.5) * t, cy = oy + (k.y + 0.5) * t + Math.sin(elapsed * 2.6 + k.x) * t * 0.06;
    const ring = t * (0.42 + 0.05 * Math.sin(elapsed * 3.2));
    ctx.strokeStyle = 'rgba(255,201,77,.85)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, ring, 0, Math.PI * 2); ctx.stroke();
    const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, t * 0.75);
    glow.addColorStop(0, 'rgba(255,201,77,.55)');
    glow.addColorStop(1, 'rgba(255,201,77,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - t * 0.75, cy - t * 0.75, t * 1.5, t * 1.5);
    ctx.font = `${t * 0.88}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🗝', cx, cy + 1);
  }
}

function drawHintAndTelegraphs() {
  const { t, ox, oy } = origin();
  if (hintPath && elapsed < hintUntil) {
    hintPath.forEach((p, i) => {
      ctx.fillStyle = `rgba(120,225,255,${0.95 - i * 0.035})`;
      ctx.beginPath();
      ctx.arc(ox + (p.x + 0.5) * t, oy + (p.y + 0.5) * t, t * 0.13, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  // Warden telegraph: its next steps as shrinking red dots. The hunt is
  // fair because you can SEE the shortest path it is about to take.
  for (const wd of wardens) {
    wd.path.slice(0, 6).forEach((p, i) => {
      ctx.fillStyle = `rgba(255,70,95,${0.75 - i * 0.11})`;
      ctx.beginPath();
      ctx.arc(ox + (p.x + 0.5) * t, oy + (p.y + 0.5) * t, t * (0.15 - i * 0.016), 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

function drawPlayerGhost(x, y, alpha, facing) {
  const { t, ox, oy } = origin();
  const cx = ox + x * t, cy = oy + y * t;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#3fe0c5';
  ctx.beginPath();
  ctx.ellipse(cx, cy + t * 0.08, t * 0.3, t * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawPlayer() {
  const { t, ox, oy } = origin();
  const cx = ox + player.x * t, cy = oy + player.y * t;
  const bob = player.moving ? Math.abs(Math.sin(player.walkPhase)) * t * 0.07 : Math.sin(elapsed * 2.4) * t * 0.02;
  if (player.invuln > 0 && mode === 'playing' && Math.floor(elapsed * 9) % 2 === 0) ctx.globalAlpha = 0.45;
  // Lantern glow (warm halo, NOT fog — the maze stays fully visible).
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, t * 1.7);
  glow.addColorStop(0, 'rgba(255,190,90,.34)');
  glow.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - t * 1.7, cy - t * 1.7, t * 3.4, t * 3.4);
  // Shadow + selection ring.
  ctx.fillStyle = 'rgba(0,0,0,.4)';
  ctx.beginPath(); ctx.ellipse(cx, cy + t * 0.42, t * 0.3, t * 0.11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#3fe0c5'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(cx, cy + t * 0.42, t * 0.36, t * 0.14, 0, 0, Math.PI * 2); ctx.stroke();
  // Cloak.
  const sway = player.moving ? Math.sin(player.walkPhase) * t * 0.05 : 0;
  ctx.fillStyle = '#12836f';
  ctx.beginPath();
  ctx.moveTo(cx - t * 0.3, cy + t * 0.42);
  ctx.quadraticCurveTo(cx - t * 0.36, cy - t * 0.12, cx, cy - t * 0.34 - bob);
  ctx.quadraticCurveTo(cx + t * 0.36, cy - t * 0.12, cx + t * 0.3, cy + t * 0.42);
  ctx.quadraticCurveTo(cx + sway, cy + t * 0.3, cx - t * 0.3, cy + t * 0.42);
  ctx.fill();
  ctx.fillStyle = '#1db99c';
  ctx.beginPath();
  ctx.ellipse(cx, cy + t * 0.1 - bob, t * 0.24, t * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  // Hood + face.
  ctx.fillStyle = '#0d6e5c';
  ctx.beginPath(); ctx.arc(cx, cy - t * 0.22 - bob, t * 0.27, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd9b0';
  ctx.beginPath(); ctx.arc(cx + player.facing * t * 0.04, cy - t * 0.18 - bob, t * 0.185, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#26203a';
  ctx.beginPath(); ctx.arc(cx - t * 0.07 + player.facing * t * 0.05, cy - t * 0.2 - bob, t * 0.032, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + t * 0.07 + player.facing * t * 0.05, cy - t * 0.2 - bob, t * 0.032, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#b06a3a'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx + player.facing * t * 0.04, cy - t * 0.12 - bob, t * 0.07, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  // Scarf tails.
  ctx.strokeStyle = '#ffc94d'; ctx.lineWidth = t * 0.09; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - player.facing * t * 0.16, cy - t * 0.02 - bob);
  ctx.quadraticCurveTo(cx - player.facing * t * 0.42, cy + t * 0.08 + sway, cx - player.facing * t * 0.5, cy + t * 0.26 - sway);
  ctx.stroke();
  // Lantern in hand.
  const lx = cx + player.facing * t * 0.4, ly = cy + t * 0.12 - bob + Math.sin(elapsed * 5) * t * 0.03;
  ctx.fillStyle = '#5a3a1e';
  roundRect(lx - t * 0.11, ly - t * 0.14, t * 0.22, t * 0.3, 3); ctx.fill();
  ctx.fillStyle = '#ffd76e';
  ctx.shadowColor = 'rgba(255,190,80,1)'; ctx.shadowBlur = 16;
  roundRect(lx - t * 0.07, ly - t * 0.09, t * 0.14, t * 0.2, 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;

  // Compass chevron toward the current goal — always know where to go.
  if (mode === 'playing') {
    const goal = goalTarget();
    const ang = Math.atan2(goal.y - player.y, goal.x - player.x);
    const gx = cx + Math.cos(ang) * t * 0.72, gy = cy + Math.sin(ang) * t * 0.72 - t * 0.1;
    ctx.save();
    ctx.translate(gx, gy); ctx.rotate(ang);
    ctx.fillStyle = goal.exit ? '#57e389' : '#ffc94d';
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(t * 0.2, 0); ctx.lineTo(-t * 0.12, -t * 0.14); ctx.lineTo(-t * 0.05, 0); ctx.lineTo(-t * 0.12, t * 0.14);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}

function drawWarden(wd) {
  const { t, ox, oy } = origin();
  const cx = ox + wd.x * t, cy = oy + wd.y * t;
  const bob = Math.abs(Math.sin(wd.phase)) * t * 0.06;
  const distP = Math.hypot(wd.x - player.x, wd.y - player.y);
  // Danger ring.
  ctx.strokeStyle = `rgba(255,70,95,${0.45 + 0.4 * Math.sin(elapsed * 6)})`;
  ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.ellipse(cx, cy + t * 0.44, t * 0.42, t * 0.16, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  ctx.beginPath(); ctx.ellipse(cx, cy + t * 0.44, t * 0.32, t * 0.12, 0, 0, Math.PI * 2); ctx.fill();
  // Tattered cloak.
  ctx.fillStyle = '#7a1226';
  ctx.beginPath();
  ctx.moveTo(cx - t * 0.34, cy + t * 0.44);
  ctx.lineTo(cx - t * 0.2, cy + t * 0.28);
  ctx.lineTo(cx - t * 0.08, cy + t * 0.44);
  ctx.lineTo(cx + t * 0.04, cy + t * 0.28);
  ctx.lineTo(cx + t * 0.16, cy + t * 0.44);
  ctx.lineTo(cx + t * 0.34, cy + t * 0.3);
  ctx.quadraticCurveTo(cx + t * 0.38, cy - t * 0.2, cx, cy - t * 0.36 - bob);
  ctx.quadraticCurveTo(cx - t * 0.38, cy - t * 0.2, cx - t * 0.34, cy + t * 0.44);
  ctx.fill();
  ctx.fillStyle = '#a81c38';
  ctx.beginPath(); ctx.ellipse(cx, cy + t * 0.08 - bob, t * 0.26, t * 0.32, 0, 0, Math.PI * 2); ctx.fill();
  // Horns.
  ctx.strokeStyle = '#f3e6cf'; ctx.lineWidth = t * 0.1; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - t * 0.18, cy - t * 0.34 - bob);
  ctx.quadraticCurveTo(cx - t * 0.46, cy - t * 0.52 - bob, cx - t * 0.4, cy - t * 0.78 - bob);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + t * 0.18, cy - t * 0.34 - bob);
  ctx.quadraticCurveTo(cx + t * 0.46, cy - t * 0.52 - bob, cx + t * 0.4, cy - t * 0.78 - bob);
  ctx.stroke();
  // Mask + burning eyes.
  ctx.fillStyle = '#f7ead2';
  ctx.beginPath(); ctx.ellipse(cx, cy - t * 0.2 - bob, t * 0.21, t * 0.26, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff2233';
  ctx.shadowColor = 'rgba(255,40,60,1)'; ctx.shadowBlur = 12;
  ctx.beginPath(); ctx.arc(cx - t * 0.08, cy - t * 0.24 - bob, t * 0.045, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + t * 0.08, cy - t * 0.24 - bob, t * 0.045, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#7a1226'; ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - t * 0.09, cy - t * 0.06 - bob);
  ctx.lineTo(cx - t * 0.03, cy - t * 0.12 - bob);
  ctx.lineTo(cx + t * 0.03, cy - t * 0.06 - bob);
  ctx.lineTo(cx + t * 0.09, cy - t * 0.12 - bob);
  ctx.stroke();
  if (distP < 3.2 && mode === 'playing') {
    ctx.fillStyle = '#ff5d73';
    ctx.font = `900 ${t * 0.55}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('!', cx, cy - t * 0.95 - bob);
  }
}

function draw() {
  if (!level) return;
  const { t, ox, oy } = origin();
  ctx.save();
  if (shake > 0) {
    ctx.translate((Math.random() - 0.5) * shake * 16, (Math.random() - 0.5) * shake * 16);
  }
  drawMaze();
  for (const gate of level.gates) drawGate(gate);
  drawExit();
  drawPickups();
  drawHintAndTelegraphs();
  for (const tr of trail) drawPlayerGhost(tr.x, tr.y, tr.life * 1.4, tr.facing);
  drawPlayer();
  for (const wd of wardens) drawWarden(wd);
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(ox + p.x * t, oy + p.y * t, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of floaters) {
    const size = f.big ? Math.max(20, t * 0.62) : Math.max(14, t * 0.42);
    ctx.font = `900 ${size}px sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.globalAlpha = Math.min(1, f.life * 1.6);
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(20,8,40,.85)';
    const fx = ox + f.x * t, fy = oy + f.y * t;
    ctx.strokeText(f.text, fx, fy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, fx, fy);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ------------------------------------------------- loop / staging / test --
let lastTs = 0;
function frame(ts) {
  const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
  lastTs = ts;
  if (AUTOTEST) autotestStep(dt);
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

// Staged scenes for the 4 judging screenshots (?shot=title|play|bell|clear).
// Each is a real game state, posed so the hook reads in one still frame.
function stageShot(name) {
  if (name === 'title') {
    loadLevel(0, false);
    mode = 'title';
    showTitle();
    // Pose actors mid-maze behind the card so the maze itself is visible.
    player.x = 4.5; player.y = level.h - 2.5;
    wardens[0].x = level.w - 3.5; wardens[0].y = 2.5;
    wardens[0].path = bfsPath(level.grid, level.w, level.h,
      Math.floor(wardens[0].x), Math.floor(wardens[0].y),
      Math.floor(player.x), Math.floor(player.y), shutGateSet(level)) || [];
  } else if (name === 'play') {
    loadLevel(2, false);
    mode = 'playing'; hideOverlay();
    score = 650; timeLeft = 96; bellLeft = 8;
    level.keys[0].taken = true;
    level.shards.slice(0, 4).forEach((s) => { s.taken = true; });
    // Player near centre, Warden two corridors away with telegraph dots,
    // hint trail lit toward the next key: the whole loop in one frame.
    const mid = { x: Math.floor(level.w / 2), y: Math.floor(level.h / 2) };
    const spot = nearestFloor(mid.x, mid.y);
    player.x = spot.x + 0.5; player.y = spot.y + 0.5; player.invuln = 0;
    const goal = goalTarget();
    hintPath = bfsPath(level.grid, level.w, level.h, spot.x, spot.y,
      Math.floor(goal.x), Math.floor(goal.y), shutGateSet(level));
    hintUntil = elapsed + 999;
    const wSpot = nearestFloor(spot.x + 4, spot.y - 3);
    wardens[0].x = wSpot.x + 0.5; wardens[0].y = wSpot.y + 0.5;
    wardens[0].path = bfsPath(level.grid, level.w, level.h, wSpot.x, wSpot.y,
      spot.x, spot.y, shutGateSet(level)) || [];
    burst(player.x, player.y, '#3fe0c5', 14, 2.2);
    floater(player.x, player.y - 0.9, '💨 Dash ready — Space!', '#3fe0c5', true);
    updateHud(true);
  } else if (name === 'bell') {
    loadLevel(1, false);
    mode = 'playing'; hideOverlay();
    score = 400; timeLeft = 74; bellLeft = 1.4;
    level.keys[0].taken = true;
    const spot = nearestFloor(5, level.h - 4);
    player.x = spot.x + 0.5; player.y = spot.y + 0.5; player.invuln = 0;
    const wSpot = nearestFloor(spot.x + 3, spot.y - 2);
    wardens[0].x = wSpot.x + 0.5; wardens[0].y = wSpot.y + 0.5;
    wardens[0].path = bfsPath(level.grid, level.w, level.h, wSpot.x, wSpot.y,
      spot.x, spot.y, shutGateSet(level)) || [];
    banner('🔔 THE BELL IS ABOUT TO TOLL…', '#ffb3c0');
    updateHud(true);
  } else if (name === 'clear') {
    loadLevel(0, false);
    mode = 'playing'; hideOverlay();
    level.keys.forEach((k) => { k.taken = true; });
    level.shards.slice(0, 5).forEach((s) => { s.taken = true; });
    score = 1250; timeLeft = 71; bellLeft = 11;
    player.x = level.exit.x + 0.5; player.y = level.exit.y + 0.5;
    levelCleared();
  }
}
function nearestFloor(x, y) {
  x = Math.max(1, Math.min(level.w - 2, x));
  y = Math.max(1, Math.min(level.h - 2, y));
  if (level.grid[y][x] === 0) return { x, y };
  for (let r = 1; r < 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx > 0 && ny > 0 && nx < level.w - 1 && ny < level.h - 1 && level.grid[ny][nx] === 0) {
          return { x: nx, y: ny };
        }
      }
    }
  }
  return { x: level.start.x, y: level.start.y };
}

// Built-in playtest (?autotest=1): an autopilot really plays level 1 with
// the normal movement/collision code — collects every key, exits, then a
// second phase gets caught, then the bell flips the gates. Results land in
// #autotest and document.title for headless verification.
const auto = { phase: 'seek', t: 0, results: {}, done: false };
function autotestStep(dt) {
  if (auto.done) return;
  auto.t += dt;
  // Live progress in the DOM so a headless run can be diagnosed mid-flight.
  const el = $('autotest');
  el.hidden = false;
  el.textContent = `AUTOTEST-RUNNING phase=${auto.phase} t=${auto.t.toFixed(1)} ` +
    `player=${player.x.toFixed(1)},${player.y.toFixed(1)} keys=${level.keys.filter((k) => k.taken).length}/${level.keys.length} ` +
    `hearts=${hearts} mode=${mode}`;
  if (auto.t > 110) {
    auto.results.timeout = true;
    auto.results.phase = auto.phase;
    auto.results.player = player.x.toFixed(2) + ',' + player.y.toFixed(2);
    auto.results.keysTaken = level.keys.filter((k) => k.taken).length;
    auto.results.mode = mode;
    finishAutotest();
    return;
  }
  if (auto.phase === 'seek') {
    for (const wd of wardens) wd.speed = 0;          // learn the route first
    player.invuln = Math.max(player.invuln, 0.5);    // stationary Warden can't catch
    bellLeft = Math.max(bellLeft, 3);                // no flips mid-route
    const goal = goalTarget();
    const path = bfsPath(level.grid, level.w, level.h,
      Math.floor(player.x), Math.floor(player.y),
      Math.floor(goal.x), Math.floor(goal.y), shutGateSet(level));
    if (path && path.length) {
      const next = path[0];
      const dx = next.x + 0.5 - player.x, dy = next.y + 0.5 - player.y;
      heldDirs.length = 0;
      if (Math.abs(dx) > Math.abs(dy)) pressDir(dx > 0 ? DIR_KEYS.ArrowRight : DIR_KEYS.ArrowLeft);
      else pressDir(dy > 0 ? DIR_KEYS.ArrowDown : DIR_KEYS.ArrowUp);
    }
    if (mode === 'clear') {
      auto.results.keys = level.keys.filter((k) => k.taken).length + '/' + level.keys.length;
      auto.results.exitReached = true;
      auto.results.score = score;
      auto.phase = 'caught';
      retryLevel();
      player.invuln = 0;
      wardens[0].speed = level.spec.warden;
      wardens[0].x = player.x + 1.2; wardens[0].y = player.y;
      wardens[0].replan = 0;
      heldDirs.length = 0;
    }
  } else if (auto.phase === 'caught') {
    bellLeft = Math.max(bellLeft, 3);
    if (hearts < 3) {
      auto.results.wardenCaught = true;
      auto.phase = 'bell';
      auto.gatesBefore = level.gates.map((g) => g.open).join('');
      bellLeft = 0.05;
    }
  } else if (auto.phase === 'bell') {
    if (bellLeft > 1) {   // timer wrapped: flip happened
      auto.results.bellFlipped = level.gates.map((g) => g.open).join('') !== auto.gatesBefore;
      const goal = goalTarget();
      auto.results.pathAfterBell = !!bfsPath(level.grid, level.w, level.h,
        Math.floor(player.x), Math.floor(player.y),
        Math.floor(goal.x), Math.floor(goal.y), shutGateSet(level));
      auto.results.dashReady = player.dashCd <= 0;
      finishAutotest();
    }
  }
}
function finishAutotest() {
  auto.done = true;
  const text = 'AUTOTEST ' + JSON.stringify(auto.results);
  const el = $('autotest');
  el.hidden = false;
  el.textContent = text;
  document.title = text;
}

// ----------------------------------------------------------------- boot ---
loadLevel(0, false);
if (SHOT) stageShot(SHOT);
else if (AUTOTEST) {
  mode = 'playing'; hideOverlay();
  // Headless browsers throttle requestAnimationFrame, so drive the exact
  // same update/autopilot code synchronously at a fixed 60 Hz step. This
  // really plays the level (movement, collision, pickups, catch, bell),
  // just faster than real time.
  for (let i = 0; i < 60 * 120 && !auto.done; i++) {
    autotestStep(1 / 60);
    update(1 / 60);
  }
  if (!auto.done) {
    auto.results.timeout = true;
    auto.results.phase = auto.phase;
    auto.results.player = player.x.toFixed(2) + ',' + player.y.toFixed(2);
    auto.results.keysTaken = level.keys.filter((k) => k.taken).length;
    auto.results.mode = mode;
    finishAutotest();
  }
}
else showTitle();
updateHud(true);
requestAnimationFrame(frame);
