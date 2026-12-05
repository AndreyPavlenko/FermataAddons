(() => {
  const api = window.fermata;

  const FOLDER = { id: 'streams', title: 'Test streams', kind: 'folder' };
  const STREAMS = {
    bbb: { title: 'Big Buck Bunny', url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' },
    tos: { title: 'Tears of Steel', url: 'https://test-streams.mux.dev/tos_ismc/main.m3u8' },
  };
  // No url: the host calls resolve(id) on play. The parent: a media found by its id, e.g. resumed after a restart, plays its siblings next.
  const items = Object.entries(STREAMS).map(([id, { title }]) => ({ id, title, parent: FOLDER.id }));

  // Registered synchronously: after the load event, calls of unregistered handlers fail.
  api.media.provide({
    children: parent => parent === null ? [FOLDER] : parent === FOLDER.id ? items : [],
    item: id => id === FOLDER.id ? FOLDER : items.find(i => i.id === id) ?? null,
    resolve: id => {
      const url = STREAMS[id]?.url;
      if (!url) throw new Error(`Unknown stream: ${id}`);
      return { url };
    },
  });

  // Rows may be returned instead of home.set; an item without link opens its media.
  api.home.onRefresh(() => [{ id: 'streams', title: FOLDER.title, items }]);

  api.runtime.handle('streams', () => items);
})();
