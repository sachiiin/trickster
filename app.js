{
  const S = globalThis.Scoring;
  // Every project on the same github.io address shares storage, so keep this name specific.
  const KEY = 'trickster-scores';
  const SIGN = { spades: '\u2660\uFE0E', hearts: '\u2665\uFE0E', diamonds: '\u2666\uFE0E', clubs: '\u2663\uFE0E' };
  const RANK = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack' };
  const cardName = c => c.text ?? `${c.rank}${SIGN[c.suit] || ''}${c.nth ? (c.nth === 1 ? ' (first)' : ' (second)') : ''}`;
  const $ = id => document.getElementById(id);
  const esc = v => String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const signed = n => (n > 0 ? '+' + n : n < 0 ? '\u2212' + -n : '0');
  const plain = n => (n < 0 ? '\u2212' + -n : String(n));
  const cls = n => (n > 0 ? 'plus' : n < 0 ? 'minus' : '');
  const day = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  let state = S.empty();
  let edit = null;      // { id, d }: a saved round being changed
  let undoTo = null;    // saved state to go back to
  let toastTimer = 0;
  let saveFailed = false;
  let blocked = false;  // stored data exists but can't be read, so never overwrite it

  function load() {
    try {
      const text = localStorage.getItem(KEY);
      if (!text) { state = S.empty(); return; }
      let ok = null;
      try { ok = S.clean(JSON.parse(text)); } catch {}
      if (ok) { state = ok; blocked = false; } else blocked = true;
    } catch { saveFailed = true; }
  }
  function save() {
    if (blocked) return;
    try { localStorage.setItem(KEY, JSON.stringify(state)); saveFailed = false; } catch { saveFailed = true; }
  }
  // Every change that can be undone goes through here.
  function change(message, fn) {
    undoTo = JSON.stringify(state);
    fn();
    save();
    toast(message, true);
  }
  function toast(message, undo) {
    clearTimeout(toastTimer);
    $('toast').innerHTML = `<span>${esc(message)}</span>${undo ? '<button data-do="undo">Undo</button>' : ''}`;
    $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, undo ? 9000 : 4000);
  }

  const game = () => state.games.find(g => g.id === state.current);
  const nameOf = (g, id) => g.players.find(p => p.id === id)?.name ?? '?';
  const go = h => { if (location.hash === '#' + h) render(); else location.hash = h; };

  function newDraft(g) {
    const playing = S.likelyPlaying(g), last = g.rounds[g.rounds.length - 1];
    const count = Math.max(0, Math.min(last ? last.count : g.settings.decks, playing.length - 2));
    return { playing, count, dealer: S.nextDealer(g), bidder: '', bid: '', trump: '', cards: S.fitCards([], count), partners: [], captured: '', made: null };
  }
  function editing() { return location.hash.startsWith('#edit-') ? edit : null; }
  function draft() { return editing()?.d ?? game().draft; }
  const saved = () => { const e = editing(); return e ? game().rounds.find(r => r.id === e.id) : null; };

  // ---- pieces ----
  const chip = (act, value, on, label, extra = '') =>
    `<button type="button" class="chip ${extra}" id="${act}-${esc(value)}" data-do="${act}" data-v="${esc(value)}" aria-pressed="${!!on}">${label}</button>`;

  const settingsFields = s => `
    <fieldset><legend>Decks</legend><div class="row">
      ${chip('decks', 1, s.decks === 1, 'One deck')}${chip('decks', 2, s.decks === 2, 'Two decks')}</div></fieldset>
    <div class="two">
      <div class="field"><label for="min">Minimum bid</label><input id="min" inputmode="numeric" autocomplete="off" value="${esc(s.min)}"></div>
      <div class="field"><label for="max">Maximum bid</label><input id="max" inputmode="numeric" autocomplete="off" value="${esc(s.max)}"></div>
      <div class="field"><label for="points">Points in play</label><input id="points" inputmode="numeric" autocomplete="off" value="${esc(s.points)}"></div>
      <div class="field"><label for="target">Target score</label><input id="target" inputmode="numeric" autocomplete="off" placeholder="None" value="${s.target ? esc(s.target) : ''}"></div>
    </div>
    <p class="soft">One deck has 250 points: 3\u2660\uFE0E is 30, each A, K, Q, J and 10 is 10, each 5 is 5.</p>`;
  const readSettings = () => ({
    decks: $('decks-2').getAttribute('aria-pressed') === 'true' ? 2 : 1,
    min: $('min').value, max: $('max').value, points: $('points').value, target: $('target').value
  });

  function scoreList(g, live) {
    const last = g.rounds[g.rounds.length - 1];
    const deltas = last ? S.scoreRound(last) : {};
    const dealer = live ? S.nextDealer(g) : '';
    return `<ol class="scores">${S.standings(g).map(r => {
      const notes = [];
      if (live && last) notes.push(r.id in deltas ? `<span class="${cls(deltas[r.id])}">${signed(deltas[r.id])}</span> last round` : 'Sat out last round');
      if (r.id === dealer) notes.push('deals next');
      return `<li class="${g.rounds.length && r.rank === 1 ? 'first' : ''}"><span class="rank">${g.rounds.length ? r.rank : ''}</span>
        <span class="name">${esc(r.name)}${notes.length ? `<small>${notes.join(' \u00b7 ')}</small>` : ''}</span>
        <span class="total">${plain(r.total)}</span></li>`;
    }).join('')}</ol>`;
  }

  function roundList(g, live) {
    if (!g.rounds.length) return '<p>No rounds yet.</p>';
    return `<ol class="rounds">${g.rounds.map((r, i) => {
      const s = S.scoreRound(r);
      const facts = [r.partners.length ? 'With ' + r.partners.map(id => esc(nameOf(g, id))).join(', ') : 'Played alone'];
      if (r.cards.length) facts.push('called ' + r.cards.map(c => esc(cardName(c))).join(', '));
      if (r.captured !== null) facts.push(`captured ${r.captured}`);
      if (r.dealer) facts.push(`${esc(nameOf(g, r.dealer))} dealt`);
      return `<li><h3>Round ${i + 1}: ${esc(nameOf(g, r.bidder))} bid ${r.bid} ${r.trump ? SIGN[r.trump] : ''} and ${r.made ? 'made it' : 'failed'}</h3>
        <div class="soft">${facts.join(' \u00b7 ')}</div>
        <div class="deltas">${Object.keys(s).filter(id => s[id]).map(id => `<span>${esc(nameOf(g, id))} <b class="${cls(s[id])}">${signed(s[id])}</b></span>`).join('')}</div>
        ${live ? `<div class="row"><a class="btn" href="#edit-${esc(r.id)}">Edit</a><button class="danger" data-do="delete-round" data-v="${esc(r.id)}">Delete</button></div>` : ''}</li>`;
    }).reverse().join('')}</ol>`;
  }

  // ---- screens: each returns { title, sub, body } ----
  const views = {
    setup() {
      const names = [...state.setup.names];
      while (names.length < 4) names.push('');
      return { title: 'New game', sub: 'Add players in seating order.', body: `
        <form data-form="start"><h2>Players</h2>
        <ul class="names">${names.map((n, i) => `<li><input id="name-${i}" data-name aria-label="Player ${i + 1}" placeholder="Player ${i + 1}" maxlength="24" autocomplete="off" value="${esc(n)}"><button type="button" data-do="drop-name" data-v="${i}" aria-label="Remove player ${i + 1}">\u2715</button></li>`).join('')}</ul>
        <button type="button" data-do="more-names">Add another player</button>
        <h2>Host settings</h2>${settingsFields(state.setup.settings)}
        <p class="error" id="error" role="alert"></p>
        <button class="main">Start game</button></form>` };
    },
    board() {
      const g = game(), rows = S.standings(g), d = g.draft;
      const lead = rows.filter(r => r.rank === 1);
      const hit = g.settings.target && rows[0].total >= g.settings.target;
      const names = lead.length > 2 ? `${lead.length} players` : lead.map(r => r.name).join(' and ');
      const title = !g.rounds.length ? 'Ready to play' : `${names} ${lead.length > 1 ? 'are level' : 'leads'}`;
      const open = d && (d.bidder || d.bid);
      const called = (d?.cards || []).filter(c => c.text || (c.rank && c.suit));
      return { title, sub: `${count(g.rounds.length, 'round')} played \u00b7 bids ${g.settings.min} to ${g.settings.max}${g.settings.target ? ` \u00b7 target ${g.settings.target}` : ''}`, body: `
        ${hit ? `<div class="note"><p><b>${esc(names)} reached the target of ${g.settings.target}.</b></p><button data-do="end">End game</button></div>` : ''}
        ${open ? `<div class="note"><p><b>Round in progress:</b> ${d.bidder ? esc(nameOf(g, d.bidder)) : 'bidder not chosen'}${d.bid ? ' bid ' + esc(d.bid) : ''} ${d.trump ? SIGN[d.trump] : ''}</p>${called.length ? `<p>Partner cards: ${called.map(c => esc(cardName(c))).join(', ')}</p>` : ''}</div>` : ''}
        <a class="btn main" href="#round">${open ? 'Finish round' : 'Add round'}</a>
        ${scoreList(g, true)}
        <div class="row" data-gap><button data-do="share" data-v="${esc(g.id)}">Share scores</button><button data-do="end">End game</button></div>` };
    },
    round() {
      const g = game(), e = editing();
      if (!e && !g.draft) { g.draft = newDraft(g); save(); }
      const d = draft(), s = g.settings;
      const inRound = g.players.filter(p => d.playing.includes(p.id));
      const no = e ? g.rounds.findIndex(r => r.id === e.id) + 1 : g.rounds.length + 1;
      const made = S.result(d);
      return { title: `${e ? 'Edit round' : 'Round'} ${no}`, sub: e ? 'Totals update when you save.' : 'Your entries are kept if you leave this screen.', body: `
        <form data-form="round"><h2>Before play</h2>
        <fieldset><legend>Who is playing?</legend><div class="row">${g.players.map(p => chip('playing', p.id, d.playing.includes(p.id), esc(p.name))).join('')}</div></fieldset>
        <div class="field"><label for="dealer">Dealer</label><select id="dealer" data-f="dealer"><option value="">Not recorded</option>${inRound.map(p => `<option value="${esc(p.id)}"${p.id === d.dealer ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
        <fieldset><legend>Who won the bid?</legend><div class="row">${inRound.map(p => chip('bidder', p.id, d.bidder === p.id, esc(p.name))).join('')}</div></fieldset>
        <div class="field"><label for="bid">Bid (${s.min} to ${s.max})</label><div class="step"><button type="button" id="bid-down" data-do="bid" data-v="-5" aria-label="Lower bid by 5">\u2212</button><input id="bid" data-f="bid" inputmode="numeric" autocomplete="off" value="${esc(d.bid)}"><button type="button" id="bid-up" data-do="bid" data-v="5" aria-label="Raise bid by 5">+</button></div></div>
        <fieldset><legend>Trump</legend>${suitChips('trump', d.trump)}</fieldset>
        <fieldset><legend>Number of partners</legend><div class="row">${Array.from({ length: Math.max(1, inRound.length - 1) }, (_, i) => chip('count', i, d.count === i, i ? String(i) : 'Alone')).join('')}</div></fieldset>
        ${cardPicker(d, s.decks)}
        <h2>After play</h2>
        <fieldset><legend>Who were the partners?</legend>${!d.count ? '<p class="soft">The bidder is playing alone.</p>' : d.bidder ? `<div class="row">${inRound.filter(p => p.id !== d.bidder).map(p => chip('partner', p.id, d.partners.includes(p.id), esc(p.name))).join('')}</div><p class="soft">Choose ${d.count === 1 ? '1 player' : `up to ${d.count} players`}, or nobody if the bidder held the called card${d.count === 1 ? '' : 's'}.</p>` : '<p class="soft">Choose the bidder first.</p>'}</fieldset>
        <div class="field"><label for="captured">Points the bidder's team captured</label><input id="captured" data-f="captured" inputmode="numeric" autocomplete="off" placeholder="0 to ${s.points}" value="${esc(d.captured)}"></div>
        <fieldset><legend>Or just choose the result</legend><div class="row">${chip('made', 'yes', made === true, 'Made')}${chip('made', 'no', made === false, 'Failed')}</div></fieldset>
        <div class="preview" id="preview" aria-live="polite">${preview()}</div>
        <p class="error" id="error" role="alert"></p>
        <button class="main">${e ? 'Save changes' : 'Save round'}</button>
        <div class="row" data-gap>${e ? '<a class="btn" href="#history">Cancel</a>' : '<a class="btn" href="#board">Back to scores</a><button type="button" class="danger" data-do="clear-draft">Clear round</button>'}</div></form>` };
    },
    history() {
      const g = game();
      return { title: 'Rounds', sub: 'Newest first.', body: roundList(g, true) };
    },
    players() {
      const g = game();
      return { title: 'Players', sub: 'Listed in seating order, which sets who deals next.', body: `
        <ul class="people">${g.players.map((p, i) => `<li><input id="rename-${esc(p.id)}" data-rename="${esc(p.id)}" aria-label="Name of ${esc(p.name)}" maxlength="24" autocomplete="off" value="${esc(p.name)}">
          <button id="up-${esc(p.id)}" data-do="up" data-v="${i}" aria-label="Move ${esc(p.name)} up"${i ? '' : ' disabled'}>\u2191</button>
          <button id="down-${esc(p.id)}" data-do="up" data-v="${i + 1}" aria-label="Move ${esc(p.name)} down"${i < g.players.length - 1 ? '' : ' disabled'}>\u2193</button>
          <button data-do="remove-player" data-v="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">\u2715</button></li>`).join('')}</ul>
        <p class="soft">To sit someone out, untick them when you add a round.</p>
        <form data-form="add-player"><h2>Add a player</h2><div class="field"><label for="new-player">Name</label><input id="new-player" maxlength="24" autocomplete="off"></div>
        <p class="error" id="error" role="alert"></p><button>Add player</button></form>` };
    },
    settings() {
      const g = game();
      return { title: 'Settings', sub: g ? 'New limits apply from the next round. Saved scores stay the same.' : 'Backup and restore.', body: `
        ${g ? `<form data-form="settings"><h2>Host settings</h2>${settingsFields(g.settings)}<p class="error" id="error" role="alert"></p><button class="main">Save settings</button></form>` : ''}
        <h2>Backup</h2><p>Scores are kept only in this browser. Save a backup file to protect them or move to another phone.</p>
        <div class="row"><button data-do="backup">Save backup</button><button data-do="restore">Restore backup</button></div>` };
    },
    past() {
      const done = state.games.filter(g => g.ended).sort((a, b) => b.ended - a.ended), st = S.stats(done);
      return { title: 'Past games', sub: count(done.length, 'finished game'), body: !done.length ? '<p>Games appear here after you end them.</p>' : `
        <h2>Player records</h2><table><thead><tr><th scope="col">Player</th><th scope="col">Games</th><th scope="col">Wins</th><th scope="col">Bids made</th></tr></thead><tbody>
        ${st.map(p => `<tr><td>${esc(p.name)}</td><td>${p.games}</td><td>${p.wins}</td><td>${p.bids ? `${p.made} of ${p.bids} (${Math.round(100 * p.made / p.bids)}%)` : 'No bids'}</td></tr>`).join('')}</tbody></table>
        <h2>Games</h2><ul class="rounds">${done.map(g => `<li><h3>${esc(S.winners(g).map(w => w.name).join(' and ') || 'Nobody')} won</h3><div class="soft">${day(g.ended)} \u00b7 ${count(g.rounds.length, 'round')} \u00b7 ${count(g.players.length, 'player')}</div><p><a href="#game-${esc(g.id)}">Open game</a></p></li>`).join('')}</ul>` };
    },
    past1(g) {
      const w = S.winners(g);
      return { title: w.length ? `${w.map(x => x.name).join(' and ')} won` : 'No winner', sub: `${day(g.ended)} \u00b7 ${count(g.rounds.length, 'round')}`, body: `
        ${scoreList(g, false)}<div class="row" data-gap><button data-do="share" data-v="${esc(g.id)}">Share scores</button><button data-do="reopen" data-v="${esc(g.id)}">Reopen</button><button class="danger" data-do="delete-game" data-v="${esc(g.id)}">Delete</button></div>
        <h2>Rounds</h2>${roundList(g, false)}` };
    }
  };

  const suitChips = (act, on, pre = '') => `<div class="row">${S.SUITS.map(x => chip(act, pre + x, on === x, `<span aria-label="${x}" role="img">${SIGN[x]}</span>`, 'suit' + (x === 'hearts' || x === 'diamonds' ? ' r' : ''))).join('')}</div>`;

  function cardPicker(d, decks) {
    if (!d.count) return '';
    const many = d.cards.length > 1;
    return `<fieldset><legend>Partner cards called (optional)</legend>${d.cards.map((c, i) => {
      const drop = c.text ? `<button type="button" data-do="drop-card" data-v="${i}" aria-label="Remove card ${i + 1}">\u2715</button>` : '';
      if (c.text) return `<div class="card"><div class="pick"><span>${esc(c.text)}</span>${drop}</div></div>`;
      return `<div class="card" role="group" aria-label="Card ${i + 1}">
        <div class="pick"><select id="rank-${i}" data-card="${i}" aria-label="Card ${i + 1}"><option value="">${many ? `Choose card ${i + 1}` : 'Choose card'}</option>${S.RANKS.map(r => `<option value="${r}"${r === c.rank ? ' selected' : ''}>${RANK[r] || r}</option>`).join('')}</select>${drop}</div>
        ${suitChips('card-suit', c.suit, i + ':')}
        ${decks === 2 || c.nth ? `<div class="row half">${chip('card-nth', i + ':1', c.nth === 1, 'First played')}${chip('card-nth', i + ':2', c.nth === 2, 'Second played')}</div>` : ''}</div>`;
    }).join('')}</fieldset>`;
  }

  function preview() {
    const g = game(), c = S.checkRound(draft(), g.settings, saved());
    if (c.error) return `<p class="soft">${esc(c.error)}</p>`;
    const s = S.scoreRound(c.value);
    return `<b>Bid ${c.value.made ? 'made' : 'failed'}</b>${c.value.partners.length ? '' : `, ${esc(nameOf(g, c.value.bidder))} played alone`}${c.value.partners.length < c.value.count ? `<div class="soft">${c.value.partners.length} of ${c.value.count} partners chosen</div>` : ''}
      <div class="deltas">${c.value.playing.map(id => `<span>${esc(nameOf(g, id))} <b class="${cls(s[id])}">${signed(s[id])}</b></span>`).join('')}</div>`;
  }

  function render() {
    const g = game(), h = location.hash.slice(1);
    let name = h, arg;
    if (h.startsWith('game-')) { arg = state.games.find(x => x.id === h.slice(5) && x.ended); name = arg ? 'past1' : 'past'; }
    else if (h.startsWith('edit-')) {
      const r = g?.rounds.find(x => x.id === h.slice(5));
      if (r && edit?.id !== r.id) edit = { id: r.id, d: { ...r, playing: [...r.playing], partners: [...r.partners], cards: S.fitCards(r.cards.map(c => ({ ...c })), r.count), bid: String(r.bid), captured: r.captured === null ? '' : String(r.captured) } };
      name = r ? 'round' : 'history';
    }
    if (!h.startsWith('edit-')) edit = null;
    if (!Object.hasOwn(views, name) || (name === 'past1' && !arg)) name = g ? 'board' : 'setup';
    if (!g && ['board', 'round', 'history', 'players'].includes(name)) name = 'setup';
    if (g && name === 'setup') name = 'board';
    const v = views[name](arg);
    const links = g ? [['board', 'Scores'], ['history', 'Rounds'], ['players', 'Players'], ['settings', 'Settings'], ['past', 'Past']] : [['setup', 'New game'], ['past', 'Past games'], ['settings', 'Backup']];
    const here = { round: edit ? 'history' : 'board', past1: 'past' }[name] || name;
    const focus = document.activeElement?.id;
    $('top').innerHTML = `<nav aria-label="Main">${links.map(([k, t]) => `<a href="#${k}"${k === here ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav><h1>${esc(v.title)}</h1><div>${esc(v.sub)}</div>`;
    const warn = blocked ? "The saved scores in this browser can't be read, so nothing new is being saved. Restore a backup to continue."
      : saveFailed ? "This browser isn't saving scores. Turn off private browsing or free some space, and save a backup before closing." : '';
    $('main').innerHTML = (warn ? `<p class="note error">${warn}</p>` : '') + v.body;
    if (focus && $(focus)) $(focus).focus({ preventScroll: true });
  }
  const fail = m => { $('error').textContent = m; $('error').scrollIntoView({ block: 'center' }); };
  const formNames = () => [...document.querySelectorAll('[data-name]')].map(i => i.value);
  // Keep what's typed on the new game screen, including half-finished settings.
  function keepSetup() {
    if (!$('name-0')) return;
    state.setup.names = formNames();
    const c = S.checkSettings(readSettings());
    if (!c.error) state.setup.settings = c.value;
    save();
  }
  const touched = () => { if (!editing()) save(); };

  function shareText(g) {
    const n = count(g.rounds.length, 'round');
    return `Trickster, ${g.ended ? 'final scores' : 'scores'} after ${n}\n` + S.standings(g).map(r => `${r.rank}. ${r.name}: ${r.total}`).join('\n');
  }

  const acts = {
    undo() { if (undoTo) { state = S.clean(JSON.parse(undoTo)) || state; undoTo = null; save(); $('toast').hidden = true; render(); } },
    decks(v) {
      const s = S.defaults(Number(v));
      for (const n of [1, 2]) $('decks-' + n).setAttribute('aria-pressed', n === s.decks);
      for (const k of ['points', 'min', 'max']) $(k).value = s[k];
      keepSetup();
    },
    'more-names'() { keepSetup(); while (state.setup.names.length < 4) state.setup.names.push(''); state.setup.names.push(''); save(); render(); $('name-' + (state.setup.names.length - 1)).focus(); },
    'drop-name'(v) { keepSetup(); state.setup.names.splice(Number(v), 1); save(); render(); },
    playing(v) {
      const d = draft();
      if (d.playing.includes(v)) {
        d.playing = d.playing.filter(x => x !== v); d.partners = d.partners.filter(x => x !== v);
        if (d.bidder === v) d.bidder = '';
        if (d.dealer === v) d.dealer = '';
        const most = Math.max(0, d.playing.length - 2);
        if (d.count > most) { d.count = most; d.cards = S.fitCards(d.cards, most); if (!most) d.partners = []; }
      } else d.playing = game().players.map(p => p.id).filter(id => id === v || d.playing.includes(id));
      touched(); render();
    },
    bidder(v) { const d = draft(); d.bidder = v; d.partners = d.partners.filter(x => x !== v); touched(); render(); },
    partner(v) { const d = draft(); d.partners = d.partners.includes(v) ? d.partners.filter(x => x !== v) : [...d.partners, v]; touched(); render(); },
    trump(v) { const d = draft(); d.trump = d.trump === v ? '' : v; touched(); render(); },
    'card-suit'(v) { const [i, x] = v.split(':'), c = draft().cards[i]; c.suit = c.suit === x ? '' : x; touched(); render(); },
    'card-nth'(v) { const [i, n] = v.split(':'), c = draft().cards[i]; c.nth = c.nth === Number(n) ? 0 : Number(n); touched(); render(); },
    count(v) { const d = draft(); d.count = Number(v); d.cards = S.fitCards(d.cards, d.count); if (!d.count) d.partners = []; touched(); render(); },
    'drop-card'(v) { const d = draft(); d.cards.splice(Number(v), 1); d.cards = S.fitCards(d.cards, d.count); touched(); render(); },
    bid(v) {
      const d = draft(), s = game().settings, b = S.num(d.bid);
      d.bid = String(b === null ? s.min : Math.min(s.max, Math.max(s.min, b + Number(v))));
      touched(); render();
    },
    made(v) {
      const d = draft();
      if (S.result(d) !== (v === 'yes')) d.captured = '';
      d.made = v === 'yes'; touched(); render();
    },
    'clear-draft'() { change('Round cleared', () => { game().draft = null; }); render(); },
    'delete-round'(v) { change('Round deleted', () => { const g = game(); g.rounds = g.rounds.filter(r => r.id !== v); }); render(); },
    up(v) { const p = game().players, i = Number(v); [p[i - 1], p[i]] = [p[i], p[i - 1]]; save(); render(); },
    'remove-player'(v) {
      const g = game();
      if (g.rounds.some(r => r.playing.includes(v))) return toast(`${nameOf(g, v)} has scores, so can't be removed. Sit them out instead.`);
      if (g.players.length <= 3) return toast('A game needs at least 3 players.');
      change('Player removed', () => { g.players = g.players.filter(p => p.id !== v); g.draft = null; }); render();
    },
    end() {
      const g = game();
      if (!g.rounds.length) {
        if (!confirm('End this game? No rounds were played, so it will not be kept.')) return;
        change('Game discarded', () => { state.games = state.games.filter(x => x !== g); state.current = ''; });
        return go('setup');
      }
      if (!confirm(g.draft && g.draft.bidder ? 'End this game? The unfinished round will not count.' : 'End this game?')) return;
      change('Game ended', () => { g.ended = Date.now(); g.draft = null; state.current = ''; });
      go('game-' + g.id);
    },
    reopen(v) {
      if (game()) return toast('End the current game first.');
      change('Game reopened', () => { state.games.find(g => g.id === v).ended = 0; state.current = v; }); go('board');
    },
    'delete-game'(v) {
      if (!confirm('Delete this game and its rounds?')) return;
      change('Game deleted', () => { state.games = state.games.filter(g => g.id !== v); }); go('past');
    },
    async share(v) {
      const text = shareText(state.games.find(g => g.id === v));
      if (navigator.share) {
        try { return await navigator.share({ text }); } catch (e) { if (e.name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(text); toast('Scores copied. Paste them into your chat.'); } catch { toast("Couldn't copy the scores on this browser."); }
    },
    backup() {
      const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' }));
      const a = document.createElement('a'), t = new Date();
      a.href = url;
      a.download = `trickster-${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
    restore() { $('restore-file').click(); }
  };

  const forms = {
    start() {
      keepSetup();
      const names = formNames().map(n => n.trim()).filter(Boolean), c = S.checkSettings(readSettings());
      if (names.length < 3) return fail('Add at least 3 players.');
      if (new Set(names.map(n => n.toLowerCase())).size < names.length) return fail('Two players have the same name.');
      if (c.error) return fail(c.error);
      const now = Date.now(), id = uid();
      state.setup.names = names;
      state.games.push({ id, created: now, ended: 0, players: names.map(name => ({ id: uid(), name, added: now })), settings: c.value, rounds: [], draft: null });
      state.current = id;
      save();
      navigator.storage?.persist?.().catch(() => {});
      go('board');
    },
    round() {
      const g = game(), e = editing(), was = saved(), c = S.checkRound(draft(), g.settings, was);
      if (c.error) return fail(c.error);
      if (e) {
        change('Round updated', () => { g.rounds = g.rounds.map(r => (r.id === e.id ? { id: r.id, at: r.at, ...c.value } : r)); });
        return go('history');
      }
      change('Round saved', () => { g.rounds.push({ id: uid(), at: Date.now(), ...c.value }); g.draft = null; });
      go('board');
    },
    'add-player'() {
      const g = game(), name = $('new-player').value.trim();
      if (!name) return fail('Enter a name.');
      if (g.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return fail('Two players have the same name.');
      change(`${name} added`, () => {
        const p = { id: uid(), name, added: Date.now() };
        g.players.push(p);
        if (g.draft) g.draft.playing.push(p.id);
      });
      $('new-player').value = ''; render();
    },
    settings() {
      const c = S.checkSettings(readSettings());
      if (c.error) return fail(c.error);
      change('Settings saved', () => { game().settings = c.value; state.setup.settings = { ...c.value }; });
      go('board');
    }
  };

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-do]');
    if (b) acts[b.dataset.do](b.dataset.v);
  });
  document.addEventListener('submit', e => { e.preventDefault(); forms[e.target.dataset.form]?.(); });
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.card) {
      draft().cards[t.dataset.card].rank = t.value;
      touched();
      $('preview').innerHTML = preview();
      $('error').textContent = '';
    } else if (t.dataset.f) {
      const d = draft();
      d[t.dataset.f] = t.value;
      if (t.dataset.f === 'captured') d.made = null;
      touched();
      const made = S.result(d);
      $('made-yes').setAttribute('aria-pressed', made === true);
      $('made-no').setAttribute('aria-pressed', made === false);
      $('preview').innerHTML = preview();
      $('error').textContent = '';
    } else if (t.closest('[data-form=start]')) keepSetup();
  });
  document.addEventListener('change', async e => {
    const t = e.target;
    if (t.dataset.rename) {
      const g = game(), p = g.players.find(x => x.id === t.dataset.rename), name = t.value.trim();
      if (!name || g.players.some(x => x !== p && x.name.toLowerCase() === name.toLowerCase())) toast(name ? 'Two players have the same name.' : 'A player needs a name.');
      else if (name !== p.name) change('Name changed', () => { p.name = name; });
      t.value = p.name;
    }
    if (t.id === 'restore-file' && t.files[0]) {
      let next = null;
      try { next = S.clean(JSON.parse(await t.files[0].text())); } catch {}
      t.value = '';
      if (!next) return toast("That file isn't a Trickster backup.");
      if (!confirm(`Replace the ${count(state.games.length, 'game')} on this device with the ${count(next.games.length, 'game')} in the backup?`)) return;
      blocked = false;
      change('Backup restored', () => { state = next; });
      go(next.current ? 'board' : 'past');
    }
  });
  addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
  // Another tab changed the scores: show those instead of overwriting them later.
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) { load(); undoTo = null; edit = null; $('toast').hidden = true; render(); } });

  load();
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
