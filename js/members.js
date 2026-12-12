import { CONFIG } from './config.js';
import { hashStr, TAU } from './util.js';

export const PALETTE = {
  paper: '#F4EFE4',
  paper2: '#E9E1CF',
  ink: '#1D1B22',
  pink: '#FF48B0',
  blue: '#0078BF',
  yellow: '#FFE800',
  green: '#00A95C',
  orange: '#FF6C2F',
  purple: '#765BA7',
};
const C = PALETTE;
const BG = [C.pink, C.blue, C.yellow, C.green, C.orange, C.purple, '#62A8E5', '#FFB511'];
export const TUB_COLORS = [C.pink, C.blue, C.yellow, C.green, C.orange, C.purple];

/**
 * Members come from a CSV (easiest to edit in a spreadsheet) or a JSON file.
 *
 * CSV header: handle,name,joined,quote,avatar,hidden
 *   handle  required, with or without @
 *   name    display name (defaults to the handle)
 *   joined  YYYY-MM-DD, sets the carriage order and the NEW flag
 *   quote   optional, what they say on the train (max 80 chars)
 *   avatar  optional. Empty = use avatars/<handle>.jpg. "none" = no photo.
 *           Or a file name in avatars/, or a full image URL.
 *   hidden  optional, "yes" removes them from the site without deleting the row
 *
 * JSON: an array (or { members: [...] }) of objects with the same fields.
 */
export async function loadMembers(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`members: HTTP ${res.status}`);
  let arr;
  if (/\.csv(\?|$)/i.test(url)) arr = parseCSV(await res.text());
  else {
    const raw = await res.json();
    arr = Array.isArray(raw) ? raw : raw.members || [];
  }
  const seen = new Set();
  const out = [];
  for (const m of arr) {
    if (!m || isYes(m.hidden) || m.consent === false || String(m.consent).toLowerCase() === 'no') continue;
    // accept other exporters' column names too
    const handle = String(m.handle || m.username || m.screen_name || m.Username || m.Handle || '').replace(/^@/, '').replace(/^https?:\/\/(x|twitter)\.com\//i, '').trim();
    const key = handle.toLowerCase();
    if (!handle || seen.has(key)) continue;
    seen.add(key);
    out.push({
      handle,
      name: String(m.name || '').trim() || handle,
      photos: photoSrcs(handle, m.avatar ?? m.profile_image_url ?? m.profile_image ?? m.image),
      joined: String(m.joined || m.seen || '').trim() || null,
      quote: m.quote ? String(m.quote).trim().slice(0, 80) || null : null,
    });
  }
  out.sort((a, b) => (a.joined || '').localeCompare(b.joined || '') || a.handle.localeCompare(b.handle));
  const now = Date.now();
  out.forEach((m, i) => {
    m.index = i;
    m.seed = hashStr(m.handle.toLowerCase());
    m.tub = m.seed % TUB_COLORS.length;
    const t = m.joined ? Date.parse(m.joined) : NaN;
    m.isNew = !Number.isNaN(t) && now - t < CONFIG.newMemberDays * 864e5;
  });
  return out;
}

const isYes = (v) => v === true || /^(yes|y|true|1)$/i.test(String(v || '').trim());

// Pictures to try, in order: the CSV's link (or file), then avatars/<handle>.jpg, then a lookup by
// handle (CONFIG.avatarLookup). The first one that loads wins; if none do, the carriage shows initials.
function photoSrcs(handle, avatar) {
  if (avatar === null) return []; // explicit "no photo" in JSON
  const a = String(avatar || '').trim();
  if (/^none$/i.test(a)) return [];
  const out = [];
  // X's 200px size is plenty for a carriage and a quarter of the download of 400px (matters on phones)
  if (a) out.push(/^(https?:)?\/\//i.test(a) || a.startsWith('data:') || a.includes('/') ? a.replace(/_400x400(\.\w+)$/, '_200x200$1') : `${CONFIG.avatarDir}/${a}`);
  out.push(`${CONFIG.avatarDir}/${handle.toLowerCase()}.jpg`);
  if (CONFIG.avatarLookup) out.push(CONFIG.avatarLookup.replace('{handle}', encodeURIComponent(handle)));
  return out;
}

// Small RFC-4180 CSV parser: quoted fields, "" escapes, commas/newlines inside quotes.
export function parseCSV(text) {
  const rows = [];
  let row = [], f = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { f += '"'; i++; } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
    } else f += c;
  }
  row.push(f);
  if (row.some((v) => v.trim())) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

const AV = 128; // avatar texture size

