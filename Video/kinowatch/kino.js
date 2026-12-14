(() => {
  const api = window.fermata;
  if (!api || window.__fermataKino) return;
  window.__fermataKino = true;

  // Browsers without H.264/AAC (desktop CEF) fail the page player with "unsupported format".
  // Playback is handed off anyway, so pretend support and keep media errors from the page.
  const ms = window.MediaSource;
  if (!ms?.isTypeSupported('video/mp4; codecs="avc1.640028,mp4a.40.2"')) {
    if (ms) {
      const supported = ms.isTypeSupported.bind(ms);
      ms.isTypeSupported = type => /avc1|mp4a/.test(type) || supported(type);
    }
    const swallow = e => {
      const t = e.target;
      if (t instanceof HTMLMediaElement || t?.closest?.('media-player')) e.stopImmediatePropagation();
    };
    ['error', 'media-error', 'hls-error'].forEach(type => window.addEventListener(type, swallow, true));
  }

  const abs = u => typeof u === 'string' && u ? new URL(u, location.href).href : null;
  const firstUrl = urls => urls.map(abs).find(u => u && !u.startsWith('blob:'));
  const playlist = () => Array.isArray(window.PLAYER_PLAYLIST) ? window.PLAYER_PLAYLIST : [];

  const entryOf = src => {
    const list = playlist();
    if (src) return list.find(e => abs(e.manifest) === src) || list.find(e => e.media_id != null && src.includes(`/${e.media_id}.m3u8`));
    const ep = location.pathname.match(/\/s(\d+)e(\d+)$/);
    return (ep && list.find(e => e.season == ep[1] && e.episode == ep[2])) || list[0];
  };

  const keyOf = entry => {
    if (entry?.season > 0 && entry.episode != null && window.PLAYER_ITEM_ID) return `/item/view/${window.PLAYER_ITEM_ID}/s${entry.season}e${entry.episode}`;
    if (/^\/item\/view\/\d+\/s\d+e\d+$/.test(location.pathname)) return location.pathname;
    return window.PLAYER_ITEM_ID ? `/item/view/${window.PLAYER_ITEM_ID}` : null;
  };

  const titleOf = entry => {
    if (!entry || !entry.title) return document.title;
    return entry.season > 0 ? `${entry.title} · S${entry.season}E${entry.episode} ${entry.episode_title || ''}`.trim() : entry.title;
  };

  const item = e => ({
    id: keyOf(e),
    url: abs(e.manifest),
    title: titleOf(e),
    artwork: abs(e.poster),
    data: { mediaId: e.media_id },
  });

  const play = (items, cur) => {
    if (!cur.url) {
      api.log.w('No video url');
      return false;
    }
    api.player.play(items, { index: items.indexOf(cur) }).catch(err => {
      api.log.e('Play failed:', cur.url, err);
      api.notify(`Play failed: ${err.message ?? err}`, { error: true });
    });
    return true;
  };

  const mainOf = shell => {
    const mp = shell.querySelector('media-player');
    const video = mp?.querySelector('video');
    const src = firstUrl([typeof mp?.src === 'string' ? mp.src : mp?.src?.src, video?.currentSrc, entryOf(null)?.manifest]);
    const entry = entryOf(src) ?? entryOf(null) ?? {};
    return { video, src, entry };
  };

  const playMain = shell => {
    const { video, src, entry } = mainOf(shell);
    const list = playlist();
    const cur = { ...item(entry), id: keyOf(entry) ?? location.pathname, url: src };
    const items = list.length > 1 ? list.map(e => e === entry ? cur : item(e)).filter(i => i.id && i.url) : [];
    if (!play(items.includes(cur) ? items : [cur], cur)) return false;
    video?.pause();
    return true;
  };

  const source = () => {
    const shell = document.querySelector('.player-shell');
    if (!shell) return null;
    const { src, entry } = mainOf(shell);
    return src ? { id: keyOf(entry) ?? src, url: src, title: titleOf(entry) } : null;
  };

  let last = source()?.url;
  api.download.source(source);
  // The player comes and goes without a page load; registering again makes the app probe it.
  let timer = null;
  new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      const url = source()?.url;
      if (url === last) return;
      last = url;
      api.download.source(source);
    }, 200);
  // The document: at document start (CEF) there is no documentElement yet.
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });

  // Not a playlist item: no data, so no progress is synced for it.
  const playTrailer = video => {
    const vjs = window.videojs?.getPlayer?.(video.closest('.video-js') ?? video);
    const src = firstUrl([
      vjs?.currentSource?.()?.src,
      ...(vjs?.currentSources?.() ?? []).map(s => s.src),
      video?.currentSrc,
      video?.getAttribute('src'),
      ...[...(video?.querySelectorAll('source') ?? [])].map(s => s.src),
    ]);
    const cur = { id: src && new URL(src).pathname, url: src, title: document.title, artwork: video.poster || null };
    if (play([cur], cur)) video.pause();
  };

  // The trailer may be started by page buttons outside the player, so catch the play itself; its autoplay on a page the
  // user has not touched, e.g. reopened on start, is only stopped.
  document.addEventListener('play', e => {
    const video = e.target;
    if (!(video instanceof HTMLVideoElement) || video.closest('.player-shell')) return;
    if (navigator.userActivation?.hasBeenActive === false) video.pause();
    else playTrailer(video);
  }, true);

  const PLAY = '#centerPlayBtn, .desktop-play-btn, .btn-play';
  const SKIP = '.player-bottom, .control-button, .gesture-zone, .error-overlay, .close-btn, .playlist-item, .season-item';
  document.addEventListener('click', e => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    const shell = t.closest('.player-shell');
    const handled = shell && (t.closest(PLAY) || !t.closest(SKIP)) && playMain(shell);
    if (!handled) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  const post = (path, params) => {
    const param = document.querySelector('meta[name="csrf-param"]')?.content;
    const token = document.querySelector('meta[name="csrf-token"]')?.content;
    if (!param || !token) return Promise.reject(new Error('No CSRF token'));
    const body = new URLSearchParams({ ...params, [param]: token });
    return fetch(path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-CSRF-Token': token },
      body,
      keepalive: true,
    }).then(r => { if (!r.ok) throw new Error(`${path}: ${r.status}`); });
  };

  const watched = new Set();
  const sync = ({ positionMs, durationMs, data }) => {
    const t = Math.floor(positionMs / 1000);
    const mediaId = data?.mediaId;
    if (t <= 0 || !mediaId) return Promise.resolve();
    return post('/item/media-marktime', { media_id: mediaId, time: t })
      .then(() => {
        if (!(durationMs > 0 && positionMs >= 0.9 * durationMs) || watched.has(mediaId)) return;
        watched.add(mediaId);
        return post('/item/update-watching', { media_id: mediaId, c: 1 }).catch(err => {
          watched.delete(mediaId);
          throw err;
        });
      })
      .catch(err => api.log.w('Progress sync failed:', err));
  };

  api.player.on('progress', sync);

  // Opens the next episode only while the stopped one is still shown.
  api.player.on('stopped', e => {
    sync(e).then(() => {
      if (e.data?.mediaId && e.next?.startsWith('/') && location.pathname === e.id) location.assign(e.next);
    });
  });

  const loaded = new Promise(r => document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', r, { once: true }) : r());
  const text = el => el?.textContent.replace(/\s+/g, ' ').trim() || undefined;

  // Fermata reopens the last page of the addon and resumes the last video with the manifest URL it saved, which
  // kino.watch signs for a day and for the IP it was issued to: a day later, or in the car on another network, the
  // resume fails with 403. When the page of the last played video opens without a user gesture and Fermata does not
  // play that video within a few seconds, it is played with the fresh URL of the page, at the saved position.
  const RESUME_WAIT = 5000;
  const playing = new Set();
  api.player.on('progress', e => { if (e?.id) playing.add(e.id); });
  const resumeOnOpen = async () => {
    if (navigator.userActivation?.hasBeenActive || !api.library?.recent) return;
    const opened = Date.now();
    await loaded;
    let shell = null;
    for (let i = 0; i < 20 && !(shell = document.querySelector('.player-shell')); i++) await new Promise(r => setTimeout(r, 500));
    const main = shell && mainOf(shell);
    const key = main?.src && keyOf(main.entry);
    if (!key) return;
    const recent = await api.library.recent().catch(() => []);
    const last = (Array.isArray(recent) ? recent : []).reduce((a, r) => (!a || (r?.time ?? 0) > (a.time ?? 0) ? r : a), null);
    if (last?.id !== key) return;
    await new Promise(r => setTimeout(r, Math.max(0, opened + RESUME_WAIT - Date.now())));
    if (playing.has(key) || navigator.userActivation?.hasBeenActive) return;
    api.log.i('Resuming the last video with a fresh URL:', key);
    playMain(shell);
  };
  if (/^\/item\/view\//.test(location.pathname)) resumeOnOpen().catch(err => api.log.w('Resume on open failed:', err));

  // Tool calls are delivered to a hidden page at the tool url, possibly before the DOM is parsed.
  const toolPage = async () => {
    await loaded;
    if (location.pathname.startsWith('/user/login')) throw new Error('Not logged in to kino.watch');
  };

  const results = (doc, base) => [...doc.querySelectorAll('a[href*="/item/view/"]:has(img)')].map(a => ({
    id: new URL(a.getAttribute('href'), base).pathname.match(/\/item\/view\/(\d+)/)?.[1],
    title: text(a.querySelector('.kp-poster-title')) || a.querySelector('img').alt.trim() || text(a),
    original: text(a.querySelector('.kp-poster-sub')),
    ratings: Object.fromEntries([...a.querySelectorAll('.kp-rating-pill')].flatMap(p => {
      const k = p.querySelector('.kp-mark')?.className.match(/kp-mark-(\w+)/)?.[1];
      return k ? [[k, parseFloat(p.lastChild.textContent)]] : [];
    })),
    flags: [...a.querySelectorAll('.kp-flag')].map(text),
  })).filter(i => i.id);

  // A select value by its code or name, else by a unique part of the name.
  const option = (sel, v) => {
    const s = String(v).trim().toLowerCase();
    const opts = [...sel.options];
    const part = opts.filter(o => o.text.toLowerCase().includes(s));
    const o = opts.find(o => o.value.toLowerCase() === s || o.text.trim().toLowerCase() === s) ?? (part.length === 1 ? part[0] : null);
    if (!o) throw new Error(`No unique ${sel.name} "${v}", options: ${(part.length ? part : opts).map(o => o.text.trim()).join(', ')}`);
    return o.value;
  };

  // Mirrors the catalog filter form #kpFilters of the page at /{type}.
  api.tools.handle('catalog', async ({ type, page, ...filters }, { signal }) => {
    await toolPage();
    const form = document.getElementById('kpFilters');
    const q = new URLSearchParams(page > 1 ? { page } : {});
    Object.entries(filters).forEach(([k, v]) => {
      if (v == null || v === false) return;
      const [name, val] = k === 'quality' ? [v, true] : [k, v];
      const el = form?.elements.namedItem(name);
      if (!el) throw new Error(`${k} is not supported by ${type}`);
      if (el instanceof HTMLSelectElement) return q.set(name, option(el, val));
      if (el.type === 'checkbox') return q.set(name, el.value);
      // A from-to pair joined as "from;to" by the page on submit; an empty bound is the input min/max.
      const [from, to] = ['from', 'to'].map(r => form.querySelector(`[data-kp-pair="${name}"][data-kp-role="${r}"]`));
      const [a, b] = typeof val === 'object' ? [val.from, val.to] : [val, val];
      q.set(name, `${a ?? from.min};${b ?? to.max}`);
    });
    let doc = document;
    if (q.toString()) {
      const r = await fetch(`${location.pathname}?${q}`, { signal });
      if (!r.ok) throw new Error(`kino.watch: ${r.status}`);
      doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    }
    return { pages: +(doc.querySelector('.pagination .last a')?.dataset.page ?? 0) + 1, items: results(doc, location.href) };
  });

  api.tools.handle('search', async () => {
    await toolPage();
    return results(document, location.href);
  });

  if (location.pathname !== '/') return;

  // Home markup is behind login, so rows are found heuristically: a heading whose nearest container has ≥ 3 image links.
  const HEAD = 'h2, h3';
  const cardsOf = box => [...box.querySelectorAll('a[href]')].filter(a => a.querySelector('img') && new URL(a.href).origin === location.origin);
  const sectionOf = h => {
    for (let box = h.parentElement; box && box !== document.body; box = box.parentElement) {
      if (box.querySelectorAll(HEAD).length > 1) return [];
      const cards = cardsOf(box);
      if (cards.length >= 3) return cards;
    }
    return [];
  };

  const slug = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

  const card = a => {
    const img = a.querySelector('img');
    const url = new URL(a.href, location.href);
    return {
      id: url.pathname.match(/\/item\/view\/(\d+)/)?.[1] ?? url.pathname,
      title: img.alt.trim() || a.title || text(a),
      link: url.href,
      artwork: abs(img.dataset.src || (img.dataset.srcset || img.getAttribute('srcset'))?.split(/[\s,]+/)[0] || img.src),
      description: text(a.querySelector('[class*="meta"], [class*="year"], [class*="genre"], [class*="info"]')),
    };
  };

  const scrape = () => [...document.querySelectorAll(HEAD)]
    .map(h => ({ id: slug(h.textContent), title: text(h), items: sectionOf(h).map(card) }))
    .filter(c => c.id && c.title && c.items.length)
    .slice(0, 5);

  const until = Date.now() + 15000;
  const publish = () => {
    const channels = scrape();
    // Nothing found (login wall, late render, layout change) must never wipe existing rows.
    if (channels.length) api.home.set(channels).catch(err => api.log.w('Home rows failed:', err));
    else if (Date.now() < until) setTimeout(publish, 1000);
  };
  loaded.then(publish);
})();
