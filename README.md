# SiteCheck

A private, browser-based dashboard that checks whether websites are reachable and how fast they respond. No backend, no uploads, no sign-up.

**Live:** https://jctansg.github.io/sitecheck/

## Requirements
- Node.js `>=22.23.4`
- npm

## Commands
Run these from the project root:

```sh
npm install
npm run dev       # local dev server at localhost:4321/sitecheck/
npm run build     # production build into dist/
npm run preview   # preview dist/ locally
npm run astro ... # run Astro CLI commands
```

The deployable site is the `dist/` directory. It is deployed at `https://jctansg.github.io/sitecheck/`, so `astro.config.mjs` sets `site` and `base`.

## Features
- Add, edit, search and remove websites from a local watchlist
- Online / Offline / Timeout states with response time and last-checked time
- Filter by status, rename sites with a custom title, undo a removal
- Light/dark theme, share button, auto-refresh every 60 seconds (on by default)
- Contact form and GitHub link in the footer
- Installable PWA with an offline cache
- 12 languages, each with its own HTML file

## Languages
English lives at `/`; the other eleven languages get their own routes (`/zh/`, `/hi/`, `/es/`, `/fr/`, `/id/`, `/pt/`, `/ru/`, `/ar/`, `/ja/`, `/ko/`, `/vi/`). `vn` is the internal code; it maps to the ISO `vi` prefix. Pick a language from the language menu to switch. Arabic renders right-to-left. The list of languages is English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt.

- Each site is checked with `fetch(url, { mode: 'no-cors' })` and a 6-second timeout. Because `no-cors` hides HTTP codes, a 404 or 500 still counts as reachable.
- The watchlist lives in `localStorage` (`sitecheck.sites.v1`). Older `pulseboard.*` keys are migrated automatically.
- Everything runs locally; the only network requests are the checks you configure.

## Project structure
```text
src/
├── pageComponents/   Page body (SiteCheck.astro)
├── layouts/          Base HTML document and head metadata
├── lib/              i18n dictionaries, locale helpers, SEO, sitemap
├── pages/            Routes (/, /[locale]/), 404 and sitemap.xml endpoint
├── scripts/          Application logic (app.js)
├── styles/           Global CSS
├── data/             Per-language head copy and metadata (seo.js)
└── content.js        Site identity and canonical URL
public/
├── icon.svg
├── og-image.png
├── manifest.webmanifest
└── sw.js             Service worker (PWA offline cache)
```

All twelve routes share one page component, one stylesheet and the same application code; changing tool logic or a translation is a single-file edit that takes effect on every language.

## Updating content
- Site identity and canonical URL: `SITE` in `src/content.js`
- Languages and URL prefixes: `src/lib/locales.js`
- Translations: dictionaries in `src/lib/i18n.js` (`EN`, `DICT`, `translate()`)
- Per-language head copy and JSON-LD metadata: `SEO` and `JSONLD` in `src/data/seo.js`
- Page copy and markup: `src/pageComponents/SiteCheck.astro`
- Application logic: `src/scripts/app.js`
- Styles: `src/styles/global.css`
- Static files (icons, manifest, service worker, download payloads): `public/`

## Deployment
1. Run `npm run build`.
2. Upload the contents of `dist/` to the static host.
3. Confirm `SITE.url` in `src/content.js` and `base` in `astro.config.mjs` match the final public URL.

## License
MIT
