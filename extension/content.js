// Runs on x.com. Collects the people X renders on a followers/following list while it scrolls.
// Nothing leaves your browser: rows are kept in chrome.storage.local until you export them.
(() => {
  if (window.__followerExport) return;
  window.__followerExport = true;

  const LIST_RE = /^\/([A-Za-z0-9_]{1,15})\/(followers|following|verified_followers|followers_you_follow)\/?$/;
  const HANDLE_HREF = /^\/([A-Za-z0-9_]{1,15})$/;
  // Pacing, tuned to look like a person reading the list
  const STEP_MIN = 1400, STEP_JITTER = 1400; // ms between scrolls
  const BREAK_EVERY = 250; // new people before taking a break
  const BREAK_MS = [45000, 90000];
  const SESSION_MAX = 1500; // stop after this many new people per run; press Start again later

  let running = false, timer = null, idle = 0, key = null, rows = {};
  let sessionNew = 0, sinceBreak = 0, status = '';
  // 'full' = whole list; 'new' = from the top until we hit people we already have
  // (X shows newest followers first, so the next day only the new ones are read)
  let mode = 'full', knownStreak = 0, runId = '', scanId = '';
  const KNOWN_STOP = 25;

  const listKey = () => {
    const m = location.pathname.match(LIST_RE);
    return m ? `${m[1].toLowerCase()}/${m[2]}` : null;
  };
  const rand = (a, b) => a + Math.random() * (b - a);

  function bigAvatar(src) {
    if (!src || src.includes('default_profile')) return ''; // X's blank placeholder
    return src.replace(/_(normal|bigger|mini|x96|200x200)(\.\w+)$/, '_400x400$2');
  }

  // One person on the list. Works with X's current markup (li > div[role=link]) and the
  // older data-testid="UserCell" markup.
  function cells() {
    const root = document.querySelector('main') || document.body;
    const found = new Set();
    for (const c of root.querySelectorAll('[data-testid="UserCell"]')) found.add(c);
    for (const li of root.querySelectorAll('section ul > li')) found.add(li);
    return [...found].filter((c) => !c.closest('aside, [data-testid="sidebarColumn"]'));
  }

  function parseCell(cell) {
    let handle = '';
    const handleEl = [...cell.querySelectorAll('span[dir="ltr"], div[dir="ltr"]')].find((s) => /^@[A-Za-z0-9_]{1,15}$/.test(s.textContent.trim()));
    if (handleEl) handle = handleEl.textContent.trim().slice(1);
    if (!handle) {
      for (const a of cell.querySelectorAll('a[href^="/"]')) {
        const m = a.getAttribute('href').match(HANDLE_HREF);
        if (m) { handle = m[1]; break; }
      }
    }
    if (!handle) return null;
    const own = [...cell.querySelectorAll('a[href]')].filter((a) => a.getAttribute('href').toLowerCase() === `/${handle.toLowerCase()}`);
    const img = cell.querySelector('img[src*="profile_images"], img[src*="default_profile"]');
    if (!img && !own.length) return null; // not a person row
    let name = '';
    for (const a of own) {
      const t = (a.querySelector('[dir="auto"]') || a).innerText.split('\n')[0].trim();
      if (t && !t.startsWith('@')) { name = t; break; }
    }
    // bio: the first auto-direction text block that is not part of a profile link or a button
    const bioEl = [...cell.querySelectorAll('div[dir="auto"]')].find((d) => !d.closest('a[href^="/"], button') && d.innerText.trim());
    const texts = [...cell.querySelectorAll('div, span')].filter((e) => e.childElementCount === 0).map((e) => e.textContent.trim());
    return {
      handle,
      name: name || handle,
      bio: bioEl ? bioEl.innerText.replace(/\s+/g, ' ').trim() : '',
      avatar: bigAvatar(img ? img.getAttribute('src') : ''),
      verified: cell.querySelector('[aria-label="Verified account"], [data-testid="icon-verified"]') ? 'yes' : '',
      follows_you: cell.querySelector('[data-testid="userFollowIndicator"]') || texts.includes('Follows you') ? 'yes' : '',
    };
  }

  function scan() {
    let added = 0;
    for (const cell of cells()) {
      const r = parseCell(cell);
      if (!r) continue;
      const k = r.handle.toLowerCase();
      if (rows[k]) {
        if (!rows[k].counted) { rows[k].counted = true; knownStreak++; }
        // refresh details that people change (name, bio, picture), keep first-seen date
        Object.assign(rows[k], { name: r.name, bio: r.bio, avatar: r.avatar || rows[k].avatar, verified: r.verified, follows_you: r.follows_you });
        if (mode === 'full') { rows[k].sid = scanId; delete rows[k].gone; } // seen again: still following
        continue;
      }
      knownStreak = 0;
      rows[k] = { ...r, seen: new Date().toISOString().slice(0, 10), run: runId, counted: true, ...(mode === 'full' ? { sid: scanId } : {}) };
      added++;
    }
    return added;
  }
  const strip = () => { for (const r of Object.values(rows)) delete r.counted; };

  // X shows "Something went wrong" / "Retry" when it rate-limits: stop instead of pushing on.
  function xIsLimiting() {
    const main = document.querySelector('main');
    if (!main) return false;
    return [...main.querySelectorAll('button, span')].some((e) => e.childElementCount === 0 && /^(Retry|Try again)$/i.test(e.textContent.trim()))
      || /Something went wrong\. Try reloading\./i.test(main.innerText.slice(-600));
  }

  const save = () => {
    if (!key) return;
    const copy = {};
    for (const [k, r] of Object.entries(rows)) { const { counted, ...rest } = r; copy[k] = rest; }
    return chrome.storage.local.set({ ['list:' + key]: copy, ['lastRun:' + key]: runId });
  };
  const load = async (k) => (await chrome.storage.local.get('list:' + k))['list:' + k] || {};

  async function tick() {
    if (!running) return;
    if (listKey() !== key) return stop('Left the list page');
    if (xIsLimiting()) return stop('X asked to slow down. Wait 15+ minutes, then press Start again');
    const added = scan();
    sessionNew += added;
    sinceBreak += added;
    if (added) { idle = 0; await save(); } else idle++;
    if (mode === 'new' && knownStreak >= KNOWN_STOP) return stop(`Up to date: ${sessionNew} new since last time`);
    if (idle >= 12) return mode === 'new' ? stop(`Up to date: ${sessionNew} new since last time`) : finishFullScan();
    if (sessionNew >= SESSION_MAX) return stop(`Collected ${SESSION_MAX} this run. Take a break, then press Start again`);
    let wait = rand(STEP_MIN, STEP_MIN + STEP_JITTER) + (idle > 3 ? 2500 : 0);
    if (sinceBreak >= BREAK_EVERY) {
      sinceBreak = 0;
      wait = rand(...BREAK_MS);
      status = `Short break (${Math.round(wait / 1000)}s)…`;
    } else status = 'Scrolling…';
    window.scrollBy({ top: Math.round(window.innerHeight * rand(0.6, 0.9)), behavior: 'smooth' });
    timer = setTimeout(tick, wait);
  }

  async function start(m = 'full') {
    mode = m;
    knownStreak = 0;
    runId = new Date().toISOString();
    key = listKey();
    if (!key) return { ok: false, error: 'Open a Followers or Following page first (x.com/<you>/followers).' };
    rows = await load(key);
    strip();
    if (mode === 'full') {
      // a scan cut short by a limit or break continues as the same scan; a finished one starts fresh
      const got = (await chrome.storage.local.get('scan:' + key))['scan:' + key];
      scanId = got && !got.complete ? got.id : runId;
      await chrome.storage.local.set({ ['scan:' + key]: { id: scanId, complete: false } });
    }
    if (mode === 'new') window.scrollTo(0, 0);
    running = true;
    idle = 0;
    sessionNew = 0;
    sinceBreak = 0;
    status = 'Scrolling…';
    const first = scan();
    if (first) await save();
    timer = setTimeout(tick, 800);
    return { ok: true, found: first };
  }

  // The scan reached the end of the list. Everyone saved but not seen this scan has unfollowed.
  // Only on the plain Followers list (the Verified list is a subset, so it would flag everyone else),
  // and only if this scan saw most of the saved people (guards against X not loading the whole list).
  async function finishFullScan() {
    let msg = 'Reached the end of the list';
    if (key.endsWith('/followers')) {
      const all = Object.values(rows);
      const before = all.filter((r) => !r.gone).length;
      const here = all.filter((r) => r.sid === scanId).length;
      if (before && here < before * 0.8) {
        msg += `. Saw only ${here} of ${before} saved people, so X may not have loaded everyone: unfollows not checked. Run Full scan again`;
      } else {
        const today = new Date().toISOString().slice(0, 10);
        let n = 0;
        for (const r of all) if (r.sid !== scanId && !r.gone) { r.gone = today; n++; }
        msg += `. ${n} unfollowed since the last full scan`;
      }
    }
    const total = Object.values(rows).filter((r) => !r.gone).length;
    await chrome.storage.local.set({
      ['scan:' + key]: { id: scanId, complete: true },
      ['lastFull:' + key]: { at: new Date().toISOString(), total, gone: Object.values(rows).filter((r) => r.gone).length, checked: key.endsWith('/followers') && !/not checked/.test(msg) },
    });
    return stop(msg);
  }

  async function stop(reason = 'Stopped') {
    running = false;
    clearTimeout(timer);
    status = reason;
    await save();
    chrome.runtime.sendMessage({ type: 'stopped', reason, key, count: Object.keys(rows).length }).catch(() => {});
    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    (async () => {
      if (msg.cmd === 'start') reply(await start(msg.mode));
      else if (msg.cmd === 'stop') reply(await stop());
      else if (msg.cmd === 'status') {
        const k = listKey();
        if (!running && k) rows = await load(k);
        reply({ running, key: k, count: Object.keys(rows).length, status, visible: k ? cells().length : 0 });
      }
    })();
    return true;
  });
})();
