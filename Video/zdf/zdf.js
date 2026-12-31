(() => {
  const api = window.fermata;
  if (!api || window.__fermataZdf) return;
  window.__fermataZdf = true;

  const API = 'https://api.zdf.de';
  const TOKEN = 'https://zdf-prod-futura.zdf.de/mediathekV2/token';
  const PLAYER = '[data-testid="player"]';
  const HERO = 'a[data-testid="hero"][href]';
  const HLS = 'h264_aac_ts_http_m3u8_http';
  const MP4 = 'h264_aac_mp4_http_na_na';
  const QUALITY = ['fhd', 'hd', 'veryhigh', 'high', 'med', 'low'];
  const VIDEO = 'canonical title availability { fskBlocked } teaser { image { list } } episodeInfo { seasonNumber episodeNumber } currentMedia { nodes { ptmdTemplate ... on VodMedia { vodMediaType } } }';
  const BY_CANONICAL = `query VideoByCanonical($canonical: String!) { videoByCanonical(canonical: $canonical) { ${VIDEO} smartCollection { canonical title } } }`;
  const SEASON = `query Season($canonical: String!, $seasonIndex: Int, $after: Cursor) { smartCollectionByCanonical(canonical: $canonical) { ... on ISeriesSmartCollection { seasons(first: 1, offset: $seasonIndex) { nodes { number episodes(first: 100, after: $after) { nodes { ${VIDEO} } pageInfo { hasNextPage endCursor } } } } } } }`;

  const idOf = p => p.match(/^\/(?:video|play)\/(?:[^/]+\/)+([^/?#]+)\/?$/)?.[1];
  const json = (url, opts) => fetch(url, opts).then(r => {
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  });

  let tok = null;
  let exp = 0;
  const token = () => {
    if (!tok || Date.now() > exp) {
      exp = Infinity;
      tok = json(TOKEN).then(d => {
        exp = Number.isFinite(d.expires) ? d.expires * 1000 - 60000 : Date.now() + 600000;
        return `${d.type} ${d.token}`;
      });
      tok.catch(() => tok = null);
    }
    return tok;
  };

  const gql = async (operationName, query, variables) => {
    const d = await json(`${API}/graphql`, {
      method: 'POST',
      headers: { 'Api-Auth': await token(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationName, query, variables }),
    });
    if (d.errors) throw new Error(`${operationName}: ${d.errors[0]?.message}`);
    return d.data;
  };

  const cached = (map, key, load) => {
    if (!map.has(key)) {
      if (map.size >= 200) map.delete(map.keys().next().value);
      const p = load();
      p.catch(() => map.delete(key));
      map.set(key, p);
    }
    return map.get(key);
  };

  const videos = new Map();
  const video = c => cached(videos, c, async () => {
    const v = (await gql('VideoByCanonical', BY_CANONICAL, { canonical: c })).videoByCanonical;
    if (!v) throw new Error('No video');
    return v;
  });

  const streams = new Map();
  const stream = t => cached(streams, t, async () => {
    const d = await json(API + t.replace('{playerId}', 'android_native_6'), { headers: { 'Api-Auth': await token() } });
    const fs = d.priorityList?.flatMap(p => p.formitaeten ?? []) ?? [];
    const uri = q => {
      const ts = q.audio?.tracks?.filter(t => t.class === 'main') ?? [];
      return (ts.find(t => t.language === 'deu') ?? ts[0])?.uri;
    };
    const qs = type => fs.filter(f => f.type === type).flatMap(f => f.qualities ?? []);
    const hls = qs(HLS).find(q => q.quality === 'auto' && uri(q));
    const mp4 = qs(MP4).filter(q => QUALITY.includes(q.quality) && uri(q))
      .sort((a, b) => QUALITY.indexOf(a.quality) - QUALITY.indexOf(b.quality))[0];
    const url = uri(hls ?? mp4 ?? {});
    if (!url) throw new Error('No stream');
    const subtitles = (d.captions ?? []).filter(c => c.format === 'webvtt' && c.uri)
      .map(c => ({ url: c.uri, lang: c.language ?? '', label: c.class }));
    return { url, subtitles };
  });

  const art = list => {
    const dims = Object.entries(list ?? {})
      .map(([k, u]) => [...(k.match(/^dim(\d+)x(\d+)$/)?.slice(1).map(Number) ?? []), u])
      .filter(([w, h]) => w >= h)
      .sort((a, b) => a[0] - b[0]);
    return (dims.find(([w]) => w >= 768) ?? dims.at(-1))?.[2] ?? null;
  };

  const entry = async (v, series = v.smartCollection) => {
    const title = v.title ?? '';
    const ep = series?.title && v.episodeInfo && !title.startsWith(series.title);
    // The sign language version (DGS) may come first.
    const media = v.currentMedia?.nodes ?? [];
    const t = (media.find(m => m.vodMediaType === 'DEFAULT') ?? media[0])?.ptmdTemplate;
    const s = v.availability?.fskBlocked || !t ? null : await stream(t);
    return {
      id: v.canonical,
      url: s?.url ?? null,
      title: ep ? `${series.title} · ${title}` : title,
      artwork: art(v.teaser?.image?.list),
      subtitles: s?.subtitles,
    };
  };

  const playlist = async v => {
    const series = v.smartCollection;
    const season = v.episodeInfo?.seasonNumber;
    if (season == null || !series?.canonical) return;
    const page = async (seasonIndex, after) => (await gql('Season', SEASON, { canonical: series.canonical, seasonIndex, after }))
      .smartCollectionByCanonical?.seasons?.nodes?.[0];
    let i = 0;
    let s;
    while ((s = await page(i))?.number !== season) {
      if (!s) return;
      i++;
    }
    const eps = [...s.episodes.nodes];
    for (let p = s.episodes.pageInfo; p.hasNextPage;) {
      const n = (await page(i, p.endCursor)).episodes;
      eps.push(...n.nodes);
      p = n.pageInfo;
    }
    const ord = e => [e.episodeInfo?.seasonNumber ?? 0, e.episodeInfo?.episodeNumber ?? 0];
    eps.sort((a, b) => {
      const [sa, ea] = ord(a);
      const [sb, eb] = ord(b);
      return sa - sb || ea - eb;
    });
    const at = eps.findIndex(e => e.canonical === v.canonical);
    if (at < 0) return;
    const res = await Promise.allSettled(eps.slice(Math.max(0, at - 10), at + 11).map(e => entry(e, series)));
    const list = res.filter(r => r.status === 'fulfilled').map(r => r.value).filter(e => e.url);
    return list.length > 1 && list.some(e => e.id === v.canonical) ? list : undefined;
  };

  let busy = null;
  const start = async id => {
    if (busy?.id === id) return;
    const request = { id };
    busy = request;
    try {
      const v = await video(id);
      if (busy !== request) return;
      const e = await entry(v);
      if (busy !== request) return;
      if (!e.url) {
        api.log.e('No video url', id, 'fskBlocked', v.availability?.fskBlocked);
        return api.notify(v.availability?.fskBlocked ? 'Video blocked (FSK)' : 'Video unavailable', { error: true });
      }
      document.querySelectorAll(`${PLAYER} video`).forEach(p => p.pause());
      const list = await playlist(v).catch(err => api.log.w('Playlist failed:', err)) ?? [e];
      if (busy !== request) return;
      await api.player.play(list, { index: list.findIndex(x => x.id === e.id) }).catch(err => {
        if (busy !== request) return;
        api.log.e('Play failed:', e.url, err);
        api.notify(`Play failed: ${err.message ?? err}`, { error: true });
      });
    } catch (err) {
      if (busy !== request) return;
      api.log.e('Start failed:', id, err);
      api.notify(`Start failed: ${err.message ?? err}`, { error: true });
    } finally {
      if (busy === request) busy = null;
    }
  };

  // The web player is never used, so every event inside it is swallowed.
  const swallow = e => {
    const t = e.target instanceof Element && e.target.closest(`${PLAYER}, ${HERO}`);
    const id = t && idOf(t.matches(PLAYER) ? location.pathname : new URL(t.href).pathname);
    if (!id) return;
    e.stopImmediatePropagation();
    if (e.type !== 'click') return;
    e.preventDefault();
    start(id);
  };
  ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click']
    .forEach(type => document.addEventListener(type, swallow, true));

  // Not the autoplay of a page the user has not touched: the page reopened on start would restart its video.
  document.addEventListener('play', e => {
    const v = e.target;
    const id = v instanceof HTMLVideoElement && v.closest(PLAYER) && idOf(location.pathname);
    if (!id) return;
    v.pause();
    if (navigator.userActivation?.hasBeenActive !== false) start(id);
  }, true);

  // The video of the page, else of its hero.
  api.download.source(async () => {
    const hero = document.querySelector(HERO);
    const id = idOf(location.pathname) ?? (hero && idOf(new URL(hero.href).pathname));
    if (!id) return null;
    const e = await entry(await video(id));
    return e.url ? e : null;
  });
})();
