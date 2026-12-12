import { mulberry, closest, segX, clamp, lerp, pick } from './util.js';

const CELL = 64;
const key = (cx, cy) => ((cx & 0xffff) << 16) | (cy & 0xffff);

let RID = 1;
export class Rail {
  constructor(kind) {
    this.id = RID++;
    this.kind = kind; // 'ground' | 'ink'
    this.pts = [];
    this.len = [];
    this.total = 0;
    this.dead = false;
    this.drawing = false;
    this.bot = false;
    this.minX = Infinity; this.maxX = -Infinity; this.minY = Infinity; this.maxY = -Infinity;
  }
}

// Rails (procedural ground + drawn ink) in a spatial hash of segments.
export class World {
  constructor() {
    this.grid = new Map();
    this.rails = [];
    this.ground = [];
    this.q = 0;
  }

  reset(seed, trainLen, members) {
    this.grid.clear();
    this.rails = [];
    this.likes = [];
    this.signs = [];
    this.decor = [];
    this.members = members;
    this.r = mulberry(seed);
    this.maxGroundY = 0;
    const g = this.addRail('ground');
    for (let x = -trainLen - 1600; x < 2400; x += 24) this.push(g, x, 0);
    this.push(g, 2400, 0);
    this.ground = [g];
    this.gen = { x: 2400, y: 0, n: 0, dist: 0 };
    this.firstGap = null;
    this.decorate(g, -1200, 2400);
    this.ensure(5000);
    return g;
  }

  get deathY() {
    return this.maxGroundY + 750;
  }

  addRail(kind) {
    const r = new Rail(kind);
    this.rails.push(r);
    return r;
  }

  push(r, x, y) {
    const n = r.pts.length;
    if (n) {
      const a = r.pts[n - 1];
      const L = Math.hypot(x - a.x, y - a.y);
      if (L < 0.5) return false;
      r.len.push(L);
      r.total += L;
      r.pts.push({ x, y });
      this.cells(r, n - 1, (arr, e) => arr.push(e), { r, s: n - 1, q: 0 });
    } else r.pts.push({ x, y });
    if (x < r.minX) r.minX = x;
    if (x > r.maxX) r.maxX = x;
    if (y < r.minY) r.minY = y;
    if (y > r.maxY) r.maxY = y;
    return true;
  }

  // Drop the last point of a rail (used when snapping a stroke's end).
  pop(r) {
    const n = r.pts.length;
    if (n < 2) return;
    this.cells(r, n - 2, (arr, _e, k) => {
      const f = arr.filter((e) => !(e.r === r && e.s === n - 2));
      if (f.length) this.grid.set(k, f);
      else this.grid.delete(k);
    });
    r.pts.pop();
    r.total -= r.len.pop();
  }

