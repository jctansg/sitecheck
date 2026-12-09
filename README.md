# SiteCheck

A private, browser-based dashboard that checks whether websites are reachable and how fast they respond. No backend, no uploads, no sign-up.

**Live:** https://jctansg.github.io/sitecheck/

## Features
- Add, edit, search and remove websites from a local watchlist
- Online / Offline / Timeout states with response time and last-checked time
- Filter by status, rename sites with a custom title, undo a removal
- Light/dark theme, share button, auto-refresh every 60 seconds (on by default)
- Contact form and GitHub link in the footer
- Installable PWA with an offline cache
- 12 languages, each with its own HTML file

## Languages
English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt — pick one from the language menu in the header.

## How it works
- Each site is checked with `fetch(url, { mode: 'no-cors' })` and a 6-second timeout. Because `no-cors` hides HTTP codes, a 404 or 500 still counts as reachable.
- The watchlist lives in `localStorage` (`sitecheck.sites.v1`). Older `pulseboard.*` keys are migrated automatically.
- Everything runs locally; the only network requests are the checks you configure.

## Run locally
Any static server from this folder:
```bash
python3 -m http.server 8000
# → http://localhost:8000/index.html
```

## Structure
```
sitecheck/
├── index.html … vn.html   # one page per language
├── style.css              # all styles
├── app.js                 # application logic
├── i18n.js                # dictionaries + t()/applyStaticI18n()
├── sw.js                  # service worker (offline cache)
├── manifest.webmanifest   # PWA manifest
└── icon.svg / og-image.png
```

## License
MIT
