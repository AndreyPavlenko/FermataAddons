# Fermata addons

Web addons for the [Fermata](https://github.com/AndreyPavlenko/Fermata) media player. An addon adapts a website inside Fermata, brings its own bundled UI, or provides media, search, home screen rows, settings and AI agent tools from a hidden background page.

## For users

### Install an addon

1. Open Settings / Addons / Install from repository.
2. Open a category, select an addon, and press Install.

Addons installed from a repository are updated automatically (see [Updates](#updates)).

### Add another repository

In Settings / Addons / Install from repository, add a repository as `owner/name` or as a GitHub URL (`https://github.com/owner/name`). Any repository with the [layout](#repository-layout) below works.

To install a zip archive instead, use Settings / Addons / Install from file or Install from URL. The archive must have `addon.json` at its root. Addons installed this way are not updated automatically.

### Security

An addon runs its scripts on the sites of its `site.origins` and may request the `hosts` it lists. Installing an addon shows them for confirmation, as does an update that asks for more (origins, hosts, permissions, tools, tool confirmations or contributions); such an update is not installed automatically. Add only repositories and addons you trust.

## Repository layout

```
<Category>/<addon id>/addon.json
<Category>/<addon id>/icon.xml
<Category>/<addon id>/site.js
```

- The category is a top-level folder. It is shown as is.
- An addon is a folder that directly contains `addon.json`. The folder name must equal the `id` in `addon.json`, otherwise the addon is skipped.
- Files may be in subfolders of the addon folder. File paths consist of `A-Z a-z 0-9 _ - .` segments separated by `/`; a segment must not start with `.`.
- Top-level files and folders whose names start with `.` are ignored.
- An addon may have at most 64 files and 20 MiB in total; the icon at most 256 KiB.
- Addons whose `api` level Fermata does not support are not listed.

## For developers

### Create an addon

1. Create the folder `<Category>/<id>/`.
2. Write `addon.json` (see [addon.json reference](#addonjson-reference)).
3. Add the icon named by `icon`: a PNG, JPEG, WebP, or XML file (Android vector drawable).
4. Add the files of `site.scripts`, `app.entry` and `background`. See [JavaScript API](#javascript-api).

[Examples/hello-media](Examples/hello-media) is a minimal pure-JS addon: a bundled app, a background media provider and home rows.

### Test locally

- Settings / Addons / Addons folder: select a folder whose direct subfolders are addon folders, for example the `Video` category folder of this repository. Subfolders whose names start with `.` and subfolders without `addon.json` are ignored. Press Reload after a change. An addon whose files changed is restarted.
- Install from file or Install from URL: use a zip archive with `addon.json` at the zip root. The archive must contain every file named in `addon.json`.

### Publish

- Open a pull request to this repository that adds `<Category>/<id>/`.
- Or host the addons in your own repository with the same [layout](#repository-layout). Users add it as `owner/name`.

## addon.json reference

An example showing all available fields (note that `site` and `app` are mutually exclusive and cannot be used together in a real addon):

```json
{
  "id": "example",
  "api": 1,
  "name": "Example",
  "description": "Example site with an app, a media provider, settings, home rows and an AI agent tool.",
  "version": "1.0.0",
  "homepage": "https://github.com/jane/fermata-example",
  "icon": "icon.xml",
  "site": {
    "entry": "https://www.example.com/",
    "origins": ["www.example.com", "*.example.org"],
    "scripts": ["site.js"]
  },
  "app": { "entry": "index.html", "chrome": "app" },
  "background": ["lib.js", "bg.js"],
  "hosts": ["api.example.com", "http://192.168.1.10:8096"],
  "permissions": ["microphone"],
  "media": { "title": "Example", "listed": true },
  "search": { "title": "Example" },
  "home": { "refresh": "https://www.example.com/" },
  "links": ["https://www.example.com/watch/*"],
  "settings": [
    { "key": "autoplay", "type": "bool", "title": "Autoplay", "description": "Start playback automatically.", "default": false },
    { "key": "server", "type": "string", "title": "Server", "default": "" },
    { "key": "password", "type": "secret", "title": "Password" },
    { "key": "bitrate", "type": "number", "title": "Max bitrate", "min": 1, "max": 50, "step": 1, "default": 10 },
    { "key": "quality", "type": "choice", "title": "Quality", "options": ["auto", { "value": "1080", "title": "1080p" }], "default": "auto" },
    { "key": "sections", "type": "multi", "title": "Sections", "options": ["news", "sport"], "default": [] }
  ],
  "tools": [
    {
      "name": "search",
      "description": "Search videos. The results are shown to the user, not returned.",
      "parameters": {
        "type": "object",
        "properties": { "query": { "type": "string", "description": "Search text." } },
        "required": ["query"]
      },
      "url": "https://www.example.com/search?q={query}"
    }
  ]
}
```

Unknown keys are ignored.

### Top-level fields

| Field | Required | Meaning and constraints |
|---|---|---|
| `id` | yes | `^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$`. Must equal the folder name in a repository. |
| `api` | yes | Integer, at least 1: the API level the addon targets. Fermata currently supports level 1; addons targeting a higher level require a newer version of Fermata. |
| `name` | yes | Display name. Must not be blank. |
| `description` | no | Shown in lists and on the addon page. Default `""`. |
| `version` | no | Display only. Updates are detected by content, not by version. |
| `homepage` | no | `https://` URL. |
| `icon` | no | Relative path to a `png`, `jpg`, `jpeg`, `webp` or `xml` file. |
| `site` | see note | A website the addon adapts, see below. |
| `app` | see note | A bundled UI, see below. |
| `background` | see note | Relative path, or list of paths, of the scripts of the hidden background page, loaded in order. |
| `hosts` | no | Hosts that `fermata.fetch` may request, besides `site.origins`: `host` or `*.domain` (the domain and its subdomains), with an optional `:port`, over https; prefix with `http://` for plain http (LAN servers). `https://` must not be written. |
| `permissions` | no | Only `"microphone"`, required by `fermata.stt`. |
| `media` | no | Requires `background`. Registers a media provider: `title` (default `name`), `listed` (default `true`: shown in the media library roots). |
| `search` | no | Requires `background`. Registers a search provider: `title` (default `name`). |
| `home` | no | Home screen rows. `refresh`: an `https://` URL inside `site.origins`, loaded periodically in a hidden page whose site scripts call `fermata.home.set`. Without `refresh`, requires `background`, whose `home.onRefresh` handler is called. |
| `links` | no | `http(s)` URL patterns the addon opens; `*` matches any characters. |
| `settings` | no | List of setting objects, see below. |
| `tools` | no | List of tool objects, at most 16, see below. |

At least one of `site`, `app` and `background` is required. `site` and `app` are mutually exclusive; either may be combined with `background`. The launcher opens the `site` or `app`; an addon with only `background` and `media` opens its media in the native media list; an addon with neither has no launcher tile.

### site

| Field | Required | Meaning and constraints |
|---|---|---|
| `entry` | yes | `https://` URL inside `origins`. The page the addon opens. |
| `origins` | yes | Non-empty list of `host` or `*.domain`, with an optional `:port`; https is implied and must not be written. Site scripts and the JavaScript API are injected only into pages of these origins. `entry`, `home.refresh` and tool `url` values must match them. |
| `scripts` | no | Relative paths of JavaScript files, injected in order into every page of `origins`. |

**Warning:** site scripts share the JavaScript world with the website. Any script of the site can call `window.fermata` too, so the site context never gets `secret` settings, the microphone, or the media, search and background providers, and its storage is separate from the app and background storage. Keep secrets in the `app` or `background` and expose only narrow operations with `fermata.runtime.handle`.

### app

| Field | Required | Meaning and constraints |
|---|---|---|
| `entry` | yes | Relative path of the HTML page, served at `https://<id>.addon/<entry>`. |
| `chrome` | no | `app` (default): minimal, without the browser toolbar; `browser`: with it. |

The bundle is served with this Content-Security-Policy:

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' https: http: data: blob:; media-src 'self' https: http: blob:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'
```

In short: scripts must come from the bundle (no inline scripts; WebAssembly is allowed), images and media may use any http(s) URL, and network requests are restricted to the bundle (use `fermata.fetch` for external requests). App and background pages cannot navigate off `https://<id>.addon/`; a link of the app to another http(s) URL opens in the system browser after the user confirms. Service workers of the addon origin are served from the bundle on Android only; do not rely on them on desktop.

Back goes back in the page history first, then leaves the screen; `fermata.ui.back()` leaves the screen.

### settings items

| Field | Required | Meaning and constraints |
|---|---|---|
| `key` | yes | Must not be blank, unique. Identifies the setting. |
| `type` | yes | `bool`, `string`, `number`, `secret`, `choice`, or `multi`. |
| `title` | yes | Label shown to the user. |
| `description` | no | Hint shown below the title. |
| `default` | no | A boolean, string, number, or list of strings for `multi`. A `number` default must be within `min`..`max`. A `secret` has no default. |
| `options` | no | Used by `choice` and `multi`. Each item is a string or `{ "value": "...", "title": "..." }`. `title` defaults to `value`. |
| `min`, `max`, `step` | no | Of a `number`. With both `min` and `max` it is picked by a slider: `step` (default 1) must be positive, with 1 to 1000 steps in the range. |

A `secret` is kept in the secret store, never in the addon storage, and is never given to the site context.

### tools items

| Field | Required | Meaning and constraints |
|---|---|---|
| `name` | yes | `^[a-z][a-z0-9_]*$`, unique within the addon. The combined `<id>_<name>` must be at most 64 characters. |
| `description` | yes | Must not be blank, at most 1024 characters. The agent reads it to decide when to call the tool. |
| `parameters` | no | JSON Schema with `"type": "object"`, at most 8 KiB serialized. Default: no arguments. Passed to the agent as is. |
| `confirm` | no | Default `false`. If `true`, the agent asks the user before the call. |
| `url` | see note | `https://` URL template inside `site.origins`. `{name}` is replaced by the URL-encoded top-level argument `name`, or by an empty string if absent. Placeholders are allowed only after the origin. |
| `handler` | no | If omitted, only opens `url` (which is required in this case). `page`: the visible `site` or `app` page computes the result. `background`: the background page computes it, or, with `url`, a hidden site page at `url`. |

## AI agent tools

Tools are declared in `addon.json` and registered when the addon starts. A tool runs the addon only when the agent calls it. Disabled addons provide no tools.

The agent sees each tool as `<id>_<name>`. Hyphens in the id are replaced by underscores, so `hello-media` with the tool `search` becomes `hello_media_search`.

**1. URL only** (no `handler`). Opens the addon page at the expanded `url`. The agent receives no result.

**2. Page** (`"handler": "page"`). Opens the addon page, loads `url` if set, and delivers the call to the page.

**3. Background** (`"handler": "background"`). Without `url`, the call goes to the background page. With `url`, a hidden site page is opened at `url`, the call is delivered to it, and the page is closed. Nothing is shown.

The handler is registered with `fermata.tools.handle(name, handler)`. `name` is the tool name without the id prefix. The handler receives the arguments object and the [handler options](#javascript-api) `{ signal, context }`, and returns the result:

```js
fermata.tools.handle('now_playing', async (args, { signal }) => ({ title: document.querySelector('h1')?.textContent ?? null }));
```

A handler may register after the page loads; pending calls are delivered once it is registered.

### Limits

- At most 16 tools per addon; `parameters` at most 8 KiB serialized.
- Result: at most 64 KiB serialized JSON. `undefined` is sent as `null`.
- A handler that does not return within 20 seconds fails the call.
- An error thrown by a handler is returned to the agent as a failure, its message truncated to 1000 characters.
- If a tool name clashes with a tool of another addon, the addon starts without tools. The error is logged.

## Updates

- An addon installed from a repository is updated when any file in its folder changes. The check compares file content, not `version`. Still increase `version` so users can see the change.
- The app checks for updates at most once every 24 hours, at app start, and installs the updates it finds, except those requesting additional permissions, origins, hosts, tools, or contributions, which wait for user approval. An update restarts the addon.
- The addon page in Settings checks for an update when it is opened.
- Failed checks are logged, not shown.
- Addons installed from a zip archive or an addons folder are not updated automatically.

## JavaScript API

Every page of the addon gets the frozen `window.fermata` object. A page runs in one of three contexts:

- `site`: a page of `site.origins` with the `site.scripts` injected, at document start.
- `app`: the bundled UI at `https://<id>.addon/`.
- `background`: the hidden page `https://<id>.addon/__bg.html` running the `background` scripts. It starts on demand (for media, search, home refresh, tools, `runtime.call`, or player events if its last run—even before a restart—registered `player.on(...)`) and stops after 60 seconds of inactivity. Keep persistent state in `fermata.storage`, not in variables.

All calls return promises unless noted. Every `on(...)` and `handle(...)` returns an `off()` function.

Handlers (`media.provide`, `search.provide`, `tools.handle`, `runtime.handle`, `home.onRefresh`, `download.source`) get the options as their last argument, after the declared arguments: `{ signal, context }`. `signal` is an `AbortSignal`, aborted on timeout (20 seconds) or cancel; `context` is set only for `runtime.handle` calls (`undefined` for media, search, tools, home and download): the caller's context, `site`, `app` or `background`. A `runtime.handle` handler should distrust `site` callers, which may be the website.

The background must register its handlers, `player.on` listeners included, synchronously while its scripts run, before the page `load` event: after that, calls to unregistered handlers fail immediately as unsupported.

### Capability matrix

| Namespace | Members | `site` | `app` | `background` |
|---|---|---|---|---|
| `info`, `has` | `info`, `has(feature)` | yes | yes | yes |
| `on` | `'settings' \| 'env' \| 'visible'` | yes | yes | `'settings' \| 'env'` |
| `log` | `d`, `i`, `w`, `e` | yes | yes | yes |
| `notify` | `notify(text, { error })` | yes | yes | yes |
| `settings` | `get()`, `set(key, value)` | `get` (no secrets) | yes | yes |
| `storage` | `get`, `set`, `remove`, `keys` | own scope | shared with `background` | shared with `app` |
| `fetch` | `fetch(url, init)` | yes | yes | yes |
| `player` | `play`, `attach`, `report`, `on` | yes | yes | `play`, `on('progress' \| 'stopped' \| 'error')` |
| `library` | `position(id)`, `recent()` | yes | yes | yes |
| `download` | `start(media)`, `source(fn)` | yes | yes | `start` |
| `home` | `set(rows)`, `onRefresh(fn)` | `set` | `set` | yes |
| `media` | `provide(provider)` | no | no | yes |
| `search` | `provide(fn)` | no | no | yes |
| `tools` | `handle(name, fn)` | yes | yes | yes |
| `runtime` | `call(name, ...args)`, `handle(name, fn)` | `call` | yes | yes |
| `ui` | `open`, `openSettings`, `back`, `external`, `confirm` | `openSettings`, `confirm` | yes | `open` |
| `tts` | `speak(text, locale)`, `languages()` | no | yes | yes |
| `stt` | `recognize(locale)`, `on('ready' \| 'partial' \| 'final')` | no | with `microphone` | no |

A member missing from a context is absent from `window.fermata`, not a failing function.

### Media

The media item used by `player.play`, `media.provide`, `search.provide`, `home.set`, `download`, and player events:

```ts
interface Media {
  id: string;                        // unique within the addon, at most 512 chars; the same media in every call, see Restore
  title: string;                     // default: id
  kind?: 'folder' | 'video' | 'audio'; // default 'video'; a 'folder' is browsable in media.provide
  subtitle?: string;                 // artist, episode
  description?: string;
  artwork?: string;                  // http(s) URL
  durationMs?: number;
  positionMs?: number;               // home rows
  live?: boolean;
  archived?: boolean;                // a live item with EPG and catch-up: media.provide epg/archive
  url?: string;                      // http(s) stream URL; omitted: the background resolve(id) is called on play
  headers?: Record<string, string>;  // HTTP headers of the player and the download, at most 32
  subtitles?: { url: string; lang: string; label?: string }[];
  skip?: { startMs: number; endMs: number }[]; // ranges jumped over once, e.g. sponsors, at most 1000; see has('skip')
  endMs?: number;                    // epoch ms a live programme ends at
  link?: string;                     // home rows: a site.origins or https://<id>.addon/ URL, or an addon-<id>:// media id
  data?: unknown;                    // opaque JSON, echoed back in the player events
  parent?: string;                   // of media.provide item(id): the id of its folder
}
```

URLs must be `http://` or `https://`; LAN hosts are allowed. An invalid `artwork` is dropped; an invalid item fails the call or, in lists, is skipped.

### info, on, log, notify

- `fermata.info`: `{ id, version, api, app, platform, context, locale, car, dark, features }`. `context` is `site`, `app` or `background`; `locale`, `car` and `dark` stay current.
- `fermata.has(feature)`: whether `info.features` has `feature`, for example `media` in a background page of an addon with `media`. `skip`, in every context: the app supports `Media.skip` and `player.on('error')` (Fermata newer than 3.0.0).
- `fermata.on('settings', cb)`: the settings changed; `cb(settings)`. `on('env', cb)`: `cb({ locale, car, dark })`. `on('visible', cb)` (`site`, `app`): `cb(shown)`.
- `fermata.log.d | i | w | e(...args)`: to the app log.
- `fermata.notify(text, { error })`: a snackbar, or a car-safe banner; the host prefixes the text with the addon name.

### settings, storage

- `settings.get()`: `{ key: value }`, without `secret` settings in `site`. `settings.set(key, value)`.
- `storage.get(key)`, `set(key, value)` (any JSON; `null` removes), `remove(key)`, `keys()`. At most 1 MiB per scope; `site` has its own scope, so the website cannot read or poison the `app`/`background` data.

### fetch

`fermata.fetch(url, { method, headers, body, signal })` returns a `Response`, like `window.fetch`; `signal` aborts it. The URL and every redirect must be in `hosts` or `site.origins`; at most 5 redirects; `Authorization`, `Cookie` and `Proxy-Authorization` are dropped on a cross-origin redirect; a 303, or a 301/302 of a `POST`, becomes a `GET`. WebView cookies are not sent. `body` is a string, `URLSearchParams`, `ArrayBuffer` or typed array. Responses are at most 4 MiB.

### player

- `player.play(items, { index, positionMs })`: plays `Media` or `Media[]` (at most 1000) in the native player, starting at `items[index]`, at `positionMs` if given or otherwise at the saved position. An item without `url` is resolved on play by the background `media.provide` `resolve`; `site` pages must give the `url`.
- `player.attach(element, meta)` (`site`, `app`): reports an `<audio>`/`<video>` element of the page as the current media (notification, car controls, resume) and applies the `play`, `pause`, `stop`, `seek`, `speed` and `volume` commands to it. `meta`: `{ id, title, subtitle, artwork, canNext, canPrev }`, read on every report, so getters may follow the page. Returns `off()`.
- `player.report(state)` (`site`, `app`): reports page playback by hand: `{ id, title, subtitle, artwork, status, positionMs, durationMs, canNext, canPrev, error }`; `status` is `playing`, `paused`, `buffering`, `ended`, `error` or `idle`.
- `player.on('command', cb)` (`site`, `app`): `cb({ cmd, value })`; `cmd` can also be `next` or `prev`, which `attach` leaves to the page.
- `player.on('progress', cb)`: `cb({ id, positionMs, durationMs, data })` at playback start, then every 15 seconds of playback of the addon media.
- `player.on('stopped', cb)`: `cb({ id, positionMs, durationMs, data, next })`; `next` is the `id` of the next addon media, or `null`.
- `player.on('error', cb)`: `cb({ id, data })` when the addon media could not be opened or played in the native player. Older apps throw a `TypeError` for this event: subscribe only if `fermata.has('skip')`.

### Restore

What the app keeps so that the addon resumes after a restart:

- The positions, recent media, and last played media, keyed by media `id`: one ID space per addon for `player.play`, `player.attach`/`report`, `media.provide`, `search.provide`, and `home.set`. Use the same `id` for the same media everywhere.
- The items of the last `player.play`, with their `url`, `headers`, `subtitles`, and `data` (at most 256 KiB serialized). The last played item then resumes from its position via Play, media buttons, Last played, and the home recent row, and its siblings play next. An item without `url` stores no stream URL or credentials; omit `url` for expiring or authenticated URLs and resolve them in the background.
- The last page of the screen. Page media (`player.attach`, `player.report`) seeks to its saved position once the reopened page reports it; if resumed from elsewhere, it opens the addon screen.
- The background's `player.on` listeners from its last run, so player events still wake the background after a restart.

A page loaded without a user gesture (reopened on startup, or opened by a link, home row, or tool) must not start native playback automatically; otherwise reopening the addon would replace the resumed media with the page's media. Only start autoplay when `navigator.userActivation.hasBeenActive` is true.

### library, download, home

- `library.position(id)`: the saved position in ms of the addon media `id`. `library.recent()`: `[{ id, positionMs, durationMs, time }]` of the addon media only.
- `download.start(media)`: opens the download screen for `media` (with `url`).
- `download.source(fn)` (`site`, `app`): `fn()` returns, possibly async, the `Media` of the page, or `null`. Register it on every page; the app calls `fn()` on registration and on URL changes, and shows the Download action while it returns a media. Register it again when the video appears or disappears without a URL change.
- `home.set(rows)`: `rows` is `[{ id, title, items: Media[] }]`, at most 5 rows of 30 items. Only `[]` clears the rows; invalid rows (blank `id` or `title`, no valid items) are skipped, and the call fails only when non-empty `rows` yield no valid row, so a changed site never wipes them. `artwork` may be any `http(s)` URL. A `link` must be an `https://<id>.addon/` URL for `app` addons, a `site.origins` URL for `site` addons, or an `addon-<id>://` media ID; other links are dropped. An item without `link` opens its media when the addon has `media`. The `url`, `headers`, `subtitles`, `skip`, and `data` fields of home items are dropped, since a home item opens its link.
- `home.onRefresh(fn)` (`background`, requires `home` without `refresh`): called periodically; `fn` calls `home.set` or returns the rows.

### media, search (background)

```js
fermata.media.provide({
  children(parentId) {},   // Media[]: the root (no parentId) or a folder
  item(id) {},             // Media | null
  resolve(id) {},          // { url, headers?, subtitles?, skip? }: called on play for a media without url
  epg(id, timeMs) {},      // optional: { window?, start?, end?, title? } | null
  archive(id, startMs) {}, // optional: { url, start, end }
});
fermata.search.provide(async query => []); // Media[]
```

- `media.provide` requires the `media` block, or `search` (to resolve the found items); `search.provide` requires the `search` block.
- Every handler gets the options `{ signal, context }` after its arguments. For the root, `children` gets `parentId = null`.
- Media IDs are flat: `item(id)` must find any ID, folders included. When `parent` is set to its folder's ID, a media item found by ID (such as when resumed after a restart or opened from recent media) will play its siblings next.
- `epg` of an `archived` item: `window` is the archive length in ms (0 or absent: none, taken from `epg(id, now)`); `start`, `end` (epoch ms) and `title` are the programme at `timeMs`.
- `archive` returns the catch-up stream starting at `start` <= `startMs` and ending at `end`. It has no `headers`: the catch-up stream is requested with the item's `headers`.

### tools, runtime, ui, tts, stt

- `tools.handle(name, fn)`: see [AI agent tools](#ai-agent-tools). `page` tools are handled by `site`/`app` pages, `background` tools by the background.
- `runtime.call(name, ...args)`: from `site` or `app`, calls the background `runtime.handle(name, fn)`; from the background, calls the open `app`. `fn(...args, { signal, context })`.
- `ui.open(urlOrMediaId)`: opens a page of the addon or an `addon-<id>://` media. `ui.openSettings()`, `ui.back()` (leaves the screen), `ui.external(url)` (system browser, after the user confirms), `ui.confirm(text)` (car-safe dialog, `true`/`false`).
- `tts.speak(text, locale)`, `tts.languages()`.
- `stt.recognize(locale)`: the recognized alternatives, `string[]`; `stt.on('ready' | 'partial' | 'final', cb)`. Present only in `app` pages of addons declaring the `microphone` permission.

### Example

[Examples/hello-media](Examples/hello-media):

- `addon.json`: `app`, `background`, `media` and `home` without `refresh`.
- `bg.js`: `media.provide` with a folder of items resolved on play, `home.onRefresh` returning a row, and a `runtime.handle` for the app.
- `app.js`: lists the streams from the background and plays them with `player.play`.
