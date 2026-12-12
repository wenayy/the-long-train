// Generates fictional members for development: node tools/gen-fake-members.mjs [count]
// Writes data/members.csv. Do NOT run this once you have real members in that file.
import { writeFileSync } from 'node:fs';

const N = Number(process.argv[2] || 180);
let s = 1337;
const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = (a) => a[Math.floor(r() * a.length)];

const A = ['pixel', 'sudo', 'tiny', 'cosmic', 'lazy', 'quantum', 'spicy', 'sleepy', 'neon', 'mega', 'crispy', 'soft', 'async', 'null', 'retro', 'turbo', 'mild', 'feral', 'cozy', 'glitch', 'rusty', 'salty', 'sunny', 'velvet', 'zero', 'hyper', 'minty', 'moody', 'lofi', 'big'];
const B = ['goblin', 'sandwich', 'otter', 'founder', 'cat', 'gremlin', 'builder', 'noodle', 'raccoon', 'dev', 'wizard', 'potato', 'pigeon', 'shipper', 'frog', 'panda', 'yeti', 'bagel', 'moth', 'ghost', 'duck', 'nerd', 'beans', 'llama', 'orbit', 'toast', 'fern', 'cactus', 'squid', 'muffin'];
const FIRST = ['Ada', 'Bo', 'Cleo', 'Dev', 'Eli', 'Fen', 'Gus', 'Hana', 'Ivo', 'Juno', 'Kai', 'Lior', 'Mika', 'Nia', 'Oz', 'Pia', 'Quinn', 'Rumi', 'Sol', 'Tess', 'Uma', 'Vik', 'Wren', 'Xan', 'Yara', 'Zed', 'Ama', 'Remy', 'Ines', 'Tomi'];
const LAST = ['Builds', 'Ships', 'Codes', '', '', '', 'the Dev', 'in Public', '', 'Makes Stuff', '', 'HQ'];
const QUOTES = ['day 47 of building in public', 'shipped it at 3am, no regrets', 'I make tiny tools', 'the train is my office', 'ask me about my side project', 'gm to everyone except bugs', 'designing things nobody asked for', 'currently refactoring my life', 'one more feature, then sleep', 'I came for the memes', 'professional overthinker', 'launch day energy', 'powered by cold brew', 'this is my sign to ship'];

const seen = new Set();
const out = [];
const today = new Date('2026-12-12T00:00:00Z');
while (out.length < N) {
  let h = `${pick(A)}${r() < 0.5 ? '_' : ''}${pick(B)}${r() < 0.25 ? Math.floor(r() * 99) : ''}`;
  if (seen.has(h)) continue;
  seen.add(h);
  const i = out.length;
  // spread joins over ~300 days, with a handful in the last couple of days
  const daysAgo = i > N - 6 ? Math.floor(r() * 2) : Math.round(300 * Math.pow(1 - i / N, 1.3)) + 2;
  const d = new Date(today.getTime() - daysAgo * 864e5).toISOString().slice(0, 10);
  const m = { handle: h, name: `${pick(FIRST)} ${pick(LAST)}`.trim(), joined: d, quote: r() < 0.35 ? pick(QUOTES) : '', avatar: 'none' };
  out.push(m);
}
const cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const cols = ['handle', 'name', 'joined', 'quote', 'avatar'];
const csv = [cols.join(','), ...out.map((m) => cols.map((c) => cell(String(m[c] ?? ''))).join(','))].join('\n') + '\n';
writeFileSync(new URL('../data/members.csv', import.meta.url), csv);
console.log(`wrote ${out.length} fictional members`);
