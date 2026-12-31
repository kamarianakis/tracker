// Sample library for "Look around with sample data" and for testing without an
// account. Speaks the same format as the Simkl API; nothing is sent or saved.

// [id, title, year, type, poster, fanart, total, notAired, watched, status, rating, tvdb, seasons, studio]
const TITLES = [
  [38688, 'Attack on Titan OAD', 2013, 'ova', null, null, 8, 0, 0, 'plantowatch', null, '267440', [], 'Wit Studio'],
  [39687, 'Attack on Titan', 2013, 'tv', '23/23563e7856a42e5', '23/23575f8af8a01be', 25, 0, 25, 'completed', 9, '267440', [1], 'Wit Studio'],
  [439744, 'Attack on Titan Season 2', 2017, 'tv', null, null, 12, 0, 12, 'completed', 9, '267440', [2], 'Wit Studio'],
  [694485, 'Attack on Titan Season 3', 2018, 'tv', null, null, 12, 0, 5, 'watching', null, '267440', [3], 'Wit Studio'],
  [931899, 'Attack on Titan Season 3 Part 2', 2019, 'tv', null, null, 10, 0, 0, 'plantowatch', null, '267440', [3], 'Wit Studio'],
  [831411, 'Demon Slayer: Kimetsu no Yaiba', 2019, 'tv', '10/108215c95bbe0c40c', '11/11108654def22b4f7', 26, 0, 26, 'completed', 8, '348545', [1], 'ufotable'],
  [1546285, 'Demon Slayer: Entertainment District Arc', 2021, 'tv', '11/11861097574d021bdc', '11/11911544bc2e242413', 11, 0, 11, 'completed', 9, '348545', [3], 'ufotable'],
  [38636, 'One Piece', 1999, 'tv', '15/1511453300c778c741', '87/8794026388394ac66', 1184, 12, 206, 'watching', 9, '81797', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 'Toei Animation'],
  [37089, 'Cowboy Bebop', 1998, 'tv', '36/36842f1bceb6b39', null, 26, 0, 26, 'completed', 10, '76885', [1], 'Sunrise'],
  [644079, 'Black Clover', 2017, 'tv', '68/6826054c9bd9bc91e', '80/80624745179e2cb90', 170, 0, 34, 'dropped', 5, '331753', [1], 'Studio Pierrot'],
  [2097814, 'The Apothecary Diaries', 2023, 'tv', '14/14385557862121cd29', '16/160612095d72b545c3', 24, 0, 24, 'completed', 9, '431162', [1], 'TOHO animation'],
  [2830472, 'The Apothecary Diaries Season 3 (part 1)', 2026, 'tv', '18/18738700630128cfeb', null, 12, 3, 8, 'watching', null, '431162', [3], 'TOHO animation'],
  [695799, 'The Rising of the Shield Hero', 2018, 'tv', '75/759986065421c1d79', '75/7590762834599ce33', 25, 0, 11, 'hold', 6, '353712', [1], 'Kinema Citrus'],
  [2747914, 'Blue Box', 2024, 'tv', '20/206160282754bd28a3', null, 12, 0, 0, 'plantowatch', null, '429934', [1], 'Telecom Animation Film'],
  [1043309, 'Demon Slayer: Sibling’s Bond', 2019, 'movie', '12/1299271995abee7b32', '11/11342888cf49780b82', 1, 0, 1, 'completed', 7, '374513', [], 'ufotable'],
  [1358719, 'Attack on Titan: Chronicle', 2020, 'movie', null, null, 1, 0, 0, 'plantowatch', null, '140480', [], 'Wit Studio'],
];
const EXTRA = [
  [1211265, 'Jujutsu Kaisen', 2020, 'tv', '11/11393622578cd750c3', '10/108030648258dadd46', 24, 0, 0, null, null, '377543', [1], 'MAPPA'],
  [1738291, 'Demon Slayer: Mugen Train Arc', 2021, 'tv', '12/1285113329e1dc0658', '11/11911506644ed33320', 7, 0, 0, null, null, '348545', [2], 'ufotable'],
  [670957, 'Elegant Yokai Apartment Life', 2017, 'tv', '71/71217762212a75abd', '57/5725650d649622f65', 26, 0, 0, null, null, '329827', [1], 'Shin-Ei Animation'],
];
// TV: seasons is the length of each season. Movies use only the first columns.
const TV = [
  [17465, 'Game of Thrones', 2011, '57/5742576cd8f59fcb0', '65/6517069dc223b367', [10, 10, 10, 10, 10, 10, 7, 6], 0, 73, 'completed', 8, 'HBO'],
  [1800885, 'Tulsa King', 2022, '13/13620643da6d84e5c8', '12/125252018ebb0cffc4', [9, 10, 10, 10], 4, 19, 'watching', 7, 'Paramount+'],
  [1578542, 'Only Murders in the Building', 2021, '11/1153442875894aa160', '11/115338102587534af8', [10, 10, 10, 10, 10, 10], 0, 0, 'plantowatch', null, 'Hulu'],
  [1644988, 'Abbott Elementary', 2021, '12/12971847a08c934fe2', '12/125023356c4ec828df', [13, 22, 14, 22, 22, 12], 0, 0, null, null, 'ABC'],
];
const MOVIES = [
  [53536, 'Terminator 3: Rise of the Machines', 2003, '65/6539476cfb917cac9', '97/9787416a4064866d5', 'completed', 6, 'Jonathan Mostow'],
  [656838, 'Dune', 2021, '95/95833425cbe30c87e', '19/19728625a967e77d0a', 'completed', 9, 'Denis Villeneuve'],
  [1321382, 'Dune: Part Two', 2024, '13/13998627ed34118524', '15/154230858b401eea4f', 'plantowatch', null, 'Denis Villeneuve'],
  [2604475, 'The Odyssey', 2026, '20/20233461737b3bf5ec', '20/20885407cd1bfacce4', null, null, 'Christopher Nolan'],
];
const STILLS = { '831411:1': '83/8351897a97a89d0e7', '831411:2': '83/8362c0d76f3a3a7f', '39687:1': '26/26148581d640c58b8' };
const NAMES = { '831411:1': 'Cruelty', '831411:2': 'Trainer Sakonji Urokodaki', '39687:1': 'To You, 2000 Years in the Future: The Fall of Zhiganshina (1)' };
const OP_STARTS = [1, 9, 31, 48, 61, 70, 92, 131, 144, 196, 207, 326, 382, 482, 575, 629, 747, 783, 878, 892, 1089, 1156];

