(() => {
  const api = window.fermata;
  if (!api || window.__fermataArd) return;
  window.__fermataArd = true;

  const ITEM = 'https://api.ardmediathek.de/page-gateway/pages/ard/item';
  const SEASON = 'https://api.ardmediathek.de/page-gateway/widgets/ard/asset';
  const PLAY = '.ardplayer-button-playpause';
  const HLS = 'application/vnd.apple.mpegurl';

  const idOf = () => location.pathname.match(/^\/(?:[^/]+\/)?(?:player|live|video)\/(?:[^?#]+\/)?([a-zA-Z0-9]+)\/?$/)?.[1];
  const abs = u => new URL(u, 'https://www.ardmediathek.de/').href;
  const json = url => fetch(url).then(r => {
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  });
  const seasonOf = title => title.match(/\(S(\d+)\/E(\d+)\)/);

  const cache = new Map();
  const item = id => {
    if (!cache.has(id)) {
      const p = json(`${ITEM}/${id}?devicetype=pc&embedded=true`).then(d => {
        const w = d.widgets?.find(x => x.type === 'player_ondemand' || x.type === 'player_live');
        if (!w) throw new Error('No player widget');
        return w;
      });
      p.catch(() => cache.delete(id));
      cache.set(id, p);
    }
    return cache.get(id);
  };

  const streamOf = w => {
    const media = w.mediaCollection?.embedded?.streams?.find(s => s.kind === 'main')?.media ?? [];
    const std = media.filter(m => m.audios?.[0]?.kind === 'standard');
    const hls = std.find(m => m.mimeType === HLS);
    const mp4 = std.filter(m => m.mimeType === 'video/mp4').sort((a, b) => (b.maxVResolutionPx ?? 0) - (a.maxVResolutionPx ?? 0))[0];
    return (hls ?? mp4)?.url;
  };

  const entry = w => {
    const show = w.show;
    const title = w.title ?? '';
    const series = show?.title && show.coreAssetType !== 'SINGLE' && !title.startsWith(show.title);
    const url = w.blockedByFsk ? null : streamOf(w);
    const art = w.mediaCollection?.embedded?.meta?.images?.[0]?.url ?? w.image?.src?.replace('{width}', '960');
    const subtitles = (w.mediaCollection?.embedded?.subtitles ?? []).flatMap(s => {
      const u = s.sources?.find(x => x.kind === 'webvtt')?.url;
      return u ? [{ url: abs(u), lang: s.languageCode ?? '', label: s.kind }] : [];
    });
    return {
      id: w.id,
      url: url ? abs(url) : null,
      title: series ? `${show.title} · ${title}` : title,
      artwork: art ? abs(art) : null,
      subtitles,
      ...(w.type === 'player_live' && { live: true }),
    };
  };

  const epOf = t => {
    const m = seasonOf(t.longTitle ?? t.mediumTitle ?? '');
    return m ? [+m[1], +m[2]] : [0, 0];
  };

  const playlist = async w => {
    const show = w.show;
    if (!show?.id || show.coreAssetType === 'SINGLE') return;
    const seasons = show.availableSeasons ?? [];
    const season = seasonOf(w.title ?? '')?.[1] ?? (seasons.length === 1 ? seasons[0] : null);
    if (season == null) return;
    const d = await json(`${SEASON}/${show.id}?pageNumber=0&pageSize=100&embedded=true&seasoned=true&seasonNumber=${season}&withAudiodescription=false&withOriginalversion=false&withOriginalWithSubtitle=false&single=false`);
    const ids = (d.teasers ?? [])
      .filter(t => t.coreAssetType === 'EPISODE' && t.links?.target?.id)
      .sort((a, b) => {
        const [sa, ea] = epOf(a);
        const [sb, eb] = epOf(b);
        return sa - sb || ea - eb;
      })
      .map(t => t.links.target.id);
    const i = ids.indexOf(w.id);
    if (i < 0) return;
    const res = await Promise.allSettled(ids.slice(Math.max(0, i - 10), i + 11).map(item));
    const list = res.filter(r => r.status === 'fulfilled').map(r => entry(r.value)).filter(e => e.url);
    return list.length > 1 && list.some(e => e.id === w.id) ? list : undefined;
  };

  let busy = null;
  const start = async id => {
    if (busy?.id === id) return;
    const request = { id };
    busy = request;
    try {
      const w = await item(id);
      if (busy !== request) return;
      const e = entry(w);
      if (!e.url) {
        api.log.e('No video url', id, 'blockedByFsk', w.blockedByFsk);
        return api.notify(w.blockedByFsk ? 'Video blocked (FSK)' : 'Video unavailable', { error: true });
      }
      document.querySelectorAll('.ardplayer video').forEach(v => v.pause());
      const list = await playlist(w).catch(err => api.log.w('Playlist failed:', err)) ?? [e];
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

  const playerId = t => t instanceof Element && t.closest('.ardplayer') && (!t.closest('.ardplayer-footer') || t.closest(PLAY)) ? idOf() : undefined;

  const swallow = e => {
    const id = playerId(e.target);
    if (!id) return;
    e.stopImmediatePropagation();
    if (e.type !== 'click') return;
    e.preventDefault();
    start(id);
  };
  ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click']
    .forEach(type => document.addEventListener(type, swallow, true));

  // Autoplay and buttons outside the player start the page video without a click; not on a page the user has not touched:
  // the page reopened on start would restart its video.
  document.addEventListener('play', e => {
    const v = e.target;
    const id = v instanceof HTMLVideoElement && v.closest('.ardplayer') && idOf();
    if (!id) return;
    v.pause();
    if (navigator.userActivation?.hasBeenActive !== false) start(id);
  }, true);

  api.download.source(async () => {
    const id = idOf();
    if (!id) return null;
    const e = entry(await item(id));
    return e.url ? e : null;
  });
})();