// Initials on a colour that is stable per handle. Shown until (or instead of) the photo.
function drawMonogram(x, S, m) {
  const bg = BG[m.seed % BG.length];
  x.fillStyle = bg;
  x.beginPath();
  x.arc(S / 2, S / 2, S / 2 - 1, 0, TAU);
  x.fill();
  const letters = (m.name.replace(/[^\p{L}\p{N} ]/gu, '').trim() || m.handle)
    .split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  const dark = bg === C.yellow || bg === '#FFB511' || bg === '#62A8E5';
  x.fillStyle = dark ? C.ink : C.paper;
  x.font = `800 ${letters.length > 1 ? S * 0.4 : S * 0.5}px "Bricolage Grotesque", system-ui, sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(letters, S / 2, S / 2 + S * 0.03);
  ring(x, S);
}

export function makeAvatar(m) {
  const c = document.createElement('canvas');
  c.width = c.height = AV;
  const x = c.getContext('2d');
  drawMonogram(x, AV, m);
  m.avatarCanvas = c;
  m.dataURL = null;
  m.hasPhoto = false;
  m.photo = m.photos?.[0] || null;
  if (m.photo) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      x.clearRect(0, 0, AV, AV);
      x.save();
      x.beginPath();
      x.arc(AV / 2, AV / 2, AV / 2 - 1, 0, TAU);
      x.clip();
      const s = Math.max(AV / img.width, AV / img.height);
      x.drawImage(img, (AV - img.width * s) / 2, (AV - img.height * s) / 2, img.width * s, img.height * s);
      x.restore();
      ring(x, AV);
      m.hasPhoto = true;
      m.dataURL = null;
    };
    // broken or missing: try the next source; after the last one, keep the initials
    img.onerror = () => {
      m.photos.shift();
      if (m.photos.length) img.src = m.photo = m.photos[0];
      else m.photo = null;
    };
    img.src = m.photo;
  }
  return c;
}

// Re-draw monograms once the display font has loaded (canvas text doesn't wait for it).
export function refreshMonograms(members) {
  for (const m of members) {
    if (m.hasPhoto) continue;
    const x = m.avatarCanvas.getContext('2d');
    x.clearRect(0, 0, AV, AV);
    drawMonogram(x, AV, m);
    m.dataURL = null;
  }
}

// For <img> tags: the original photo when there is one (sharper), else the canvas.
export function avatarURL(m) {
  if (m.hasPhoto && m.photo) return m.photo;
  if (!m.dataURL) m.dataURL = m.avatarCanvas.toDataURL('image/png');
  return m.dataURL;
}

function ring(x, S) {
  x.lineWidth = S * 0.045;
  x.strokeStyle = C.ink;
  x.beginPath();
  x.arc(S / 2, S / 2, S / 2 - S * 0.025, 0, TAU);
  x.stroke();
}

export function makeTubs() {
  return TUB_COLORS.map((col) => {
    const k = 3, W = 46, H = 28;
    const cv = document.createElement('canvas');
    cv.width = W * k;
    cv.height = H * k;
    const x = cv.getContext('2d');
    x.scale(k, k);
    x.translate(W / 2, 2.5);
    const path = () => {
      x.beginPath();
      x.moveTo(-21, 0);
      x.lineTo(21, 0);
      x.lineTo(18, 19);
      x.quadraticCurveTo(17, 23.5, 12.5, 23.5);
      x.lineTo(-12.5, 23.5);
      x.quadraticCurveTo(-17, 23.5, -18, 19);
      x.closePath();
    };
    x.save();
    x.translate(1.6, 1.2);
    path();
    x.fillStyle = col === C.pink ? C.blue : C.pink;
    x.fill();
    x.restore();
    path();
    x.fillStyle = col;
    x.fill();
    x.lineWidth = 2.2;
    x.strokeStyle = C.ink;
    x.lineJoin = 'round';
    x.stroke();
    x.beginPath();
    x.moveTo(-18.5, 8);
    x.lineTo(18.5, 8);
    x.strokeStyle = C.paper;
    x.lineWidth = 2.4;
    x.stroke();
    x.fillStyle = C.ink;
    for (const px of [-14, -5, 5, 14]) {
      x.beginPath();
      x.arc(px, 15.5, 1.2, 0, TAU);
      x.fill();
    }
    x.beginPath();
    x.moveTo(-22, 0.5);
    x.lineTo(22, 0.5);
    x.lineWidth = 3.2;
    x.strokeStyle = C.ink;
    x.lineCap = 'round';
    x.stroke();
    return cv;
  });
}