const all = [...TITLES, ...EXTRA].map(([id, title, year, type, poster, fanart, total, notAired, seen, status, rating, tvdb, seasons, studio]) => ({ id, title, year, type, poster, fanart, total, notAired, seen, status, rating, tvdb, seasons, studio }));
const ids = (t) => ({ simkl: t.id, slug: '', tvdb: t.tvdb });
const day = (n) => new Date(Date.now() - n * 86400e3).toISOString();
const brief = (t) => ({ title: t.title, en_title: t.title, year: t.year, poster: t.poster, type: 'anime', anime_type: t.type, ids: ids(t) });
const byId = (id) => all.find((t) => t.id === Number(id));

const rows = () => all.filter((t) => t.status).map((t, n) => ({
  added_to_watchlist_at: day(200 - n), last_watched_at: t.seen ? day(n * 3 + 1) : null, user_rating: t.rating, status: t.status,
  watched_episodes_count: t.seen, total_episodes_count: t.total, not_aired_episodes_count: t.notAired,
  show: { title: t.title, poster: t.poster, year: t.year, ids: ids(t) }, anime_type: t.type, mapped_tvdb_seasons: t.seasons,
  seasons: [{ number: 1, episodes: Array.from({ length: t.seen }, (_, i) => ({ number: i + 1, watched_at: day(n * 3 + (t.seen - i)) })) }],
}));

const episodeList = (t) => [...regularEpisodes(t), ...(t.id === 694485 ? [{ title: 'Behind the scenes', season: 0, episode: 1, type: 'special', aired: true, img: null, date: day(900) }] : [])];
const regularEpisodes = (t) => Array.from({ length: t.total }, (_, i) => {
  const n = i + 1; const key = `${t.id}:${n}`; const start = OP_STARTS.findLastIndex((s) => s <= n);
  return {
    title: NAMES[key] || `Episode ${n}`, episode: n, type: 'episode', aired: n <= t.total - t.notAired, img: STILLS[key] || null,
    description: NAMES[key] ? 'Sample description. With your account connected, Simkl’s episode summary appears here.' : null,
    date: day((t.total - t.notAired - n) * 7), tvdb: t.id === 38636 ? { season: start + 1, episode: n - OP_STARTS[start] + 1 } : { season: t.seasons[0] || 1, episode: n },
  };
});

const detail = (t) => ({
  ...brief(t), fanart: t.fanart, status: t.notAired ? 'airing' : 'ended', total_episodes: t.total, runtime: t.type === 'movie' ? 60 : 24,
  studios: [{ name: t.studio }], genres: ['Action', 'Adventure'], mapped_tvdb_seasons: t.seasons,
  overview: 'Sample overview. With your account connected, Simkl’s description of the show appears here.', ratings: { simkl: { rating: 8.4 } },
  users_recommendations: [byId(1211265), byId(2747914), byId(37089)].filter((r) => r !== t).map((r, i) => ({ ...brief(r), users_percent: `${24 - i * 6}%` })),
  similar: [brief(byId(670957))],
  relations: t.tvdb === '348545' ? [{ ...brief(byId(1738291)), relation_type: 'sequel' }, { ...brief(byId(1043309)), relation_type: 'summary' }] : [],
});

