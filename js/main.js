import { CONFIG } from './config.js';
import { loadMembers, makeAvatar, makeTubs, refreshMonograms, PALETTE as C } from './members.js';
import { World } from './world.js';
import { Train } from './train.js';
import { Renderer, drawLoco, FONT, MONO } from './render.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { LINES, CRASH_REASONS } from './lines.js';
import { clamp, mulberry, pick, TAU } from './util.js';

const P = CONFIG.physics;

class Game {
  constructor() {
    this.canvas = document.getElementById('stage');
    this.renderer = new Renderer(this.canvas);
    this.sound = new Sound();
    this.world = new World();
    this.train = new Train(this.world);
    this.ui = new UI(this);
    this.cam = { x: 0, y: 0, zoom: 1 };
    this.mode = 'home';
    this.time = 0;
    this.particles = [];
    this.bubbles = [];
    this.floaters = [];
    this.stroke = null;
    this.bot = null;
    this.shake = 0;
    this.timeScale = 1;
    this.focus = null;
    this.members = [];
    this.best = +localStorage.getItem('lt-best') || 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.lastToot = -9;
    this.lastBoost = -9;
    this.waiting = []; // followers standing at stops, waiting to be picked up
    this.driver = null; // the member driving (play as yourself)
    this.me = localStorage.getItem('lt-me') || '';
  }

