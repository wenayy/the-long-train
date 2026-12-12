import { CONFIG } from './config.js';
import { clamp, wrapAngle, closest, TAU } from './util.js';

const P = CONFIG.physics;
const S = { x: 0, y: 0, air: 0 };
const S2 = { x: 0, y: 0, air: 0 };

// --- rail cursor helpers: st = { rail, seg, t, dir } ---
function railPos(st) {
  const p = st.rail.pts, a = p[st.seg], b = p[st.seg + 1];
  return [a.x + (b.x - a.x) * st.t, a.y + (b.y - a.y) * st.t];
}
function railTan(st) {
  const r = st.rail, a = r.pts[st.seg], b = r.pts[st.seg + 1], l = r.len[st.seg];
  return [((b.x - a.x) / l) * st.dir, ((b.y - a.y) / l) * st.dir];
}
// Move along the rail; returns distance left over if the rail ran out.
function advance(st, dist) {
  const r = st.rail;
  let rem = dist;
  while (rem > 0) {
    const L = r.len[st.seg];
    if (st.dir > 0) {
      const left = (1 - st.t) * L;
      if (rem <= left) { st.t += rem / L; return 0; }
      rem -= left;
      if (st.seg + 1 >= r.pts.length - 1) { st.t = 1; return rem; }
      st.seg++; st.t = 0;
    } else {
      const left = st.t * L;
      if (rem <= left) { st.t -= rem / L; return 0; }
      rem -= left;
      if (st.seg === 0) { st.t = 0; return rem; }
      st.seg--; st.t = 1;
    }
  }
  return 0;
}

/**
 * The locomotive rides rails (or flies). Every carriage replays the loco's trail at a
 * fixed distance behind it, so the whole community follows every loop and jump exactly.
 */
export class Train {
  constructor(world) {
    this.world = world;
    this.cars = [];
    this.debris = [];
    this.ev = [];
    this.time = 0;
    this.cosLand = Math.cos((P.landAngle * Math.PI) / 180);
    this.cosLoose = Math.cos((82 * Math.PI) / 180);
  }

  emit(type, data = {}) { this.ev.push({ type, ...data }); }
  drain() { const e = this.ev; this.ev = []; return e; }

  length() { return P.locoLength * 0.5 + P.carSpacing * (this.cars.length + 1); }

  reset(members, rail) {
    this.cars = members.map((m, i) => ({ m, slot: i, x: 0, y: 0, a: 0, air: 0, hopAt: -9, wheel: 0, born: -9 }));
    this.cruise = P.cruise;
    this.holding = false;
    this.holdT = 0;
    this.jumped = false;
    this.debris = [];
    this.ev = [];
    this.crashed = false;
    this.wreck = null;
    this.loopAcc = 0;
    this.airTime = 0;
    this.dist = 0;
    this.ejectCd = 0;
    this.carSin = 0;
    this.stuck = 0;
    const L = (this.loco = {
      rail, seg: 0, t: 0, dir: 1, x: 0, y: 0, vx: 0, vy: 0, speed: P.cruise * 0.7,
      angle: 0, wheel: 0, leftRail: null, leftAt: -9, lx: 0, ly: 0,
    });
    const pts = rail.pts;
    let s = 0;
    while (s < pts.length - 2 && pts[s + 1].x < 0) s++;
    L.seg = s;
    L.t = clamp((0 - pts[s].x) / (pts[s + 1].x - pts[s].x), 0, 1);
    [L.x, L.y] = railPos(L);
    L.lx = L.x; L.ly = L.y;
    const back = { rail, seg: L.seg, t: L.t, dir: -1 };
    const xs = [L.x], ys = [L.y];
    for (let d = 0; d < this.length() + 300; d += 4) {
      advance(back, 4);
      const [x, y] = railPos(back);
      xs.push(x); ys.push(y);
    }
    xs.reverse(); ys.reverse();
    this.tx = xs; this.ty = ys;
    this.td = xs.map((_, i) => i * 4);
    this.ta = xs.map(() => 0);
    this.t0 = 0;
  }

