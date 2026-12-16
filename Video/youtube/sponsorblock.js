(() => {
  const api = window.fermata;
  if (!api || window.__fermataSponsorBlock) return;
  window.__fermataSponsorBlock = true;

  const endpoint = 'https://sponsor.ajay.app/api/skipSegments';
  const state = {
    categories: [],
    videoId: null,
    loadedKey: null,
    pendingKey: null,
    segments: [],
    skipped: new Set(),
    intervalId: null,
    failures: 0,
    retryAt: 0,
  };
  const MAX_FAILURES = 5;
  const labels = {
    sponsor: 'Sponsor', selfpromo: 'Self-promotion', interaction: 'Interaction reminder', intro: 'Intro', outro: 'Endcards',
    preview: 'Preview', hook: 'Hook', music_offtopic: 'Non-music', filler: 'Filler',
  };

  const isActive = () => state.categories.length !== 0;
  const isVideoId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id);

  const resetSkipState = () => {
    state.loadedKey = null;
    state.pendingKey = null;
    state.segments = [];
    state.skipped.clear();
    state.failures = 0;
    state.retryAt = 0;
  };

  const videoIdFromUrl = url => {
    try {
      const parsed = new URL(url, location.href);
      const direct = parsed.searchParams.get('v');
      if (isVideoId(direct)) return direct;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const idx = parts.findIndex(p => ['shorts', 'live', 'embed', 'v'].includes(p));
      if (idx !== -1 && isVideoId(parts[idx + 1])) return parts[idx + 1];
    } catch (e) {}
    return null;
  };

  const findVideoId = () => {
    const current = videoIdFromUrl(location.href);
    if (current) return current;
    if (!/^\/(?:watch\/?$|shorts\/|live\/)/.test(location.pathname)) return null;
    const canonical = document.querySelector('link[rel="canonical"]');
    const canonicalId = canonical ? videoIdFromUrl(canonical.href) : null;
    if (canonicalId) return canonicalId;
    const r = window.ytInitialPlayerResponse;
    const id = r && r.videoDetails && r.videoDetails.videoId;
    return isVideoId(id) ? id : null;
  };

  const normalizeSegments = data => {
    const normalized = [];
    for (const entry of data) {
      const segment = entry && entry.segment;
      if (!Array.isArray(segment) || segment.length < 2) continue;
      const start = Number(segment[0]);
      const end = Number(segment[1]);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      if (entry.actionType && entry.actionType !== 'skip') continue;
      normalized.push({ start, end, category: entry.category });
    }
    normalized.sort((a, b) => a.start - b.start || b.end - a.end);
    const merged = [];
    for (const s of normalized) {
      const prev = merged[merged.length - 1];
      if (prev && s.start <= prev.end + 0.05) prev.end = Math.max(prev.end, s.end);
      else merged.push(s);
    }
    return merged;
  };

  const sha256Prefix = async value => {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
    return Array.from(digest.slice(0, 2), b => b.toString(16).padStart(2, '0')).join('');
  };

  // Exponential backoff, then no segments for the key.
  const retry = (key, cause) => {
    api.log.d('SponsorBlock unavailable', cause);
    if (++state.failures >= MAX_FAILURES) state.loadedKey = key;
    else state.retryAt = Date.now() + 2000 * 2 ** state.failures;
  };

  const loadSegments = async videoId => {
    const key = videoId + ':' + state.categories.join(',');
    if (state.loadedKey === key || state.pendingKey === key || Date.now() < state.retryAt) return;
    state.pendingKey = key;
    state.loadedKey = null;
    state.segments = [];
    try {
      const params = new URLSearchParams({
        categories: JSON.stringify(state.categories),
        actionTypes: '["skip"]',
        service: 'YouTube',
      });
      const r = await api.fetch(endpoint + '/' + await sha256Prefix(videoId) + '?' + params, { signal: AbortSignal.timeout(10000) });
      const data = r.ok ? await r.json() : null;
      if (state.pendingKey !== key) return;
      if (r.ok) {
        const entry = Array.isArray(data) && data.find(e => e && e.videoID === videoId);
        state.segments = normalizeSegments(entry && Array.isArray(entry.segments) ? entry.segments : []);
        state.loadedKey = key;
      } else if (r.status === 429 || r.status >= 500) {
        retry(key, r.status);
      } else {
        // 404: no segments; any other client error would fail again.
        state.loadedKey = key;
      }
    } catch (e) {
      if (state.pendingKey === key) retry(key, e);
    } finally {
      if (state.pendingKey === key) state.pendingKey = null;
    }
  };

  const skipIfNeeded = video => {
    // After a navigation, until tick() resets them, the segments are of the previous video.
    if (!isActive() || !video || video.ended || state.segments.length === 0 || findVideoId() !== state.videoId) return;
    const current = video.currentTime;
    if (!Number.isFinite(current)) return;
    for (const s of state.segments) {
      if (current + 0.05 < s.start || current >= s.end - 0.15) continue;
      const target = Math.min(s.end, Number.isFinite(video.duration) ? video.duration : s.end);
      const skipKey = state.videoId + ':' + s.start + ':' + s.end;
      // Once per video: the user may seek back into a segment to watch it.
      if (state.skipped.has(skipKey)) continue;
      state.skipped.add(skipKey);
      video.currentTime = target;
      api.notify('SponsorBlock: skipped ' + (labels[s.category] || s.category));
      return;
    }
  };

  const tick = () => {
    if (!isActive()) return;
    const videoId = findVideoId();
    if (videoId !== state.videoId) {
      state.videoId = videoId;
      resetSkipState();
    }
    if (videoId) loadSegments(videoId);
    skipIfNeeded(document.querySelector('#movie_player video.html5-main-video, #shorts-player video.html5-main-video') || document.querySelector('video'));
  };

  const configure = s => {
    state.categories = Array.isArray(s && s.sponsorBlock) ? s.sponsorBlock : [];
    resetSkipState();
    if (isActive()) {
      if (state.intervalId == null) state.intervalId = setInterval(tick, 500);
      tick();
    } else if (state.intervalId != null) {
      clearInterval(state.intervalId);
      state.intervalId = null;
    }
  };

  document.addEventListener('timeupdate', e => {
    if (e.target && e.target.tagName === 'VIDEO') skipIfNeeded(e.target);
  }, true);
  document.addEventListener('seeking', e => {
    if (e.target && e.target.tagName === 'VIDEO') setTimeout(tick, 0);
  }, true);

  api.on('settings', configure);
  api.settings.get().then(configure, e => api.log.w('settings.get failed', e));
})();
