// Scoring rules and data checks. No page code here, so it can be tested with Node.
(function (root) {
  const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
  const RANKS = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
  const POINTS_PER_DECK = 250; // 3 of spades 30, A K Q J 10 are 10 each, 5s are 5 each

  function defaults(decks) {
    const points = POINTS_PER_DECK * decks;
    return { decks, points, min: 150 * decks, max: points, target: 0 };
  }

  // Text from a field to a whole number, or null when empty or not a number.
  function num(v) {
    const s = String(v ?? '').trim();
    return /^\d{1,6}$/.test(s) ? Number(s) : null;
  }

  // Captured points decide the result; without them the host's own choice does.
  function result(r) {
    const captured = num(r.captured);
    const bid = num(r.bid);
    if (captured !== null && bid !== null) return captured >= bid;
    return typeof r.made === 'boolean' ? r.made : null;
  }

  // Made: bidder +2x bid, partners +1x. Failed: bidder -2x bid, partners 0.
  function scoreRound(r) {
    const out = {};
    for (const id of r.playing) out[id] = 0;
    out[r.bidder] = r.made ? 2 * r.bid : -2 * r.bid;
    if (r.made) for (const id of r.partners) out[id] = r.bid;
    return out;
  }

  function totals(game) {
    const t = {};
    for (const p of game.players) t[p.id] = 0;
    for (const r of game.rounds) {
      const s = scoreRound(r);
      for (const id in s) if (id in t) t[id] += s[id];
    }
    return t;
  }

  // Highest first. Equal totals share a rank.
  function standings(game) {
    const t = totals(game);
    const rows = game.players.map(p => ({ id: p.id, name: p.name, total: t[p.id] }));
    rows.sort((a, b) => b.total - a.total);
    rows.forEach((r, i) => { r.rank = i && rows[i - 1].total === r.total ? rows[i - 1].rank : i + 1; });
    return rows;
  }

  function winners(game) {
    return game.rounds.length ? standings(game).filter(r => r.rank === 1) : [];
  }

  // Same people as last round, plus anyone added since.
  function likelyPlaying(game) {
    const last = game.rounds[game.rounds.length - 1];
    return game.players
      .filter(p => !last || last.playing.includes(p.id) || p.added > last.at)
      .map(p => p.id);
  }

  function nextDealer(game) {
    const playing = likelyPlaying(game);
    const last = game.rounds[game.rounds.length - 1];
    const from = last ? game.players.findIndex(p => p.id === last.dealer) : -1;
    for (let i = 1; i <= game.players.length; i++) {
      const p = game.players[(from + i) % game.players.length];
      if (playing.includes(p.id)) return p.id;
    }
    return '';
  }

  function checkSettings(s) {
    const v = { decks: Number(s.decks) === 2 ? 2 : 1, points: num(s.points), min: num(s.min), max: num(s.max) };
    const blank = String(s.target ?? '').trim() === '';
    v.target = blank ? 0 : num(s.target);
    let error = '';
    if (!v.points) error = 'Enter the points in play.';
    else if (!v.min) error = 'Enter a minimum bid above 0.';
    else if (!v.max) error = 'Enter a maximum bid.';
    else if (v.min > v.max) error = 'The minimum bid is higher than the maximum.';
    else if (v.max > v.points) error = `The maximum bid can't be more than the ${v.points} points in play.`;
    else if (v.target === null) error = 'The target score must be a whole number, or empty.';
    return { error, value: v };
  }

  // A called card: { rank, suit, nth }. With two decks nth says whether the first (1)
  // or second (2) copy played makes the partner; otherwise it is 0.
  // { text } is a note typed before cards were chosen from a list.
  const blankCard = () => ({ rank: '', suit: '', nth: 0 });
  function cleanCards(v) {
    const list = Array.isArray(v) ? v : typeof v === 'string' ? [{ text: v }] : [];
    return list.slice(0, 8).filter(Boolean).map(c => {
      if (typeof c.text === 'string') return { text: c.text.trim().slice(0, 60) };
      return { rank: RANKS.includes(c.rank) ? c.rank : '', suit: SUITS.includes(c.suit) ? c.suit : '', nth: c.nth === 1 || c.nth === 2 ? c.nth : 0 };
    }).filter(c => c.text !== '');
  }
  const cardKey = c => c.text ?? `${c.rank} ${c.suit} ${c.nth}`;

  // One picker per partner: add blanks, or drop blanks first and then the last cards.
  function fitCards(cards, count) {
    const out = [...cards];
    while (out.length > count) {
      const blank = out.findLastIndex(c => c.text === undefined && !c.rank && !c.suit);
      out.splice(blank < 0 ? out.length - 1 : blank, 1);
    }
    while (out.length < count) out.push(blankCard());
    return out;
  }
  // Rounds saved before the number of partners was asked for get it from what they hold.
  const partnerCount = (d, partners, cards) =>
    (Number.isInteger(d.count) && d.count >= 0 ? d.count : Math.max(0, Math.min(d.playing.length - 2, Math.max(partners.length, cards.length))));

  function checkCards(cards, decks, was) {
    const kept = new Set((was?.cards || []).map(cardKey));
    const value = [], seen = new Set();
    let error = '';
    for (const c of cleanCards(cards)) {
      if ('text' in c) { value.push(c); continue; }
      if (!c.rank && !c.suit) continue;
      if (decks === 1 && !kept.has(cardKey(c))) c.nth = 0;
      if (!c.rank) error ||= 'Choose the called card from the list.';
      else if (!c.suit) error ||= 'Choose the suit of the called card.';
      else if (decks === 2 && !c.nth && !kept.has(cardKey(c))) error ||= 'Choose first or second for the called card.';
      else if (seen.has(cardKey(c))) error ||= 'The same card is called twice.';
      seen.add(cardKey(c));
      value.push(c);
    }
    return { error, value };
  }

  // `was` is the saved round being edited: values it already had stay allowed
  // even if the host has changed the limits since.
  function checkRound(d, s, was) {
    const bid = num(d.bid);
    const hasCaptured = String(d.captured ?? '').trim() !== '';
    const captured = hasCaptured ? num(d.captured) : null;
    const made = result(d);
    const partners = d.partners.filter(id => id !== d.bidder && d.playing.includes(id));
    const cards = checkCards(d.cards, s.decks, was);
    const count = partnerCount(d, partners, cards.value);
    let error = '';
    if (d.playing.length < 3) error = 'At least 3 players must be in the round.';
    else if (!d.playing.includes(d.bidder)) error = 'Choose who won the bid.';
    else if (bid === null) error = 'Enter the bid.';
    else if ((bid < s.min || bid > s.max) && !(was && was.bid === bid)) error = `The bid must be from ${s.min} to ${s.max}.`;
    else if (cards.error) error = cards.error;
    else if (Math.max(count, partners.length) > d.playing.length - 2) error = 'Leave at least one opponent.';
    else if (partners.length > count) error = `You chose ${partners.length} partners, but the number of partners is ${count}.`;
    else if (hasCaptured && captured === null) error = 'Captured points must be a whole number.';
    else if (captured !== null && captured > s.points && !(was && was.captured === captured)) error = `Only ${s.points} points are in play.`;
    else if (made === null) error = 'Enter the points captured, or choose Made or Failed.';
    return {
      error,
      value: {
        playing: [...d.playing], dealer: d.playing.includes(d.dealer) ? d.dealer : '', bidder: d.bidder, bid,
        trump: SUITS.includes(d.trump) ? d.trump : '', cards: cards.value,
        count, partners, captured, made
      }
    };
  }

  // Finished games only. People are matched by name, ignoring capitals.
  function stats(games) {
    const by = new Map();
    for (const g of games) {
      if (!g.ended || !g.rounds.length) continue;
      const won = new Set(winners(g).map(w => w.id));
      for (const p of g.players) {
        const played = g.rounds.filter(r => r.playing.includes(p.id));
        if (!played.length) continue;
        const key = p.name.trim().toLowerCase();
        const s = by.get(key) || { name: p.name, games: 0, wins: 0, bids: 0, made: 0 };
        s.name = p.name;
        s.games++;
        if (won.has(p.id)) s.wins++;
        for (const r of played) if (r.bidder === p.id) { s.bids++; if (r.made) s.made++; }
        by.set(key, s);
      }
    }
    return [...by.values()].sort((a, b) => b.wins - a.wins || b.wins / b.games - a.wins / a.games || a.name.localeCompare(b.name));
  }

  // Checks saved or restored data. Returns null when it isn't ours.
  function clean(raw) {
    if (!raw || raw.app !== 'trickster' || !Array.isArray(raw.games)) return null;
    const time = v => (Number.isFinite(v) ? v : 0);
    const games = [];
    for (const g of raw.games) {
      if (!g || !Array.isArray(g.players) || !Array.isArray(g.rounds)) return null;
      const players = g.players.map(p => ({ id: String(p?.id), name: String(p?.name ?? '').slice(0, 24), added: time(p?.added) }));
      const ids = new Set(players.map(p => p.id));
      const known = a => (Array.isArray(a) ? [...new Set(a.map(String))].filter(id => ids.has(id)) : []);
      const st = checkSettings(g.settings || {});
      if (ids.size !== players.length || st.error) return null;
      const rounds = [];
      for (const r of g.rounds) {
        const c = r && checkRound({ ...r, playing: known(r.playing), partners: known(r.partners), bidder: String(r.bidder), dealer: String(r.dealer) },
          { min: 0, max: Infinity, points: Infinity });
        if (!c || c.error) return null;
        rounds.push({ id: String(r.id), at: time(r.at), ...c.value });
      }
      const d = g.draft;
      const draft = d && Array.isArray(d.playing) ? {
        playing: known(d.playing), partners: known(d.partners), bidder: String(d.bidder || ''), dealer: String(d.dealer || ''),
        bid: String(d.bid ?? ''), captured: String(d.captured ?? ''), trump: SUITS.includes(d.trump) ? d.trump : '',
        cards: cleanCards(d.cards), made: typeof d.made === 'boolean' ? d.made : null
      } : null;
      if (draft) {
        draft.count = partnerCount({ ...draft, count: d.count }, draft.partners, draft.cards);
        draft.cards = fitCards(draft.cards, draft.count);
      }
      games.push({ id: String(g.id), created: time(g.created), ended: time(g.ended), players, settings: st.value, rounds, draft });
    }
    const current = games.some(g => g.id === raw.current && !g.ended) ? raw.current : '';
    const u = raw.setup || {};
    const st = checkSettings(u.settings || {});
    return {
      app: 'trickster', version: 1, games, current,
      setup: { names: Array.isArray(u.names) ? u.names.map(n => String(n).slice(0, 24)) : [], settings: st.error ? defaults(1) : st.value }
    };
  }

  const empty = () => ({ app: 'trickster', version: 1, games: [], current: '', setup: { names: [], settings: defaults(1) } });

  const api = { SUITS, RANKS, fitCards, defaults, num, result, scoreRound, totals, standings, winners, likelyPlaying, nextDealer, checkSettings, checkRound, stats, clean, empty };
  root.Scoring = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
