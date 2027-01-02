(() => {
  const api = window.fermata;

  // Gets HLS without a PO token or a JS challenge. If YouTube blocks it, only this constant has to change.
  const CLIENT = {
    clientName: 'VISIONOS',
    clientVersion: '1.02',
    deviceMake: 'Apple',
    deviceModel: 'RealityDevice17,1',
    osName: 'visionOS',
    osVersion: '26.5.23O471',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  };
  const MINUTE = 60000;
  const cache = new Map();
  let lastPlay = 0;

  // The website shares the page's world and can call the background itself: every handler that plays checks it.
  const enabled = async () => api.has('skip') && !!(await api.settings.get()).nativePlayer;

  // Unlike the plain id of the web player: with the same one the host would not switch between the two.
  const videoOf = id => /^native:([\w-]{11})$/.exec(id)?.[1];

  // Below the host's 20 s: a late native start must not compete with the page's fallback.
  const limit = signal => AbortSignal.any([signal, AbortSignal.timeout(15000)]);

  const post = async (path, body, headers, signal) => {
    const r = await api.fetch('https://www.youtube.com/youtubei/v1/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': CLIENT.userAgent, ...headers },
      body: JSON.stringify({ context: { client: CLIENT }, ...body }),
      signal,
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  };

  const visitor = async (fresh, signal) => {
    const saved = fresh ? null : await api.storage.get('visitor');
    if (saved) return saved;
    const id = (await post('visitor_id', {}, {}, signal)).responseContext?.visitorData;
    if (!id) throw new Error('No visitor ID');
    await api.storage.set('visitor', id);
    return id;
  };

  const request = async (id, signal, fresh = false) => {
    const headers = { 'X-Goog-Visitor-Id': await visitor(fresh, signal) };
    const r = await post('player', { videoId: id, contentCheckOk: true, racyCheckOk: true }, headers, signal);
    const { status, reason } = r.playabilityStatus ?? {};
    if (status === 'LOGIN_REQUIRED' && !fresh) return request(id, signal, true);
    if (status !== 'OK' || !r.streamingData?.hlsManifestUrl) throw new Error(reason || 'The video is not available');
    return r;
  };

  // Optional: null on any failure.
  const loadSkip = async (id, categories, signal) => {
    if (!categories.length) return [];
    try {
      return (await window.__fermataSegments(id, categories, AbortSignal.any([signal, AbortSignal.timeout(5000)])))
        .map(s => ({ startMs: Math.round(s.start * 1000), endMs: Math.round(s.end * 1000) }))
        .filter(s => s.startMs >= 0 && s.endMs > s.startMs)
        .slice(0, 1000);
    } catch (e) {
      api.log.d('SponsorBlock unavailable', e);
      return null;
    }
  };

  // Results, not promises: a promise would be aborted with its first caller.
  const load = async (id, signal) => {
    if (!/^[\w-]{11}$/.test(id)) throw new Error('Invalid video ID');
    const categories = (await api.settings.get()).sponsorBlock ?? [];
    const key = id + ':' + categories;
    const hit = cache.get(key);
    if (hit?.until > Date.now()) return hit;
    const [player, skip] = await Promise.all([request(id, signal), loadSkip(id, categories, signal)]);
    const res = { player, skip: skip ?? [], until: Date.now() + (skip ? 60 : 1) * MINUTE };
    cache.delete(key);
    cache.set(key, res);
    if (cache.size > 20) cache.delete(cache.keys().next().value);
    return res;
  };

  // Without url: it expires, so it is resolved on play.
  const media = (id, { player: { videoDetails: d = {} } }) => ({
    id: 'native:' + id,
    title: d.title,
    subtitle: d.author,
    artwork: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg',
    durationMs: Number(d.lengthSeconds) * 1000 || undefined,
    live: !!d.isLive,
  });

  api.media.provide({
    // Required: at the end of a media found by its id the host looks for the next one here.
    children: () => [],
    item: async (id, { signal }) => {
      const v = videoOf(id);
      return v && await enabled() ? media(v, await load(v, limit(signal))) : null;
    },
    // Also when the setting is off: an already queued item can be resumed.
    resolve: async (id, { signal }) => {
      const { player, skip } = await load(videoOf(id), limit(signal));
      return {
        url: player.streamingData.hlsManifestUrl,
        // The HLS has all the others. fmt=vtt would repeat the lines.
        subtitles: (player.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [])
          .filter(t => t.kind === 'asr')
          .map(t => ({ url: t.baseUrl + '&fmt=srt', lang: t.languageCode, label: t.name?.simpleText ?? t.name?.runs?.[0]?.text })),
        skip,
      };
    },
  });

  api.runtime.handle('play', async (id, { signal }) => {
    const n = ++lastPlay;
    const sig = limit(signal);
    if (!await enabled()) throw new Error('The native player is off');
    const item = media(id, await load(id, sig));
    if (!await enabled() || sig.aborted || n !== lastPlay) throw new Error('Canceled');
    await api.player.play(item);
  });
})();
