(() => {
  const api = window.fermata;
  const error = e => api.notify(String(e?.message ?? e), { error: true });
  // The app theme overrides the system one; light-dark() follows color-scheme.
  const theme = dark => { document.documentElement.style.colorScheme = dark ? 'dark' : 'light'; };
  theme(api.info.dark);
  api.on('env', e => { if ('dark' in e) theme(e.dark); });

  // The streams of the background, see runtime.handle in bg.js: without url, the background resolves them on play.
  api.runtime.call('streams').then(streams => streams.forEach((s, index) => {
    const b = document.createElement('button');
    b.textContent = s.title;
    b.onclick = () => api.player.play(streams, { index }).catch(error);
    document.getElementById('list').append(b);
  }), error);
})();
