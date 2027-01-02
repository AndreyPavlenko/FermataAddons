// Shared by the page and the background: the SponsorBlock request.
(() => {
  const api = window.fermata;
  if (!api || window.__fermataSegments) return;

  const normalize = data => {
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

  // Merged [{ start, end, category }] in seconds. An HTTP error, except 404 (no segments), is thrown with its status.
  window.__fermataSegments = async (videoId, categories, signal) => {
    const params = new URLSearchParams({
      categories: JSON.stringify(categories),
      actionTypes: '["skip"]',
      service: 'YouTube',
    });
    const r = await api.fetch('https://sponsor.ajay.app/api/skipSegments/' + await sha256Prefix(videoId) + '?' + params, { signal });
    if (r.status === 404) return [];
    if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
    const data = await r.json();
    const entry = Array.isArray(data) && data.find(e => e && e.videoID === videoId);
    return normalize(entry && Array.isArray(entry.segments) ? entry.segments : []);
  };
})();
