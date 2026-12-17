// Pure helpers for comparing follower snapshots. No DOM and no chrome.* calls,
// so the same file runs in the extension (content script and popup) and under Node tests.
(function (root) {
  const norm = (h) => String(h || '').replace(/^@/, '').trim().toLowerCase();

  // Who left and who arrived between two lists of handles.
  function diffHandles(previous, current) {
    const prev = new Set((previous || []).map(norm).filter(Boolean));
    const curr = new Set((current || []).map(norm).filter(Boolean));
    const unfollowed = [...prev].filter((h) => !curr.has(h)).sort();
    const followed = [...curr].filter((h) => !prev.has(h)).sort();
    return { unfollowed, followed };
  }

  // "1,234", "12.5K", "3M", "1 234" -> number. Returns null when the text has no usable number.
  function parseCount(text) {
    const m = String(text || '').replace(/\u00a0/g, ' ').match(/(\d[\d,. ]*)\s*([KkMm])?/);
    if (!m) return null;
    const suffix = (m[2] || '').toUpperCase();
    let digits = m[1].trim();
    if (suffix) {
      const n = parseFloat(digits.replace(/,/g, '.').replace(/\s/g, ''));
      return Number.isFinite(n) ? Math.round(n * (suffix === 'K' ? 1e3 : 1e6)) : null;
    }
    digits = digits.replace(/[,. ]/g, '');
    const n = parseInt(digits, 10);
    return Number.isFinite(n) ? n : null;
  }

  // Decide whether a finished scan saw enough of the list to trust its unfollow results.
  // seen: people seen in this scan. saved: people believed to follow before the scan.
  // profileCount: follower count from the profile page, if known (X counts some accounts it never lists).
  function coverage({ seen, saved, profileCount }, opts = {}) {
    const minSaved = opts.minSaved ?? 0.8;
    const minProfile = opts.minProfile ?? 0.9;
    if (saved > 0 && seen < saved * minSaved) {
      return { ok: false, reason: `Saw only ${seen} of ${saved} saved people, so X may not have loaded the whole list` };
    }
    if (profileCount && profileCount >= 20 && seen < profileCount * minProfile) {
      return { ok: false, reason: `Saw only ${seen} of about ${profileCount} followers shown on your profile` };
    }
    return { ok: true, reason: '' };
  }

  // Keep the newest `keep` snapshots, oldest first.
  function pushSnapshot(list, snap, keep = 10) {
    const out = [...(list || []), snap];
    return out.slice(Math.max(0, out.length - keep));
  }

  const cell = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // CSV with a byte-order mark so Excel opens UTF-8 names correctly.
  function toCsv(cols, rows) {
    return '\ufeff' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
  }

  const api = { norm, diffHandles, parseCount, coverage, pushSnapshot, toCsv };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FollowDiff = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