  async init() {
    try {
      this.members = await loadMembers(CONFIG.membersUrl);
    } catch (e) {
      // no data/members.csv yet (fresh copy of the code): show the made-up example riders
      try { this.members = await loadMembers('data/members.example.csv'); } catch {}
    }
    if (!this.members.length) {
      this.ui.toast('No members found: add data/members.csv');
    }
    for (const m of this.members) makeAvatar(m);
    this.tubs = makeTubs();
    this.ui.setMembers(this.members);
    this.driver = this.memberByHandle(this.me);
    this.ui.setMe(this.driver);
    this.ui.setMode('home');
    this.newRun();
    this.bindInput();
    const q = new URLSearchParams(location.search).get('car');
    if (q) setTimeout(() => this.findMember(q), 700);
    document.fonts?.ready.then(() => { document.body.classList.add('fonts'); refreshMonograms(this.members); });
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------- runs ----------
  newRun() {
    const seed = (Math.random() * 1e9) | 0;
    this.rand = mulberry(seed ^ 0x9e37);
    const play = this.mode === 'play';
    const riders = play ? [] : this.members;
    const start = this.world.reset(seed, riders.length * P.carSpacing + P.locoLength, this.members);
    this.train.reset(riders, start);
    // everyone except the driver waits somewhere down the line, in a random order
    const queue = play ? this.members.filter((m) => m !== this.driver) : [];
    for (let i = queue.length - 1; i > 0; i--) {
      const j = (this.rand() * (i + 1)) | 0;
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
    this.waiting = [];
    this.stopX = start.pts[0].x + P.locoLength + 700;
    this.run = { meters: 0, bonus: 0, loops: 0, likes: 0, fallen: [], missed: [], picked: 0, queue, total: queue.length, ink: CONFIG.ink.max, bridged: new Set(), strokes: 0, aboard: riders.length, riders: [], allAboard: false };
    this.particles.length = 0;
    this.bubbles.length = 0;
    this.floaters.length = 0;
    this.stroke = null;
    this.bot = null;
    this.crashAge = 0;
    this.overShown = false;
    this.chuffAcc = 0;
    this.chuffN = 0;
    this.chatT = 2;
    this.cleanT = 1;
    this.timeScale = 1;
    const L = this.train.loco;
    this.cam.zoom = this.baseZoom();
    this.cam.x = L.x + 200;
    this.cam.y = L.y - 60;
  }

  // m = the member who drives (play as yourself); remembered for next time
  start(m = this.driver) {
    if (!m) { this.ui.openFind(true); return; } // followers only: ask who's driving
    this.sound.init();
    if (m) {
      this.driver = m;
      this.me = m.handle;
      localStorage.setItem('lt-me', m.handle);
      this.ui.setMe(m);
    }
    this.mode = 'play';
    this.focus = null;
    this.newRun();
    this.ui.setMode('play');
    this.sound.whistle();
    const narrow = this.renderer.w < 600;
    const who = this.driver ? `@${this.driver.handle}, ` : '';
    this.floaters.push({ screen: true, x: 0.5, y: 0.3, text: 'PICK EVERYONE UP', sub: `${who}${narrow ? 'tap' : 'click or press space'} to jump the gaps · hold to jump higher`, size: narrow ? 32 : 46, color: 'pink', age: 0, life: 3.4, rot: -0.03 });
  }

  memberByHandle(h) {
    const s = String(h || '').replace(/^@/, '').toLowerCase();
    return s ? this.members.find((m) => m.handle.toLowerCase() === s) || null : null;
  }

  goHome() {
    this.mode = 'home';
    this.newRun();
    this.ui.setMode('home');
  }

  score() {
    const r = this.run;
    return Math.round(r.meters * CONFIG.score.perMeter + r.bonus + r.picked * CONFIG.score.pickup);
  }

  showOver() {
    this.overShown = true;
    this.mode = 'over';
    const r = this.run;
    const score = this.score();
    const isBest = score > this.best;
    if (isBest) {
      this.best = score;
      localStorage.setItem('lt-best', String(score));
    }
    const reasonKey = this.train.wreck?.reason || 'angle';
    // anyone still waiting in view when the train went down counts as missed too
    for (const w of this.waiting) if (!w.taken && !r.missed.includes(w.m)) r.missed.push(w.m);
    this.lastStats = {
      dist: Math.floor(r.meters),
      picked: r.picked,
      total: r.total,
      missed: r.missed,
      driver: this.driver,
      score,
      best: this.best,
      isBest,
      reason: pick(CRASH_REASONS[reasonKey]),
      reasonKey,
      riders: r.riders,
    };
    this.ui.setMode('over');
    this.ui.showOver(this.lastStats);
  }

  // ---------- loop ----------
  frame(ts) {
    const now = ts / 1000;
    let dt = this.last ? now - this.last : 1 / 60;
    this.last = now;
    dt = Math.min(dt, 1 / 20);
    this.timeScale += (1 - this.timeScale) * Math.min(1, dt * 1.1);
    this.update(dt * this.timeScale, dt);
    this.renderer.draw(this);
    requestAnimationFrame((t) => this.frame(t));
  }

  update(dt, rdt) {
    this.time += dt;
    const T = this.train, L = T.loco, W = this.world, run = this.run;
    W.ensure(Math.max(L.x, this.cam.x) + 4500);
    if ((this.cleanT -= rdt) < 0) {
      this.cleanT = 1;
      let minX = L.x;
      for (const c of T.cars) if (c.x < minX) minX = c.x;
      W.cleanup(minX - 1800);
    }
    if (this.mode === 'home') this.updateBot(dt);

    T.time = this.time;
    for (let i = 0; i < 4; i++) T.step(dt / 4);
    T.updateCars(dt, this.mode === 'play');
    T.updateDebris(dt);
    for (const e of T.drain()) this.onEvent(e);

    if (!T.crashed) {
      this.chuffAcc += L.speed * dt;
      if (this.chuffAcc > 70) { this.chuffAcc = 0; this.chuff(); }
      for (const k of W.likes) {
        if (k.taken) continue;
        const dx = k.x - L.x, dy = k.y - (L.y - 26);
        if (dx * dx + dy * dy < 42 * 42) { k.taken = true; this.collectLike(k); }
      }
      if (this.mode === 'play') {
        run.meters = T.dist / P.pxPerMeter;
        T.cruise = P.cruise + P.speedUp * Math.min(1, run.meters / 3000);
        this.updateStops();
      }
    }

    this.updateParticles(dt);
    for (const b of this.bubbles) b.age += dt;
    this.bubbles = this.bubbles.filter((b) => b.age < b.life);
    for (const f of this.floaters) f.age += rdt;
    this.floaters = this.floaters.filter((f) => f.age < f.life);
    if ((this.chatT -= dt) < 0) { this.chatT = 2.2 + Math.random() * 3.5; this.chatter(); }

    if (T.crashed) {
      this.crashAge += rdt;
      if (this.mode === 'play' && !this.overShown && this.crashAge > 2.2) this.showOver();
      if (this.mode === 'home' && this.crashAge > 5) this.newRun();
    }
    if (this.focus && (this.time > this.focus.until || T.crashed)) this.focus = null;
    document.body.classList.toggle('following', !!this.focus);
    this.updateCamera(rdt);
    this.ui.tick(rdt);
  }

  baseZoom() {
    const { w, h } = this.renderer;
    if (h > w) return clamp(w / 540, 0.62, 1); // phones/tablets in portrait: big enough to see faces
    return clamp(Math.min(w / 1250, h / 720), 0.5, 1.2);
  }

  updateCamera(dt) {
    const T = this.train, L = T.loco, cam = this.cam, r = this.renderer;
    const base = this.baseZoom();
    const viewH = r.h / cam.zoom, viewW = r.w / cam.zoom;
    let tx, ty, tz;
    const fc = this.focus?.car;
    if (fc && T.cars.includes(fc)) {
      tx = fc.x; ty = fc.y - 40 - viewH * 0.08; tz = base * 1.8;
    } else if (T.crashed) {
      tx = T.wreck.cam.x; ty = T.wreck.cam.y - viewH * 0.1; tz = base * 0.9;
    } else {
      const vx = Math.cos(L.angle) * L.speed, vy = Math.sin(L.angle) * L.speed;
      const portrait = r.h > r.w;
      const home = this.mode === 'home';
      // home: engine sits right of centre, low on screen, so the headline stays clear
      const lead = home ? (portrait ? 0.05 : -0.2) : portrait ? 0.22 : 0.34;
      tx = L.x + clamp(vx / 600, -1, 1) * viewW * lead;
      ty = L.y + clamp(vy / 900, -0.6, 0.6) * viewH * 0.15 - viewH * (home ? (portrait ? 0.2 : 0.29) : 0.1);
      tz = (base * (home ? 1.1 : 1)) / (1 + Math.max(0, L.speed - 450) / 1700);
    }
    const k = 1 - Math.exp(-dt * 3.2);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
    cam.zoom += (tz - cam.zoom) * (1 - Math.exp(-dt * 1.6));
    this.shake *= Math.exp(-dt * 7);
  }

  // ---------- stops: followers wait by the line; drive past to pick them up ----------
  updateStops() {
    const T = this.train, L = T.loco, W = this.world, run = this.run;
    // place new stops ahead of the camera
    while (run.queue.length && this.stopX < L.x + 2600) {
      const x = this.stopX;
      const g = W.ground.find((r) => r.pts[0].x + 60 < x && r.pts[r.pts.length - 1].x - 60 > x);
      if (!g) { this.stopX += 120; continue; } // over a gap: try a bit further on
      const n = Math.min(run.queue.length, 1 + ((this.rand() * (1 + Math.min(3, run.meters / 400))) | 0));
      for (let i = 0; i < n; i++) {
        const px = x + i * 46;
        const py = W.groundY(g, Math.min(px, g.pts[g.pts.length - 1].x - 10));
        this.waiting.push({ m: run.queue.shift(), x: px, y: py, ph: this.rand() * 6, taken: false, missedAt: 0 });
      }
      this.stopX = x + n * 46 + 380 + this.rand() * 520;
    }
    for (const w of this.waiting) {
      if (w.taken) continue;
      const dx = w.x - L.x;
      if (Math.abs(dx) < 46 && Math.abs(w.y - L.y) < 150) this.pickUp(w);
      else if (dx < -60 && !w.missedAt) {
        w.missedAt = this.time;
        run.missed.push(w.m);
        this.bubbles.push({ target: w, m: w.m, text: pick(['wait!!', 'hey!', 'my train…', 'rude', 'next time 😭']), age: 0, life: 1.8, off: 46 });
      }
    }
    this.waiting = this.waiting.filter((w) => !w.taken && w.x > L.x - 1600);
    if (!run.allAboard && !run.queue.length && !this.waiting.some((w) => !w.missedAt)) {
      run.allAboard = true;
      if (run.picked === run.total && run.total) {
        run.bonus += 1000;
        this.floaters.push({ screen: true, x: 0.5, y: 0.32, text: 'EVERYONE’S ABOARD', sub: '+1000 · now just survive', size: 44, color: 'green', age: 0, life: 3, rot: -0.03 });
        this.sound.loop();
      }
    }
  }

  pickUp(w) {
    const run = this.run;
    w.taken = true;
    run.picked++;
    const c = this.train.addCar(w.m, this.time);
    c.hopAt = this.time;
    this.sound.ding();
    for (let i = 0; i < 8; i++) this.particles.push({ kind: 'heart', x: w.x, y: w.y - 30, vx: (Math.random() - 0.5) * 200, vy: -120 - Math.random() * 140, life: 0, max: 0.9, g: -40 });
    this.floaters.push({ x: w.x, y: w.y - 90, text: `@${w.m.handle}`, sub: `+${CONFIG.score.pickup}`, size: 22, color: 'green', age: 0, life: 1.1, rot: -0.04 });
    if (Math.random() < 0.55) this.say(c, w.m.quote && Math.random() < 0.4 ? w.m.quote : pick(LINES.board), 58);
  }

  jump() {
    if (this.mode !== 'play' || this.train.crashed) return;
    if (this.train.jump()) this.sound.chuff(1, 1);
  }

  // ---------- autopilot: a pencil that draws bridges on the home screen ----------
  updateBot(dt) {
    const T = this.train, L = T.loco, W = this.world;
    if (this.bot) {
      const b = this.bot;
      let budget = b.speed * dt;
      while (budget > 0 && b.i < b.pts.length) {
        const p = b.pts[b.i], rp = b.rail.pts, last = rp[rp.length - 1];
        budget -= last ? Math.hypot(p.x - last.x, p.y - last.y) : 0;
        W.push(b.rail, p.x, p.y);
        b.i++;
      }
      b.tip = b.rail.pts[b.rail.pts.length - 1];
      if (b.i >= b.pts.length) { b.rail.drawing = false; this.bot = null; }
      return;
    }
    if (T.crashed || !L.rail || L.rail.kind !== 'ground') return;
    const gi = W.ground.indexOf(L.rail), next = W.ground[gi + 1];
    if (!next || this.run.bridged.has(L.rail.id)) return;
    const end = L.rail.pts[L.rail.pts.length - 1];
    if (end.x - L.x > 1100) return;
    this.run.bridged.add(L.rail.id);
    const rail = W.addRail('ink');
    rail.bot = true;
    rail.drawing = true;
    const pts = this.makeBridge(L.rail, next);
    W.push(rail, pts[0].x, pts[0].y);
    this.bot = { rail, pts, i: 1, speed: 2100, tip: pts[0] };
  }

  makeBridge(a, b) {
    const A = a.pts[a.pts.length - 1], A0 = a.pts[a.pts.length - 2], B = b.pts[0], B1 = b.pts[1];
    let l = Math.hypot(A.x - A0.x, A.y - A0.y);
    const tax = (A.x - A0.x) / l, tay = (A.y - A0.y) / l;
    l = Math.hypot(B1.x - B.x, B1.y - B.y);
    const tbx = (B1.x - B.x) / l, tby = (B1.y - B.y) / l;
    const gap = Math.hypot(B.x - A.x, B.y - A.y), arch = 18 + gap * 0.12;
    // bezier that leaves/enters along the ground's own tangent, plus a sin² arch (flat at both ends)
    const c1 = { x: A.x + tax * gap * 0.35, y: A.y + tay * gap * 0.35 };
    const c2 = { x: B.x - tbx * gap * 0.35, y: B.y - tby * gap * 0.35 };
    const n = Math.max(10, Math.ceil((gap * 1.3) / 10));
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t, s = Math.sin(Math.PI * t);
      out.push({
        x: u * u * u * A.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * B.x,
        y: u * u * u * A.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * B.y - arch * s * s,
      });
    }
    if (gap > 240 && this.rand() < 0.6) {
      const mi = n >> 1, m = out[mi];
      const R = 85 + this.rand() * 35, shift = Math.min(R * 0.9, (B.x - m.x) * 0.5);
      const steps = Math.ceil((TAU * R) / 9);
      const loop = [];
      for (let k = 1; k < steps; k++) {
        const th = (k / steps) * TAU;
        loop.push({ x: m.x + R * Math.sin(th) + (th / TAU) * shift, y: m.y - R + R * Math.cos(th) });
      }
      // squeeze the second half into [m.x + shift, B.x] so x keeps increasing
      const k = (B.x - m.x - shift) / (B.x - m.x);
      const tail = out.slice(mi).map((p) => ({ x: m.x + shift + (p.x - m.x) * k, y: p.y }));
      return out.slice(0, mi + 1).concat(loop, tail);
    }
    return out;
  }

  // ---------- events ----------
  onEvent(e) {
    const run = this.run, play = this.mode === 'play';
    switch (e.type) {
      case 'land': {
        this.shake = Math.max(this.shake, Math.min(14, e.impact / 45));
        this.sound.land(Math.min(1, e.impact / 600));
        if (e.impact > 60) this.sparks(e.x, e.y, 6 + Math.min(20, (e.impact / 30) | 0));
        if (e.air > 0.55) {
          const pts = Math.round(e.air * CONFIG.score.airPerSec);
          if (play) run.bonus += pts;
          this.floaters.push({ x: e.x, y: e.y - 90, text: `AIR ${e.air.toFixed(1)}s`, sub: play ? `+${pts}` : null, size: 30, color: 'blue', age: 0, life: 1.3, rot: -0.06 });
          const c = this.train.cars[0];
          if (c && Math.random() < 0.6) this.say(c, pick(LINES.air), 58);
        }
        break;
      }
      case 'loop': {
        run.loops++;
        if (play) run.bonus += 300;
        this.floaters.push({ x: e.x, y: e.y - 120, text: 'LOOP!', sub: play ? '+300' : null, size: 52, color: 'pink', age: 0, life: 1.4, rot: -0.08 });
        this.sound.loop();
        const c = this.train.cars[(Math.random() * Math.min(6, this.train.cars.length)) | 0];
        if (c) this.say(c, pick(LINES.loop), 58);
        break;
      }
      case 'eject':
        run.fallen.push(e.m);
        this.sound.pop();
        this.say(e.head, pick(LINES.eject), 22);
        this.floaters.push({ x: e.x, y: e.y - 70, text: '−1', size: 26, color: 'blue', age: 0, life: 0.9, rot: 0.1 });
        break;
      case 'crash':
        run.aboard = e.aboard;
        run.riders = e.riders;
        this.crashAge = 0;
        this.sound.crash();
        this.shake = 28;
        if (!this.reducedMotion) this.timeScale = 0.2;
        this.confetti(e.x, e.y, 90);
        break;
      case 'pile':
        if (this.train.wreck.reason !== 'void') {
          if (Math.random() < 0.35) this.sound.thud(0.5);
          if (Math.random() < 0.09) this.say(e.head, e.m.quote && Math.random() < 0.3 ? e.m.quote : pick(LINES.crash), 22);
        }
        break;
    }
  }

  chuff() {
    const L = this.train.loco;
    this.chuffN++;
    this.sound.chuff(Math.min(1, L.speed / 900), this.chuffN % 4 === 0 ? 1 : 0);
    const a = L.angle, lx = 24, ly = -62;
    const x = L.x + Math.cos(a) * lx - Math.sin(a) * ly, y = L.y + Math.sin(a) * lx + Math.cos(a) * ly;
    this.particles.push({ kind: 'smoke', x, y, vx: -Math.cos(a) * 30 + (Math.random() - 0.5) * 20, vy: -50 - Math.random() * 40, r: 6, grow: 16 + Math.random() * 8, life: 0, max: 1.3 });
  }

  collectLike(k) {
    const run = this.run;
    run.likes++;
    if (this.mode === 'play') {
      run.bonus += CONFIG.score.like;
    }
    this.sound.ding();
    for (let i = 0; i < 6; i++) this.particles.push({ kind: 'heart', x: k.x, y: k.y, vx: (Math.random() - 0.5) * 160, vy: -80 - Math.random() * 120, life: 0, max: 0.8, g: -60 });
    if (this.mode === 'play') this.floaters.push({ x: k.x, y: k.y - 30, text: `+${CONFIG.score.like}`, size: 22, color: 'pink', age: 0, life: 0.9, rot: 0 });
  }

  sparks(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * Math.random();
      const s = 150 + Math.random() * 350;
      this.particles.push({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 0.3 + Math.random() * 0.25, c: Math.random() < 0.5 ? C.yellow : C.orange, g: 900 });
    }
  }

