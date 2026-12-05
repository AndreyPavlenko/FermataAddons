(() => {
  const api = window.fermata;
  if (!api || window.__fermataYt) return;
  window.__fermataYt = true;

  let settings = {};
  let video = null;
  let attached = null;
  let off = null;
  let quality = null;
  let lastTap = 0;
  let fsKey = null;

  const bg = () => !!settings.backgroundPlay;
  [['hidden', false], ['visibilityState', 'visible']].forEach(([k, val]) => {
    const d = Object.getOwnPropertyDescriptor(Document.prototype, k);
    if (d && d.get) Object.defineProperty(Document.prototype, k, {
      configurable: true,
      enumerable: d.enumerable,
      get() { return bg() ? val : d.get.call(this); },
    });
  });
  ['visibilitychange', 'webkitvisibilitychange'].forEach(e => [window, document].forEach(t =>
    t.addEventListener(e, ev => { if (bg()) ev.stopImmediatePropagation(); }, true)));
  ['pointerdown', 'click'].forEach(e => document.addEventListener(e, () => { lastTap = Date.now(); }, true));

  const ytPlayer = () => document.querySelector('#movie_player') || document.querySelector('.html5-video-player');

  const videoId = () => {
    try {
      const u = new URL(location.href);
      const v = u.searchParams.get('v');
      if (v) return v;
      const p = u.pathname.split('/').filter(Boolean);
      return p[0] === 'shorts' || p[0] === 'live' ? p[1] || '' : '';
    } catch (e) {
      return '';
    }
  };

  const session = () => window.navigator.mediaSession && navigator.mediaSession.metadata;
  const canPlay = fn => { const p = ytPlayer(); return !!p && typeof p[fn] === 'function'; };

  // Getters: player.attach reads them on every report, so they follow the video shown.
  const meta = {
    get id() { return videoId(); },
    get title() { const d = session(); return (d && d.title) || document.title.replace(/ - YouTube$/, ''); },
    get subtitle() { const d = session(); return (d && d.artist) || null; },
    get artwork() {
      const d = session();
      const id = videoId();
      return d && d.artwork && d.artwork.length ? d.artwork[d.artwork.length - 1].src : id ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : null;
    },
    get canNext() { return canPlay('nextVideo'); },
    get canPrev() { return canPlay('previousVideo'); },
  };

  const requestFs = el => el ? el.requestFullscreen() : Promise.reject(new Error('no element'));

  const fullscreen = () => {
    const key = videoId();
    if (!key || key === fsKey) return;
    fsKey = key;
    if (location.pathname.startsWith('/shorts/') || document.fullscreenElement || Date.now() - lastTap > 5000) return;
    const p = ytPlayer();
    const b = p && p.querySelector('button.fullscreen-icon, .ytp-fullscreen-button');
    if (b) b.click();
    setTimeout(() => {
      if (!document.fullscreenElement) requestFs(ytPlayer()).catch(() => requestFs(video)).catch(e => api.log.w('fullscreen failed', e));
    }, 1500);
  };

  const detach = () => {
    if (off) off();
    off = attached = null;
  };

  const attach = v => {
    if (v === attached) return;
    detach();
    attached = video = v;
    if (!v.__fermata) {
      v.__fermata = true;
      v.addEventListener('playing', () => { video = v; fullscreen(); });
      v.addEventListener('error', () => { if (v.error) api.notify('Playback failed: ' + (v.error.message || v.error.code), { error: true }); });
    }
    off = api.player.attach(v, meta);
  };

  const findVideo = () => {
    if (attached && !attached.isConnected) detach();
    const v = document.querySelector('#movie_player video.html5-main-video, #shorts-player video.html5-main-video');
    if (v) attach(v);
    if (settings.autoHighestQuality && !quality) highestQuality();
    skipAd();
  };

  const skipAd = () => {
    if (!settings.skipAds) return;
    const b = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button');
    if (b) return b.click();
    const p = ytPlayer();
    const v = video;
    if (p && v && p.classList.contains('ad-showing') && Number.isFinite(v.duration)) v.currentTime = v.duration;
  };

  const applyHighest = p => {
    if (!p || typeof p.getAvailableQualityLevels !== 'function') return;
    const best = (p.getAvailableQualityLevels() || []).find(l => l !== 'auto');
    if (!best || (p.getPlaybackQuality && p.getPlaybackQuality() === best)) return;
    if (typeof p.setPlaybackQualityRange === 'function') p.setPlaybackQualityRange(best, best);
    else if (typeof p.setPlaybackQuality === 'function') p.setPlaybackQuality(best);
  };

  const highestQuality = () => {
    const p = ytPlayer();
    if (!p || typeof p.addEventListener !== 'function') return;
    quality = { p, h: s => { if (s === 1 || s === 3) applyHighest(ytPlayer() || p); } };
    p.addEventListener('onStateChange', quality.h);
    applyHighest(p);
  };

  const clearQuality = () => {
    if (!quality) return;
    try { quality.p.removeEventListener('onStateChange', quality.h); } catch (e) {}
    quality = null;
  };

  const prevNext = next => {
    const p = ytPlayer();
    const fn = next ? 'nextVideo' : 'previousVideo';
    if (p && typeof p[fn] === 'function') return p[fn]();
    const b = document.querySelectorAll('button.player-middle-controls-prev-next-button');
    if (b.length > (next ? 1 : 0)) b[next ? 1 : 0].click();
  };

  // The other commands are done by player.attach.
  api.player.on('command', c => { if (c.cmd === 'next' || c.cmd === 'prev') prevNext(c.cmd === 'next'); });

  const configure = s => {
    settings = s || {};
    if (!settings.autoHighestQuality) clearQuality();
    findVideo();
  };

  api.on('settings', configure);
  api.settings.get().then(configure, e => api.log.w('settings.get failed', e));
  setInterval(findVideo, 1000);
})();