  cells(r, s, fn, entry) {
    const a = r.pts[s], b = r.pts[s + 1];
    const cx0 = Math.floor(Math.min(a.x, b.x) / CELL), cx1 = Math.floor(Math.max(a.x, b.x) / CELL);
    const cy0 = Math.floor(Math.min(a.y, b.y) / CELL), cy1 = Math.floor(Math.max(a.y, b.y) / CELL);
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cy = cy0; cy <= cy1; cy++) {
        const k = key(cx, cy);
        let arr = this.grid.get(k);
        if (!arr) {
          if (!entry) continue;
          arr = [];
          this.grid.set(k, arr);
        }
        fn(arr, entry, k);
      }
  }

  removeRail(r) {
    if (r.dead) return;
    r.dead = true;
    for (let s = 0; s < r.pts.length - 1; s++)
      this.cells(r, s, (arr, _e, k) => {
        const f = arr.filter((e) => e.r !== r);
        if (f.length) this.grid.set(k, f);
        else this.grid.delete(k);
      });
    this.rails = this.rails.filter((x) => x !== r);
    this.ground = this.ground.filter((x) => x !== r);
  }

  // Visit each live segment touching the box once. Not re-entrant.
  each(x0, y0, x1, y1, fn) {
    const q = ++this.q;
    const cx0 = Math.floor(x0 / CELL), cx1 = Math.floor(x1 / CELL);
    const cy0 = Math.floor(y0 / CELL), cy1 = Math.floor(y1 / CELL);
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cy = cy0; cy <= cy1; cy++) {
        const arr = this.grid.get(key(cx, cy));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const e = arr[i];
          if (e.q === q || e.r.dead) continue;
          e.q = q;
          fn(e.r, e.s);
        }
      }
  }

  nearest(x, y, rad, filter) {
    let best = null, bd = rad * rad;
    this.each(x - rad, y - rad, x + rad, y + rad, (r, s) => {
      if (filter && !filter(r)) return;
      const p = r.pts[s], q = r.pts[s + 1];
      const c = closest(x, y, p.x, p.y, q.x, q.y);
      if (c.d2 < bd) {
        bd = c.d2;
        best = { r, s, t: c.t, x: c.x, y: c.y };
      }
    });
    return best;
  }

  // First rail crossed moving from (ox,oy) to (nx,ny); falls back to a 4px proximity snap.
  findHit(ox, oy, nx, ny, exclude) {
    let best = null, bu = Infinity;
    const m = 6;
    this.each(Math.min(ox, nx) - m, Math.min(oy, ny) - m, Math.max(ox, nx) + m, Math.max(oy, ny) + m, (r, s) => {
      if (exclude && exclude(r, s)) return;
      const p = r.pts[s], q = r.pts[s + 1];
      const h = segX(ox, oy, nx, ny, p.x, p.y, q.x, q.y);
      if (h) {
        if (h.u < bu) {
          bu = h.u;
          best = { r, s, v: h.v, x: ox + (nx - ox) * h.u, y: oy + (ny - oy) * h.u };
        }
        return;
      }
      const c = closest(nx, ny, p.x, p.y, q.x, q.y);
      if (c.d2 < 16 && 1 + c.d2 < bu) {
        bu = 1 + c.d2;
        best = { r, s, v: c.t, x: c.x, y: c.y };
      }
    });
    return best;
  }

  ensure(xMax) {
    while (this.gen.x < xMax) this.genNext();
  }

  genNext() {
    const R = this.r, G = this.gen;
    G.n++;
    const diff = clamp(G.dist / 40000, 0, 1);
    const gap = G.n === 1 ? 150 : (150 + diff * 300) * (0.75 + R() * 0.5);
    let dy = G.n === 1 ? 10 : (R() * 2 - 1) * (40 + diff * 170);
    if (G.y + dy < -700) dy = Math.abs(dy);
    if (G.y + dy > 500) dy = -Math.abs(dy);
    const sx = G.x + gap, sy = G.y + dy;
    if (G.n === 1) this.firstGap = { ax: G.x, ay: G.y, bx: sx, by: sy };

    const nl = 3 + ((R() * 3) | 0);
    for (let i = 0; i < nl; i++) {
      const s = (i + 1) / (nl + 1);
      this.likes.push({
        x: lerp(G.x, sx, s),
        y: lerp(G.y, sy, s) - Math.sin(Math.PI * s) * (60 + gap * 0.25) - 34,
        taken: false,
        ph: R() * 6,
      });
    }

    const L = 700 + R() * 1100;
    const g = this.addRail('ground');
    const k = 1 + ((R() * 2) | 0);
    const f = (2 * Math.PI * k) / L;
    // amplitude limited by slope (A·f) and by crest curvature (A·f²) so hills never fling passengers
    const A = R() * Math.min((0.5 * L) / (2 * Math.PI * k), 0.005 / (f * f), 150) * (0.35 + diff * 0.65);
    const tilt = (R() * 2 - 1) * 0.1;
    const kicker = G.n > 1 && R() < 0.45;
    let y = sy, s = 0;
    for (s = 0; s <= L; s += 20) {
      y = sy - A * Math.sin(f * s) + tilt * s;
      if (kicker && s > L - 120) {
        const kk = (s - (L - 120)) / 120;
        y -= kk * kk * 45;
      }
      this.push(g, sx + s, y);
    }
    this.ground.push(g);
    this.maxGroundY = Math.max(this.maxGroundY, g.maxY);
    this.decorate(g, sx + 60, sx + L - 60);
    if (G.n % 3 === 1 && this.members.length) {
      const x = sx + L * 0.45;
      this.signs.push({ x, y: this.groundY(g, x), m: pick(this.members, R) });
    }
    G.x = sx + s - 20;
    G.y = y;
    G.dist += L + gap;
  }

  // Ground block whose solid body contains (x, y), if any (for cliff walls).
  solidAt(x, y, pad = 0) {
    for (const g of this.ground) {
      if (x < g.minX || x > g.maxX) continue;
      if (y > this.groundY(g, x) + pad) return g;
    }
    return null;
  }

  groundY(g, x) {
    const p = g.pts;
    const i = clamp(Math.round((x - p[0].x) / (p[1].x - p[0].x)), 0, p.length - 1);
    return p[i].y;
  }

  decorate(g, x0, x1) {
    const R = this.r;
    for (let x = x0 + R() * 200; x < x1; x += 140 + R() * 320) {
      const kind = R() < 0.62 ? 'tree' : R() < 0.5 ? 'bush' : 'pole';
      this.decor.push({ x, y: this.groundY(g, x), kind, s: 0.7 + R() * 0.7 });
    }
  }

  cleanup(minX) {
    for (const r of [...this.rails]) if (!r.drawing && r.maxX < minX) this.removeRail(r);
    this.likes = this.likes.filter((k) => k.x > minX);
    this.signs = this.signs.filter((k) => k.x > minX);
    this.decor = this.decor.filter((k) => k.x > minX);
  }
}
