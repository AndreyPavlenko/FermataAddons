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
  let hiddenAt = 0;
  let cmdPauseAt = 0;
  let wasPlaying = false;
  let fsKey = null;
  let fsTryKey = null;
  let fsTries = 0;

  const bg = () => !!settings.backgroundPlay;
  const hiddenDesc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  const realHidden = () => !!(hiddenDesc && hiddenDesc.get && hiddenDesc.get.call(document));
  [['hidden', false], ['visibilityState', 'visible']].forEach(([k, val]) => {
    const d = Object.getOwnPropertyDescriptor(Document.prototype, k);
    if (d && d.get) Object.defineProperty(Document.prototype, k, {
      configurable: true,
      enumerable: d.enumerable,
      get() { return bg() ? val : d.get.call(this); },
    });
  });
  const resumeBg = v => {
    if (!v || !bg() || !v.paused || v.ended) return;
    if (Date.now() - lastTap <= 1000 || Date.now() - cmdPauseAt <= 1000) return;
    v.play()?.catch(() => {});
  };
  const onHide = () => {
    if (!bg()) return;
    hiddenAt = Date.now();
    if (wasPlaying && video && video.paused) setTimeout(() => resumeBg(video), 0);
  };
  ['visibilitychange', 'webkitvisibilitychange'].forEach(e => [window, document].forEach(t =>
    t.addEventListener(e, ev => {
      if (!bg()) return;
      ev.stopImmediatePropagation();
      if (realHidden()) onHide();
    }, true)));
  api.on('visible', v => {
    if (v) {
      if (video && !video.paused) fullscreen();
      return;
    }
    fsKey = fsTryKey = null;
    fsTries = 0;
    if (bg()) onHide();
    else if (video && !video.paused) video.pause();
  });
  ['pointerdown', 'click'].forEach(e => document.addEventListener(e, ev => { if (ev.isTrusted) lastTap = Date.now(); }, true));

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

  document.addEventListener('fullscreenchange', () => { if (document.fullscreenElement) fsKey = videoId(); });

  const fullscreen = () => {
    const key = videoId();
    if (!key || key === fsKey || location.pathname.startsWith('/shorts/') || document.fullscreenElement) return;
    if (fsTryKey !== key) { fsTryKey = key; fsTries = 0; }
    if (fsTries >= 3) return;
    fsTries++;
    const go = () => {
      const c = (video && video.closest('#player-container-id')) || ytPlayer();
      const b = (c || document).querySelector('button.fullscreen-icon, .ytp-fullscreen-button');
      const fs = () => requestFs(c).catch(() => requestFs(ytPlayer())).catch(() => requestFs(video)).catch(e => api.log.w('fullscreen failed', e));
      if (b) {
        b.click();
        setTimeout(() => { if (!document.fullscreenElement && fsKey !== key) fs(); }, 1500);
      } else {
        fs();
      }
    };
    if (api.ui && typeof api.ui.fullscreen === 'function') api.ui.fullscreen(go);
    else go();
  };

  // YouTube mutes playback started without a tap, e.g. resumed on start; a mute the user saved stays.
  const unmute = v => {
    if (!v.muted || lastTap || (v.__fermataUnmute || 0) >= 5) return;
    try {
      if (JSON.parse(JSON.parse(localStorage.getItem('yt-player-volume')).data).muted) return;
    } catch (e) {}
    v.__fermataUnmute = (v.__fermataUnmute || 0) + 1;
    const u = document.querySelector('button.ytp-unmute, .ytp-unmute, button.ytm-unmute-button');
    if (u && u.offsetParent) u.click();
    const p = ytPlayer();
    if (p && typeof p.unMute === 'function') p.unMute();
    v.muted = false;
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
      v.addEventListener('playing', () => { video = v; wasPlaying = true; unmute(v); fullscreen(); });
      v.addEventListener('volumechange', () => { if (!v.paused) unmute(v); });
      // Android WebView pauses video natively when hidden/detached despite visibilitychange suppression.
      v.addEventListener('pause', () => {
        if (bg() && !v.ended && Date.now() - hiddenAt < 1500 && Date.now() - lastTap > 1000 && Date.now() - cmdPauseAt > 1000) {
          setTimeout(() => resumeBg(v), 0);
        } else {
          wasPlaying = false;
        }
      });
      v.addEventListener('ended', () => { wasPlaying = false; });
      v.addEventListener('error', () => { if (v.error) api.notify('Playback failed: ' + (v.error.message || v.error.code), { error: true }); });
    }
    if (!v.paused) { wasPlaying = true; unmute(v); fullscreen(); }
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
  api.player.on('command', c => {
    if (c.cmd === 'pause' || c.cmd === 'stop') { cmdPauseAt = Date.now(); wasPlaying = false; }
    else if (c.cmd === 'next' || c.cmd === 'prev') prevNext(c.cmd === 'next');
  });
  // progress arrives via evaluateJavascript, which carries user activation for fullscreen on resume.
  api.player.on('progress', () => { if (video && !video.paused) fullscreen(); });

  const configure = s => {
    settings = s || {};
    if (!settings.autoHighestQuality) clearQuality();
    findVideo();
  };

  api.on('settings', configure);
  api.settings.get().then(configure, e => api.log.w('settings.get failed', e));
  setInterval(findVideo, 1000);
})();
