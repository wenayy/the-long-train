const $ = (id) => document.getElementById(id);
let tab = null;

const msg = (t) => ($('msg').textContent = t);

async function send(cmd, extra = {}) {
  try {
    return await chrome.tabs.sendMessage(tab.id, { cmd, ...extra });
  } catch {
    // content script not injected yet (page opened before install): inject and retry
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['lib/followdiff.js', 'content.js'] });
    return chrome.tabs.sendMessage(tab.id, { cmd, ...extra });
  }
}

async function savedLists() {
  const all = await chrome.storage.local.get(null);
  return Object.keys(all).filter((k) => k.startsWith('list:')).map((k) => [k.slice(5), Object.keys(all[k]).length]);
}

async function refresh() {
  const lists = await savedLists();
  const sel = $('lists');
  const cur = sel.value;
  sel.innerHTML = lists.length ? '' : '<option value="">No saved lists yet</option>';
  for (const [k, n] of lists) sel.add(new Option(`${k} (${n})`, k));
  let st = null;
  if (tab && /^https:\/\/(x|twitter)\.com\//.test(tab.url)) st = await send('status').catch(() => null);
  $('page').textContent = st?.key || 'Open x.com/<you>/followers in this tab';
  $('count').textContent = st?.count ?? 0;
  $('start').disabled = $('new').disabled = !st?.key || st.running;
  $('stop').disabled = !st?.running;
  if (st?.key && lists.some(([k]) => k === st.key)) sel.value = st.key;
  else if (cur) sel.value = cur;
  await renderGone(st?.key || sel.value);
  const k = sel.value;
  if (k) {
    const { newest } = await lastRunInfo(k);
    $('sub').textContent = newest ? `people collected · ${newest} new in the last run` : 'people collected on this list';
  }
  const { picsLeft = 0 } = await chrome.storage.local.get('picsLeft');
  if (picsLeft) msg(`Downloading pictures… ${picsLeft} left`);
  else if (st?.running) msg(st.status || `Scrolling… ${st.read || 0} read this run`);
  else if (st?.key && !st.visible) msg('No people visible on this page yet. Wait for the list to load, or reload the tab.');
}

// People flagged by a completed Full scan of the plain Followers list.
async function goneRows(listKey) {
  const acct = (listKey || '').split('/')[0];
  return acct ? (await rowsOf(acct + '/followers')).filter((r) => r.gone) : [];
}

const fmtWhen = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function personLink(handle, note) {
  const a = document.createElement('a');
  a.href = `https://x.com/${encodeURIComponent(handle)}`;
  a.target = '_blank';
  a.textContent = `@${handle} `;
  if (note) {
    const d = document.createElement('i');
    d.textContent = note;
    a.append(d);
  }
  return a;
}

async function renderGone(listKey) {
  const gone = await goneRows(listKey);
  const acct = (listKey || '').split('/')[0];
  const lk = acct + '/followers';
  const lf = acct && (await chrome.storage.local.get('lastFull:' + lk))['lastFull:' + lk];
  $('goneBox').hidden = !gone.length && !lf;
  $('goneClear').hidden = !gone.length;
  $('goneNote').hidden = !gone.length;
  const when = lf ? fmtWhen(lf.at) : '';
  const since = lf && lf.prevAt ? ` (compared with ${fmtWhen(lf.prevAt)})` : '';
  $('goneLine').textContent = gone.length
    ? `${gone.length} unfollowed · last full scan ${when}${since}`
    : lf && lf.checked
      ? `Last full scan ${when}: ${lf.total} followers, nobody unfollowed${since}.`
      : lf ? `Last full scan ${when}: not checked, run Full scan again.` : '';
  $('gone').replaceChildren(...gone.sort((a, b) => (a.gone < b.gone ? 1 : -1)).map((r) => personLink(r.handle, r.gone)));
  const followed = (lf && lf.checked && lf.followed) || [];
  $('newLine').textContent = followed.length ? `${followed.length} new followers in the last full scan` : '';
  $('newf').replaceChildren(...followed.slice(0, 100).map((h) => personLink(h)));
}

async function rowsOf(k) {
  const got = await chrome.storage.local.get('list:' + k);
  return Object.values(got['list:' + k] || {});
}

async function lastRunInfo(k) {
  const got = await chrome.storage.local.get('lastRun:' + k);
  const run = got['lastRun:' + k];
  const rows = await rowsOf(k);
  const fresh = run ? rows.filter((r) => r.run === run) : [];
  return { run, fresh, newest: fresh.length };
}

const csv = (cols, rows) => FollowDiff.toCsv(cols, rows);
async function downloadText(text, filename) {
  const url = 'data:text/csv;charset=utf-8,' + encodeURIComponent(text);
  await chrome.downloads.download({ url, filename, saveAs: false, conflictAction: 'uniquify' });
}
const fileSafe = (k) => k.replace(/[^a-z0-9_-]+/gi, '-');

// Same columns as the train site's data/members.csv. The avatar column holds X's picture link,
// so the site shows real profile pictures without downloading anything.
const TRAIN_COLS = ['handle', 'name', 'joined', 'quote', 'avatar', 'hidden'];
const trainRow = (r) => ({ handle: r.handle, name: r.name, joined: r.seen, quote: '', avatar: r.avatar || 'none', hidden: '' });

async function startRun(mode) {
  const r = await send('start', { mode });
  msg(r.ok ? `Started (${r.found} on screen). Keep this tab open and visible.` : r.error);
  refresh();
}
$('new').onclick = () => startRun('new');
$('start').onclick = () => startRun('full');
$('stop').onclick = async () => { await send('stop'); msg('Stopped.'); refresh(); };

$('train').onclick = async () => {
  const k = $('lists').value;
  if (!k) return msg('Nothing to export yet.');
  // merge every saved list of this account (followers + verified_followers …), one row per person
  const acct = k.split('/')[0];
  const merged = {};
  const unfollowed = new Set((await goneRows(k)).map((r) => r.handle.toLowerCase()));
  for (const [name] of await savedLists()) {
    if (name.split('/')[0] !== acct || name.endsWith('/following')) continue;
    for (const r of await rowsOf(name)) {
      if (unfollowed.has(r.handle.toLowerCase())) continue; // they unfollowed: leave them off the train
      const key = r.handle.toLowerCase();
      if (!merged[key] || r.seen < merged[key].seen) merged[key] = { ...merged[key], ...r, seen: merged[key] && merged[key].seen < r.seen ? merged[key].seen : r.seen };
    }
  }
  const rows = Object.values(merged).sort((a, b) => (a.seen < b.seen ? -1 : a.seen > b.seen ? 1 : 0)).map(trainRow);
  await downloadText(csv(TRAIN_COLS, rows), `follower-export/members.csv`);
  msg(`Saved ${rows.length} people (all your follower lists merged) → Downloads/follower-export/members.csv`);
};

$('newcsv').onclick = async () => {
  const k = $('lists').value;
  if (!k) return msg('Nothing to export yet.');
  const { fresh } = await lastRunInfo(k);
  if (!fresh.length) return msg('No new people in the last run.');
  await downloadText(csv(TRAIN_COLS, fresh.map(trainRow)), `follower-export/new-${new Date().toISOString().slice(0, 10)}.csv`);
  msg(`Saved ${fresh.length} new people. Paste these rows at the end of members.csv.`);
};

$('csv').onclick = async () => {
  const k = $('lists').value;
  if (!k) return msg('Nothing to export yet.');
  const rows = await rowsOf(k);
  await downloadText(csv(['handle', 'name', 'bio', 'avatar', 'verified', 'follows_you', 'seen'], rows), `follower-export/${fileSafe(k)}.csv`);
  msg(`Saved ${rows.length} rows to Downloads/follower-export/`);
};

$('pics').onclick = async () => {
  const k = $('lists').value;
  if (!k) return msg('Nothing to export yet.');
  const { picsLeft = 0 } = await chrome.storage.local.get('picsLeft');
  if (picsLeft) return msg(`Already downloading, ${picsLeft} left.`);
  const items = (await rowsOf(k))
    .filter((r) => r.avatar && /^https:\/\/pbs\.twimg\.com\//.test(r.avatar))
    .map((r) => ({ url: r.avatar, filename: `follower-export/avatars/${r.handle.toLowerCase()}.jpg` }));
  const res = await chrome.runtime.sendMessage({ cmd: 'pictures', items });
  msg(`Queued ${res.queued} pictures → Downloads/follower-export/avatars/`);
};

// Dismiss: forget the people who unfollowed (they stay off the train; if they follow again they come back as new).
$('goneClear').onclick = async () => {
  const k = $('lists').value;
  const acct = (k || '').split('/')[0];
  if (!acct) return;
  const key = 'list:' + acct + '/followers';
  const got = (await chrome.storage.local.get(key))[key] || {};
  for (const [h, r] of Object.entries(got)) if (r.gone) delete got[h];
  await chrome.storage.local.set({ [key]: got });
  msg('Cleared.');
  refresh();
};

$('history').onclick = async () => {
  const acct = ($('lists').value || '').split('/')[0];
  if (!acct) return msg('Nothing to export yet.');
  const key = 'changes:' + acct + '/followers';
  const changes = (await chrome.storage.local.get(key))[key] || [];
  if (!changes.length) return msg('No changes recorded yet. Run Full scan on your Followers list twice.');
  const rows = changes.map((c) => ({ ...c, profile: `https://x.com/${c.handle}` }));
  await downloadText(csv(['date', 'type', 'handle', 'name', 'profile'], rows), `follower-export/${fileSafe(acct)}-follower-history.csv`);
  msg(`Saved ${rows.length} changes to Downloads/follower-export/`);
};

$('clear').onclick = async () => {
  const k = $('lists').value;
  if (!k) return;
  await chrome.storage.local.remove(['list:' + k, 'lastRun:' + k, 'scan:' + k, 'lastFull:' + k, 'snaps:' + k, 'changes:' + k]);
  msg(`Forgot ${k}.`);
  refresh();
};

chrome.runtime.onMessage.addListener((m) => {
  if (m.type === 'stopped') { msg(`${m.reason}. ${m.count} people in total.`); refresh(); }
});

(async () => {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  refresh();
  setInterval(refresh, 1500);
})();
