import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../js/model.js';

const row = (id, o = {}) => ({
  status: 'watching', watched_episodes_count: 0, total_episodes_count: 12, not_aired_episodes_count: 0, anime_type: 'tv',
  mapped_tvdb_seasons: [1], ...o, show: { title: `Show ${id}`, year: 2020, poster: null, ids: { simkl: id, slug: 'x' }, ...o.show },
});
const eps = (...n) => [{ number: 1, episodes: n.map((number) => ({ number, watched_at: '2026-01-01T00:00:00Z' })) }];

test('reads watched episodes and keeps specials apart', () => {
  const it = m.normalize(row(1, { seasons: [...eps(1, 2), { number: 0, episodes: [{ number: 1 }] }] }));
  assert.deepEqual(Object.keys(it.watched).sort(), ['1', '2', 's1']);
  assert.equal(m.watchedCount(it), 2);
  assert.equal(m.epKey({ type: 'special', season: 0, episode: 1 }), 's1');
});
test('fills in episodes of shows completed in one tap', () => {
  assert.equal(m.watchedCount(m.normalize(row(1, { status: 'completed', watched_episodes_count: 12 }))), 12);
});
test('next episode stops at what has aired, but trusts Simkl when it knows more', () => {
  const base = { seasons: eps(1, 2, 3), total_episodes_count: 12, not_aired_episodes_count: 9 };
  assert.equal(m.nextEpisode(m.normalize(row(1, base))), null);
  assert.equal(m.nextEpisode(m.normalize(row(1, { ...base, next_to_watch: 'E4' }))).episode, 4);
  assert.equal(m.nextEpisode(m.normalize(row(1, { ...base, not_aired_episodes_count: 5 }))).episode, 4);
});
test('watching the last episode completes a finished show only', () => {
  const op = { kind: 'watch', eps: ['12'] }; const first = Array.from({ length: 11 }, (_, i) => i + 1);
  assert.equal(m.applyOp(m.normalize(row(1, { seasons: eps(...first) })), op).status, 'completed');
  assert.equal(m.applyOp(m.normalize(row(1, { seasons: eps(...first), total_episodes_count: 13, not_aired_episodes_count: 1 })), op).status, 'watching');
});
test('changes do not alter the original and can be undone', () => {
  const a = m.normalize(row(1, { seasons: eps(1) }));
  const b = m.applyOp(a, { kind: 'watch', eps: ['2'] });
  assert.equal(m.watchedCount(a), 1);
  assert.deepEqual(m.applyOp(b, { kind: 'unwatch', eps: ['2'] }).watched, a.watched);
});
test('groups seasons by shared show ID but never movies', () => {
  const g = m.groupItems([
    row(2, { status: 'plantowatch', mapped_tvdb_seasons: [2], show: { title: 'A Season 2', ids: { simkl: 2, tvdb: '9' } } }),
    row(1, { status: 'completed', show: { title: 'A', ids: { simkl: 1, tvdb: '9' } } }),
    row(3, { anime_type: 'movie', show: { title: 'Film', ids: { simkl: 3, tvdb: '9' } } }),
    row(4),
  ].map(m.normalize));
  assert.equal(g.length, 3);
  const a = g.find((x) => x.items.length === 2);
  assert.deepEqual(a.items.map((i) => i.id), [1, 2]);
  assert.equal(a.title, 'A'); assert.equal(a.status, 'plantowatch');
});
test('labels split seasons as parts', () => {
  const [g] = m.groupItems([[1, 3, 2018], [2, 3, 2019], [3, 1, 2013]].map(([id, s, year]) =>
    m.normalize(row(id, { mapped_tvdb_seasons: [s], show: { year, title: 't', ids: { simkl: id, tvdb: '9' } } }))));
  assert.deepEqual([...m.seasonLabels(g.items).values()], ['Season 1', 'Season 3, part 1', 'Season 3, part 2']);
});
test('trims season wording from titles', () => {
  for (const [a, b] of [['Black Clover Second Season', 'Black Clover'], ['Aoashi Season 2', 'Aoashi'], ['Attack on Titan: The Final Season', 'Attack on Titan'],
    ['The Apothecary Diaries Season 3 (part 1)', 'The Apothecary Diaries'], ['Season 1', 'Season 1'], ['Mob Psycho 100', 'Mob Psycho 100']]) assert.equal(m.baseTitle(a), b);
});
test('splits absolute numbering into broadcast seasons, specials last', () => {
  const s = m.splitSeasons([{ episode: 1, tvdb: { season: 1 } }, { episode: 2, tvdb: { season: 2 } }, { episode: 3 }, { episode: 1, season: 0, type: 'special' }]);
  assert.deepEqual(s.map((x) => [x.number, x.eps.length]), [[1, 1], [2, 2], [0, 1]]);
});
test('recommendations skip tracked shows, their other seasons and adult titles', () => {
  const items = [m.normalize(row(1, { user_rating: 9, show: { title: 'Fav', ids: { simkl: 1, tvdb: '9' } } }))];
  const rec = (id, o) => ({ title: `r${id}`, anime_type: 'tv', users_percent: '20%', ids: { simkl: id }, ...o });
  const d = { users_recommendations: [rec(1), rec(5, { ids: { simkl: 5, tvdb: '9' } }), rec(6, { genres: ['Hentai'] }), rec(7)] };
  assert.deepEqual(m.rankRecommendations(m.pickSeeds(items), new Map([[1, d]]), items).map((r) => r.item.ids.simkl), [7]);
});
test('Claude prompt carries ratings, drops and preferences', () => {
  const g = m.groupItems([m.normalize(row(1, { status: 'dropped', user_rating: 3, seasons: eps(1, 2) }))]);
  const p = m.claudePrompt(g, { mood: 'cosy', format: 'movie' });
  assert.match(p, /Dropped[^\n]*\n- Show 1 \(2020\): I rated it 3\/10, 2 of 12 episodes watched/);
  assert.match(p, /movies only/); assert.match(p, /cosy/);
});
test('finishing a title skips specials and unaired episodes unless asked', () => {
  const it = m.normalize(row(1, { seasons: eps(1), total_episodes_count: 3, not_aired_episodes_count: 1 }));
  const list = [1, 2, 3].map((episode) => ({ episode, type: 'episode', aired: episode < 3 })).concat({ episode: 1, season: 0, type: 'special', aired: true });
  assert.deepEqual(m.unwatchedKeys(it, list), ['2']);
  assert.deepEqual(m.unwatchedKeys(it, list, { specials: true }), ['2', 's1']);
  assert.deepEqual(m.unwatchedKeys(it, null), ['2']);
  assert.equal(m.applyOp(it, { kind: 'complete', eps: ['2'] }).status, 'watching');
});
test('a movie is marked on the chosen day, re-dated and rated', () => {
  const film = m.normalize(row(1, { anime_type: 'movie', status: 'plantowatch', total_episodes_count: 1 }));
  const seen = m.applyOp(film, { kind: 'complete', eps: m.unwatchedKeys(film, null), when: '2024-05-01T12:00:00Z' });
  assert.deepEqual([seen.status, seen.watched, seen.lastWatchedAt], ['completed', { 1: '2024-05-01T12:00:00Z' }, '2024-05-01T12:00:00Z']);
  assert.equal(m.applyOp(seen, { kind: 'date', eps: ['1'], when: '2023-01-01T12:00:00Z' }).watched[1], '2023-01-01T12:00:00Z');
  const rated = m.applyOp(seen, { kind: 'rate', rating: 8 });
  assert.deepEqual([rated.rating, rated.status, m.applyOp(rated, { kind: 'rate', rating: null }).rating], [8, 'completed', null]);
});
test('ignoring specials keeps an unwatched OVA from holding a show back', () => {
  const list = [row(1, { status: 'completed', watched_episodes_count: 12, show: { title: 'A', ids: { simkl: 1, tvdb: '9' } } }),
    row(2, { status: 'plantowatch', anime_type: 'ova', show: { title: 'A OVA', ids: { simkl: 2, tvdb: '9' } } })].map(m.normalize);
  const [on] = m.groupItems(list, { ignoreSpecials: true }); const [off] = m.groupItems(list);
  assert.deepEqual([on.status, on.total, on.items.length], ['completed', 12, 2]);
  assert.deepEqual([off.status, off.total], ['plantowatch', 24]);
  assert.equal(m.groupItems([list[1]], { ignoreSpecials: true })[0].total, 12);
});
