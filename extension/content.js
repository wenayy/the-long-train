// Runs on x.com. Collects the people X renders on a followers/following list while it scrolls.
// Nothing leaves your browser: rows are kept in chrome.storage.local until you export them.
// It only reads the page you opened. It never clicks Follow/Unfollow, never sends messages and
// never calls X's internal API itself: X's own page loads the list as it would for you.
(() => {
  if (window.__followerExport) return;
  window.__followerExport = true;
  const FD = globalThis.FollowDiff;

  const LIST_RE = /^\/([A-Za-z0-9_]{1,15})\/(followers|following|verified_followers|followers_you_follow)\/?$/;
  const HANDLE_HREF = /^\/([A-Za-z0-9_]{1,15})$/;
  const PROFILE_RE = /^\/([A-Za-z0-9_]{1,15})\/?$/;

  // Pacing, tuned to look like a person reading the list. Counted in people seen, not only new people,
  // so a re-scan of a list you already have is paced the same as the first one.
  const PACE = Object.assign({
    stepMin: 1600, stepJitter: 1600, // 1.6 to 3.2 s between scrolls
    stallExtra: 2500, // wait longer while X is loading more
    breakEvery: 250, breakMs: [45000, 90000], // a 45 to 90 s break every 250 people
    runMax: 2000, // stop after reading this many people in one run; Full scan again continues
    endStall: 6, // scrolls in a row with nobody new on screen, while at the bottom: end of list
    giveUpStall: 20, // scrolls in a row with nobody new anywhere: X stopped loading
    knownStop: 25, // "Check for new followers" stops after this many people it already has
  }, globalThis.__FE_PACE__ || {});

  let running = false, timer = null, key = null, rows = {};
  let mode = 'full', runId = '', scanId = '', status = '';
  let seenRun = new Set(), stall = 0, sinceBreak = 0, sessionNew = 0, knownStreak = 0, ticks = 0;

  const listKey = () => {
    const m = location.pathname.match(LIST_RE);
    return m ? `${m[1].toLowerCase()}/${m[2]}` : null;
  };
  const rand = (a, b) => a + Math.random() * (b - a);
  const today = () => new Date().toISOString().slice(0, 10);
  const get = async (k) => (await chrome.storage.local.get(k))[k];
  const text = (el) => (el.innerText ?? el.textContent ?? '');

  function bigAvatar(src) {
    if (!src || src.includes('default_profile')) return ''; // X's blank placeholder
    return src.replace(/_(normal|bigger|mini|x96|200x200)(\.\w+)$/, '_400x400$2');
  }

  // One person on the list. Covers X's data-testid="UserCell" rows (div or button),
  // the virtualised cellInnerDiv wrapper, and an older section > ul > li layout.
  function cells() {
    const root = document.querySelector('[data-testid="primaryColumn"]') || document.querySelector('main') || document.body;
    const found = new Set();
    for (const c of root.querySelectorAll('[data-testid="UserCell"]')) found.add(c);
    if (!found.size) {
      for (const c of root.querySelectorAll('[data-testid="cellInnerDiv"]')) found.add(c);
      for (const li of root.querySelectorAll('section ul > li')) found.add(li);
    }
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
      const t = text(a.querySelector('[dir="auto"]') || a).split('\n')[0].trim();
      if (t && !t.startsWith('@')) { name = t; break; }
    }
    // bio: the first auto-direction text block that is not part of a profile link or the Follow button
    // (the whole row can itself be a button, so that one does not count)
    const bioEl = [...cell.querySelectorAll('div[dir="auto"]')].find((d) => !d.closest('a[href^="/"], button:not([data-testid="UserCell"])') && text(d).trim());
    const leaves = [...cell.querySelectorAll('div, span')].filter((e) => e.childElementCount === 0).map((e) => e.textContent.trim());
    return {
      handle,
      name: name || handle,
      bio: bioEl ? text(bioEl).replace(/\s+/g, ' ').trim() : '',
      avatar: bigAvatar(img ? img.getAttribute('src') : ''),
      verified: cell.querySelector('[aria-label="Verified account"], [data-testid="icon-verified"]') ? 'yes' : '',
      follows_you: cell.querySelector('[data-testid="userFollowIndicator"]') || leaves.includes('Follows you') ? 'yes' : '',
    };
  }

  // Reads every person on screen. "progress" counts people not yet seen in this run (new or known),
  // which is what tells us the list is still moving. "added" counts people never saved before.
  function scan() {
    let added = 0, progress = 0;
    for (const cell of cells()) {
      const r = parseCell(cell);
      if (!r) continue;
      const k = r.handle.toLowerCase();
      const firstThisRun = !seenRun.has(k);
      if (firstThisRun) { seenRun.add(k); progress++; }
      const old = rows[k];
      if (old) {
        if (old.gone) { delete old.gone; old.back = today(); knownStreak = 0; } // followed again
        else if (firstThisRun) knownStreak++;
        // refresh details that people change (name, bio, picture), keep first-seen date
        Object.assign(old, { name: r.name, bio: r.bio, avatar: r.avatar || old.avatar, verified: r.verified, follows_you: r.follows_you });
        if (mode === 'full') old.sid = scanId; // seen in this scan: still following
        continue;
      }
      knownStreak = 0;
      rows[k] = { ...r, seen: today(), run: runId, ...(mode === 'full' ? { sid: scanId } : {}) };
      added++;
    }
    return { added, progress };
  }

  // X shows "Something went wrong" / "Retry" when it rate-limits: stop instead of pushing on.
  function xIsLimiting() {
    const main = document.querySelector('main');
    if (!main) return false;
    return [...main.querySelectorAll('button, span')].some((e) => e.childElementCount === 0 && /^(Retry|Try again)$/i.test(e.textContent.trim()))
      || /Something went wrong\. Try reloading\./i.test(text(main).slice(-600));
  }

  const atBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 200;
  const loadingMore = () => !!(document.querySelector('main') || document.body).querySelector('[role="progressbar"]');

  const save = () => {
    if (!key) return;
    return chrome.storage.local.set({ ['list:' + key]: rows, ['lastRun:' + key]: runId });
  };
  const load = async (k) => (await get('list:' + k)) || {};

  async function tick() {
    if (!running) return;
    if (listKey() !== key) return stop('Left the list page');
    if (xIsLimiting()) return stop('X asked to slow down. Wait 15+ minutes, then press the button again');
    const { added, progress } = scan();
    ticks++;
    sessionNew += added;
    sinceBreak += progress;
    if (added || (progress && ticks % 5 === 0)) await save();
    stall = progress ? 0 : stall + 1;

    const doneMsg = () => `Up to date: ${sessionNew} new since last time`;
    if (mode === 'new' && knownStreak >= PACE.knownStop) return stop(doneMsg());
    if (stall >= PACE.endStall && atBottom() && !loadingMore()) return mode === 'new' ? stop(doneMsg()) : finishFullScan();
    if (stall >= PACE.giveUpStall) return stop('X stopped loading more people. Wait a few minutes, reload the page, then press Full scan to continue');
    if (seenRun.size >= PACE.runMax) return stop(`Read ${PACE.runMax} people this run. Take a 15-minute break, then press Full scan again to continue`);

    let wait = rand(PACE.stepMin, PACE.stepMin + PACE.stepJitter) + (stall > 2 ? PACE.stallExtra : 0);
    if (sinceBreak >= PACE.breakEvery) {
      sinceBreak = 0;
      wait = rand(...PACE.breakMs);
      status = `Short break (${Math.round(wait / 1000)}s)…`;
    } else status = `Scrolling… ${seenRun.size} read this run`;
    window.scrollBy({ top: Math.round(window.innerHeight * rand(0.6, 0.9)), behavior: 'smooth' });
    timer = setTimeout(tick, wait);
  }

  async function start(m = 'full') {
    if (running) return { ok: false, error: 'Already running.' };
    mode = m;
    runId = new Date().toISOString();
    key = listKey();
    if (!key) return { ok: false, error: 'Open a Followers or Following page first (x.com/<you>/followers).' };
    rows = await load(key);
    seenRun = new Set();
    stall = sinceBreak = sessionNew = knownStreak = ticks = 0;
    if (mode === 'full') {
      // a scan cut short by a limit or the per-run cap continues as the same scan; a finished one starts fresh
      const got = await get('scan:' + key);
      const resume = got && !got.complete;
      scanId = resume ? got.id : runId;
      await chrome.storage.local.set({ ['scan:' + key]: { id: scanId, complete: false } });
      if (!resume) window.scrollTo(0, 0);
    } else window.scrollTo(0, 0);
    running = true;
    status = 'Scrolling…';
    const { added } = scan();
    sessionNew += added;
    await save();
    timer = setTimeout(tick, 800);
    return { ok: true, found: seenRun.size };
  }

  // The scan reached the end of the list. Compare it with the last finished scan (a dated snapshot).
  // Only on the plain Followers list (the Verified list is a subset, so it would flag everyone else),
  // and only if this scan saw most of the list (guards against X not loading everyone).
  async function finishFullScan() {
    let msg = 'Reached the end of the list';
    const store = { ['scan:' + key]: { id: scanId, complete: true } };
    const all = Object.entries(rows);
    const current = all.filter(([, r]) => r.sid === scanId).map(([h]) => h);
    let summary = { at: new Date().toISOString(), total: current.length, checked: false, unfollowed: [], followed: [] };

    if (key.endsWith('/followers')) {
      const acct = key.split('/')[0];
      const snaps = (await get('snaps:' + key)) || [];
      const last = snaps[snaps.length - 1];
      // No snapshot yet (first scan with this version): use everyone saved before this scan began.
      const prev = last ? last.handles : all.filter(([, r]) => !r.gone && !(r.run >= scanId)).map(([h]) => h);
      const countRec = await get('count:' + acct);
      const profileCount = countRec && Date.now() - countRec.at < 36 * 3600e3 ? countRec.n : null;
      const cov = FD.coverage({ seen: current.length, saved: prev.length, profileCount });
      if (!cov.ok) {
        msg += `. ${cov.reason}: unfollows not checked. Run Full scan again`;
      } else {
        const d = FD.diffHandles(prev, current);
        const now = new Set(current);
        // People saved after the last snapshot (by Check for new followers) who are gone again also count.
        const extra = all.filter(([h, r]) => !r.gone && !now.has(h) && !d.unfollowed.includes(h)).map(([h]) => h);
        const unfollowed = [...d.unfollowed, ...extra];
        const followed = prev.length ? d.followed : []; // the very first scan is a baseline, not news
        const day = today();
        for (const h of unfollowed) if (rows[h]) rows[h].gone = day;
        const changes = (await get('changes:' + key)) || [];
        const nameOf = (h) => rows[h]?.name || h;
        for (const h of unfollowed) changes.push({ date: day, type: 'unfollowed', handle: h, name: nameOf(h) });
        for (const h of followed) changes.push({ date: day, type: 'followed', handle: h, name: nameOf(h) });
        store['changes:' + key] = changes.slice(-3000);
        store['snaps:' + key] = FD.pushSnapshot(snaps, { at: summary.at, handles: [...current].sort() }, 10);
        summary = { ...summary, checked: true, unfollowed, followed, prevAt: last?.at || null, profileCount };
        msg += `. ${unfollowed.length} unfollowed and ${followed.length} new since the last full scan`;
      }
    }
    store['lastFull:' + key] = summary;
    await chrome.storage.local.set(store);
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

  // While you browse X normally: read the follower count on your own profile (to check a scan saw
  // the whole list), and when you open the profile of someone flagged as unfollowed and X shows
  // "Follows you", take the flag off. Reads the page only; no extra requests.
  const me = () => {
    const href = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]')?.getAttribute('href') || '';
    const m = href.match(HANDLE_HREF);
    return m ? m[1].toLowerCase() : null;
  };
  let lastPath = '', pathAt = 0, profileDone = false;
  async function watchProfile() {
    if (running) return;
    if (location.pathname !== lastPath) { lastPath = location.pathname; pathAt = Date.now(); profileDone = false; }
    if (profileDone || Date.now() - pathAt > 10000) return;
    const m = location.pathname.match(PROFILE_RE);
    const self = me();
    if (!m || !self) return;
    const who = m[1].toLowerCase();
    const col = document.querySelector('[data-testid="primaryColumn"]');
    if (!col) return;
    if (who === self) {
      const link = col.querySelector(`a[href="/${m[1]}/verified_followers" i], a[href="/${m[1]}/followers" i]`);
      const n = link ? FD.parseCount(link.textContent) : null;
      if (n != null) { await chrome.storage.local.set({ ['count:' + self]: { n, at: Date.now() } }); profileDone = true; }
      return;
    }
    const lk = self + '/followers';
    const list = await load(lk);
    if (!list[who]?.gone) { profileDone = true; return; }
    if (!col.querySelector('[data-testid="userFollowIndicator"]')) return; // keep looking until the header loads
    delete list[who].gone;
    const changes = (await get('changes:' + lk)) || [];
    changes.push({ date: today(), type: 'still_follows', handle: who, name: list[who].name || who });
    const lf = await get('lastFull:' + lk);
    if (lf?.unfollowed) lf.unfollowed = lf.unfollowed.filter((h) => h !== who);
    await chrome.storage.local.set({ ['list:' + lk]: list, ['changes:' + lk]: changes.slice(-3000), ...(lf ? { ['lastFull:' + lk]: lf } : {}) });
    profileDone = true;
  }
  setInterval(() => { watchProfile().catch(() => {}); }, 1500);

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    (async () => {
      if (msg.cmd === 'start') reply(await start(msg.mode));
      else if (msg.cmd === 'stop') reply(await stop());
      else if (msg.cmd === 'status') {
        const k = listKey();
        if (!running && k) rows = await load(k);
        reply({ running, key: k, count: Object.keys(rows).length, read: seenRun.size, status, visible: k ? cells().length : 0 });
      }
    })();
    return true;
  });
})();