  confetti(x, y, n) {
    const cols = [C.pink, C.blue, C.yellow, C.green, C.orange];
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * (0.1 + Math.random() * 0.8);
      const s = 250 + Math.random() * 650;
      this.particles.push({ kind: 'conf', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, a: Math.random() * 6, va: (Math.random() - 0.5) * 18, life: 0, max: 2.5 + Math.random(), c: pick(cols), g: 700, drag: 1.4 });
    }
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.life += dt;
      if (p.g) p.vy += p.g * dt;
      if (p.drag) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.va) p.a += p.va * dt;
    }
    this.particles = this.particles.filter((p) => p.life < p.max);
    if (this.particles.length > 600) this.particles.splice(0, this.particles.length - 600);
  }

  say(target, text, off = 58) {
    if (!target || !target.m) return;
    this.bubbles.push({ target, m: target.m, text, age: 0, life: 2.6, off });
    if (this.bubbles.length > 5) this.bubbles.shift();
  }

  chatter() {
    const cars = this.train.cars;
    if (!cars.length || this.train.crashed) return;
    const v = this.renderer.v;
    if (!v) return;
    for (let i = 0; i < 12; i++) {
      const c = cars[(Math.random() * cars.length) | 0];
      if (c.x > v.x0 + 120 && c.x < v.x1 - 120 && c.y > v.y0 + 140 && c.y < v.y1) {
        this.say(c, c.m.quote && Math.random() < 0.6 ? c.m.quote : pick(LINES.ride));
        return;
      }
    }
  }

  toot() {
    if (this.time - this.lastToot < 0.45) return;
    this.lastToot = this.time;
    this.sound.init();
    this.sound.whistle();
    const T = this.train;
    T.cars.forEach((c, i) => (c.hopAt = this.time + i * 0.022));
    if (this.mode === 'play' && this.time - this.lastBoost > 1.2) {
      this.lastBoost = this.time;
      T.boost(P.boost);
    }
    if (!T.crashed) {
      const L = T.loco;
      for (let i = 0; i < 3; i++) this.particles.push({ kind: 'smoke', x: L.x + 24, y: L.y - 64, vx: (Math.random() - 0.5) * 60, vy: -120 - i * 30, r: 8, grow: 22, life: 0, max: 1.1 });
      if (T.cars.length) this.say(T.cars[(Math.random() * Math.min(5, T.cars.length)) | 0], pick(LINES.toot));
    }
  }

  // ---------- discovery ----------
  findMember(q) {
    const s = String(q).replace(/^@/, '').toLowerCase().trim();
    if (!s) return false;
    const ms = this.members;
    const m = ms.find((m) => m.handle.toLowerCase() === s) || ms.find((m) => m.handle.toLowerCase().startsWith(s)) || ms.find((m) => m.name.toLowerCase().includes(s));
    if (!m) {
      this.ui.toast(`@${s} isn’t on the train yet. Follow @${CONFIG.hostHandle}: new followers board in the next daily update.`);
      return false;
    }
    this.showMember(m, true);
    return true;
  }

  showMember(m, follow) {
    if (follow) this.follow(m);
    this.ui.showCard(m);
  }

  follow(m) {
    if (!m || this.mode === 'play') return;
    const car = this.train.cars.find((c) => c.m === m);
    if (car) this.focus = { car, until: this.time + 9 };
  }

  // ---------- input ----------
  toWorld(sx, sy) {
    const r = this.renderer, cam = this.cam;
    return { x: cam.x + (sx - r.w / 2) / cam.zoom, y: cam.y + (sy - r.h / 2) / cam.zoom };
  }

  hitTest(x, y) {
    const rad = Math.max(24, 18 / this.cam.zoom);
    let best = null, bd = rad * rad;
    const test = (px, py, m) => {
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < bd) { bd = d; best = m; }
    };
    for (const c of this.train.cars) {
      const ux = Math.sin(c.a), uy = -Math.cos(c.a);
      test(c.x + ux * 30, c.y + uy * 30, c.m);
    }
    for (const b of this.train.debris) if (b.kind === 'head') test(b.x, b.y, b.m);
    if (best) return best;
    for (const sg of this.world.signs) {
      const bx = sg.box;
      if (bx && x > bx[0] && x < bx[2] && y > bx[1] && y < bx[3]) return sg.m;
    }
    return null;
  }

  bindInput() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      this.sound.init();
      const w = this.toWorld(e.clientX, e.clientY);
      if (this.mode !== 'play') {
        const m = this.hitTest(w.x, w.y);
        if (m) { this.showMember(m, false); return; }
      }
      if (this.mode === 'play') {
        try { c.setPointerCapture(e.pointerId); } catch {}
        this.jump();
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (this.mode === 'play' || e.pointerType !== 'mouse') return;
      const w = this.toWorld(e.clientX, e.clientY);
      c.style.cursor = this.hitTest(w.x, w.y) ? 'pointer' : '';
    });
    const up = () => this.train.release();
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);

    window.addEventListener('keydown', (e) => {
      if (e.target.closest('input, textarea') || document.querySelector('dialog[open]')) return;
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.key === 'w') {
        e.preventDefault();
        if (this.mode === 'play') { if (!e.repeat) this.jump(); }
        else if (e.code === 'Space') this.toot();
      } else if (e.key === 't' || e.key === 'T') this.toot();
      else if (e.key === 'r' || e.key === 'R') { if (this.mode !== 'home' || e.shiftKey) this.start(); }
      else if (e.key === 'Escape' && this.mode !== 'home') this.goHome();
      else if (e.key === 'Enter' && this.mode === 'home') this.ui.openFind(true);
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.key === 'w') this.train.release();
    });
    window.addEventListener('resize', () => this.renderer.resize());
    document.addEventListener('visibilitychange', () => { this.last = 0; this.train.release(); });
  }

  // ---------- share ----------
  async shareTicket() {
    const st = this.lastStats;
    if (!st) return;
    const cv = document.createElement('canvas');
    cv.width = 1200;
    cv.height = 675;
    const x = cv.getContext('2d');
    x.fillStyle = C.paper;
    x.fillRect(0, 0, 1200, 675);
    x.fillStyle = 'rgba(255,72,176,0.45)';
    for (let i = 0; i < 1200; i += 14) for (let j = 0; j < 675; j += 14) {
      const k = Math.max(0, 1 - Math.hypot(i - 1200, j) / 700);
      if (k <= 0) continue;
      x.beginPath(); x.arc(i + ((j / 14) % 2) * 7, j, 4.5 * k, 0, TAU); x.fill();
    }
    x.fillStyle = C.yellow;
    x.beginPath(); x.arc(1040, 150, 90, 0, TAU); x.fill();
    const title = CONFIG.siteName.toUpperCase();
    x.font = `800 44px ${FONT}`;
    x.fillStyle = C.pink; x.fillText(title, 67, 99);
    x.fillStyle = C.ink; x.fillText(title, 64, 96);
    x.font = `600 22px ${MONO}`;
    x.fillText(`@${CONFIG.hostHandle} · ride ticket`, 64, 132);
    x.font = `800 120px ${FONT}`;
    const big = `${st.picked}/${st.total}`;
    x.fillStyle = C.blue; x.fillText(big, 70, 286);
    x.fillStyle = C.ink; x.fillText(big, 64, 280);
    x.font = `800 46px ${FONT}`;
    x.fillText(`picked up${st.driver ? ` by @${st.driver.handle}` : ''}`, 64, 346);
    x.font = `600 26px ${MONO}`;
    x.fillText(`${st.dist}m  ·  ${st.reason}  ·  score ${st.score.toLocaleString()}`, 64, 394);
    // mini train
    const n = Math.min(st.riders.length, 15);
    for (let i = n - 1; i >= -1; i--) {
      const px = 960 - (i + 1) * 62, py = 560 + Math.sin(i * 0.7) * 10;
      x.save();
      x.translate(px, py);
      x.scale(1.3, 1.3);
      if (i < 0) {
        drawLoco(x, i, 0, 0);
        if (st.driver) x.drawImage(st.driver.avatarCanvas, -34, -84, 28, 28);
      }
      else {
        const m = st.riders[i];
        x.drawImage(m.avatarCanvas, -13, -53, 26, 26);
        x.drawImage(this.tubs[m.tub], -23, -34.5, 46, 28);
        x.fillStyle = C.ink;
        for (const wx of [-12, 12]) { x.beginPath(); x.arc(wx, -6, 5.5, 0, TAU); x.fill(); }
      }
      x.restore();
    }
    x.strokeStyle = C.ink; x.lineWidth = 5;
    x.beginPath(); x.moveTo(0, 572); x.bezierCurveTo(400, 586, 800, 552, 1200, 566); x.stroke();
    x.font = `600 22px ${MONO}`;
    x.fillStyle = C.ink;
    x.fillText((location.host + location.pathname).replace(/\/$/, ''), 64, 640);

    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    const text = `I picked up ${st.picked}/${st.total} of ${CONFIG.crewName} on ${CONFIG.siteName} before: ${st.reason} Find yourself on the train:`;
    const url = location.origin + location.pathname;
    const file = new File([blob], 'ride-ticket.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ride-ticket.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      this.ui.toast('Ticket saved · caption copied. Go post it.');
    } catch {
      this.ui.toast('Ticket saved. Go post it.');
    }
  }
}

const game = new Game();
window.__game = game;
game.init();
