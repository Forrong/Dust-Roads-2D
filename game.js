'use strict';
/* =====================================================================
   DUSTY ROADS - platform 2D western (HTML5 Canvas puro, zero dipendenze)
   Moduli:  1) Utility   2) AudioMgr (Web Audio)   3) Input (tastiera + Gamepad)
            4) Mondo / generazione   5) Entita' & logica   6) Rendering   7) Main loop
   ===================================================================== */
(() => {

/* ------------------------------ 1) UTILITY ------------------------------ */
const W = 960, H = 540, GROUND = 440;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const rand  = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp  = (a, b, t) => a + (b - a) * t;
const aabb  = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const hash  = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const mixCol = (c1, c2, t) => {           // interpolazione fra due colori [r,g,b]
  return `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
};

/* ------------------------------ 2) AUDIO ------------------------------ */
// Tutti i suoni sono sintetizzati: nessun file audio richiesto.
const Snd = (() => {
  let ac = null, master, musicGain, sfxGain, noiseBuf, muted = false;
  let musicOn = false, timer = null, step = 0, nextT = 0;
  const lastPlay = {};

  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; return; }
    master = ac.createGain(); master.gain.value = muted ? 0 : 0.8; master.connect(ac.destination);
    musicGain = ac.createGain(); musicGain.gain.value = 0.8; musicGain.connect(master);
    sfxGain = ac.createGain(); sfxGain.gain.value = 0.55; sfxGain.connect(master);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function tone(type, f0, f1, dur, vol = 0.3, delay = 0, dest) {
    if (!ac) return;
    const t = ac.currentTime + Math.max(0, delay);
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || sfxGain); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dur, vol = 0.3, hp = 1000, delay = 0, dest) {
    if (!ac) return;
    const t = ac.currentTime + Math.max(0, delay);
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || sfxGain); s.start(t); s.stop(t + dur + 0.05);
  }
  // Effetti sonori ed versi degli animali
  const fx = {
    shoot()  { noise(.08, .35, 1500); tone('sawtooth', 900, 180, .12, .22); },
    jump()   { tone('square', 280, 560, .14, .1); },
    hit()    { noise(.1, .3, 800); tone('square', 200, 80, .1, .18); },
    hurt()   { tone('sawtooth', 300, 70, .35, .3); noise(.2, .25, 400); },
    pickup() { tone('triangle', 660, 990, .1, .3); tone('triangle', 990, 1320, .12, .3, .08); },
    lazo()   { noise(.18, .2, 2500); tone('sine', 300, 700, .18, .15); },
    die()    { tone('square', 400, 60, .3, .22); },
    horse()  { tone('sawtooth', 500, 900, .12, .22); tone('sawtooth', 900, 420, .35, .22, .12); tone('sawtooth', 700, 500, .15, .18, .4); },
    alpaca() { tone('triangle', 330, 260, .35, .3); tone('triangle', 300, 380, .3, .25, .3); },
    hen()    { for (let i = 0; i < 4; i++) tone('square', 650 + Math.random() * 250, 480, .07, .13, i * .09); },
    bull()   { tone('sawtooth', 110, 80, .7, .33); tone('square', 90, 70, .7, .15); },
    wolf()   { tone('sine', 380, 720, .5, .28); tone('sine', 720, 300, .8, .28, .5); },
    boar()   { tone('sawtooth', 90, 60, .25, .32); noise(.2, .3, 300); },
    snake()  { noise(.4, .22, 5000); },
    roar()   { tone('sawtooth', 160, 50, .9, .38); noise(.8, .3, 200); },
    slam()   { tone('sine', 120, 35, .4, .45); noise(.3, .3, 150); },
    deadly() { tone('sawtooth', 220, 50, .55, .4); noise(.45, .4, 300); tone('square', 1300, 300, .25, .2); },
    win()    { [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, .2, .3, i * .12)); },
  };
  function play(name, minGap = 0) {              // minGap evita di ripetere versi troppo spesso
    if (!ac) return;
    const now = performance.now();
    if (minGap && lastPlay[name] && now - lastPlay[name] < minGap) return;
    lastPlay[name] = now;
    if (fx[name]) fx[name]();
  }

  // ---- Strumenti della band: basso, banjo (pizzicato) e violino (fiddle) ----
  function pluck(f, dur, vol, delay, dest) {          // banjo: dente di sega + quadra, filtro che si chiude
    if (!ac) return;
    const t = ac.currentTime + Math.max(0, delay);
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), g2 = ac.createGain();
    const fl = ac.createBiquadFilter(), g = ac.createGain();
    o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.value = f; o2.frequency.value = f * 2.004; g2.gain.value = .35;
    fl.type = 'lowpass';
    fl.frequency.setValueAtTime(Math.min(9000, f * 9), t);
    fl.frequency.exponentialRampToValueAtTime(Math.max(200, f * 1.6), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o1.connect(fl); o2.connect(g2); g2.connect(fl); fl.connect(g); g.connect(dest || sfxGain);
    o1.start(t); o2.start(t); o1.stop(t + dur + .05); o2.stop(t + dur + .05);
  }
  function fiddle(f, dur, vol, delay, dest) {          // violino: dente di sega con vibrato
    if (!ac) return;
    const t = ac.currentTime + Math.max(0, delay);
    const o = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain();
    const fl = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth'; o.frequency.value = f;
    lfo.frequency.value = 5.5; lg.gain.value = f * 0.012; lfo.connect(lg); lg.connect(o.frequency);
    fl.type = 'lowpass'; fl.frequency.value = Math.min(6000, f * 5);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + .04);
    g.gain.setValueAtTime(vol * .8, t + dur * .65);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(fl); fl.connect(g); g.connect(dest || sfxGain);
    o.start(t); lfo.start(t); o.stop(t + dur + .05); lfo.stop(t + dur + .05);
  }
  function bass(f, dur, vol, delay, dest) {
    tone('triangle', f, f, dur, vol, delay, dest);
    tone('sine', f * 2, f * 2, dur * .6, vol * .4, delay, dest);
  }

  // ---- Brano country: 8 battute (C F C G C F G C), boom-chick, banjo roll, melodia di violino ----
  const CHORDS = { C: [130.81, 164.81, 196.0], F: [174.61, 220.0, 261.63], G: [196.0, 246.94, 293.66] };
  const PROG = ['C', 'F', 'C', 'G', 'C', 'F', 'G', 'C'];
  const MBASE = 523.25;                                  // Do5; i valori sono semitoni, -1 = pausa
  const MEL = [
    4, 4, 7, 7, 9, 9, 7, -1,      9, 9, 12, 12, 9, -1, 5, -1,
    7, 7, 4, 4, 2, 0, 2, 4,       2, -1, 7, -1, 5, 4, 2, -1,
    4, 4, 7, 7, 9, 12, 9, 7,      9, -1, 12, -1, 14, 12, 9, -1,
    11, -1, 7, -1, 2, 4, 2, -1,   0, 4, 7, 4, 0, -1, -1, -1,
  ];
  const STEP = 0.2;                                      // croma (~150 bpm)
  function schedule(s, t0) {
    const i = s % 8, bar = Math.floor(s / 8) % 8, ch = CHORDS[PROG[bar]];
    const t = t0 + (i % 2 ? STEP * 0.14 : 0);            // leggero swing
    const d = Math.max(0, t - ac.currentTime);
    if (i === 0) bass(ch[0], .3, .55, d, musicGain);     // boom
    if (i === 4) bass(ch[2], .3, .5, d, musicGain);      // boom (quinta)
    if (i === 0 || i === 4) tone('sine', 110, 45, .12, .4, d, musicGain);
    if (i === 2 || i === 6) { noise(.09, .16, 2500, d, musicGain); ch.forEach(f => pluck(f * 2, .16, .05, d, musicGain)); } // chick
    pluck(ch[[0, 2, 1, 2][i % 4]] * 4, .18, .11, d, musicGain);                                   // banjo roll
    const m = MEL[s % 64];
    if (m >= 0) fiddle(MBASE * Math.pow(2, m / 12), STEP * 1.9, .13, d, musicGain);               // violino
  }
  function tick() {
    if (!ac || !musicOn) return;
    if (ac.state === 'suspended') { ac.resume(); nextT = ac.currentTime + .05; return; }
    while (nextT < ac.currentTime + .3) { schedule(step, nextT); nextT += STEP; step++; }
  }
  function startMusic() {
    init(); if (!ac || musicOn) return;
    musicOn = true; step = 0; nextT = ac.currentTime + .1;
    if (timer) clearInterval(timer);
    timer = setInterval(tick, 50);
  }
  function stopMusic() { musicOn = false; if (timer) clearInterval(timer); timer = null; }
  function toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.8; return muted; }
  return { init, play, startMusic, stopMusic, toggleMute, get muted() { return muted; } };
})();

/* ------------------------------ 3) INPUT ------------------------------ */
// Azioni logiche: left,right,up,down,jump,shoot,lazo,start,pause (tastiera + Gamepad API standard)
const Input = (() => {
  const keys = {}, cur = {}, prev = {};
  const map = {
    left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'],
    jump: ['Space'], shoot: ['KeyJ', 'KeyZ'], lazo: ['KeyK', 'KeyX'], start: ['Enter'], pause: ['KeyP', 'Escape'], menu: ['Backspace'],
  };
  const actions = Object.keys(map);
  let padName = '';
  addEventListener('keydown', e => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    keys[e.code] = true;
    if (e.code === 'KeyM') Snd.toggleMute();
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  function poll() {
    for (const a of actions) prev[a] = !!cur[a];
    for (const a of actions) cur[a] = map[a].some(k => keys[k]);
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    padName = gp ? gp.id : '';
    if (gp) {
      const b = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0, dz = 0.35;
      cur.left  = cur.left  || b(14) || ax < -dz;
      cur.right = cur.right || b(15) || ax > dz;
      cur.up    = cur.up    || b(12) || ay < -dz;
      cur.down  = cur.down  || b(13) || ay > dz;
      cur.jump  = cur.jump  || b(0);                 // A / Croce
      cur.shoot = cur.shoot || b(2) || b(5);         // X / Quadrato (+ RB)
      cur.lazo  = cur.lazo  || b(3);                 // Y / Triangolo
      cur.start = cur.start || b(9);                 // Start
      cur.pause = cur.pause || b(9);
      cur.menu  = cur.menu  || b(1);                 // B / Cerchio
    }
  }
  return {
    poll,
    held: a => !!cur[a],
    pressed: a => !!cur[a] && !prev[a],
    released: a => !cur[a] && !!prev[a],
    get pad() { return padName; },
  };
})();

/* ------------------------------ 4) STATO & MONDO ------------------------------ */
let mode = 'title';          // title | play | pause | gameover
let G = null;                // stato di partita
let titleT = 0, overT = 0;
const mouse = { x: 0, y: 0, down: false };
const ambient = Array.from({ length: 50 }, () => ({ x: rand(0, W), y: rand(0, H), vx: rand(10, 40), vy: rand(-6, 6), s: rand(1, 3.2), a: rand(.15, .45) }));
const BTN = { x: W / 2 - 125, y: 338, w: 250, h: 66 };
const POWER_INFO = {
  horse:  { name: 'CAVALLO',  dur: 9,  col: '#c98a4b', msg: 'Super velocita\' e salto potenziato!' },
  alpaca: { name: 'ALPACA',   dur: 8,  col: '#9fe3ff', msg: 'Scudo protettivo!' },
  hen:    { name: 'GALLINA',  dur: 12, col: '#ffe9a8', msg: 'Doppio salto + planata (tieni SALTO)!' },
  bull:   { name: 'TORO',     dur: 6,  col: '#ff6a4d', msg: 'CARICA DEVASTANTE!' },
};
const POWER_TYPES = Object.keys(POWER_INFO);

function newGame() {
  let hi = 0; try { hi = +localStorage.getItem('dusty_hi') || 0; } catch (e) {}
  G = {
    t: 0, camX: 0, lock: null, shake: 0, score: 0, bonus: 0, hi, maxX: 100,
    day: 1, dayTarget: 1, lastPhase: 0, toasts: [],
    bullets: [], enemies: [], pickups: [], plats: [], decor: [], parts: [],
    boss: null, bossCount: 0, nextBoss: 4000, genX: 0, sincePower: 0,
    p: { x: 100, y: GROUND - 44, w: 26, h: 44, vx: 0, vy: 0, face: 1, onGround: true, coyote: 0, jumps: 0,
         hp: 5, inv: 0, kb: 0, fireCd: 0, lazoCd: 0, stamina: 0, power: null, powerT: 0, dropT: 0,
         pull: null, rope: null, flash: 0, crouch: false, shoes: 0, deadly: false },
  };
  while (G.genX < W * 2) genChunk();
  toast('GIU / S = accovacciati per sparare ai serpenti', '#ffe9b0');
  toast('Raccogli 5 ferri di cavallo: colpo MORTIFERO!', '#ffd27a');
}

function toast(text, col = '#ffe9a8') { G.toasts.push({ text, t: 2.6, col }); if (G.toasts.length > 3) G.toasts.shift(); }
function puff(x, y, n, col = '#c9a574', spd = 90, grav = -20) {
  for (let i = 0; i < n; i++) G.parts.push({ x, y, vx: rand(-spd, spd), vy: rand(-spd, spd * .3), life: rand(.4, .9), max: .9, size: rand(2, 6), col, grav });
}

// Genera un "chunk" di mondo: piattaforme, decori, nemici e raccoglibili
function genChunk() {
  const x = G.genX, len = rand(330, 470), diff = 1 + G.score / 3500, safe = x < 850;
  if (Math.random() < .7) G.decor.push({ type: Math.random() < .5 ? 'bush' : 'post', x: x + rand(0, len) });
  if (Math.random() < .22) G.decor.push({ type: 'tree', x: x + rand(0, len) });
  if (Math.random() < .08) G.decor.push({ type: 'windmill', x: x + rand(0, len) });
  let top = null;
  const r = Math.random();
  if (r < .26)      { top = { x: x + rand(40, len - 160), y: GROUND - 62, w: rand(90, 150), type: 'fence' }; G.plats.push(top); }
  else if (r < .48) {
    const px = x + rand(20, Math.max(30, len - 300));
    G.plats.push({ x: px, y: GROUND - 92, w: 110, type: 'hay' });
    if (Math.random() < .55) { top = { x: px + 150, y: GROUND - 172, w: 230, type: 'barn', hook: true, ax: px + 150 + 34 }; G.plats.push(top); }
    else top = G.plats[G.plats.length - 1];
  }
  else if (r < .66) { const bx = x + rand(20, Math.max(30, len - 260)); top = { x: bx, y: GROUND - 175, w: 230, type: 'barn', hook: true, ax: bx + 34 }; G.plats.push(top); }
  else if (r < .8)  { const bx = x + rand(30, Math.max(40, len - 180)); top = { x: bx, y: GROUND - 150, w: 140, type: 'beam', hook: true, ax: bx + 24 }; G.plats.push(top); }
  // raccoglibili (mele/grano)
  if (top && Math.random() < .7) {
    for (let i = 0; i < 3; i++) G.pickups.push({ type: Math.random() < .6 ? 'apple' : 'wheat', x: top.x + 30 + i * 36, y: top.y - 30, w: 24, h: 24, t: rand(0, 6) });
  } else if (Math.random() < .5) {
    G.pickups.push({ type: Math.random() < .6 ? 'apple' : 'wheat', x: x + rand(60, len - 60), y: GROUND - 34, w: 24, h: 24, t: rand(0, 6) });
  }
  if (Math.random() < .22) {                                  // ferri di cavallo sparsi per il ranch
    const onTop = top && Math.random() < .5;
    G.pickups.push({ type: 'horseshoe', x: onTop ? top.x + top.w / 2 - 12 : x + rand(60, len - 60), y: onTop ? top.y - 36 : GROUND - 36, w: 24, h: 24, t: rand(0, 6) });
  }
  if (Math.random() < .04) G.pickups.push({ type: 'heart', x: x + rand(60, len - 60), y: GROUND - 40, w: 24, h: 24, t: 0 });
  // power-up animale: a distanza regolare
  G.sincePower += len;
  if (!safe && ((G.sincePower > 2000 && Math.random() < .5) || G.sincePower > 3200)) {
    G.sincePower = 0;
    const py = top && Math.random() < .5 ? top.y - 40 : GROUND - 44;
    const px = top && py < GROUND - 44 ? top.x + top.w / 2 : x + len / 2;
    G.pickups.push({ type: POWER_TYPES[Math.floor(Math.random() * 4)], x: px - 16, y: py, w: 32, h: 40, t: 0, animal: true });
  }
  // nemici
  if (!safe) {
    const n = Math.random() < clamp(.45 + diff * .12, 0, .9) ? (Math.random() < .35 ? 2 : 1) : 0;
    for (let i = 0; i < n; i++) spawnEnemy(x + rand(40, len - 40));
  }
  G.genX += len;
}

function spawnEnemy(x, forceType) {
  const r = Math.random();
  const type = forceType || (G.score > 600 && r > .72 ? 'boar' : (r < .5 ? 'wolf' : 'snake'));
  const defs = {
    wolf:  { w: 46, h: 28, hp: 2, speed: 70, chase: 215, sight: 380, pts: 100 },
    snake: { w: 38, h: 16, hp: 1, speed: 45, chase: 95,  sight: 220, pts: 60 },
    boar:  { w: 52, h: 34, hp: 4, speed: 60, chase: 0,   sight: 420, pts: 150 },
  }[type];
  G.enemies.push({ type, ...defs, x, y: GROUND - defs.h, vx: 0, face: Math.random() < .5 ? -1 : 1, state: 'patrol', t: rand(1, 2.5), hurt: 0 });
}

/* ------------------------------ 5) LOGICA ------------------------------ */
function hurtPlayer(dmg = 1, fromX = null) {
  const p = G.p;
  if (p.inv > 0 || p.power === 'bull') return;
  if (p.power === 'alpaca') { p.inv = .5; puff(p.x + p.w / 2, p.y + p.h / 2, 12, '#9fe3ff', 140); Snd.play('hit'); return; }
  p.hp -= dmg; p.inv = 1.3; p.kb = .25; p.flash = .2;
  const dir = fromX !== null ? Math.sign(p.x + p.w / 2 - fromX) || -p.face : -p.face;
  p.vx = dir * 260; p.vy = -380; p.onGround = false; G.shake = 8;
  Snd.play('hurt'); puff(p.x + p.w / 2, p.y + p.h / 2, 12, '#ff5a3c', 140);
  if (p.hp <= 0) gameOver();
}

function gameOver() {
  mode = 'gameover'; overT = 0; Snd.stopMusic(); Snd.play('die');
  if (G.score > G.hi) { G.hi = G.score; try { localStorage.setItem('dusty_hi', String(G.hi)); } catch (e) {} }
}

function addScore(n) { G.bonus += n; }

function givePower(type) {
  const p = G.p, info = POWER_INFO[type];
  p.power = type; p.powerT = info.dur; p.jumps = 0;
  Snd.play(type); toast(info.name + ': ' + info.msg, info.col);
}

function killEnemy(e) {
  e.dead = true; addScore(e.pts); Snd.play('die');
  puff(e.x + e.w / 2, e.y + e.h / 2, 14, '#b9855a', 150);
  if (Math.random() < .25) G.pickups.push({ type: Math.random() < .5 ? 'apple' : 'wheat', x: e.x + e.w / 2 - 12, y: e.y - 6, w: 24, h: 24, t: 0 });
}
function damageEnemy(e, n) {
  e.hp -= n; e.hurt = .12; Snd.play('hit');
  if (e.hp <= 0) killEnemy(e);
}

function updatePlayer(dt) {
  const p = G.p, lk = G.lock;
  p.inv = Math.max(0, p.inv - dt); p.kb = Math.max(0, p.kb - dt); p.fireCd -= dt; p.lazoCd -= dt;
  p.dropT = Math.max(0, p.dropT - dt); p.flash = Math.max(0, p.flash - dt);
  if (p.power) { p.powerT -= dt; if (p.powerT <= 0) { p.power = null; toast('Il potere svanisce...', '#ddd'); } }

  const horse = p.power === 'horse', hen = p.power === 'hen', bull = p.power === 'bull';
  const dir = (Input.held('right') ? 1 : 0) - (Input.held('left') ? 1 : 0);
  if (dir) p.face = dir;

  /* --- Accovacciamento (GIU / S / D-Pad giu): hitbox bassa e tiro rasoterra --- */
  const wantCrouch = Input.held('down') && p.onGround && !p.pull && !bull && p.kb <= 0;
  if (wantCrouch && !p.crouch) { p.crouch = true; p.y += 18; p.h = 26; }
  else if (!wantCrouch && p.crouch) { p.crouch = false; p.y -= 18; p.h = 44; }

  /* --- Lazo in corso: il cowboy viene trascinato verso l'ancoraggio sul tetto --- */
  if (p.pull) {
    const pl = p.pull; pl.t += dt;
    const tx = pl.tx - p.w / 2, ty = pl.ty - p.h, dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy), stp = 760 * dt;
    if (d <= stp + 3 || pl.t > 1) { p.x = tx; p.y = ty; p.vx = 0; p.vy = 0; p.onGround = true; p.jumps = 0; p.pull = null; puff(p.x + p.w / 2, p.y + p.h, 8); }
    else { p.x += dx / d * stp; p.y += dy / d * stp; p.vx = 0; p.vy = 0; }
    if (Input.pressed('jump')) { p.pull = null; p.vy = -520; }       // si puo' sganciare
    return;
  }

  /* --- Movimento orizzontale --- */
  const speed = 235 * (horse ? 1.65 : 1) * (p.crouch ? .3 : 1);
  if (p.kb <= 0) {
    if (bull) p.vx = p.face * 560;
    else {
      const target = dir * speed, acc = p.onGround ? 2200 : 1400;
      if (p.vx < target) p.vx = Math.min(target, p.vx + acc * dt); else if (p.vx > target) p.vx = Math.max(target, p.vx - acc * dt);
    }
  } else p.vx *= (1 - dt * 3);

  /* --- Salto (coyote time, doppio salto con Gallina, salto variabile, planata) --- */
  if (p.onGround) { p.coyote = .1; p.jumps = 0; } else p.coyote -= dt;
  if (Input.pressed('jump')) {
    if (Input.held('down') && p.onGround && p.y + p.h < GROUND - 1) { p.dropT = .25; p.onGround = false; }
    else if (p.coyote > 0) { p.vy = -640 * (horse ? 1.22 : 1); p.jumps = 1; p.coyote = 0; p.onGround = false; Snd.play('jump'); puff(p.x + p.w / 2, p.y + p.h, 5); }
    else if (hen && p.jumps < 2) { p.vy = -580; p.jumps = 2; Snd.play('jump'); puff(p.x + p.w / 2, p.y + p.h, 8, '#fff', 90); }
  }
  if (Input.released('jump') && p.vy < -260) p.vy *= .5;
  p.vy += 1750 * dt;
  if (hen && Input.held('jump') && p.vy > 70) p.vy = 70;            // planata
  p.vy = Math.min(p.vy, 900);

  /* --- Spostamento e collisioni --- */
  const prevBottom = p.y + p.h;
  p.x += p.vx * dt; p.y += p.vy * dt;
  const leftB = (lk ? lk.x0 : G.camX) + 6, rightB = lk ? lk.x1 - 6 - p.w : Infinity;
  p.x = clamp(p.x, leftB, rightB);
  p.onGround = false;
  if (p.y + p.h >= GROUND) { p.y = GROUND - p.h; if (p.vy > 150) puff(p.x + p.w / 2, GROUND, 6); p.vy = 0; p.onGround = true; }
  else if (p.vy >= 0 && p.dropT <= 0) {
    for (const pl of G.plats) {
      if (p.x + p.w > pl.x + 2 && p.x < pl.x + pl.w - 2 && prevBottom <= pl.y + 4 && p.y + p.h >= pl.y) {
        if (p.vy > 150) puff(p.x + p.w / 2, pl.y, 5);
        p.y = pl.y - p.h; p.vy = 0; p.onGround = true; break;
      }
    }
  }
  if (p.onGround && Math.abs(p.vx) > 120 && Math.random() < .3) puff(p.x + p.w / 2 - p.face * 8, p.y + p.h, 1, '#c9a574', 40);

  /* --- Sparo: normale, tiro rapido (stamina) o colpo MORTIFERO (5 ferri di cavallo) --- */
  if (Input.held('shoot') && p.fireCd <= 0) {
    const gy = p.y + (p.crouch ? 12 : 20);            // da accovacciato la canna e' bassa: colpisce i serpenti
    const gx = p.x + p.w / 2 + p.face * 22;
    if (p.deadly) {
      G.bullets.push({ x: gx, y: gy, vx: p.face * 950, life: 1.4, dmg: 10, deadly: true, hits: [] });
      p.deadly = false; p.shoes = 0; p.fireCd = .55; G.shake = 7;
      Snd.play('deadly'); puff(gx + p.face * 6, gy, 14, '#ff8a2a', 160, 0);
    } else {
      const rapid = p.stamina > 0;
      G.bullets.push({ x: gx, y: gy, vx: p.face * (rapid ? 820 : 700), life: .9 });
      p.fireCd = rapid ? .09 : .36;
      if (rapid) p.stamina = Math.max(0, p.stamina - 3.5);
      Snd.play('shoot'); puff(gx + p.face * 4, gy, 3, '#ffd34d', 60, 0);
    }
  }

  /* --- Lazo: aggancio ai tetti oppure richiamo dei bonus --- */
  if (Input.pressed('lazo') && p.lazoCd <= 0) {
    p.lazoCd = .55; Snd.play('lazo');
    const hx = p.x + p.w / 2, hy = p.y + 14;
    let best = null, bd = 1e9;
    for (const pl of G.plats) {
      if (!pl.hook) continue;
      const dx = pl.ax - hx, dy = pl.y - hy, d = Math.hypot(dx, dy);
      if (d > 330 || (pl.y + 8 > p.y + p.h && p.y > pl.y - 20)) continue;
      const sc = d - (Math.sign(dx) === p.face ? 70 : 0);
      if (sc < bd) { bd = sc; best = pl; }
    }
    if (best) { p.pull = { tx: best.ax, ty: best.y, t: 0 }; p.rope = { x: best.ax, y: best.y, t: .5 }; }
    else {
      let pk = null, pd = 290;
      for (const it of G.pickups) { const d = Math.hypot(it.x + it.w / 2 - hx, it.y + it.h / 2 - hy); if (d < pd) { pd = d; pk = it; } }
      if (pk) { pk.pulled = true; p.rope = { x: pk.x + pk.w / 2, y: pk.y + pk.h / 2, t: .35, follow: pk }; }
      else p.rope = { x: hx + p.face * 120, y: hy - 20, t: .2 };
    }
  }
  if (p.rope) { p.rope.t -= dt; if (p.rope.t <= 0 && !p.pull) p.rope = null; }
}

function startBoss() {
  const type = G.bossCount % 2 === 0 ? 'wolf' : 'boar';
  G.lock = { x0: G.camX, x1: G.camX + W };
  G.enemies = [];
  const hp = 35 + G.bossCount * 15;
  G.boss = { type, x: G.lock.x1 - 190, y: GROUND - 80, w: 116, h: 80, vx: 0, vy: 0, face: -1, hp, max: hp,
             state: 'intro', t: 1.8, hurt: 0, cd: 0, next: 'charge', combo: 0, name: type === 'wolf' ? 'LUPO ALPHA' : 'CINGHIALE COLOSSALE', die: 0 };
  Snd.play('roar'); G.shake = 12; toast('!!! ' + G.boss.name + ' !!!', '#ff7a5a');
}

function chooseAttack(b) {
  const r = Math.random(), low = b.hp < b.max * .5;
  if (b.type === 'wolf') b.next = r < .4 ? 'charge' : (r < .8 ? 'leap' : (G.enemies.length < 3 ? 'howl' : 'charge'));
  else b.next = r < (low ? .75 : .55) ? 'charge' : 'leap';
  b.state = 'tele'; b.t = low ? .5 : .75;
  Snd.play(b.type === 'wolf' ? 'wolf' : 'boar');
}

function damageBoss(n) {
  const b = G.boss; if (!b || b.state === 'dying') return;
  b.hp -= n; b.hurt = .1; Snd.play('hit');
  if (b.hp <= 0) { b.state = 'dying'; b.t = 1.6; b.vx = 0; Snd.play('roar'); G.shake = 14; }
}

function updateBoss(b, dt) {
  const p = G.p, lk = G.lock;
  b.t -= dt; b.hurt = Math.max(0, b.hurt - dt); b.cd = Math.max(0, b.cd - dt);
  const cx = b.x + b.w / 2, pcx = p.x + p.w / 2;
  if (b.state === 'dying') {
    if (Math.random() < .5) puff(b.x + rand(0, b.w), b.y + rand(0, b.h), 3, Math.random() < .5 ? '#ffb347' : '#ff5a3c', 160);
    if (b.t <= 0) {                                     // sconfitto: ricompense, il mondo riprende a scorrere
      addScore(1500); Snd.play('win'); toast('BOSS SCONFITTO! +1500', '#ffe27a');
      G.pickups.push({ type: POWER_TYPES[Math.floor(Math.random() * 4)], x: cx - 16, y: GROUND - 44, w: 32, h: 40, t: 0, animal: true });
      p.hp = Math.min(5, p.hp + 1);
      G.boss = null; G.lock = null; G.bossCount++; G.nextBoss = 4000 * (G.bossCount + 1);
    }
    return;
  }
  if (b.state === 'intro') { if (b.t <= 0) { b.state = 'idle'; b.t = 1; } }
  else if (b.state === 'idle') { b.face = pcx < cx ? -1 : 1; b.vx = 0; if (b.t <= 0) chooseAttack(b); }
  else if (b.state === 'tele') {
    b.face = pcx < cx ? -1 : 1;
    if (b.t <= 0) {
      if (b.next === 'charge') { b.state = 'charge'; b.vx = b.face * (b.type === 'boar' ? 600 : 520); b.t = 2.4; }
      else if (b.next === 'leap') { b.state = 'leap'; b.vy = -1000; b.vx = clamp((pcx - cx) * .95, -500, 500); }
      else { b.state = 'howl'; b.t = 1; Snd.play('wolf'); for (let i = 0; i < 2; i++) spawnEnemy(i ? lk.x1 - 80 : lk.x0 + 80, 'wolf'); }
    }
  }
  else if (b.state === 'charge') {
    if ((b.vx < 0 && b.x <= lk.x0 + 4) || (b.vx > 0 && b.x + b.w >= lk.x1 - 4) || b.t <= 0) {
      b.state = 'stun'; b.t = .9; b.vx = 0; G.shake = 10; Snd.play('slam'); puff(cx, GROUND, 14, '#c9a574', 160);
    }
  }
  else if (b.state === 'howl' || b.state === 'stun') { if (b.t <= 0) { b.state = 'idle'; b.t = .6; } }

  b.vy += 1900 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
  b.x = clamp(b.x, lk.x0, lk.x1 - b.w);
  if (b.y + b.h >= GROUND) {
    b.y = GROUND - b.h;
    if (b.state === 'leap' && b.vy > 0) {                   // atterraggio: onda d'urto
      b.vx = 0; b.state = 'stun'; b.t = .7; G.shake = 14; Snd.play('slam'); puff(b.x + b.w / 2, GROUND, 22, '#c9a574', 230);
      if (p.onGround && Math.abs(pcx - (b.x + b.w / 2)) < 200) hurtPlayer(1, b.x + b.w / 2);
    }
    b.vy = 0;
  }
  // contatto con il giocatore
  if (aabb(p, b)) {
    if (p.power === 'bull') { if (b.cd <= 0) { damageBoss(4); b.cd = .45; p.vx = -p.face * 100; } }
    else if (p.vy > 0 && p.y + p.h < b.y + 34) { damageBoss(3); p.vy = -520; p.jumps = 1; }
    else hurtPlayer(1, b.x + b.w / 2);
  }
}

function updateEnemy(e, dt) {
  const p = G.p;
  const dx = (p.x + p.w / 2) - (e.x + e.w / 2);
  const sees = Math.abs(dx) < e.sight && Math.abs((p.y + p.h) - (e.y + e.h)) < 140;
  e.t -= dt; e.hurt = Math.max(0, e.hurt - dt);
  if (e.type === 'boar') {                                  // cinghiale: carica dopo carica
    if (e.state === 'windup') { e.vx = 0; if (e.t <= 0) { e.state = 'charge'; e.t = 1.1; e.vx = e.face * 390; } }
    else if (e.state === 'charge') { if (e.t <= 0) { e.state = 'rest'; e.t = .9; e.vx = 0; } }
    else if (e.state === 'rest') { if (e.t <= 0) { e.state = 'patrol'; e.t = rand(1, 2); } }
    else {
      if (e.t <= 0) { e.face *= -1; e.t = rand(1.2, 2.6); }
      e.vx = e.face * e.speed;
      if (sees) { e.face = Math.sign(dx) || 1; e.state = 'windup'; e.t = .55; Snd.play('boar', 1500); }
    }
  } else {                                                  // lupi e serpenti: pattuglia + inseguimento a vista
    if (sees) { if (e.state !== 'chase') Snd.play(e.type, 2500); e.state = 'chase'; e.face = Math.sign(dx) || 1; e.vx = e.face * e.chase; }
    else { e.state = 'patrol'; if (e.t <= 0) { e.face *= -1; e.t = rand(1.2, 2.8); } e.vx = e.face * e.speed; }
  }
  e.x += e.vx * dt;
  if (G.lock) e.x = clamp(e.x, G.lock.x0, G.lock.x1 - e.w);
  // contatto
  if (aabb(p, e)) {
    if (p.power === 'bull') killEnemy(e);
    else if (p.vy > 100 && p.y + p.h < e.y + 16) { damageEnemy(e, 2); p.vy = -430; p.jumps = Math.min(p.jumps, 1); }
    else hurtPlayer(1, e.x + e.w / 2);
  }
}

function updatePlay(dt) {
  G.t += dt;
  const p = G.p;
  if (Input.pressed('pause')) { mode = 'pause'; return; }

  // Ciclo giorno/notte: cambia ogni 2000 punti
  const phase = Math.floor(G.score / 2000);
  G.dayTarget = phase % 2 === 0 ? 1 : 0;
  if (phase !== G.lastPhase) { G.lastPhase = phase; toast(G.dayTarget ? 'Sorge il sole...' : 'Scende la notte...', G.dayTarget ? '#ffe27a' : '#9fb4ff'); }
  G.day += clamp(G.dayTarget - G.day, -dt * .35, dt * .35);

  updatePlayer(dt);

  // Camera: mai all'indietro; bloccata durante il boss
  if (G.lock) G.camX = lerp(G.camX, G.lock.x0, Math.min(1, dt * 8));
  else G.camX = Math.max(G.camX, p.x - W * .35);

  while (G.genX < G.camX + W * 2) genChunk();
  G.maxX = Math.max(G.maxX, p.x);
  G.score = Math.floor((G.maxX - 100) / 10) + G.bonus;
  if (!G.boss && G.score >= G.nextBoss) startBoss();

  // stamina: nessun decadimento, si ricarica solo raccogliendo mele/grano
  // proiettili (il colpo mortifero trapassa i nemici e fa danno pesante)
  for (const b of G.bullets) {
    b.x += b.vx * dt; b.life -= dt;
    if (b.deadly) puff(b.x, b.y, 1, '#ff9a3a', 40, 0);
    const tol = b.deadly ? 16 : 2;
    for (const e of G.enemies) {
      if (e.dead || b.life <= 0 || (b.hits && b.hits.includes(e))) continue;
      if (b.x > e.x && b.x < e.x + e.w && b.y > e.y - tol && b.y < e.y + e.h + tol) {
        damageEnemy(e, b.dmg || 1);
        if (b.deadly) { b.hits.push(e); puff(e.x + e.w / 2, e.y + e.h / 2, 12, '#ff7a2a', 170, 0); } else b.life = 0;
      }
    }
    const bs = G.boss;
    if (bs && bs.state !== 'dying' && b.life > 0 && b.x > bs.x && b.x < bs.x + bs.w && b.y > bs.y && b.y < bs.y + bs.h) {
      damageBoss(b.dmg || 1); b.life = 0;
      puff(b.x, b.y, b.deadly ? 18 : 3, b.deadly ? '#ff7a2a' : '#ff9a5a', b.deadly ? 200 : 80, 0);
      if (b.deadly) G.shake = 12;
    }
  }
  G.bullets = G.bullets.filter(b => b.life > 0 && b.x > G.camX - 50 && b.x < G.camX + W + 50);

  for (const e of G.enemies) updateEnemy(e, dt);
  G.enemies = G.enemies.filter(e => !e.dead && e.x + e.w > G.camX - 300);
  if (G.boss) updateBoss(G.boss, dt);

  // raccoglibili
  for (const it of G.pickups) {
    it.t += dt;
    if (it.pulled) {                                        // attirato dal lazo
      const dx = p.x + p.w / 2 - (it.x + it.w / 2), dy = p.y + p.h / 2 - (it.y + it.h / 2), d = Math.hypot(dx, dy) || 1;
      it.x += dx / d * 800 * dt; it.y += dy / d * 800 * dt;
    }
    if (aabb(p, it)) {
      it.got = true; Snd.play('pickup');
      if (it.type === 'apple') { p.stamina = Math.min(100, p.stamina + 30); addScore(50); }
      else if (it.type === 'wheat') { p.stamina = Math.min(100, p.stamina + 45); addScore(80); }
      else if (it.type === 'heart') { p.hp = Math.min(5, p.hp + 1); toast('+1 vita', '#ff8a9a'); }
      else if (it.type === 'horseshoe') {
        addScore(25);
        if (!p.deadly) {
          p.shoes++;
          if (p.shoes >= 5) { p.deadly = true; toast('COLPO MORTIFERO PRONTO! Il prossimo sparo e\' letale', '#ff9a4a'); Snd.play('win'); }
        }
      }
      else givePower(it.type);
      puff(it.x + it.w / 2, it.y + it.h / 2, 8, '#ffe27a', 100, 0);
    }
  }
  G.pickups = G.pickups.filter(i => !i.got && i.x + i.w > G.camX - 300);
  G.plats = G.plats.filter(pl => pl.x + pl.w > G.camX - 400);
  G.decor = G.decor.filter(d => d.x > G.camX - 400);

  // particelle, toast, shake
  for (const q of G.parts) { q.x += q.vx * 1 * dt; q.y += q.vy * dt; q.vy += q.grav * dt; q.life -= dt; q.vx *= .98; }
  G.parts = G.parts.filter(q => q.life > 0);
  for (const t of G.toasts) t.t -= dt;
  G.toasts = G.toasts.filter(t => t.t > 0);
  G.shake = Math.max(0, G.shake - dt * 30);
}

/* ------------------------------ 6) RENDERING ------------------------------ */
// ---- Sfondo parallasse con ciclo giorno/notte ----
function hillLine(c, par, camX, base, a1, f1, a2, f2, ph, col) {
  c.fillStyle = col; c.beginPath(); c.moveTo(0, H);
  for (let x = 0; x <= W + 20; x += 20) {
    const wx = x + camX * par;
    c.lineTo(x, base + Math.sin(wx * f1 + ph) * a1 + Math.sin(wx * f2 + ph * 2) * a2);
  }
  c.lineTo(W, H); c.closePath(); c.fill();
}
// Mulino a vento americano (tipo "Aermotor"): traliccio, ruota a molte pale, coda direzionale
function drawWindmill(c, x, base, s, t, colT, colB) {
  c.save(); c.translate(x, base); c.scale(s, s);
  const th = 150;
  c.strokeStyle = colT; c.fillStyle = colT; c.lineCap = 'round';
  c.lineWidth = 3.5; c.beginPath(); c.moveTo(-24, 0); c.lineTo(-5, -th); c.moveTo(24, 0); c.lineTo(5, -th); c.stroke();
  c.lineWidth = 1.6;
  for (let i = 0; i < 6; i++) {                          // controventi incrociati
    const y0 = -i * th / 6, y1 = -(i + 1) * th / 6, w0 = lerp(24, 5, i / 6), w1 = lerp(24, 5, (i + 1) / 6);
    c.beginPath(); c.moveTo(-w0, y0); c.lineTo(w1, y1); c.moveTo(w0, y0); c.lineTo(-w1, y1); c.moveTo(-w1, y1); c.lineTo(w1, y1); c.stroke();
  }
  c.translate(0, -th);
  c.lineWidth = 3; c.beginPath(); c.moveTo(-6, 0); c.lineTo(-56, 0); c.stroke();           // asta della coda
  c.fillStyle = colB; c.beginPath(); c.moveTo(-70, -13); c.lineTo(-38, -5); c.lineTo(-38, 5); c.lineTo(-70, 13); c.closePath(); c.fill();
  c.fillStyle = colT; c.fillRect(-8, -6, 20, 12);                                          // testata
  c.save(); c.translate(12, 0); c.rotate(t);
  c.strokeStyle = colB; c.fillStyle = colB; c.lineWidth = 2;
  c.beginPath(); c.arc(0, 0, 46, 0, 7); c.stroke();
  c.beginPath(); c.arc(0, 0, 20, 0, 7); c.stroke();
  const n = 18;
  for (let i = 0; i < n; i++) {                          // 18 pale
    c.rotate(Math.PI * 2 / n);
    c.beginPath(); c.moveTo(20, -2.2); c.lineTo(46, -4.5); c.lineTo(46, 4.5); c.lineTo(20, 2.2); c.closePath(); c.fill();
  }
  c.restore();
  c.fillStyle = colT; c.beginPath(); c.arc(12, 0, 5, 0, 7); c.fill();
  c.restore();
}

function drawBackground(c, camX, day, t) {
  // cielo
  const top = [mixCol([6, 10, 40], [92, 170, 228], day), 0], bot = [mixCol([40, 40, 90], [250, 226, 176], day)];
  const g = c.createLinearGradient(0, 0, 0, GROUND);
  g.addColorStop(0, top[0]); g.addColorStop(1, bot[0]); c.fillStyle = g; c.fillRect(0, 0, W, H);
  const dusk = 1 - Math.abs(day - .5) * 2;                  // tramonto/alba nelle transizioni
  if (dusk > .05) { const g2 = c.createLinearGradient(0, GROUND - 260, 0, GROUND); g2.addColorStop(0, 'rgba(255,120,60,0)'); g2.addColorStop(1, `rgba(255,120,60,${dusk * .55})`); c.fillStyle = g2; c.fillRect(0, 0, W, H); }
  // stelle
  if (day < .8) { c.fillStyle = '#fff'; for (let i = 0; i < 80; i++) { c.globalAlpha = (1 - day) * (.4 + .6 * Math.abs(Math.sin(t * 2 + i))); c.fillRect(hash(i) * W, hash(i + 99) * 260, 2, 2); } c.globalAlpha = 1; }
  // sole / luna
  const sy = lerp(520, 90, day), my = lerp(90, 520, day);
  c.fillStyle = '#fff3b0'; c.beginPath(); c.arc(W * .72, sy, 38, 0, 7); c.fill();
  c.fillStyle = 'rgba(255,243,176,.25)'; c.beginPath(); c.arc(W * .72, sy, 60, 0, 7); c.fill();
  c.fillStyle = '#e8ecff'; c.beginPath(); c.arc(W * .25, my, 28, 0, 7); c.fill();
  c.fillStyle = 'rgba(10,15,50,.35)'; c.beginPath(); c.arc(W * .25 + 9, my - 4, 24, 0, 7); c.fill();
  // nuvole
  c.fillStyle = mixCol([60, 60, 100], [255, 255, 255], day); c.globalAlpha = .75;
  for (let i = -1; i < 5; i++) {
    const idx = Math.floor(camX * .05 / 330) + i, x = idx * 330 - camX * .05 + 0, y = 60 + hash(idx) * 100;
    const xx = ((idx * 330 - camX * .05) % 100000);
    c.beginPath(); c.arc(xx, y, 22, 0, 7); c.arc(xx + 26, y - 8, 28, 0, 7); c.arc(xx + 58, y, 22, 0, 7); c.fill();
  }
  c.globalAlpha = 1;
  // colline lontane / medie
  hillLine(c, .12, camX, 330, 28, .004, 10, .011, 1, mixCol([22, 28, 62], [140, 160, 190], day));
  // sagome di fattorie lontane
  const fi0 = Math.floor(camX * .3 / 520) - 1;
  for (let i = fi0; i < fi0 + 4; i++) {
    const x = i * 520 + 120 - camX * .3, h = hash(i);
    if (h < .35) continue;
    c.fillStyle = mixCol([20, 22, 48], [120, 120, 140], day);
    c.fillRect(x, 330, 70, 36); c.beginPath(); c.moveTo(x - 6, 332); c.lineTo(x + 35, 306); c.lineTo(x + 76, 332); c.fill();
    if (h > .65) { c.fillRect(x + 82, 296, 20, 70); c.beginPath(); c.arc(x + 92, 296, 10, Math.PI, 0); c.fill(); }
  }
  // mulini a vento americani lontani, di tanto in tanto
  const wi0 = Math.floor(camX * .3 / 520) - 1;
  for (let i = wi0; i < wi0 + 4; i++) {
    if (hash(i + 50) < .7) continue;
    drawWindmill(c, i * 520 + 340 - camX * .3, 384, .72, t * 1.4 + i, mixCol([22, 24, 50], [112, 112, 132], day), mixCol([30, 32, 60], [150, 150, 168], day));
  }
  hillLine(c, .3, camX, 370, 22, .006, 12, .017, 3, mixCol([20, 38, 40], [102, 150, 84], day));
  hillLine(c, .55, camX, 405, 14, .009, 6, .03, 5, mixCol([22, 46, 32], [88, 140, 64], day));
  // recinti lontani
  c.fillStyle = mixCol([40, 28, 20], [140, 100, 60], day);
  const f0 = Math.floor(camX * .7 / 60) - 1;
  for (let i = f0; i < f0 + 18; i++) { const x = i * 60 - camX * .7; if (hash(i + 7) < .5) { c.fillRect(x, 408, 5, 32); c.fillRect(x - 30, 416, 66, 3); c.fillRect(x - 30, 426, 66, 3); } }
}

function drawGround(c, camX) {
  const g = c.createLinearGradient(0, GROUND, 0, H); g.addColorStop(0, '#a8814f'); g.addColorStop(1, '#6a4a28');
  c.fillStyle = g; c.fillRect(0, GROUND, W, H - GROUND);
  c.fillStyle = '#6d8f3a'; c.fillRect(0, GROUND - 4, W, 8);
  c.strokeStyle = 'rgba(70,45,20,.55)'; c.lineWidth = 3;
  for (const y of [GROUND + 30, GROUND + 62]) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  const i0 = Math.floor(camX / 40);
  for (let i = i0; i < i0 + W / 40 + 2; i++) {
    const x = i * 40 - camX, h = hash(i);
    c.fillStyle = '#7ba043'; c.fillRect(x + h * 20, GROUND - 10, 2, 8); c.fillRect(x + h * 20 + 4, GROUND - 7, 2, 5);
    if (h > .6) { c.fillStyle = '#8c6c42'; c.beginPath(); c.arc(x + 14, GROUND + 18 + h * 60, 2 + h * 3, 0, 7); c.fill(); }
  }
}

function drawDecor(c, d) {
  const x = d.x, y = GROUND;
  if (d.type === 'bush') { c.fillStyle = '#4f7a33'; c.beginPath(); c.arc(x, y - 10, 16, 0, 7); c.arc(x + 16, y - 8, 12, 0, 7); c.arc(x - 14, y - 6, 11, 0, 7); c.fill(); }
  else if (d.type === 'post') { c.fillStyle = '#6b4a2a'; c.fillRect(x, y - 40, 6, 40); c.fillRect(x - 24, y - 30, 54, 4); c.fillRect(x - 24, y - 18, 54, 4); }
  else if (d.type === 'tree') {
    c.fillStyle = '#5a3a20'; c.fillRect(x - 6, y - 90, 12, 90);
    c.fillStyle = '#3f6a2b'; c.beginPath(); c.arc(x, y - 105, 38, 0, 7); c.arc(x - 28, y - 85, 26, 0, 7); c.arc(x + 28, y - 85, 26, 0, 7); c.fill();
  } else if (d.type === 'windmill') {
    drawWindmill(c, x, y, 1, G ? G.t : 0, '#6b5a48', '#d4cdb8');
  }
}

function drawPlat(c, pl, near) {
  const x = pl.x, y = pl.y, w = pl.w;
  if (pl.type === 'fence') {
    c.fillStyle = '#8a5f35'; c.fillRect(x, y, w, 8); c.fillRect(x, y + 22, w, 6);
    for (let px = x + 4; px < x + w - 4; px += 36) c.fillRect(px, y, 8, GROUND - y);
  } else if (pl.type === 'hay') {
    c.fillStyle = '#d9b44a'; c.fillRect(x, y, w, GROUND - y);
    c.strokeStyle = '#a88524'; c.lineWidth = 2;
    for (let i = 0; i < 9; i++) { c.beginPath(); c.moveTo(x + 6, y + 8 + i * 9); c.lineTo(x + w - 6, y + 12 + i * 9); c.stroke(); }
    c.fillStyle = '#c9a038'; c.fillRect(x, y, w, 5);
  } else if (pl.type === 'barn') {
    c.fillStyle = '#9e2f26'; c.fillRect(x + 6, y + 8, w - 12, GROUND - y - 8);
    c.strokeStyle = '#f4ead2'; c.lineWidth = 4; c.strokeRect(x + w / 2 - 36, GROUND - 90, 72, 90);
    c.beginPath(); c.moveTo(x + w / 2 - 36, GROUND - 90); c.lineTo(x + w / 2 + 36, GROUND); c.moveTo(x + w / 2 + 36, GROUND - 90); c.lineTo(x + w / 2 - 36, GROUND); c.stroke();
    c.fillStyle = '#4a2a1a'; c.fillRect(x - 6, y - 4, w + 12, 14);             // tetto (piattaforma)
    c.fillStyle = '#6a3a22'; c.fillRect(x - 6, y - 4, w + 12, 4);
  } else if (pl.type === 'beam') {
    c.fillStyle = '#6b4a2a'; c.fillRect(x, y, w, 12); c.fillStyle = '#8a6238'; c.fillRect(x, y, w, 4);
    c.strokeStyle = '#4a3220'; c.lineWidth = 3; c.beginPath(); c.moveTo(x + 10, y + 12); c.lineTo(x + 10, y + 50); c.moveTo(x + w - 10, y + 12); c.lineTo(x + w - 10, y + 50); c.stroke();
  }
  if (pl.hook) {                                            // anello d'aggancio del lazo
    const pulse = 1 + Math.sin(G.t * 6) * .15;
    c.strokeStyle = near ? '#ffe27a' : 'rgba(255,226,122,.45)'; c.lineWidth = near ? 3 : 2;
    c.beginPath(); c.arc(pl.ax, pl.y - 12, 8 * pulse, 0, 7); c.stroke();
  }
}

function heart(c, x, y, s, col) {
  c.fillStyle = col; c.beginPath();
  c.moveTo(x, y + s * .35); c.bezierCurveTo(x - s * .6, y - s * .3, x - s * .2, y - s * .75, x, y - s * .25);
  c.bezierCurveTo(x + s * .2, y - s * .75, x + s * .6, y - s * .3, x, y + s * .35); c.fill();
}

function drawCowboy(c, p, t) {
  if (p.inv > 0 && Math.floor(t * 20) % 2 === 0) return;
  const cx = p.x + p.w / 2, by = p.y + p.h;
  c.save(); c.translate(cx, by); c.scale(p.face, 1);
  if (p.crouch) c.scale(1, .52);
  const run = p.onGround && Math.abs(p.vx) > 25, leg = run ? Math.sin(t * 16) * 9 : (p.onGround ? 0 : 5);
  if (p.power === 'bull') { c.fillStyle = 'rgba(255,90,60,.25)'; c.beginPath(); c.ellipse(-4, -22, 30, 26, 0, 0, 7); c.fill(); }
  c.fillStyle = '#2b3a67'; c.fillRect(-8 + leg, -18, 7, 14); c.fillRect(1 - leg, -18, 7, 14);       // gambe
  c.fillStyle = '#4a2c14'; c.fillRect(-9 + leg, -5, 9, 5); c.fillRect(0 - leg, -5, 9, 5);           // stivali
  c.fillStyle = '#b3342b'; c.fillRect(-9, -35, 18, 18);                                            // camicia
  c.fillStyle = '#6b3e1e'; c.fillRect(-9, -33, 6, 15); c.fillRect(3, -33, 6, 15);                  // gilet
  c.fillStyle = '#e8c04a'; c.fillRect(-6, -37, 12, 4);                                             // fazzoletto
  c.fillStyle = '#e8b48a'; c.beginPath(); c.arc(0, -42, 7, 0, 7); c.fill();                        // testa
  c.fillStyle = '#4a2c14'; c.fillRect(-14, -48, 28, 4); c.fillRect(-7, -58, 14, 11);               // cappello
  c.fillStyle = '#e8b48a'; c.fillRect(3, -26, 12, 5);                                              // braccio
  c.fillStyle = '#333'; c.fillRect(13, -28, 11, 5); c.fillRect(13, -24, 4, 6);                     // pistola
  c.fillStyle = '#111'; c.fillRect(5, -41, 3, 3);                                                  // occhio
  if (p.power === 'hen' && !p.onGround && Input.held('jump')) { c.fillStyle = '#fff'; c.beginPath(); c.ellipse(-12, -30 + Math.sin(t * 30) * 5, 5, 12, .5, 0, 7); c.fill(); }
  c.restore();
  if (p.deadly) {                                      // aura del colpo mortifero pronto
    const pu = 1 + Math.sin(t * 8) * .1;
    c.strokeStyle = 'rgba(255,120,40,.9)'; c.fillStyle = 'rgba(255,120,40,.18)'; c.lineWidth = 3;
    c.beginPath(); c.arc(cx, by - p.h / 2, (p.h * .75 + 6) * pu, 0, 7); c.fill(); c.stroke();
  }
  if (p.power === 'alpaca') {
    c.fillStyle = 'rgba(159,227,255,.25)'; c.strokeStyle = 'rgba(159,227,255,.9)'; c.lineWidth = 3;
    c.beginPath(); c.arc(cx, by - 26, 36, 0, 7); c.fill(); c.stroke();
  }
  if (p.power === 'horse' && Math.abs(p.vx) > 100) { c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 2; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(cx - p.face * 22, by - 12 - i * 12); c.lineTo(cx - p.face * (50 + i * 8), by - 12 - i * 12); c.stroke(); } }
}

function drawAnimal(c, type, x, by, s, t) {         // x centro, by base; rivolto a destra
  c.save(); c.translate(x, by); c.scale(s, s);
  const k = Math.sin(t * 8) * 3;
  if (type === 'horse') {
    c.fillStyle = '#8a5a2b'; c.beginPath(); c.ellipse(0, -26, 22, 12, 0, 0, 7); c.fill();
    c.fillRect(-18, -20, 5, 20 + k * .3); c.fillRect(-8, -20, 5, 20 - k * .3); c.fillRect(6, -20, 5, 20 + k * .3); c.fillRect(14, -20, 5, 20 - k * .3);
    c.beginPath(); c.moveTo(14, -32); c.lineTo(24, -52); c.lineTo(34, -46); c.lineTo(22, -26); c.fill();
    c.beginPath(); c.ellipse(32, -46, 9, 5, .5, 0, 7); c.fill();
    c.fillStyle = '#2a1a0a'; c.fillRect(14, -52, 8, 18); c.beginPath(); c.moveTo(-20, -30); c.lineTo(-34, -14); c.lineTo(-18, -22); c.fill();
    c.fillStyle = '#111'; c.fillRect(30, -50, 3, 3);
  } else if (type === 'alpaca') {
    c.fillStyle = '#f1e6cf'; c.beginPath(); c.ellipse(0, -22, 16, 12, 0, 0, 7); c.fill();
    c.fillRect(-10, -14, 4, 14); c.fillRect(6, -14, 4, 14); c.fillRect(8, -50, 7, 32);
    c.beginPath(); c.ellipse(16, -54, 8, 6, 0, 0, 7); c.fill(); c.fillRect(11, -64, 3, 8); c.fillRect(17, -64, 3, 8);
    c.fillStyle = '#111'; c.fillRect(18, -56, 2, 2);
  } else if (type === 'hen') {
    c.fillStyle = '#fff'; c.beginPath(); c.ellipse(0, -14, 11, 9, 0, 0, 7); c.fill();
    c.beginPath(); c.moveTo(-9, -18); c.lineTo(-18, -28); c.lineTo(-12, -10); c.fill();
    c.beginPath(); c.arc(9, -25, 5, 0, 7); c.fill();
    c.fillStyle = '#d33'; c.fillRect(7, -31, 5, 4); c.fillStyle = '#f5a623'; c.fillRect(13, -25, 5, 3);
    c.fillRect(-3, -6, 2, 6); c.fillRect(3, -6, 2, 6);
    c.fillStyle = '#111'; c.fillRect(10, -27, 2, 2);
  } else if (type === 'bull') {
    c.fillStyle = '#4b2e22'; c.beginPath(); c.ellipse(0, -28, 25, 16, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(14, -40, 12, 10, 0, 0, 7); c.fill();
    c.fillRect(-18, -20, 6, 20), c.fillRect(-6, -20, 6, 20), c.fillRect(8, -20, 6, 20), c.fillRect(18, -20, 6, 20);
    c.beginPath(); c.ellipse(28, -28, 11, 9, 0, 0, 7); c.fill();
    c.strokeStyle = '#f4ead2'; c.lineWidth = 3; c.beginPath(); c.moveTo(24, -35); c.quadraticCurveTo(22, -48, 30, -50); c.moveTo(34, -35); c.quadraticCurveTo(40, -46, 36, -52); c.stroke();
    c.fillStyle = '#d33'; c.fillRect(35, -28, 3, 3);
  }
  c.restore();
}

function drawWolf(c, e, s, t, angry) {
  c.save(); c.translate(e.x + e.w / 2, e.y + e.h); c.scale(e.face * s, s);
  const k = Math.sin(t * 14) * (Math.abs(e.vx) > 5 ? 5 : 0);
  c.fillStyle = '#7c8088'; c.beginPath(); c.ellipse(0, -14, 20, 10, 0, 0, 7); c.fill();
  c.fillRect(-14, -10, 5, 10 + k * .3); c.fillRect(-4, -10, 5, 10 - k * .3); c.fillRect(6, -10, 5, 10 + k * .3); c.fillRect(13, -10, 5, 10 - k * .3);
  c.beginPath(); c.moveTo(-18, -18); c.lineTo(-30, -10 + k); c.lineTo(-17, -12); c.fill();
  c.beginPath(); c.arc(20, -19, 9, 0, 7); c.fill();
  c.beginPath(); c.moveTo(24, -24); c.lineTo(36, -16); c.lineTo(24, -12); c.fill();
  c.beginPath(); c.moveTo(14, -27); c.lineTo(17, -37); c.lineTo(22, -27); c.fill();
  c.fillStyle = angry ? '#ff3030' : '#ffd34d'; c.fillRect(22, -23, 3, 3);
  c.restore();
}
function drawSnake(c, e, t) {
  c.save(); c.translate(e.x + e.w / 2, e.y + e.h); c.scale(e.face, 1);
  c.strokeStyle = '#3f8a3a'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath();
  for (let i = -16; i <= 14; i += 2) { const y = -6 + Math.sin(i * .35 + t * 8) * 4; if (i === -16) c.moveTo(i, y); else c.lineTo(i, y); }
  c.stroke();
  c.fillStyle = '#2f6e2c'; c.beginPath(); c.ellipse(17, -7, 7, 5, 0, 0, 7); c.fill();
  c.fillStyle = '#ffeb3b'; c.fillRect(18, -10, 2, 3);
  c.strokeStyle = '#d22'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(23, -7); c.lineTo(28, -7); c.stroke();
  c.restore();
}
function drawBoar(c, e, s, t, angry) {
  c.save(); c.translate(e.x + e.w / 2, e.y + e.h); c.scale(e.face * s, s);
  const k = Math.sin(t * 16) * (Math.abs(e.vx) > 5 ? 4 : 0);
  c.fillStyle = '#5a3a28'; c.beginPath(); c.ellipse(0, -19, 24, 15, 0, 0, 7); c.fill();
  c.fillRect(-16, -10, 6, 10 + k * .3); c.fillRect(-4, -10, 6, 10 - k * .3); c.fillRect(8, -10, 6, 10 + k * .3); c.fillRect(17, -10, 6, 10 - k * .3);
  c.beginPath(); c.ellipse(24, -18, 12, 10, 0, 0, 7); c.fill();
  c.fillStyle = '#3d2618'; c.beginPath(); c.moveTo(-14, -32); c.lineTo(-6, -38); c.lineTo(2, -32); c.lineTo(10, -37); c.lineTo(16, -30); c.fill();
  c.fillStyle = '#e8c9a0'; c.fillRect(32, -17, 4, 4); c.beginPath(); c.moveTo(30, -12); c.lineTo(38, -22); c.lineTo(33, -10); c.fill();
  c.fillStyle = angry ? '#ff3030' : '#111'; c.fillRect(26, -24, 3, 3);
  c.restore();
}

function drawHorseshoe(c, x, y, s, col) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.strokeStyle = col; c.lineWidth = 5; c.lineCap = 'round';
  c.beginPath(); c.arc(0, 0, 8, -Math.PI * .15, Math.PI * 1.15, false); c.stroke();
  c.fillStyle = 'rgba(0,0,0,.45)';
  for (const a of [.25, .5, .75]) { c.beginPath(); c.arc(Math.cos(Math.PI * a) * 8, Math.sin(Math.PI * a) * 8, 1.2, 0, 7); c.fill(); }
  c.restore();
}

function drawPickup(c, it) {
  const bob = Math.sin(it.t * 4) * 3;
  const cx = it.x + it.w / 2, cy = it.y + it.h / 2 + bob;
  if (it.animal) {
    c.fillStyle = `rgba(255,240,150,${.25 + Math.sin(it.t * 5) * .1})`; c.beginPath(); c.arc(cx, cy, 34, 0, 7); c.fill();
    drawAnimal(c, it.type, cx, it.y + it.h + bob, .8, it.t);
  } else if (it.type === 'apple') {
    c.fillStyle = '#d6332b'; c.beginPath(); c.arc(cx, cy, 10, 0, 7); c.fill();
    c.fillStyle = '#4a8a2a'; c.fillRect(cx, cy - 15, 3, 6); c.fillRect(cx + 2, cy - 14, 7, 4);
  } else if (it.type === 'wheat') {
    c.strokeStyle = '#d9a82a'; c.lineWidth = 2;
    for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(cx + i * 5, cy + 12); c.lineTo(cx + i * 6, cy - 8); c.stroke(); c.fillStyle = '#e8c04a'; c.beginPath(); c.ellipse(cx + i * 6, cy - 10, 3, 7, 0, 0, 7); c.fill(); }
  } else if (it.type === 'heart') heart(c, cx, cy, 26, '#ff4a6a');
  else if (it.type === 'horseshoe') {
    c.fillStyle = `rgba(255,226,122,${.22 + Math.sin(it.t * 5) * .1})`; c.beginPath(); c.arc(cx, cy, 20, 0, 7); c.fill();
    drawHorseshoe(c, cx, cy - 2, 1.25, '#dfe3ea');
  }
}

function drawEnemy(c, e, t) {
  if (e.hurt > 0) c.filter = 'brightness(2.2)';
  const angry = e.state === 'chase' || e.state === 'charge' || e.state === 'windup';
  if (e.type === 'wolf') drawWolf(c, e, 1, t, angry);
  else if (e.type === 'snake') drawSnake(c, e, t);
  else drawBoar(c, e, 1, t, angry);
  c.filter = 'none';
}
function drawBoss(c, b, t) {
  const shake = b.state === 'tele' ? rand(-3, 3) : 0;
  c.save(); c.translate(shake, 0);
  if (b.state === 'tele') { c.fillStyle = 'rgba(255,40,20,.28)'; c.beginPath(); c.ellipse(b.x + b.w / 2, GROUND, 90, 14, 0, 0, 7); c.fill(); }
  if (b.hurt > 0) c.filter = 'brightness(2.2)';
  const e = { x: b.x, y: b.y, w: b.w, h: b.h, face: b.face, vx: b.vx };
  const angry = b.state !== 'idle' && b.state !== 'stun';
  if (b.state === 'dying') c.globalAlpha = Math.max(0, b.t / 1.6);
  if (b.type === 'wolf') { drawWolf(c, { ...e, x: b.x + 10 }, 2.4, t, angry); } else drawBoar(c, e, 2.3, t, angry);
  c.filter = 'none'; c.globalAlpha = 1; c.restore();
}

function render() {
  const c = ctx, p = G.p;
  c.save();
  const sx = (Math.random() - .5) * G.shake, sy = (Math.random() - .5) * G.shake;
  c.translate(sx, sy);
  drawBackground(c, G.camX, G.day, G.t);
  c.save(); c.translate(-G.camX, 0);
  const L = G.camX - 300, R = G.camX + W + 300;
  for (const pl of G.plats) if (pl.x + pl.w > L && pl.x < R && pl.type === 'barn') { /* corpo fienile dietro a tutto */ }
  for (const d of G.decor) if (d.x > L && d.x < R) drawDecor(c, d);
  // il terreno e' disegnato in coordinate schermo (fuori dal translate)
  c.restore();
  drawGround(c, G.camX);
  c.save(); c.translate(-G.camX, 0);
  // hook piu' vicino evidenziato
  let nearHook = null, nd = 330;
  for (const pl of G.plats) if (pl.hook) { const d = Math.hypot(pl.ax - (p.x + p.w / 2), pl.y - (p.y + 14)); if (d < nd) { nd = d; nearHook = pl; } }
  for (const pl of G.plats) if (pl.x + pl.w > L && pl.x < R) drawPlat(c, pl, pl === nearHook && p.lazoCd <= 0);
  for (const it of G.pickups) if (it.x > L && it.x < R) drawPickup(c, it);
  for (const e of G.enemies) drawEnemy(c, e, G.t);
  if (G.boss) drawBoss(c, G.boss, G.t);
  // corda del lazo
  if (p.rope) {
    const hx = p.x + p.w / 2 + p.face * 14, hy = p.y + 16;
    let tx = p.rope.x, ty = p.rope.y; if (p.rope.follow) { tx = p.rope.follow.x + 12; ty = p.rope.follow.y + 12; }
    c.strokeStyle = '#d8b26a'; c.lineWidth = 3; c.beginPath(); c.moveTo(hx, hy); c.quadraticCurveTo((hx + tx) / 2, (hy + ty) / 2 + 20, tx, ty); c.stroke();
    c.strokeStyle = '#b88a3a'; c.beginPath(); c.arc(tx, ty, 8, 0, 7); c.stroke();
  }
  drawCowboy(c, p, G.t);
  for (const b of G.bullets) {
    if (b.deadly) {
      c.fillStyle = 'rgba(255,90,30,.35)'; c.beginPath(); c.ellipse(b.x - Math.sign(b.vx) * 22, b.y, 36, 9, 0, 0, 7); c.fill();
      c.fillStyle = '#ff7a2a'; c.beginPath(); c.arc(b.x, b.y, 11, 0, 7); c.fill();
      c.fillStyle = '#fff3b0'; c.beginPath(); c.arc(b.x, b.y, 5, 0, 7); c.fill();
    } else { c.fillStyle = '#ffe27a'; c.fillRect(b.x - 6, b.y - 1.5, 12, 3); }
  }
  for (const q of G.parts) { c.globalAlpha = clamp(q.life / q.max, 0, 1); c.fillStyle = q.col; c.beginPath(); c.arc(q.x, q.y, q.size * (.5 + q.life / q.max * .5), 0, 7); c.fill(); }
  c.globalAlpha = 1;
  c.restore();
  // velo notturno + polvere ambientale
  c.fillStyle = `rgba(8,10,45,${(1 - G.day) * .38})`; c.fillRect(0, 0, W, H);
  drawAmbient(c, G.day);
  c.restore();
  drawHUD(c);
}

function drawAmbient(c, day) {
  for (const a of ambient) { c.fillStyle = `rgba(214,184,132,${a.a * (.4 + day * .6)})`; c.beginPath(); c.arc(a.x, a.y, a.s, 0, 7); c.fill(); }
}
function updateAmbient(dt, speedMul = 1) {
  for (const a of ambient) { a.x += a.vx * dt * speedMul; a.y += a.vy * dt; if (a.x > W + 10) { a.x = -10; a.y = rand(0, H); } if (a.y < -10) a.y = H; if (a.y > H + 10) a.y = 0; }
}

function plank(c, x, y, w, h, hot) {
  c.fillStyle = hot ? '#b07a3e' : '#8a5a2b'; c.fillRect(x, y, w, h);
  c.strokeStyle = '#3d2412'; c.lineWidth = 4; c.strokeRect(x, y, w, h);
  c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 2; for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(x + 4, y + h * i / 4); c.lineTo(x + w - 4, y + h * i / 4 + 2); c.stroke(); }
  c.fillStyle = '#2a1a0c'; for (const [nx, ny] of [[x + 9, y + 9], [x + w - 9, y + 9], [x + 9, y + h - 9], [x + w - 9, y + h - 9]]) { c.beginPath(); c.arc(nx, ny, 3, 0, 7); c.fill(); }
}
function westernText(c, text, x, y, size) {
  c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `900 ${size}px Rye, "Rockwell Extra Bold", Playbill, Georgia, serif`;
  if ('letterSpacing' in c) c.letterSpacing = '4px';
  c.lineJoin = 'round';
  c.fillStyle = 'rgba(0,0,0,.5)'; c.fillText(text, x + 5, y + 6);
  c.strokeStyle = '#2a1306'; c.lineWidth = size / 6; c.strokeText(text, x, y);
  const g = c.createLinearGradient(0, y - size / 2, 0, y + size / 2); g.addColorStop(0, '#ffe27a'); g.addColorStop(.55, '#f0a82a'); g.addColorStop(1, '#b8601a');
  c.fillStyle = g; c.fillText(text, x, y);
  c.strokeStyle = '#fff3b0'; c.lineWidth = 1.5; c.strokeText(text, x, y);
  c.restore();
}
function uiText(c, text, x, y, size, col = '#fff', align = 'left') {
  c.font = `bold ${size}px Georgia, serif`; c.textAlign = align; c.textBaseline = 'alphabetic';
  c.fillStyle = 'rgba(0,0,0,.65)'; c.fillText(text, x + 2, y + 2); c.fillStyle = col; c.fillText(text, x, y);
}

function drawHUD(c) {
  const p = G.p;
  for (let i = 0; i < 5; i++) heart(c, 34 + i * 34, 34, 28, i < p.hp ? '#ff4a5a' : 'rgba(40,20,20,.7)');
  uiText(c, 'PUNTI ' + String(G.score).padStart(6, '0'), W - 20, 34, 26, '#ffe27a', 'right');
  uiText(c, 'RECORD ' + String(Math.max(G.hi, G.score)).padStart(6, '0'), W - 20, 58, 15, '#f4ead2', 'right');
  // stamina del ranch
  uiText(c, 'RANCH', 20, 70, 13, '#f4ead2');
  c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(74, 58, 150, 14);
  c.fillStyle = p.stamina > 0 ? '#f2c230' : '#554'; c.fillRect(76, 60, 146 * p.stamina / 100, 10);
  c.strokeStyle = '#f4ead2'; c.lineWidth = 1.5; c.strokeRect(74, 58, 150, 14);
  if (p.stamina > 0) uiText(c, 'TIRO RAPIDO', 232, 70, 12, '#ffe27a');
  // ferri di cavallo -> colpo mortifero
  if (p.deadly) { c.fillStyle = `rgba(255,120,40,${.25 + Math.sin(G.t * 8) * .12})`; c.fillRect(16, 82, 206, 24); }
  uiText(c, p.deadly ? 'MORTIFERO' : 'FERRI', 20, 99, 13, p.deadly ? '#ffb070' : '#f4ead2');
  for (let i = 0; i < 5; i++) drawHorseshoe(c, 124 + i * 24, 94, .8, i < p.shoes ? '#dfe3ea' : 'rgba(255,255,255,.18)');
  // potere attivo
  if (p.power) {
    const info = POWER_INFO[p.power];
    c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(16, 114, 200, 44);
    drawAnimal(c, p.power, 52, 152, .6, G.t);
    uiText(c, info.name, 84, 134, 14, info.col);
    c.fillStyle = 'rgba(255,255,255,.2)'; c.fillRect(84, 140, 120, 8);
    c.fillStyle = info.col; c.fillRect(84, 140, 120 * p.powerT / info.dur, 8);
  }
  // barra del boss
  const b = G.boss;
  if (b && b.state !== 'intro') {
    const bw = 440, bx = W / 2 - bw / 2;
    uiText(c, b.name, W / 2, 92, 18, '#ff9a7a', 'center');
    c.fillStyle = 'rgba(0,0,0,.7)'; c.fillRect(bx, 100, bw, 16);
    c.fillStyle = '#d4301f'; c.fillRect(bx + 2, 102, (bw - 4) * Math.max(0, b.hp) / b.max, 12);
    c.strokeStyle = '#f4ead2'; c.lineWidth = 2; c.strokeRect(bx, 100, bw, 16);
  }
  // toast
  G.toasts.forEach((t, i) => { c.globalAlpha = clamp(t.t, 0, 1); uiText(c, t.text, W / 2, 150 + i * 28, 20, t.col, 'center'); });
  c.globalAlpha = 1;
  // indicatore gamepad / audio
  if (Input.pad) uiText(c, '\u{1F3AE}', W - 20, H - 14, 16, '#9f9', 'right');
  if (Snd.muted) uiText(c, 'MUTO (M)', 20, H - 14, 13, '#ccc');
}

/* ---------- Schermate: titolo / pausa / game over ---------- */
function drawTitle() {
  const c = ctx;
  const cam = titleT * 55;
  drawBackground(c, cam, .6, titleT);
  drawGround(c, cam);
  // cowboy che cammina e tumbleweed
  const fake = { x: 140, y: GROUND - 44, w: 26, h: 44, vx: 100, vy: 0, face: 1, onGround: true, inv: 0, power: null };
  drawCowboy(c, fake, titleT);
  const tx = ((titleT * 120) % (W + 200)) - 100;
  c.save(); c.translate(tx, GROUND - 16); c.rotate(titleT * 6); c.strokeStyle = '#8a6a3a'; c.lineWidth = 2;
  for (let i = 0; i < 7; i++) { c.rotate(Math.PI / 3.5); c.beginPath(); c.arc(0, 0, 8 + i * 1.5, 0, 4.5); c.stroke(); }
  c.restore();
  c.fillStyle = 'rgba(8,10,45,.12)'; c.fillRect(0, 0, W, H);
  drawAmbient(c, .6);
  // targa + titolo
  plank(c, W / 2 - 340, 70, 680, 150, false);
  westernText(c, 'DUSTY ROADS', W / 2, 142, 92);
  uiText(c, '\u2605  Hidden Dangers  \u2605', W / 2, 238, 20, '#ffe9b0', 'center');
  // pulsante START
  const hot = mouse.x >= BTN.x && mouse.x <= BTN.x + BTN.w && mouse.y >= BTN.y && mouse.y <= BTN.y + BTN.h;
  canvas.style.cursor = hot ? 'pointer' : 'default';
  const pulse = 1 + Math.sin(titleT * 4) * .02;
  c.save(); c.translate(BTN.x + BTN.w / 2, BTN.y + BTN.h / 2); c.scale(pulse, pulse); c.translate(-BTN.w / 2, -BTN.h / 2);
  plank(c, 0, 0, BTN.w, BTN.h, hot);
  c.restore();
  westernText(c, 'START', W / 2, BTN.y + BTN.h / 2 + 2, 42);
  uiText(c, 'Premi INVIO / SPAZIO / A  oppure clicca', W / 2, 428, 15, '#f4ead2', 'center');
  // controlli
  c.fillStyle = 'rgba(20,10,4,.6)'; c.fillRect(W / 2 - 400, 448, 800, 78);
  uiText(c, 'TASTIERA: Frecce/WASD muovi  \u00B7  GIU/S accovacciati  \u00B7  SPAZIO salta  \u00B7  J/Z spara  \u00B7  K/X lazo  \u00B7  P pausa  \u00B7  M audio', W / 2, 472, 13, '#f4ead2', 'center');
  uiText(c, 'GAMEPAD: D-Pad/Stick muovi (GIU = accovacciati)  \u00B7  A salta  \u00B7  X spara  \u00B7  Y lazo  \u00B7  Start pausa', W / 2, 494, 13, '#f4ead2', 'center');
  uiText(c, Input.pad ? 'Controller rilevato!' : 'Collega un controller e premi un tasto per usarlo', W / 2, 516, 13, Input.pad ? '#9f9' : '#bba', 'center');
}

function drawOverlayScreen(title, lines, col) {
  const c = ctx;
  c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(0, 0, W, H);
  plank(c, W / 2 - 280, 150, 560, 240, false);
  westernText(c, title, W / 2, 205, 56);
  lines.forEach((l, i) => uiText(c, l, W / 2, 262 + i * 30, 20, col || '#f4ead2', 'center'));
}

function startGame() { Snd.init(); newGame(); mode = 'play'; Snd.startMusic(); canvas.style.cursor = 'default'; }

/* ------------------------------ 7) MAIN LOOP ------------------------------ */
function toCanvas(e) { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; }
canvas.addEventListener('mousemove', e => { const m = toCanvas(e); mouse.x = m.x; mouse.y = m.y; });
const GO_BTN = { retry: { x: W / 2 - 235, y: 334, w: 220, h: 46 }, menu: { x: W / 2 + 15, y: 334, w: 220, h: 46 } };
const inRect = (m, r) => m.x >= r.x && m.x <= r.x + r.w && m.y >= r.y && m.y <= r.y + r.h;
function goTitle() { Snd.stopMusic(); mode = 'title'; titleT = 0; canvas.style.cursor = 'default'; }
function smallBtn(c, r, label) {
  const hot = inRect(mouse, r);
  plank(c, r.x, r.y, r.w, r.h, hot);
  uiText(c, label, r.x + r.w / 2, r.y + r.h / 2 + 7, 19, '#ffe9b0', 'center');
  return hot;
}
canvas.addEventListener('pointerdown', e => {
  Snd.init(); canvas.focus();
  const m = toCanvas(e); mouse.x = m.x; mouse.y = m.y;
  if (mode === 'title' && inRect(m, BTN)) startGame();
  else if (mode === 'gameover' && overT > .5) {
    if (inRect(m, GO_BTN.retry)) startGame(); else if (inRect(m, GO_BTN.menu)) goTitle();
  }
});
addEventListener('keydown', () => Snd.init());

let last = performance.now();
function frame(dt) {
  Input.poll();
  if (mode === 'title') {
    titleT += dt; updateAmbient(dt, 2);
    if (Input.pressed('start') || Input.pressed('jump')) startGame();
    drawTitle();
  } else if (mode === 'play') {
    updatePlay(dt); updateAmbient(dt, 1.5 + Math.abs(G.p.vx) / 200);
    render();
  } else if (mode === 'pause') {
    render();
    drawOverlayScreen('PAUSA', ['Premi P / Esc / Start per riprendere', 'Backspace / B = menu principale  ·  M = audio']);
    if (Input.pressed('menu')) goTitle();
    else if (Input.pressed('pause') || Input.pressed('start')) mode = 'play';
  } else if (mode === 'gameover') {
    overT += dt; G.t += dt; updateAmbient(dt); G.shake = Math.max(0, G.shake - dt * 30);
    for (const q of G.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vy += q.grav * dt; q.life -= dt; }
    G.parts = G.parts.filter(q => q.life > 0);
    for (const t of G.toasts) t.t -= dt;
    G.toasts = G.toasts.filter(t => t.t > 0);
    render();
    drawOverlayScreen('GAME OVER', ['Punteggio: ' + G.score + (G.score >= G.hi && G.score > 0 ? '   ★ NUOVO RECORD! ★' : ''), 'Record: ' + G.hi]);
    const h1 = smallBtn(ctx, GO_BTN.retry, 'RIPROVA'), h2 = smallBtn(ctx, GO_BTN.menu, 'MENU PRINCIPALE');
    canvas.style.cursor = (h1 || h2) ? 'pointer' : 'default';
    uiText(ctx, 'Invio / A = riprova   ·   Esc / B = menu principale', W / 2, 414, 15, '#f4ead2', 'center');
    if (overT > .6) {
      if (Input.pressed('start') || Input.pressed('jump')) startGame();
      else if (Input.pressed('menu') || Input.pressed('pause')) goTitle();
    }
  }
}
function loop(now) {
  requestAnimationFrame(loop);                  // sempre per primo: un errore non deve mai fermare il gioco
  const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
  try { frame(dt); } catch (err) { console.error(err); }
}
requestAnimationFrame(loop);

})();