const tvs = TV.map(([id, title, year, poster, fanart, lengths, notAired, seen, status, rating, network]) => ({ id, title, year, poster, fanart, lengths, notAired, seen, status, rating, network, total: lengths.reduce((a, b) => a + b) }));
const films = MOVIES.map(([id, title, year, poster, fanart, status, rating, director]) => ({ id, title, year, poster, fanart, status, rating, director }));
const card = (t, type) => ({ title: t.title, year: t.year, poster: t.poster, type, ids: { simkl: t.id, slug: '' } });
const tvEpisodes = (t) => t.lengths.flatMap((n, s) => Array.from({ length: n }, (_, i) => ({ season: s + 1, episode: i + 1 })))
  .map((e, i) => ({ ...e, title: `Episode ${e.episode}`, type: 'episode', aired: i < t.total - t.notAired, img: null, description: null, date: day((t.total - t.notAired - i) * 7) }));
const tvRows = () => tvs.filter((t) => t.status).map((t) => {
  const eps = tvEpisodes(t); const next = eps[t.seen];
  return {
    added_to_watchlist_at: day(300), last_watched_at: t.seen ? day(4) : null, user_rating: t.rating, status: t.status,
    watched_episodes_count: t.seen, total_episodes_count: t.total, not_aired_episodes_count: t.notAired,
    next_to_watch: next?.aired ? `S${String(next.season).padStart(2, '0')}E${String(next.episode).padStart(2, '0')}` : null,
    show: card(t), seasons: t.lengths.map((_, s) => ({ number: s + 1, episodes: eps.slice(0, t.seen).filter((e) => e.season === s + 1).map((e) => ({ number: e.episode, watched_at: day(4) })) })),
  };
});
const filmRows = () => films.filter((t) => t.status).map((t) => ({ added_to_watchlist_at: day(90), last_watched_at: t.status === 'completed' ? day(30) : null, user_rating: t.rating, status: t.status, movie: card(t) }));
function other(path) {
  const id = Number(path.split('/').pop()); const tv = path.startsWith('/tv/');
  const t = (tv ? tvs : films).find((x) => x.id === id);
  if (path.startsWith('/tv/episodes/')) return t ? tvEpisodes(t) : [];
  return t ? {
    ...card(t, tv ? 'show' : 'movie'), fanart: t.fanart, genres: ['Drama'], runtime: tv ? 45 : 140, network: t.network, director: t.director,
    overview: 'Sample overview. With your account connected, Simkl’s description appears here.', ratings: { simkl: { rating: 8.2 } },
    ...(tv ? { status: t.notAired ? 'airing' : 'ended', total_episodes: t.total } : { released: `${t.year}-03-01` }),
    users_recommendations: (tv ? tvs : films).filter((x) => x !== t).map((x) => ({ ...card(x, tv ? 'tv' : 'movie'), users_percent: '20%' })), similar: [],
  } : [];
}

export async function mock(path, { body }) {
  await new Promise((r) => setTimeout(r, 120));
  if (path === '/sync/activities') return { all: 'demo', anime: {} };
  if (path === '/sync/all-items/shows') return { shows: tvRows() };
  if (path === '/sync/all-items/movies') return { movies: filmRows() };
  if (path.startsWith('/sync/all-items')) return { anime: rows() };
  if (path.startsWith('/ratings/')) {
    const list = { '/ratings/anime': all, '/ratings/tv': tvs, '/ratings/movies': films }[path];
    return list.map((t, i) => ({ id: t.id, simkl: { rating: 7.1 + (i % 9) / 4, votes: 100 } }));
  }
  if (body) return { added: {}, not_found: {} };
  if (path === '/trending/tv' || path === '/trending/movie') return (path.endsWith('tv') ? tvs : films).map((t) => ({ ...card(t), ids: { simkl_id: t.id }, genres: ['Drama'] }));
  if (path.startsWith('/tv/') || path.startsWith('/movies/')) return other(path);
  if (path === '/trending/anime') return all.filter((t) => t.poster).map((t) => ({ ...brief(t), ids: { simkl_id: t.id, tvdb: t.tvdb }, genres: ['Action', 'Fantasy'] }));
  const t = byId(path.split('/').pop());
  return path.startsWith('/anime/episodes/') ? (t ? episodeList(t) : []) : (t ? detail(t) : []);
}
