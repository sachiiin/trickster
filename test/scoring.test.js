const test = require('node:test');
const assert = require('node:assert');
const S = require('../scoring.js');

const ids = n => Array.from({ length: n }, (_, i) => 'p' + i);
const game = (n, rounds = [], decks = 1) => ({
  id: 'g', created: 1, ended: 0, players: ids(n).map(id => ({ id, name: id, added: 0 })),
  settings: S.defaults(decks), rounds, draft: null
});
const round = (n, o = {}) => ({ id: 'r', at: 10, playing: ids(n), dealer: 'p0', bidder: 'p1', bid: 150, trump: '', cards: [], count: 1, partners: ['p2'], captured: null, made: true, ...o });

test('made and failed, 4 to 10 players, one and two decks', () => {
  for (let n = 4; n <= 10; n++) for (const [decks, partners] of [[1, ['p2']], [2, ['p2', 'p3']]]) {
    const s = S.defaults(decks), bid = s.min;
    for (const [captured, made] of [[bid, true], [bid - 5, false]]) {
      const c = S.checkRound(round(n, { partners: partners.slice(0, n - 2), count: Math.min(partners.length, n - 2), bid, captured, made: null }), s);
      if (n > partners.length + 1) assert.equal(c.error, '');
      assert.equal(c.value.made, made);
      const score = S.scoreRound(c.value);
      assert.equal(score.p1, made ? 2 * bid : -2 * bid);
      assert.equal(score.p2, made ? bid : 0);
      assert.equal(score.p0, 0);
      assert.equal(Object.keys(score).length, n);
    }
  }
});

test('playing alone', () => {
  assert.deepEqual(S.scoreRound(round(4, { partners: [] })), { p0: 0, p1: 300, p2: 0, p3: 0 });
});

test('bid limits, and an old bid kept when editing', () => {
  const s = { ...S.defaults(1), min: 160, max: 200 };
  for (const b of [155, 205, '', 'x']) assert.notEqual(S.checkRound(round(5, { bid: b }), s).error, '');
  for (const b of [160, 200]) assert.equal(S.checkRound(round(5, { bid: b }), s).error, '');
  assert.equal(S.checkRound(round(5, { bid: 150 }), s, round(5)).error, '');
});

test('bad rounds are refused', () => {
  const s = S.defaults(1);
  assert.match(S.checkRound(round(5, { captured: 255 }), s).error, /250/);
  assert.match(S.checkRound(round(5, { made: null }), s).error, /captured/);
  assert.match(S.checkRound(round(4, { count: 3, partners: ['p0', 'p2', 'p3'] }), s).error, /opponent/);
  assert.match(S.checkRound(round(5, { bidder: '' }), s).error, /won the bid/);
});

test('settings', () => {
  assert.equal(S.checkSettings(S.defaults(2)).error, '');
  assert.match(S.checkSettings({ ...S.defaults(1), max: 260 }).error, /250/);
  assert.match(S.checkSettings({ ...S.defaults(1), min: 210, max: 200 }).error, /higher/);
});

test('totals, sitting out, ties and edits', () => {
  const g = game(5, [round(5), round(4, { bidder: 'p3', partners: ['p0'], bid: 200, made: false })]);
  assert.deepEqual(S.totals(g), { p0: 0, p1: 300, p2: 150, p3: -400, p4: 0 });
  assert.deepEqual(S.standings(g).map(r => r.rank), [1, 2, 3, 3, 5]);
  g.rounds[1].made = true;
  assert.deepEqual(S.totals(g), { p0: 200, p1: 300, p2: 150, p3: 400, p4: 0 });
});

test('dealer moves on, skipping people sitting out and including joiners', () => {
  assert.equal(S.nextDealer(game(4)), 'p0');
  const g = game(5, [round(5, { dealer: 'p1', playing: ['p0', 'p1', 'p3', 'p4'] })]);
  assert.equal(S.nextDealer(g), 'p3');
  g.players[2].added = 20;
  assert.equal(S.nextDealer(g), 'p2');
  g.rounds[0].dealer = 'p4';
  assert.equal(S.nextDealer(g), 'p0');
});

test('stats use finished games and match names', () => {
  const a = game(4, [round(4)]), b = game(4, [round(4, { made: false })]);
  a.ended = b.ended = 5; b.players[1].name = 'P1';
  const p1 = S.stats([a, b, game(4, [round(4)])]).find(s => s.name === 'P1');
  assert.deepEqual(p1, { name: 'P1', games: 2, wins: 1, bids: 2, made: 1 });
});

test('backup round trip, and junk refused', () => {
  const st = { ...S.empty(), games: [game(4, [round(4)])], current: 'g' };
  assert.deepEqual(S.clean(JSON.parse(JSON.stringify(st))), st);
  for (const x of [null, {}, [], { app: 'trickster' }, { app: 'trickster', games: [{}] }]) assert.equal(S.clean(x), null);
});

test('called cards', () => {
  const one = S.defaults(1), two = S.defaults(2);
  const check = (cards, s, was) => S.checkRound(round(5, { bid: s.min, cards }), s, was);
  const c = (rank, suit, nth = 0) => ({ rank, suit, nth });
  assert.deepEqual(check([c('', '')], one).value.cards, []);
  assert.deepEqual(check([c('A', 'hearts', 1)], one).value.cards, [c('A', 'hearts')]);
  assert.match(check([c('A', '')], one).error, /suit/);
  assert.match(check([c('', 'hearts')], one).error, /list/);
  assert.match(check([c('A', 'hearts')], two).error, /first or second/);
  assert.equal(check([c('A', 'hearts', 1), c('A', 'hearts', 2)], two).error, '');
  assert.match(check([c('A', 'hearts', 1), c('A', 'hearts', 1)], two).error, /twice/);
  assert.equal(check([c('A', 'hearts')], two, round(5, { cards: [c('A', 'hearts')] })).error, '');
});

test('typed card notes from the first version still load', () => {
  const g = game(4, [round(4, { cards: 'A hearts', count: undefined }), round(4, { cards: '', count: undefined, partners: [] })]);
  const out = S.clean({ ...S.empty(), games: [g], current: 'g' });
  assert.deepEqual(out.games[0].rounds.map(r => r.cards), [[{ text: 'A hearts' }], []]);
  assert.deepEqual(out.games[0].rounds.map(r => r.count), [1, 0]);
});

test('number of partners', () => {
  const s = S.defaults(1);
  assert.match(S.checkRound(round(5, { partners: ['p2', 'p3'] }), s).error, /number of partners is 1/);
  assert.match(S.checkRound(round(5, { count: 4 }), s).error, /opponent/);
  assert.equal(S.checkRound(round(5, { count: 2 }), s).error, '');
  const a = { rank: 'A', suit: 'hearts', nth: 0 }, blank = { rank: '', suit: '', nth: 0 };
  assert.deepEqual(S.fitCards([blank, a], 1), [a]);
  assert.deepEqual(S.fitCards([a], 2), [a, blank]);
});
