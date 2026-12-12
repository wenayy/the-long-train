import { PALETTE as C } from './members.js';
import { TAU, clamp, rr } from './util.js';

export const FONT = '"Bricolage Grotesque", system-ui, sans-serif';
export const MONO = '"IBM Plex Mono", ui-monospace, monospace';

function wheel(ctx, x, y, r, rot, spokes = 4) {
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.fillStyle = C.paper;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.62, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = Math.max(1.2, r * 0.16);
  ctx.beginPath();
  for (let i = 0; i < spokes; i++) {
    const a = rot + (i * Math.PI) / spokes;
    ctx.moveTo(x - Math.cos(a) * r * 0.62, y - Math.sin(a) * r * 0.62);
    ctx.lineTo(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62);
  }
  ctx.stroke();
}

// The engine, drawn in local space: rail contact at (0,0), nose toward +x.
export function drawLoco(ctx, rot, t, look = 0) {
  const ink = C.ink;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // misregistered pink shadow
  ctx.fillStyle = C.pink;
  rr(ctx, -32, -50, 30, 38, 4); ctx.fill();
  rr(ctx, -6, -34, 44, 25, 9); ctx.fill();
  // cab
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = ink;
  ctx.fillStyle = C.yellow;
  rr(ctx, -34, -52, 28, 40, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = ink;
  rr(ctx, -39, -58, 38, 8, 3); ctx.fill();
  ctx.fillStyle = C.paper;
  rr(ctx, -29, -46, 15, 13, 2); ctx.fill(); ctx.stroke();
  // boiler
  ctx.fillStyle = C.blue;
  rr(ctx, -8, -37, 44, 25, 9); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = C.paper;
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(5, -35); ctx.lineTo(5, -14); ctx.moveTo(18, -35); ctx.lineTo(18, -14); ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.6;
  // chimney
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(19, -37); ctx.lineTo(17, -54); ctx.lineTo(31, -54); ctx.lineTo(28, -37); ctx.closePath();
  ctx.fill();
  rr(ctx, 14, -60, 20, 7, 2); ctx.fill();
  // dome
  ctx.fillStyle = C.yellow;
  ctx.beginPath(); ctx.arc(2, -37, 6, Math.PI, TAU); ctx.closePath(); ctx.fill(); ctx.stroke();
  // big googly eye
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(27, -26, 7.5, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.fillStyle = ink;
  ctx.beginPath(); ctx.arc(28.5 + Math.cos(look) * 2.6, -25.5 + Math.sin(look) * 2.6, 3.6, 0, TAU); ctx.fill();
  // headlamp
  ctx.fillStyle = C.yellow;
  ctx.beginPath(); ctx.arc(37, -31, 3.6, 0, TAU); ctx.fill(); ctx.stroke();
  // chassis + cowcatcher
  ctx.fillStyle = ink;
  rr(ctx, -34, -14, 72, 5, 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(36, -12); ctx.lineTo(47, -1); ctx.lineTo(36, -1); ctx.closePath(); ctx.fill();
  // wheels + connecting rod
  wheel(ctx, -18, -11, 11, rot, 4);
  wheel(ctx, 9, -7.5, 7.5, rot * 1.45, 3);
  wheel(ctx, 26, -7.5, 7.5, rot * 1.45, 3);
  const ax = -18 + Math.cos(rot) * 6, ay = -11 + Math.sin(rot) * 6;
  const bx = 9 + Math.cos(rot) * 4, by = -7.5 + Math.sin(rot) * 4;
  ctx.strokeStyle = C.pink;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(bx + 17, by); ctx.stroke();
  ctx.fillStyle = ink;
  ctx.beginPath(); ctx.arc(ax, ay, 2, 0, TAU); ctx.fill();
  void t;
}

export function heartPath(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.35);
  ctx.bezierCurveTo(x - s * 0.95, y - s * 0.25, x - s * 0.45, y - s * 0.98, x, y - s * 0.42);
  ctx.bezierCurveTo(x + s * 0.45, y - s * 0.98, x + s * 0.95, y - s * 0.25, x, y + s * 0.35);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize();
  }

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.c.width = Math.round(this.w * this.dpr);
    this.c.height = Math.round(this.h * this.dpr);
    this.pat = this.makePatterns();
  }

  makePatterns() {
    const mk = (fg, bg, size, r) => {
      const t = document.createElement('canvas');
      t.width = t.height = size;
      const x = t.getContext('2d');
      if (bg) { x.fillStyle = bg; x.fillRect(0, 0, size, size); }
      x.fillStyle = fg;
      x.beginPath();
      for (const [px, py] of [[size / 2, size / 2], [0, 0], [size, 0], [0, size], [size, size]]) {
        x.moveTo(px + r, py);
        x.arc(px, py, r, 0, TAU);
      }
      x.fill();
      return this.ctx.createPattern(t, 'repeat');
    };
    return {
      ground: mk('rgba(0,120,191,0.62)', C.paper2, 9, 2.2),
      far: mk('rgba(255,72,176,0.5)', null, 10, 2.3),
      mid: mk('rgba(0,120,191,0.42)', null, 8, 2),
      tree: mk('rgba(0,169,92,0.95)', C.paper, 6, 1.9),
      sun: mk('rgba(255,72,176,0.55)', null, 7, 1.7),
    };
  }

  toScreen(g, x, y) {
    const cam = g.cam;
    return [(x - cam.x) * cam.zoom + this.w / 2 + this.shx, (y - cam.y) * cam.zoom + this.h / 2 + this.shy];
  }

  local(x, y, a, s = 1) {
    const c = Math.cos(a) * this.Z * s, sn = Math.sin(a) * this.Z * s;
    this.ctx.setTransform(c, sn, -sn, c, this.OX + x * this.Z, this.OY + y * this.Z);
  }

  draw(g) {
    const { ctx, w, h, dpr } = this;
    const cam = g.cam, z = cam.zoom;
    const sh = g.reducedMotion ? 0 : g.shake;
    this.shx = (Math.random() - 0.5) * sh;
    this.shy = (Math.random() - 0.5) * sh;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawSky(g);

    this.Z = dpr * z;
    this.OX = dpr * (w / 2 - cam.x * z + this.shx);
    this.OY = dpr * (h / 2 - cam.y * z + this.shy);
    ctx.setTransform(this.Z, 0, 0, this.Z, this.OX, this.OY);
    const v = {
      x0: cam.x - w / 2 / z - 80, x1: cam.x + w / 2 / z + 80,
      y0: cam.y - h / 2 / z - 80, y1: cam.y + h / 2 / z + 80,
    };
    this.v = v;
    this.drawGround(g, v);
    this.drawDecor(g, v);
    this.drawRails(g, v);
    this.drawHint(g);
    this.drawLikes(g, v);
    this.drawWaiting(g, v);
    this.drawParticles(g, v, 'smoke');
    this.drawDebris(g, v);
    this.drawTrain(g, v);
    this.drawParticles(g, v, 'fx');

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawPencil(g);
    this.drawBubbles(g);
    this.drawFloaters(g);
  }

  drawSky(g) {
    const { ctx, w, h } = this;
    const cam = g.cam, z = cam.zoom;
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, w, h);
    const lift = clamp(-cam.y * 0.06 * z, -120, 120);
    const portrait = h > w;
    const sr = Math.min(w, h) * (portrait ? 0.16 : 0.12), sx = w * 0.8;
    const sy = h * (portrait ? 0.6 : 0.22) + lift * 0.3;
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = C.yellow;
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, TAU); ctx.fill();
    ctx.fillStyle = this.pat.sun;
    ctx.beginPath(); ctx.arc(sx + sr * 0.14, sy + sr * 0.1, sr, 0, TAU); ctx.fill();
    this.hills(cam.x * 0.08 * z, h * 0.6 + lift, 70, 0.0021, this.pat.far, 1.7, false);
    this.hills(cam.x * 0.22 * z, h * 0.73 + lift * 1.4, 46, 0.0034, this.pat.mid, 4.2, true);
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 5; i++) {
      const span = w + 500;
      let x = (i * 397 + 120 - cam.x * 0.12 * z + g.time * 6) % span;
      if (x < 0) x += span;
      this.cloud(x - 250, h * (0.1 + 0.07 * ((i * 7) % 4)) + lift * 0.5, 0.75 + ((i * 3) % 3) * 0.25);
    }
  }

  hills(off, base, amp, f, pat, seed, outline) {
    const { ctx, w, h } = this;
    ctx.beginPath();
    ctx.moveTo(-10, h + 10);
    for (let x = -10; x <= w + 20; x += 10) {
      const X = x + off;
      const y = base - (Math.sin(X * f + seed) * amp + Math.sin(X * f * 2.3 + seed * 2) * amp * 0.45 + Math.sin(X * f * 0.5 + seed * 3) * amp * 0.8);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w + 20, h + 10);
    ctx.closePath();
    pat.setTransform(new DOMMatrix([1, 0, 0, 1, -off, 0]));
    ctx.fillStyle = pat;
    ctx.fill();
    if (outline) {
      ctx.strokeStyle = 'rgba(29,27,34,0.5)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  cloud(x, y, s) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x - 50 * s, y + 10 * s);
    ctx.arc(x - 28 * s, y, 18 * s, Math.PI * 0.9, Math.PI * 1.75);
    ctx.arc(x + 2 * s, y - 10 * s, 24 * s, Math.PI * 1.1, Math.PI * 1.9);
    ctx.arc(x + 32 * s, y, 18 * s, Math.PI * 1.3, Math.PI * 0.2);
    ctx.lineTo(x - 50 * s, y + 10 * s);
    ctx.closePath();
    ctx.fillStyle = C.paper;
    ctx.fill();
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  drawGround(g, v) {
    const ctx = this.ctx;
    const bottom = v.y1 + 300;
    ctx.lineJoin = 'round';
    for (const r of g.world.ground) {
      if (r.maxX < v.x0 || r.minX > v.x1 || r.minY > v.y1) continue;
      const p = r.pts;
      ctx.beginPath();
      ctx.moveTo(p[0].x, Math.max(bottom, r.maxY + 50));
      for (let i = 0; i < p.length; i++) {
        if (p[i].x < v.x0 - 30 && i < p.length - 1 && p[i + 1].x < v.x0 - 30) continue;
        if (p[i].x > v.x1 + 30 && i > 0 && p[i - 1].x > v.x1 + 30) break;
        ctx.lineTo(p[i].x, p[i].y);
      }
      const lastIn = p[p.length - 1].x <= v.x1 + 30;
      ctx.lineTo(lastIn ? p[p.length - 1].x : v.x1 + 60, Math.max(bottom, r.maxY + 50));
      ctx.closePath();
      ctx.fillStyle = this.pat.ground;
      ctx.fill();
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  drawDecor(g, v) {
    const ctx = this.ctx;
    ctx.lineCap = 'round';
    for (const d of g.world.decor) {
      if (d.x < v.x0 || d.x > v.x1) continue;
      const s = d.s;
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 2.5;
      if (d.kind === 'tree') {
        ctx.beginPath(); ctx.moveTo(d.x, d.y + 4); ctx.lineTo(d.x, d.y - 34 * s); ctx.stroke();
        ctx.fillStyle = this.pat.tree;
        ctx.beginPath(); ctx.arc(d.x, d.y - 44 * s, 17 * s, 0, TAU); ctx.fill(); ctx.stroke();
      } else if (d.kind === 'bush') {
        ctx.fillStyle = this.pat.tree;
        ctx.beginPath();
        ctx.arc(d.x - 9 * s, d.y - 6 * s, 10 * s, Math.PI, TAU);
        ctx.arc(d.x + 6 * s, d.y - 9 * s, 12 * s, Math.PI, TAU);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(d.x, d.y + 4); ctx.lineTo(d.x, d.y - 70 * s);
        ctx.moveTo(d.x - 12 * s, d.y - 62 * s); ctx.lineTo(d.x + 12 * s, d.y - 62 * s);
        ctx.stroke();
      }
    }
    for (const sg of g.world.signs) {
      if (sg.x < v.x0 - 200 || sg.x > v.x1 + 200) continue;
      this.drawSign(g, sg);
    }
  }

  drawSign(g, sg) {
    const ctx = this.ctx;
    const label = '@' + sg.m.handle;
    ctx.font = `800 15px ${FONT}`;
    const tw = Math.max(ctx.measureText(label).width, 80);
    const bw = tw + 52, bh = 46, bx = sg.x - bw / 2, by = sg.y - 112;
    ctx.strokeStyle = C.ink;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sg.x - bw * 0.3, sg.y + 4); ctx.lineTo(sg.x - bw * 0.3, by + bh);
    ctx.moveTo(sg.x + bw * 0.3, sg.y + 4); ctx.lineTo(sg.x + bw * 0.3, by + bh);
    ctx.stroke();
    ctx.fillStyle = C.pink;
    rr(ctx, bx + 4, by + 4, bw, bh, 6); ctx.fill();
    ctx.fillStyle = C.paper;
    rr(ctx, bx, by, bw, bh, 6); ctx.fill(); ctx.stroke();
    ctx.drawImage(sg.m.avatarCanvas, bx + 7, by + 9, 28, 28);
    ctx.fillStyle = C.ink;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = `600 8px ${MONO}`;
    ctx.fillText('NOW ENTERING', bx + 42, by + 15);
    ctx.font = `800 15px ${FONT}`;
    ctx.fillText(label, bx + 42, by + 30);
    ctx.font = `600 8px ${MONO}`;
    ctx.fillText('TOWN · POP. 1', bx + 42, by + 40);
    sg.box = [bx, by, bx + bw, by + bh];
  }

  drawRails(g, v) {
    const ctx = this.ctx;
    for (const r of g.world.rails) {
      if (r.pts.length < 2 || r.maxX < v.x0 || r.minX > v.x1 || r.maxY < v.y0 || r.minY > v.y1) continue;
      if (r.kind === 'ground') this.track(r, null);
      else this.track(r, r.bot ? C.blue : C.pink);
    }
  }

  track(r, color) {
    const ctx = this.ctx, p = r.pts;
    ctx.beginPath();
    let next = 0, acc = 0;
    const half = color ? 7 : 6;
    for (let s = 0; s < p.length - 1; s++) {
      const a = p[s], b = p[s + 1], L = r.len[s];
      const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L;
      while (next <= acc + L) {
        const t = next - acc, x = a.x + ux * t, y = a.y + uy * t;
        ctx.moveTo(x - uy * half, y + ux * half);
        ctx.lineTo(x + uy * half, y - ux * half);
        next += 17;
      }
      acc += L;
    }
    ctx.strokeStyle = C.ink;
    ctx.lineCap = 'butt';
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p[0].x, p[0].y);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (color) {
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 8.5;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 4.5;
      ctx.stroke();
    } else {
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }

  drawHint(g) {
    const fg = g.world.firstGap;
    if (g.mode !== 'play' || !fg || g.train.crashed || g.train.loco.x > fg.bx || g.run.strokes > 0) return;
    const ctx = this.ctx;
    const pulse = 0.55 + Math.sin(g.time * 6) * 0.35;
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.setLineDash([10, 9]);
    ctx.strokeStyle = C.pink;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    const mx = (fg.ax + fg.bx) / 2, my = Math.min(fg.ay, fg.by) - 50;
    ctx.beginPath();
    ctx.moveTo(fg.ax, fg.ay);
    ctx.quadraticCurveTo(mx, my, fg.bx, fg.by);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = C.ink;
    ctx.font = `800 22px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('draw a bridge here', mx, my - 46);
    ctx.font = `600 13px ${MONO}`;
    ctx.fillText('drag across the gap ↓', mx, my - 24);
    ctx.textAlign = 'left';
  }

  drawLikes(g, v) {
    const ctx = this.ctx;
    for (const k of g.world.likes) {
      if (k.taken || k.x < v.x0 || k.x > v.x1 || k.y < v.y0 || k.y > v.y1) continue;
      const bob = Math.sin(g.time * 3 + k.ph) * 4;
      const s = 17 + Math.sin(g.time * 5 + k.ph) * 1.5;
      heartPath(ctx, k.x + 2.5, k.y + bob + 2.5, s);
      ctx.fillStyle = C.blue;
      ctx.fill();
      heartPath(ctx, k.x, k.y + bob, s);
      ctx.fillStyle = C.pink;
      ctx.fill();
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }

  // Followers waiting by the line: a little stop sign, their face on a stick body, waving.
  drawWaiting(g, v) {
    const ctx = this.ctx, now = g.time;
    for (const w of g.waiting) {
      if (w.taken || w.x < v.x0 || w.x > v.x1) continue;
      const sad = !!w.missedAt;
      const jump = sad ? 0 : Math.max(0, Math.sin(now * 5 + w.ph)) * 8;
      const x = w.x, y = w.y - jump;
      ctx.lineCap = 'round';
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 3;
      // legs + body
      ctx.beginPath();
      ctx.moveTo(x - 6, w.y); ctx.lineTo(x, y - 16); ctx.lineTo(x + 6, w.y);
      ctx.moveTo(x, y - 16); ctx.lineTo(x, y - 34);
      // arms: one waving
      const wave = sad ? 0.3 : Math.sin(now * 10 + w.ph) * 0.6;
      ctx.moveTo(x, y - 30); ctx.lineTo(x - 11, y - 22);
      ctx.moveTo(x, y - 30); ctx.lineTo(x + 9 + Math.sin(wave) * 4, y - 44 + Math.cos(wave) * 3);
      ctx.stroke();
      // head = profile picture
      ctx.save();
      if (sad) ctx.globalAlpha = 0.55;
      ctx.fillStyle = C.pink;
      ctx.beginPath(); ctx.arc(x + 2, y - 52, 17, 0, TAU); ctx.fill();
      ctx.drawImage(w.m.avatarCanvas, x - 16, y - 69, 32, 32);
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(x, y - 53, 16, 0, TAU); ctx.stroke();
      ctx.restore();
      // handle tag
      if (g.cam.zoom > 0.55) {
        ctx.font = `600 11px ${MONO}`;
        const t = '@' + w.m.handle, tw = ctx.measureText(t).width + 10;
        ctx.fillStyle = sad ? C.paper : C.yellow;
        rr(ctx, x - tw / 2, y - 92, tw, 17, 4); ctx.fill();
        ctx.lineWidth = 1.6; ctx.stroke();
        ctx.fillStyle = C.ink;
        ctx.textAlign = 'center';
        ctx.fillText(t, x, y - 79.5);
        ctx.textAlign = 'left';
      }
    }
  }

  drawTrain(g, v) {
    const ctx = this.ctx, T = g.train, tubs = g.tubs, now = g.time;
    const cars = T.cars;
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      if (c.x < v.x0 || c.x > v.x1 || c.y < v.y0 - 60 || c.y > v.y1 + 60) continue;
      this.local(c.x, c.y, c.a);
      // coupler
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(-20, -14); ctx.lineTo(-27, -14); ctx.stroke();
      wheel(ctx, -12, -6, 5.5, c.wheel, 2);
      wheel(ctx, 12, -6, 5.5, c.wheel, 2);
      let hop = 0;
      const p = (now - c.hopAt) / 0.42;
      if (p > 0 && p < 1) hop = -Math.sin(Math.PI * p) * 14;
      if (c.m.isNew) {
        ctx.beginPath(); ctx.moveTo(15, -32); ctx.lineTo(15, -62); ctx.stroke();
        const f = Math.sin(now * 9 + i) * 3;
        ctx.fillStyle = C.yellow;
        ctx.beginPath(); ctx.moveTo(15, -62); ctx.quadraticCurveTo(24, -60 + f, 31, -57 + f); ctx.lineTo(15, -52); ctx.closePath();
        ctx.fill(); ctx.lineWidth = 1.8; ctx.stroke();
      }
      ctx.drawImage(c.m.avatarCanvas, -13, -53 + hop, 26, 26);
      ctx.drawImage(tubs[c.m.tub], -23, -34.5, 46, 28);
      if (g.focus && g.focus.car === c) {
        ctx.strokeStyle = C.pink;
        ctx.lineWidth = 3;
        ctx.setLineDash([5, 5]);
        ctx.beginPath(); ctx.arc(0, -40 + hop, 22 + Math.sin(now * 6) * 2, 0, TAU); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    if (!T.crashed) {
      const L = T.loco;
      this.local(L.x, L.y, L.angle);
      drawLoco(ctx, L.wheel, now, Math.sin(now * 1.3) * 0.8);
      const d = g.mode === 'play' && g.driver;
      if (d) {
        // the driver's face pops out of the cab roof
        ctx.fillStyle = C.pink;
        ctx.beginPath(); ctx.arc(-18, -72, 16, 0, TAU); ctx.fill();
        ctx.drawImage(d.avatarCanvas, -36, -90, 32, 32);
        ctx.strokeStyle = C.ink; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(-20, -74, 16, 0, TAU); ctx.stroke();
      }
    }
    ctx.setTransform(this.Z, 0, 0, this.Z, this.OX, this.OY);
  }

  drawDebris(g, v) {
    const ctx = this.ctx, tubs = g.tubs;
    for (const b of g.train.debris) {
      if (b.x < v.x0 || b.x > v.x1 || b.y < v.y0 || b.y > v.y1) continue;
      this.local(b.x, b.y, b.a);
      if (b.kind === 'head') ctx.drawImage(b.m.avatarCanvas, -13, -13, 26, 26);
      else if (b.kind === 'tub') {
        wheel(ctx, -12, 14, 5.5, b.a * 3, 2);
        wheel(ctx, 12, 14, 5.5, b.a * 3, 2);
        ctx.drawImage(tubs[b.m.tub], -23, -12, 46, 28);
      } else {
        ctx.translate(0, 28);
        drawLoco(ctx, b.a * 2, g.time, g.time * 9);
      }
    }
    ctx.setTransform(this.Z, 0, 0, this.Z, this.OX, this.OY);
  }

  drawParticles(g, v, layer) {
    const ctx = this.ctx;
    for (const p of g.particles) {
      const isSmoke = p.kind === 'smoke';
      if ((layer === 'smoke') !== isSmoke) continue;
      if (p.x < v.x0 || p.x > v.x1 || p.y < v.y0 || p.y > v.y1) continue;
      const k = p.life / p.max;
      if (isSmoke) {
        const r = p.r + p.grow * k;
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = C.paper;
        ctx.strokeStyle = C.ink;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill(); ctx.stroke();
      } else if (p.kind === 'spark') {
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = p.c;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
      } else if (p.kind === 'conf') {
        ctx.globalAlpha = Math.min(1, (1 - k) * 3);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.a);
        ctx.fillStyle = p.c;
        ctx.fillRect(-5, -3, 10, 6);
        ctx.restore();
      } else if (p.kind === 'heart') {
        ctx.globalAlpha = 1 - k;
        heartPath(ctx, p.x, p.y, 10 + k * 6);
        ctx.fillStyle = C.pink;
        ctx.fill();
        ctx.strokeStyle = C.ink;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  drawPencil(g) {
    const b = g.bot;
    if (!b || !b.tip) return;
    const ctx = this.ctx;
    const [x, y] = this.toScreen(g, b.tip.x, b.tip.y);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.75);
    ctx.lineWidth = 2;
    ctx.strokeStyle = C.ink;
    ctx.lineJoin = 'round';
    ctx.fillStyle = '#F2C894';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(14, -6); ctx.lineTo(14, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = C.ink;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(5, -2.2); ctx.lineTo(5, 2.2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.yellow;
    ctx.fillRect(14, -6, 40, 12); ctx.strokeRect(14, -6, 40, 12);
    ctx.fillStyle = C.pink;
    rr(ctx, 54, -6, 11, 12, 3); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  drawBubbles(g) {
    const ctx = this.ctx;
    ctx.textBaseline = 'alphabetic';
    for (const b of g.bubbles) {
      const t = b.target;
      const [sx, sy0] = this.toScreen(g, t.x, t.y);
      const sy = sy0 - b.off * g.cam.zoom - 8;
      if (sx < -200 || sx > this.w + 200 || sy < -100 || sy > this.h + 100) continue;
      const k = Math.min(1, b.age / 0.16);
      const s = k < 1 ? 0.6 + 0.5 * Math.sin(k * Math.PI * 0.75) : 1;
      const fade = b.age > b.life - 0.3 ? (b.life - b.age) / 0.3 : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, fade);
      ctx.translate(sx, sy);
      ctx.scale(s, s);
      ctx.font = `600 13px ${MONO}`;
      const tw = ctx.measureText(b.text).width;
      ctx.font = `600 10px ${MONO}`;
      const hw = ctx.measureText('@' + b.m.handle).width;
      const bw = Math.max(tw, hw) + 20, bh = 40;
      ctx.fillStyle = C.ink;
      rr(ctx, -bw / 2 + 3, -bh + 3, bw, bh, 9); ctx.fill();
      ctx.fillStyle = C.paper;
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 2;
      rr(ctx, -bw / 2, -bh, bw, bh, 9); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-6, -1); ctx.lineTo(0, 9); ctx.lineTo(6, -1); ctx.closePath();
      ctx.fill();
      ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(0, 9); ctx.lineTo(6, 0); ctx.stroke();
      ctx.fillStyle = C.pink;
      ctx.textAlign = 'left';
      ctx.fillText('@' + b.m.handle, -bw / 2 + 10, -bh + 15);
      ctx.fillStyle = C.ink;
      ctx.font = `600 13px ${MONO}`;
      ctx.fillText(b.text, -bw / 2 + 10, -bh + 31);
      ctx.restore();
    }
  }

  drawFloaters(g) {
    const ctx = this.ctx;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of g.floaters) {
      const [x, y0] = f.screen ? [f.x * this.w, f.y * this.h] : this.toScreen(g, f.x, f.y);
      const k = f.age / f.life;
      const y = y0 - k * 50;
      const s = f.age < 0.15 ? 0.5 + (f.age / 0.15) * 0.6 : Math.max(1, 1.1 - (f.age - 0.15));
      ctx.save();
      ctx.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : 1;
      ctx.translate(x, y);
      ctx.rotate(f.rot);
      ctx.scale(s, s);
      ctx.font = `800 ${f.size}px ${FONT}`;
      if (f.screen) {
        // shrink to fit narrow screens (phones)
        const fit = Math.min(1, (this.w * 0.9) / ctx.measureText(f.text).width);
        if (fit < 1) ctx.scale(fit, fit);
      }
      ctx.lineJoin = 'round';
      ctx.fillStyle = f.color === 'blue' ? C.blue : C.pink;
      ctx.fillText(f.text, 3, 3);
      ctx.lineWidth = f.size * 0.12;
      ctx.strokeStyle = C.paper;
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = C.ink;
      ctx.fillText(f.text, 0, 0);
      if (f.sub) {
        ctx.font = `600 ${Math.round(f.size * 0.36)}px ${MONO}`;
        // long hints break onto separate lines at " · " when they don't fit
        const sc = ctx.getTransform().a / this.dpr;
        const lines = f.screen && ctx.measureText(f.sub).width * sc > this.w * 0.92 ? f.sub.split(' · ') : [f.sub];
        lines.forEach((t, i) => ctx.fillText(t, 0, f.size * (0.75 + i * 0.46)));
      }
      ctx.restore();
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}
