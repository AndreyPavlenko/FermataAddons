(() => {
  const api = window.fermata;
  if (!api || window.__fermataVk) return;
  window.__fermataVk = true;

  let settings = {};
  const native = () => settings.nativePlayer !== false;
  const isVkVideo = /(^|\.)vkvideo\.ru$/.test(location.hostname);
  const isLogin = /^(id|login|oauth)\.vk\.(ru|com)$/.test(location.hostname);
  const topFrame = window.top === window;

  // --- Dark theme ---------------------------------------------------------------------------------------------------
  // The site carries both VKUI schemes in its styles, the dark one under [scheme="space_gray"] and .vkui--*--dark. The
  // page is left alone (rewriting its classes fights its rendering); a style of ours repeats the dark rules under the
  // light selectors, after the site's own, so the light parts of the page take the dark values.
  const DARK = /\[scheme="space_gray"\]|\.vkui--\w+--dark\b/;
  const toLight = sel => sel.replace(/\[scheme="space_gray"\]/g, '[scheme="bright_light"]').replace(/\.vkui--(\w+)--dark\b/g, '.vkui--$1--light');
  // Commas of a selector list, not those inside :is(), :where(), :not() or attribute values.
  const splitList = text => {
    const parts = [];
    let depth = 0;
    let quote = null;
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quote) { if (c === quote) quote = null; continue; }
      if (c === '"' || c === "'") quote = c;
      else if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') depth--;
      else if (c === ',' && depth === 0) { parts.push(text.slice(start, i).trim()); start = i + 1; }
    }
    parts.push(text.slice(start).trim());
    return parts;
  };
  // A dark scheme inside :not() means the light one: such selectors are left out.
  const darkSelector = sel => DARK.test(sel) && !/:not\([^)]*(\[scheme="space_gray"\]|\.vkui--\w+--dark)/.test(sel);
  const darkRules = (rules, out) => {
    for (const r of rules) {
      if (r instanceof CSSStyleRule) {
        const sel = splitList(r.selectorText).filter(darkSelector).map(toLight);
        if (sel.length) out.push(`${sel.join(', ')} { ${r.style.cssText} }`);
      } else if (r.cssRules) {
        // @media, @supports, @container, @layer, @scope: the same prelude around the dark rules inside.
        const inner = [];
        darkRules(r.cssRules, inner);
        if (inner.length) out.push(`${r.cssText.slice(0, r.cssText.indexOf('{')).trim()} { ${inner.join('\n')} }`);
      }
    }
  };
  const darkOf = (rules, media) => {
    const out = [];
    darkRules(rules, out);
    const css = out.join('\n');
    return css && media && media !== 'all' ? `@media ${media} { ${css} }` : css;
  };
  // Most site styles come from another host (st*.vkvideo.ru), whose rules the page may not read; it serves them with
  // CORS, so they are fetched (without cookies) and parsed once. Relative url() values are made absolute first, as the
  // rules end up in a style of this page.
  const remote = new Map();
  const absolute = (text, base) => text.replace(/url\(\s*(['"]?)(?!data:|[a-z]+:|\/\/|#)([^'")]+)\1\s*\)/gi,
    (m, q, u) => `url("${new URL(u, base).href}")`);
  const darkOfSheet = ss => {
    if (ss.disabled) return '';
    try {
      return darkOf(ss.cssRules, ss.media.mediaText);
    } catch (e) { /* another origin */ }
    const href = ss.href;
    if (!href) return '';
    if (remote.has(href)) return remote.get(href);
    remote.set(href, '');
    fetch(href, { mode: 'cors', credentials: 'omit' })
      .then(r => r.ok ? r.text() : Promise.reject(new Error(`${r.status}`)))
      .then(text => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(absolute(text, href));
        remote.set(href, darkOf(sheet.cssRules, ss.media.mediaText));
        scheduleDark();
      })
      .catch(err => api.log.w('Dark theme: no styles of', new URL(href).host, err?.message ?? err));
    return '';
  };
  let darkStyle = null;
  let darkTimer = null;
  const isStyle = n => n.localName === 'style' || (n.localName === 'link' && /stylesheet/i.test(n.rel));
  const buildDark = () => {
    darkTimer = null;
    if (!darkStyle) return;
    const out = [];
    for (const ss of document.styleSheets) if (ss.ownerNode !== darkStyle) out.push(darkOfSheet(ss));
    out.push('html { background: #0a0a0a !important; color-scheme: dark; }');
    const css = out.filter(Boolean).join('\n');
    if (darkStyle.textContent !== css) darkStyle.textContent = css;
    // After the site's styles.
    const root = document.head || document.documentElement;
    let after = darkStyle.nextElementSibling;
    while (after && !isStyle(after)) after = after.nextElementSibling;
    if (root && (darkStyle.parentNode !== root || after)) root.appendChild(darkStyle);
  };
  const scheduleDark = () => { if (darkStyle && !darkTimer) darkTimer = setTimeout(buildDark, 150); };
  const theme = () => {
    if (!isVkVideo) return;
    const t = settings.theme || 'fermata';
    const want = t === 'dark' || (t === 'fermata' && !!api.info?.dark);
    if (want === !!darkStyle) return;
    if (!want) {
      darkStyle.remove();
      darkStyle = null;
      return;
    }
    darkStyle = document.createElement('style');
    darkStyle.id = 'fermata-vk-dark';
    buildDark();
  };
  if (isVkVideo) {
    // New site styles (chunks of the single-page app) come with their rules later.
    document.addEventListener('load', e => { if (isStyle(e.target)) scheduleDark(); }, true);
    document.addEventListener('DOMContentLoaded', scheduleDark);
    new MutationObserver(ms => {
      if (darkStyle && ms.some(m => [...m.addedNodes].some(n => n !== darkStyle && isStyle(n)))) scheduleDark();
    }).observe(document, { childList: true, subtree: true });
  }

  // --- The VK login pages -------------------------------------------------------------------------------------------
  // id.vk.ru and the other login hosts draw black text on a transparent page, counting on the white canvas of a
  // browser (the Fermata page is dark), and are laid out 0 px high in the Fermata WebView (html, body and the page box;
  // even 100vh is 0), which clips the form: the page takes the height of its content and its content takes the
  // height of the page. A style gives them a white page and the height of the window, for every step of the login.
  if (isLogin && topFrame) {
    const set = () => document.documentElement?.style.setProperty('--fermata-vk-h', `${Math.round(window.innerHeight) || 600}px`);
    const light = () => {
      const root = document.documentElement;
      if (!root) return false;
      set();
      if (!document.getElementById('fermata-vk-light')) {
        const st = document.createElement('style');
        st.id = 'fermata-vk-light';
        st.textContent = 'html { background: #fff !important; color-scheme: light !important; }'
          + ' html, body { height: var(--fermata-vk-h) !important; }'
          + ' .vkui__root, .vkuiAppRoot__host, [class*="Auth-module__pageBox"] { min-height: var(--fermata-vk-h) !important; }';
        (document.head || root).appendChild(st);
      }
      return true;
    };
    if (!light()) new MutationObserver((m, o) => { if (light()) o.disconnect(); }).observe(document, { childList: true, subtree: true });
    window.addEventListener('resize', set);
  }

  if (!isVkVideo) return;

  // --- Playback -----------------------------------------------------------------------------------------------------
  const PLAYER = 'vk-video-player';
  const MAIN = '[data-testid="video_page_player_container"]';
  const isUrl = u => typeof u === 'string' && /^https?:\/\//.test(u);

  // The page player element keeps the video it shows: title, artwork, duration, subtitles and the signed stream URLs.
  const configOf = p => {
    const v = p?.videoConfig?.videos;
    return (Array.isArray(v) ? v[0] : v) || null;
  };
  const isMain = p => !!p.closest(MAIN);
  // The video id: unitedVideoId, or the video of the page for its main player.
  const keyOf = (p, cfg) => {
    if (cfg?.unitedVideoId) return `vk${cfg.unitedVideoId}`;
    const m = isMain(p) && (location.pathname + location.search).match(/video(-?\d+_\d+)/);
    return m ? `video${m[1]}` : null;
  };

  const QUALITIES = [2160, 1440, 1080, 720, 480, 360, 240, 144];
  const mp4 = (sources, max) => {
    const mpeg = sources?.MPEG || {};
    for (const q of QUALITIES) if (q <= max && isUrl(mpeg[`${q}p`])) return mpeg[`${q}p`];
    return null;
  };

  // The lines a 16:9 video takes on the screen, in device pixels. On the car screen the page sees the car display
  // (1280x720 at 209 dpi on the stand: 980x552 CSS pixels at 1.306).
  const screenLines = () => {
    const r = window.devicePixelRatio || 1;
    const s = Math.min(screen.width, screen.height) * r;
    const l = Math.max(screen.width, screen.height) * r;
    return s > 0 ? Math.min(s, l * 9 / 16) : 0;
  };
  // The lowest quality covering them, with a little slack for rounding (721 is 720p); 1080p if the size is unknown.
  const screenQuality = () => {
    const lines = screenLines() - 16;
    if (!(lines > 0)) return 1080;
    return [...QUALITIES].reverse().find(q => q >= lines) ?? QUALITIES[0];
  };
  const maxQuality = () => {
    const q = settings.quality || 'screen';
    return q === 'screen' ? screenQuality() : q === 'auto' ? Infinity : +q;
  };

  const streamOf = cfg => {
    const s = cfg?.sources || {};
    const urlOf = k => isUrl(s[k]?.url) ? s[k].url : isUrl(s[k]) ? s[k] : null;
    const live = Object.keys(s).find(k => /LIVE/.test(k) && /HLS/.test(k) && urlOf(k));
    if (live) return { url: urlOf(live), live: true };
    const hls = urlOf('HLS') || urlOf('HLS_FMP4');
    if (settings.quality === 'auto' && hls) return { url: hls };
    const url = mp4(s, maxQuality()) || hls;
    return url ? { url } : null;
  };

  // The stream URLs are signed for the browser of the page (the srcAg parameter), so the player sends its User-Agent.
  // They also expire and are bound to the IP of the phone: a resume much later needs the page again.
  const headers = () => ({ 'User-Agent': navigator.userAgent, Referer: `${location.origin}/` });

  const mediaOf = (key, cfg) => {
    const s = streamOf(cfg);
    if (!s) return null;
    const media = { id: key, title: cfg.title || document.title, url: s.url, headers: headers() };
    if (isUrl(cfg.thumbUrl)) media.artwork = cfg.thumbUrl;
    if (s.live) media.live = true;
    else if (cfg.duration > 0) media.durationMs = cfg.duration * 1000;
    const subs = (Array.isArray(cfg.subtitles) ? cfg.subtitles : []).filter(t => isUrl(t?.url))
      .map(t => ({ url: t.url, lang: t.language || 'und', label: t.label || t.language || 'Subtitles' }));
    if (subs.length) media.subtitles = subs;
    return media;
  };

  // Download: the best MP4 of the video page, registered again whenever its video changes.
  const source = () => {
    const p = document.querySelector(`${MAIN} ${PLAYER}`);
    const cfg = p && configOf(p);
    const key = cfg && keyOf(p, cfg);
    const url = cfg && mp4(cfg.sources, Infinity);
    if (!key || !url) return null;
    const media = { id: key, title: cfg.title || document.title, url, headers: headers() };
    if (isUrl(cfg.thumbUrl)) media.artwork = cfg.thumbUrl;
    return media;
  };
  let sourceKey;
  const checkSource = () => {
    const key = source()?.id ?? null;
    if (key === sourceKey) return;
    sourceKey = key;
    api.download.source(source);
  };
  api.download.source(source);
  setInterval(checkSource, 2000);

  // A play the user asked for: a click (not a scroll) on this player or on the card holding it, or a click that opened
  // the video page. The page also starts videos by itself (feed previews, a reopened page, the next video); those are
  // only stopped.
  let clickAt = 0;
  let clickPath = [];
  document.addEventListener('click', e => {
    if (!e.isTrusted || e.composedPath().some(n => n.id === 'fermata-car-keyboard')) return;
    clickAt = Date.now();
    clickPath = e.composedPath().filter(n => n instanceof Element && n !== document.body && n !== document.documentElement);
  }, true);
  const userStarted = p => {
    if (Date.now() - clickAt > 5000) return false;
    if (isMain(p)) return true;
    // The tapped element, or the link or card around it, holds this player.
    const card = clickPath.find(n => n.localName === 'a' || n.hasAttribute?.('data-testid'));
    return clickPath.includes(p) || !!card?.contains(p);
  };

  const failed = new Set();
  const attached = new Map();
  const attach = (video, p) => {
    if (attached.has(video)) return;
    // The player element stays while the page changes videos without a reload, so the meta follows it.
    attached.set(video, api.player.attach(video, {
      get id() { return keyOf(p, configOf(p)) ?? location.pathname; },
      get title() { return configOf(p)?.title || document.title; },
      get artwork() { const u = configOf(p)?.thumbUrl; return isUrl(u) ? u : undefined; },
    }));
  };
  const detach = video => {
    const off = attached.get(video);
    attached.delete(video);
    if (typeof off === 'function') off();
    else off?.then?.(f => typeof f === 'function' && f(), () => {});
  };

  let handed = null;
  let handedAt = 0;
  const playerOf = video => {
    for (let n = video; n; n = n.parentNode || n.host) if (n instanceof Element && n.localName === PLAYER) return n;
    return null;
  };
  // One decision per started video ('native', 'stopped' or 'page'); a repeated play of the same video within 1.5 s
  // (the page retrying after a pause) gets the same one.
  const seen = new WeakMap();
  const onPlay = e => {
    const video = e.target;
    if (!(video instanceof HTMLVideoElement) || e.__fermataVk) return;
    e.__fermataVk = true;
    const p = playerOf(video);
    if (p) handle(video, p);
  };
  const handle = (video, p) => {
    const cfg = configOf(p);
    const started = `${video.currentSrc}|${cfg?.unitedVideoId ?? ''}`;
    const last = seen.get(video);
    if (last?.started === started && Date.now() - last.at < 1500) {
      if (last.decision !== 'page') video.pause();
      return;
    }
    const decide = decision => seen.set(video, { started, at: Date.now(), decision });
    const key = keyOf(p, cfg);
    const media = key && native() && !failed.has(key) ? mediaOf(key, cfg) : null;
    if (!media) {
      decide('page');
      // Not muted feed previews.
      if (!video.muted || userStarted(p)) attach(video, p);
      return;
    }
    video.pause();
    // A muted start of a feed preview is never handed off.
    if (!userStarted(p) || (!isMain(p) && video.muted)) return decide('stopped');
    decide('native');
    if (handed === key && Date.now() - handedAt < 3000) return;
    handed = key;
    handedAt = Date.now();
    detach(video);
    api.player.play([media], { index: 0 }).catch(err => {
      api.log.e('Play failed:', err);
      api.notify(`Play failed, playing on the page: ${err?.message ?? err}`, { error: true });
      failed.add(key);
      handed = null;
      decide('page');
      attach(video, p);
      video.play()?.catch(() => {});
    });
  };

  // The player keeps its <video> in a shadow root, where play events do not reach the document: listen in every
  // shadow root from its creation, at document start, before the page can start a video.
  const hooked = new WeakSet();
  const hook = root => {
    if (hooked.has(root)) return;
    hooked.add(root);
    root.addEventListener('play', onPlay, true);
  };
  const attachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = {
    attachShadow(init) {
      const root = attachShadow.call(this, init);
      hook(root);
      return root;
    },
  }.attachShadow;
  document.addEventListener('play', onPlay, true);
  const shadowsOf = p => [p.shadowRoot, ...[...p.querySelectorAll('*')].map(el => el.shadowRoot)].filter(Boolean);
  // A fallback for shadow roots made otherwise (declarative), and for players already playing; on new players only.
  const scan = () => {
    for (const p of document.querySelectorAll(PLAYER)) {
      for (const r of [p, ...shadowsOf(p)]) {
        hook(r);
        for (const v of r.querySelectorAll('video')) if (!v.paused && !seen.has(v)) handle(v, p);
      }
    }
    for (const v of [...attached.keys()]) if (!v.isConnected) detach(v);
    checkSource();
  };
  let scanTimer = null;
  new MutationObserver(ms => {
    if (scanTimer) return;
    const players = ms.some(m => [...m.addedNodes].some(n => n.localName === PLAYER || n.querySelector?.(PLAYER)));
    if (players) scanTimer = setTimeout(() => { scanTimer = null; scan(); }, 100);
  }).observe(document, { childList: true, subtree: true });

  api.on('visible', shown => {
    if (shown) return;
    for (const p of document.querySelectorAll(PLAYER)) for (const r of [p, ...shadowsOf(p)])
      for (const v of r.querySelectorAll('video')) if (!v.paused && !attached.has(v)) v.pause();
  });

  // --- Resume on reopen ----------------------------------------------------------------------------------------------
  // Fermata reopens the last page of the addon and resumes the last video with the URL it saved, which VK signs for a
  // while and for the IP of the phone: in the car (another network, later) that fails, and the reopened page of that
  // video only stops its own autoplay (a page loaded without a user gesture must not start playback). So when the page
  // of the last played video opens without a gesture and Fermata does not play that video within a few seconds, it is
  // handed to the player with the fresh URL of the page, at the saved position.
  const RESUME_WAIT = 5000;
  const playing = new Set();
  api.player.on('progress', e => { if (e?.id) playing.add(e.id); });
  const resumeOnOpen = async () => {
    if (navigator.userActivation?.hasBeenActive || !api.library?.recent) return;
    const opened = Date.now();
    // The main player and its config come with the page's scripts.
    let p = null;
    let cfg = null;
    for (let i = 0; i < 30 && !cfg; i++) {
      await new Promise(r => setTimeout(r, 500));
      p = document.querySelector(`${MAIN} ${PLAYER}`);
      cfg = p && configOf(p);
    }
    const key = cfg && keyOf(p, cfg);
    if (!key) return;
    const recent = await api.library.recent().catch(() => []);
    const last = (Array.isArray(recent) ? recent : []).reduce((a, r) => (!a || (r?.time ?? 0) > (a.time ?? 0) ? r : a), null);
    if (last?.id !== key) return;
    await new Promise(r => setTimeout(r, Math.max(0, opened + RESUME_WAIT - Date.now())));
    if (settings.resume === false || !native() || failed.has(key)) return;
    if (playing.has(key) || navigator.userActivation?.hasBeenActive || (handed === key && Date.now() - handedAt < 10000)) return;
    const media = mediaOf(key, configOf(p) || cfg);
    if (!media) return;
    api.log.i('Resuming the last video with a fresh URL:', key);
    for (const r of [p, ...shadowsOf(p)]) for (const v of r.querySelectorAll('video')) v.pause();
    handed = key;
    handedAt = Date.now();
    // Without positionMs the player starts at the saved position.
    api.player.play([media], { index: 0 }).catch(err => {
      api.log.e('Resume failed:', err);
      handed = null;
    });
  };
  if (topFrame) resumeOnOpen().catch(err => api.log.w('Resume on open failed:', err));

  // Settings last, once everything above is set up.
  const onSettings = s => {
    settings = s || {};
    theme();
  };
  api.on('settings', onSettings);
  api.on('env', theme);
  api.settings.get().then(onSettings, e => api.log.w('settings.get failed', e));
})();