  // ---------- trail ----------
  sample(d, out) {
    const td = this.td;
    let lo = this.t0, hi = td.length - 1;
    if (d <= td[lo]) { out.x = this.tx[lo]; out.y = this.ty[lo]; out.air = this.ta[lo]; return out; }
    if (d >= td[hi]) { out.x = this.tx[hi]; out.y = this.ty[hi]; out.air = this.ta[hi]; return out; }
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (td[mid] <= d) lo = mid; else hi = mid; }
    const f = (d - td[lo]) / (td[hi] - td[lo] || 1);
    out.x = this.tx[lo] + (this.tx[hi] - this.tx[lo]) * f;
    out.y = this.ty[lo] + (this.ty[hi] - this.ty[lo]) * f;
    out.air = this.ta[lo] | this.ta[hi];
    return out;
  }
  heading(d0, d1) {
    this.sample(d0, S2);
    const x0 = S2.x, y0 = S2.y;
    this.sample(d1, S2);
    return Math.atan2(S2.y - y0, S2.x - x0);
  }
  pushTrail() {
    const L = this.loco, n = this.tx.length - 1;
    const d = Math.hypot(L.x - this.tx[n], L.y - this.ty[n]);
    if (d < 3) return false;
    this.tx.push(L.x); this.ty.push(L.y);
    this.td.push(this.td[n] + d);
    this.ta.push(L.rail ? 0 : 1);
    this.dist += d;
    return true;
  }

  // ---------- locomotive ----------
  step(h) {
    if (this.crashed) return;
    const L = this.loco;
    if (L.rail) {
      const [, ty] = railTan(L);
      const mass = P.locoMass + this.cars.length;
      const avgSin = (ty * P.locoMass + this.carSin) / mass;
      let a = P.gravity * avgSin;
      a += L.speed < this.cruise ? P.engine * (this.cruise - L.speed) : -P.drag * (L.speed - this.cruise);
      L.speed = clamp(L.speed + a * h, P.minSpeed, P.maxSpeed);
      const ox = L.x, oy = L.y;
      const rem = advance(L, L.speed * h);
      if (L.rail.kind === 'ink' && rem === 0 && this.handover(ox, oy)) {
        // a drawn rail that dips into the ground hands the train over to the ground
      } else if (rem > 0) {
        const rem2 = this.junction() ? advance(L, rem) : rem;
        if (rem2 > 0) { this.launch(); this.air(rem2 / L.speed); }
      } else this.switchCheck();
      if (L.rail) {
        [L.x, L.y] = railPos(L);
        L.lx = L.x; L.ly = L.y;
        const [tx2, ty2] = railTan(L);
        const ang = Math.atan2(ty2, tx2);
        this.loopAcc += wrapAngle(ang - L.angle);
        L.angle = ang;
        if (Math.abs(this.loopAcc) > TAU) { this.loopAcc = 0; this.emit('loop', { x: L.x, y: L.y }); }
      }
    } else this.air(h);
    if (this.crashed) return;
    // watchdog: a train that makes no progress for 1.5s is wedged in a weird junction
    if (this.pushTrail()) this.stuck = 0;
    else if ((this.stuck = (this.stuck || 0) + h) > 1.5) this.crash('angle');
  }

  air(h) {
    const L = this.loco;
    const ox = L.x, oy = L.y;
    // holding the jump button makes the rise floatier (variable jump height)
    if (this.holding && (this.holdT += h) > P.jumpHold) this.holding = false;
    L.vy += P.gravity * h * (this.holding && L.vy < 0 ? P.jumpFloat : 1);
    L.x += L.vx * h;
    L.y += L.vy * h;
    L.speed = Math.hypot(L.vx, L.vy);
    L.angle = Math.atan2(L.vy, L.vx);
    this.airTime += h;
    const now = this.time;
    // after a jump the rail we left is solid again once we're coming down; after rolling off an end, ignore it briefly
    const hit = this.world.findHit(ox, oy, L.x, L.y, (r) => r === L.leftRail && (this.jumped ? L.vy < 0 : now - L.leftAt < 0.25));
    if (hit) {
      const r = hit.r, a = r.pts[hit.s], b = r.pts[hit.s + 1], l = r.len[hit.s];
      const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l;
      const vd = L.vx * ux + L.vy * uy;
      const cos = Math.abs(vd) / (L.speed || 1);
      // a near-instant hop between rails is a transfer, not a landing: be lenient
      const need = this.airTime < 0.08 ? this.cosLoose : this.cosLand;
      const last = r.pts.length - 2;
      // touching the very tip of a rail while heading off it: keep flying
      if ((vd > 0 && hit.s === last && hit.v > 0.98) || (vd < 0 && hit.s === 0 && hit.v < 0.02)) {
        if (L.y > this.world.deathY) this.crash('void');
        return;
      }
      if (cos >= need) {
        L.rail = r; L.seg = hit.s; L.t = hit.v; L.dir = vd >= 0 ? 1 : -1;
        const impact = L.speed * Math.sqrt(Math.max(0, 1 - cos * cos));
        L.speed = Math.max(P.minSpeed, Math.abs(vd) * (this.airTime < 0.08 ? 1 : P.landLoss));
        [L.x, L.y] = railPos(L);
        const [tx, ty] = railTan(L);
        L.angle = Math.atan2(ty, tx);
        this.emit('land', { impact, air: this.airTime, x: L.x, y: L.y });
        this.airTime = 0;
      } else {
        L.x = hit.x; L.y = hit.y;
        this.crash('angle');
      }
      return;
    }
    if (this.world.solidAt(L.x, L.y, 10)) this.crash('wall');
    else if (L.y > this.world.deathY) this.crash('void');
  }

  handover(ox, oy) {
    const L = this.loco;
    const [nx, ny] = railPos(L);
    const hit = this.world.findHit(ox, oy, nx, ny, (r) => r.kind !== 'ground');
    if (!hit) return false;
    const r = hit.r, a = r.pts[hit.s], b = r.pts[hit.s + 1], l = r.len[hit.s];
    const [tx, ty] = railTan(L);
    const dot = ((b.x - a.x) * tx + (b.y - a.y) * ty) / l;
    if (Math.abs(dot) < 0.5) return false;
    // only when the move ends inside the ground, i.e. going in from above
    if (!this.world.solidAt(nx, ny, 1)) return false;
    L.leftRail = L.rail; L.leftAt = this.time;
    L.rail = r; L.seg = hit.s; L.t = hit.v; L.dir = dot > 0 ? 1 : -1;
    return true;
  }

  // Hop off the rail: rail speed plus a kick along the rail's "up" normal.
  jump() {
    const L = this.loco;
    if (this.crashed || !L.rail) return false;
    const [tx, ty] = railTan(L);
    this.launch();
    L.vx += ty * P.jump;
    L.vy += -tx * P.jump;
    this.jumped = true;
    this.holding = true;
    this.holdT = 0;
    this.emit('jump', { x: L.x, y: L.y });
    return true;
  }
  release() { this.holding = false; }

  addCar(m, now) {
    const c = { m, slot: this.cars.length, x: this.loco.x, y: this.loco.y, a: 0, air: 0, hopAt: -9, wheel: 0, born: now };
    this.cars.push(c);
    return c;
  }

  launch() {
    const L = this.loco;
    const [tx, ty] = railTan(L);
    L.vx = tx * L.speed; L.vy = ty * L.speed;
    L.leftRail = L.rail; L.leftAt = this.time;
    L.rail = null;
    this.jumped = false;
    this.loopAcc = 0;
    this.airTime = 0;
    this.emit('launch', { x: L.x, y: L.y });
  }

  // At the end of a rail: hop onto a rail whose endpoint (or body) is right there.
  junction() {
    const L = this.loco;
    const [ex, ey] = railPos(L), [tx, ty] = railTan(L);
    let best = null, bd = 22 * 22;
    const skip = this.time - L.leftAt < 0.15 ? L.leftRail : null;
    this.world.each(ex - 22, ey - 22, ex + 22, ey + 22, (r, s) => {
      if (r === L.rail || r === skip) return;
      const last = r.pts.length - 2;
      if (s === 0) {
        const p = r.pts[0], q = r.pts[1], d2 = (p.x - ex) ** 2 + (p.y - ey) ** 2;
        if (d2 < bd && ((q.x - p.x) * tx + (q.y - p.y) * ty) / r.len[0] > 0.2) { bd = d2; best = { r, seg: 0, t: 0, dir: 1 }; }
      }
      if (s === last) {
        const p = r.pts[last + 1], q = r.pts[last], d2 = (p.x - ex) ** 2 + (p.y - ey) ** 2;
        if (d2 < bd && ((q.x - p.x) * tx + (q.y - p.y) * ty) / r.len[last] > 0.2) { bd = d2; best = { r, seg: last, t: 1, dir: -1 }; }
      }
      const p = r.pts[s], q = r.pts[s + 1];
      const c = closest(ex, ey, p.x, p.y, q.x, q.y);
      if (c.d2 < 36 && c.d2 < bd) {
        const dot = ((q.x - p.x) * tx + (q.y - p.y) * ty) / r.len[s];
        const dir = dot > 0 ? 1 : -1;
        // never hop onto the very tip of a rail heading off it: zero progress, endless ping-pong
        const dead = (dir > 0 && s === last && c.t > 0.98) || (dir < 0 && s === 0 && c.t < 0.02);
        if (Math.abs(dot) > 0.17 && !dead) { bd = c.d2; best = { r, seg: s, t: c.t, dir }; }
      }
    });
    if (!best) return false;
    L.leftRail = L.rail; L.leftAt = this.time;
    L.rail = best.r; L.seg = best.seg; L.t = best.t; L.dir = best.dir;
    return true;
  }

  // Riding past the start (or end) of a drawn stroke switches onto it: draw a ramp, take the ramp.
  switchCheck() {
    const L = this.loco;
    const [x, y] = railPos(L), [tx, ty] = railTan(L);
    let best = null, bd = 36;
    this.world.each(x - 6, y - 6, x + 6, y + 6, (r, s) => {
      if (r === L.rail || r.kind !== 'ink') return;
      if (r === L.leftRail && this.time - L.leftAt < 0.5) return;
      const last = r.pts.length - 2;
      if (s === 0) {
        const p = r.pts[0], q = r.pts[1], d2 = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d2 < bd && ((q.x - p.x) * tx + (q.y - p.y) * ty) / r.len[0] > 0.5) { bd = d2; best = { r, seg: 0, t: 0, dir: 1 }; }
      }
      if (s === last && !r.drawing) {
        const p = r.pts[last + 1], q = r.pts[last], d2 = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d2 < bd && ((q.x - p.x) * tx + (q.y - p.y) * ty) / r.len[last] > 0.5) { bd = d2; best = { r, seg: last, t: 1, dir: -1 }; }
      }
    });
    if (!best) return;
    L.leftRail = L.rail; L.leftAt = this.time;
    L.rail = best.r; L.seg = best.seg; L.t = best.t; L.dir = best.dir;
  }

  boost(v) {
    if (this.crashed) return;
    const L = this.loco;
    if (L.rail) L.speed = Math.min(P.maxSpeed, L.speed + v);
    else { const s = L.speed || 1; L.vx += (L.vx / s) * v * 0.5; L.vy += (L.vy / s) * v * 0.5; }
  }

  crash(reason) {
    if (this.crashed) return;
    this.crashed = true;
    const L = this.loco;
    const vx = L.rail ? Math.cos(L.angle) * L.speed : L.vx;
    const vy = L.rail ? Math.sin(L.angle) * L.speed : L.vy;
    this.debris.push({
      kind: 'loco', x: L.x + Math.sin(L.angle) * 28, y: L.y - Math.cos(L.angle) * 28,
      vx: vx * 0.45, vy: vy * 0.45 - 260, a: L.angle, va: (Math.random() - 0.5) * 7, r: 26, e: 0.25,
    });
    const crashD = this.td[this.td.length - 1];
    const cam = reason === 'void' ? { x: L.lx, y: L.ly } : { x: L.x, y: L.y };
    this.wreck = { crashD, D: crashD, speed: Math.max(320, L.speed), reason, cam };
    this.emit('crash', { reason, x: L.x, y: L.y, aboard: this.cars.length, riders: this.cars.slice(0, 18).map((c) => c.m) });
  }

  // Turn a carriage into two tumbling bodies: the tub and its (very surprised) passenger.
  spawnCar(c, vx, vy) {
    const ux = Math.sin(c.a), uy = -Math.cos(c.a);
    this.debris.push({ kind: 'tub', m: c.m, x: c.x + ux * 20, y: c.y + uy * 20, vx, vy, a: c.a, va: (Math.random() - 0.5) * 9, r: 15, e: 0.3 });
    const head = {
      kind: 'head', m: c.m, x: c.x + ux * 40, y: c.y + uy * 40,
      vx: vx + (Math.random() - 0.5) * 140, vy: vy - 160 - Math.random() * 220,
      a: c.a, va: (Math.random() - 0.5) * 16, r: 13, e: 0.55,
    };
    this.debris.push(head);
    return head;
  }

  eject(i) {
    const c = this.cars.splice(i, 1)[0];
    const sp = this.loco.speed;
    const d = this.td[this.td.length - 1] - this.base() - c.slot * P.carSpacing;
    const turn = Math.sign(wrapAngle(this.heading(d, d + 24) - this.heading(d - 24, d))) || 1;
    const tx = Math.cos(c.a), ty = Math.sin(c.a);
    const ox = ty * turn, oy = -tx * turn; // away from the centre of the curve
    const head = this.spawnCar(c, tx * sp * 0.85 + ox * sp * 0.35, ty * sp * 0.85 + oy * sp * 0.35 - 80);
    this.emit('eject', { m: c.m, head, x: c.x, y: c.y });
  }

  base() { return P.locoLength * 0.5 + P.carSpacing * 0.55; }

  // ---------- carriages (once per frame) ----------
  updateCars(dt, allowEject) {
    const L = this.loco, base = this.base(), sp = P.carSpacing;
    let D = this.td[this.td.length - 1];
    let speed = L.speed;

    if (this.crashed) {
      // pile-up: carriages keep coming and slam into the wreck one by one
      const w = this.wreck;
      w.speed = Math.min(1500, w.speed + 420 * dt);
      w.D += w.speed * dt;
      D = w.D;
      speed = w.speed;
      let conv = 0;
      while (this.cars.length && conv < 14) {
        const c = this.cars[0];
        if (D - base - c.slot * sp < w.crashD) break;
        this.cars.shift();
        conv++;
        this.sample(w.crashD, S);
        c.x = S.x; c.y = S.y;
        c.a = this.heading(w.crashD - 30, w.crashD);
        const v = w.speed * (0.55 + Math.random() * 0.45);
        const head = this.spawnCar(c, Math.cos(c.a) * v + (Math.random() - 0.5) * 180, Math.sin(c.a) * v - 80 - Math.random() * 240);
        this.emit('pile', { m: c.m, head });
      }
    }

    let sinSum = 0, ejectIdx = -1, maxLat = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!this.crashed) c.slot += (i - c.slot) * Math.min(1, dt * 6);
      const d = D - base - c.slot * sp;
      this.sample(d, S);
      c.x = S.x; c.y = S.y; c.air = S.air;
      const a1 = this.heading(d - 24, d), a2 = this.heading(d, d + 24);
      const turn = wrapAngle(a2 - a1);
      c.a = a1 + turn * 0.5;
      let bend = turn;
      if (allowEject && !c.air) bend = wrapAngle(this.heading(d, d + 40) - this.heading(d - 40, d)) / 40 * 24;
      c.wheel += (speed * dt) / 5.5;
      if (!c.air) {
        sinSum += Math.sin(c.a);
        if (allowEject && !this.crashed) {
          const lat = speed * speed * (Math.abs(bend) / 24);
          if (lat > P.ejectAccel && lat > maxLat) { maxLat = lat; ejectIdx = i; }
        }
      }
    }
    this.carSin = sinSum;
    L.wheel += (speed * dt) / 11;
    this.ejectCd -= dt;
    if (ejectIdx >= 0 && this.ejectCd <= 0) { this.eject(ejectIdx); this.ejectCd = 0.11; }

    if (!this.crashed) {
      const minD = D - this.length() - 600; // spare trail so new carriages can join at the back
      const td = this.td;
      while (this.t0 < td.length - 2 && td[this.t0 + 1] < minD) this.t0++;
      if (this.t0 > 3000) {
        this.tx.splice(0, this.t0); this.ty.splice(0, this.t0); this.td.splice(0, this.t0); this.ta.splice(0, this.t0);
        this.t0 = 0;
      }
    }
  }

  // ---------- tumbling bodies ----------
  updateDebris(dt) {
    const deb = this.debris;
    if (!deb.length) return;
    const W = this.world, g = P.gravity, h = dt / 2;
    for (let s = 0; s < 2; s++) {
      for (const b of deb) {
        b.vy += g * h;
        b.x += b.vx * h;
        b.y += b.vy * h;
        b.a += b.va * h;
        const R = b.r;
        W.each(b.x - R, b.y - R, b.x + R, b.y + R, (r, si) => {
          const p = r.pts[si], q = r.pts[si + 1];
          const c = closest(b.x, b.y, p.x, p.y, q.x, q.y);
          if (c.d2 >= R * R) return;
          let d = Math.sqrt(c.d2), nx, ny;
          if (d < 1e-4) {
            const l = r.len[si];
            nx = (q.y - p.y) / l; ny = -(q.x - p.x) / l;
            if (ny > 0) { nx = -nx; ny = -ny; }
          } else { nx = (b.x - c.x) / d; ny = (b.y - c.y) / d; }
          b.x = c.x + nx * R; b.y = c.y + ny * R;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            const tx = -ny, ty = nx;
            const vt = (b.vx * tx + b.vy * ty) * 0.985;
            const nvn = -vn * b.e;
            b.vx = nx * nvn + tx * vt;
            b.vy = ny * nvn + ty * vt;
            b.va += (vt / R - b.va) * 0.3;
          }
        });
        const gnd = W.solidAt(b.x, b.y, b.r * 0.5);
        if (gnd) {
          const gy = W.groundY(gnd, b.x);
          const dl = b.x - gnd.minX, dr = gnd.maxX - b.x, du = b.y - gy;
          if (Math.min(dl, dr) < du) {
            // hit a cliff face: shove back out sideways
            if (dl < dr) { b.x = gnd.minX - b.r; if (b.vx > 0) b.vx *= -0.3; }
            else { b.x = gnd.maxX + b.r; if (b.vx < 0) b.vx *= -0.3; }
          } else { b.y = gy - b.r; if (b.vy > 0) b.vy *= -0.3; }
        }
      }
      this.collideDebris();
    }
    const dy = W.deathY + 600;
    for (let i = deb.length - 1; i >= 0; i--) if (deb[i].y > dy) deb.splice(i, 1);
    if (deb.length > 900) deb.splice(0, deb.length - 900);
  }

  collideDebris() {
    const deb = this.debris, n = deb.length, cs = 54;
    const grid = this._dg || (this._dg = new Map());
    grid.clear();
    const k = (cx, cy) => ((cx & 0xffff) << 16) | (cy & 0xffff);
    for (let i = 0; i < n; i++) {
      const b = deb[i], kk = k(Math.floor(b.x / cs), Math.floor(b.y / cs));
      let a = grid.get(kk);
      if (!a) grid.set(kk, (a = []));
      a.push(i);
    }
    for (let i = 0; i < n; i++) {
      const b = deb[i], cx = Math.floor(b.x / cs), cy = Math.floor(b.y / cs);
      for (let ox = -1; ox <= 1; ox++)
        for (let oy = -1; oy <= 1; oy++) {
          const a = grid.get(k(cx + ox, cy + oy));
          if (!a) continue;
          for (const j of a) {
            if (j <= i) continue;
            const o = deb[j];
            const dx = o.x - b.x, dy = o.y - b.y, rr = b.r + o.r, d2 = dx * dx + dy * dy;
            if (d2 >= rr * rr || d2 < 1e-6) continue;
            const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, pen = (rr - d) * 0.5;
            b.x -= nx * pen; b.y -= ny * pen; o.x += nx * pen; o.y += ny * pen;
            const rv = (o.vx - b.vx) * nx + (o.vy - b.vy) * ny;
            if (rv < 0) {
              const imp = -0.65 * rv;
              b.vx -= imp * nx; b.vy -= imp * ny; o.vx += imp * nx; o.vy += imp * ny;
            }
          }
        }
    }
  }
}
