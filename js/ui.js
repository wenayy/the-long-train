import { CONFIG } from './config.js';
import { avatarURL } from './members.js';

const fmtDate = (s) => {
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

export class UI {
  constructor(game) {
    this.g = game;
    const $ = (this.$ = (id) => document.getElementById(id));
    this.hudT = 0;

    // Only followers drive: no remembered @ yet means "who are you?" first.
    $('btnPlay').onclick = () => this.openFind(true);
    $('btnFind').onclick = () => this.openFind(false);
    $('btnBoard').onclick = () => this.open('board');
    $('btnBoard2').onclick = () => this.open('board');
    $('btnPassengers').onclick = () => this.openPassengers();
    $('btnToot').onclick = () => game.toot();
    $('btnSound').onclick = () => { game.sound.init(); game.sound.toggle(); this.syncSound(); };
    $('btnQuit').onclick = () => game.goHome();
    $('btnAgain').onclick = () => game.start();
    $('btnHome').onclick = () => game.goHome();
    $('btnShare').onclick = () => game.shareTicket();
    $('cShare').onclick = () => this.copyCarLink();
    $('cRide').onclick = () => { $('card').close(); game.start(this.cardMember); };
    $('btnFindMe').onclick = () => this.openFind(false);

    document.querySelectorAll('dialog').forEach((d) => {
      d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
      d.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => d.close()));
    });
    $('findForm').onsubmit = (e) => {
      e.preventDefault();
      const q = $('findInput').value.replace(/^@/, '').trim();
      if (!q) return;
      const m = game.memberByHandle(q);
      if (m) {
        $('find').close();
        if (this.playAfterFind) game.start(m);
        else game.showMember(m, true);
        return;
      }
      $('findMsg').hidden = false;
      $('findMsg').textContent = `@${q} isn’t on the train yet. Follow @${CONFIG.hostHandle}: new followers board in the next daily update, then come back and play as yourself.`;
      $('findFollow').hidden = false;
      $('findFollow').href = `https://x.com/intent/follow?screen_name=${encodeURIComponent(CONFIG.hostHandle)}`;
      $('findFollow').textContent = `Follow @${CONFIG.hostHandle} ↗`;
      $('findInput').select();
    };
    $('pSearch').oninput = () => this.filterPassengers($('pSearch').value);

    $('boardSteps').innerHTML = '';
    for (const s of CONFIG.boardSteps) {
      const li = document.createElement('li');
      li.textContent = s;
      $('boardSteps').appendChild(li);
    }
    $('leaveText').textContent = CONFIG.leaveText;
    $('boardLink').href = CONFIG.joinUrl || `https://x.com/${CONFIG.hostHandle}`;
    $('boardLink').textContent = CONFIG.joinUrl ? 'Reply to the train post ↗' : `Message @${CONFIG.hostHandle} ↗`;
    document.querySelectorAll('[data-site-name]').forEach((el) => (el.textContent = CONFIG.siteName));
    document.title = CONFIG.siteName;
    this.syncSound();
  }

  syncSound() {
    const on = this.g.sound.on;
    this.$('btnSound').setAttribute('aria-pressed', String(on));
    this.$('btnSound').classList.toggle('off', !on);
  }

  open(id) {
    const d = this.$(id);
    if (!d.open) d.showModal();
    const inp = d.querySelector('input');
    if (inp && window.matchMedia('(hover:hover)').matches) inp.focus();
  }

  setMembers(ms) {
    const $ = this.$;
    $('count').textContent = ms.length.toLocaleString();
    const week = ms.filter((m) => m.joined && Date.now() - Date.parse(m.joined) < 7 * 864e5);
    $('newCount').textContent = week.length;
    const newest = ms.slice(-14).reverse();
    const items = newest.map((m) => `<span class="tk-item"><b>@${esc(m.handle)}</b>${m.isNew ? '<i>new</i>' : ''}</span>`).join('<span class="tk-dot">✦</span>');
    const lead = `<span class="tk-lead">latest to board</span>`;
    $('tickerTrack').innerHTML = `<span class="tk-run">${lead}${items}<span class="tk-dot">✦</span></span>`.repeat(2);
  }

  // Remember who "you" are: the Play button then says "Play as @you".
  openFind(play) {
    const $ = this.$;
    this.playAfterFind = play;
    $('findTitle').textContent = play ? 'Who’s driving?' : 'Find yourself';
    $('findMsg').hidden = $('findFollow').hidden = true;
    $('findForm').querySelector('button').textContent = play ? 'Play' : 'Find';
    this.open('find');
  }

  setMe(m) {
    const $ = this.$;
    // the Play button always just says Play; the last @ is pre-filled in "Who's driving?"
    if (m) this.$('findInput').value = '@' + m.handle;
  }

  setMode(mode) {
    document.body.dataset.mode = mode;
    this.$('hud').hidden = mode !== 'play';
    this.$('btnQuit').hidden = mode !== 'play';
    if (mode !== 'over') this.$('over').hidden = true;
  }

  tick(dt) {
    this.hudT -= dt;
    if (this.hudT > 0) return;
    this.hudT = 0.1;
    const g = this.g;
    if (g.mode !== 'play') return;
    const r = g.run, $ = this.$;
    $('hDist').textContent = `${Math.floor(r.meters)}m`;
    $('hAboard').textContent = `${r.picked}/${r.total}`;
    $('hScore').textContent = g.score().toLocaleString();
  }

  flashInk() {
    const el = this.$('hud');
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }

  showCard(m) {
    const $ = this.$;
    this.cardMember = m;
    $('cAvatar').src = avatarURL(m);
    $('cName').textContent = m.name;
    $('cHandle').textContent = '@' + m.handle;
    const url = `https://x.com/${encodeURIComponent(m.handle)}`;
    $('cHandle').href = url;
    $('cOpen').href = url;
    $('cCar').textContent = `Carriage Nº ${m.index + 1}`;
    $('cNew').hidden = !m.isNew;
    $('cQuote').textContent = m.quote ? `“${m.quote}”` : '';
    $('cQuote').hidden = !m.quote;
    const d = m.joined && fmtDate(m.joined);
    $('cMeta').textContent = d ? `Boarded ${d}` : '';
    $('cRide').hidden = true;
    this.open('card');
  }

  async copyCarLink() {
    const m = this.cardMember;
    const url = `${location.origin}${location.pathname}?car=${encodeURIComponent(m.handle)}`;
    try {
      await navigator.clipboard.writeText(url);
      this.toast('Carriage link copied');
    } catch {
      this.toast(url);
    }
  }

  openPassengers() {
    const grid = this.$('pGrid');
    if (!grid.childElementCount || this.builtFor !== this.g.members.length) {
      grid.innerHTML = '';
      for (const m of this.g.members) {
        const b = document.createElement('button');
        b.className = 'p-item';
        b.dataset.q = `${m.handle} ${m.name}`.toLowerCase();
        const img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.src = avatarURL(m);
        const s = document.createElement('span');
        s.textContent = '@' + m.handle;
        b.append(img, s);
        if (m.isNew) b.classList.add('is-new');
        b.onclick = () => { this.$('passengers').close(); this.g.showMember(m, true); };
        grid.appendChild(b);
      }
      this.builtFor = this.g.members.length;
    }
    this.$('pCount').textContent = this.g.members.length.toLocaleString();
    this.open('passengers');
  }

  filterPassengers(q) {
    const s = q.trim().toLowerCase().replace(/^@/, '');
    for (const b of this.$('pGrid').children) b.hidden = s && !b.dataset.q.includes(s);
  }

  showOver(st) {
    const $ = this.$;
    $('overReason').textContent = st.reason;
    $('oDist').textContent = `${st.dist}m`;
    $('oAboard').textContent = `${st.picked}/${st.total}`;
    $('oLoops').textContent = st.missed.length;
    $('oScore').textContent = st.score.toLocaleString();
    $('oBest').textContent = st.isBest ? 'New personal best.' : `Your best: ${st.best.toLocaleString()}`;
    const f = $('oFallen');
    f.innerHTML = '';
    if (st.missed.length) {
      const lab = document.createElement('p');
      lab.className = 'fallen-label';
      lab.textContent = `Left waiting at the stop (${st.missed.length}). Tap to say sorry`;
      f.appendChild(lab);
      const row = document.createElement('div');
      row.className = 'fallen-row';
      for (const m of st.missed.slice(0, 14)) {
        const b = document.createElement('button');
        b.title = '@' + m.handle;
        b.setAttribute('aria-label', '@' + m.handle);
        const img = document.createElement('img');
        img.src = avatarURL(m);
        img.alt = '';
        b.appendChild(img);
        b.onclick = () => this.showCard(m);
        row.appendChild(b);
      }
      f.appendChild(row);
    } else {
      const p = document.createElement('p');
      p.className = 'fallen-label';
      p.textContent = 'You didn’t leave anyone behind. Legend.';
      f.appendChild(p);
    }
    $('over').hidden = false;
    const t = $('ticket');
    t.classList.remove('in');
    void t.offsetWidth;
    t.classList.add('in');
  }

  toast(msg) {
    const t = this.$('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }
}

function esc(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
