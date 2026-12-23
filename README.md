<p align="center"><img src="store/icon.svg" width="96" alt="MintyLink icon"></p>

# MintyLink

Copy clean links. MintyLink strips tracking parameters (`utm_source`, `fbclid`, `si`, `igshid` and friends) from a URL at the moment you share it, so you stop pasting links with a tail of junk on the end.

It cleans on copy. It does not rewrite pages while you browse.

![MintyLink popup cleaning an Amazon link](store/screenshots/01-popup.png)

## Use it

- **Toolbar button**: shows your current link, what was removed, and a Copy button.
- **Keyboard shortcut**: `Alt+Shift+L` copies a clean link to the current page (change it at `chrome://extensions/shortcuts`).
- **Right-click** a page or any link: "Copy clean link".

The toolbar badge briefly shows how many parameters were removed.

## Privacy

See [PRIVACY.md](PRIVACY.md) for the full policy.

- No network requests. Everything runs locally.
- No analytics, no accounts, no data collected.
- Permissions: `activeTab` (read the current tab's address when you ask), `scripting` and `clipboardWrite` (put the result on your clipboard), `contextMenus` (the right-click items).

## Install

- **Microsoft Edge:** [MintyLink on Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/mintylink-strip-tracking/oagpolooljnajnioabocpkbcnomncdmb)
- **Firefox:** [MintyLink on Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/mintylink/)
- **Google Chrome:** [MintyLink on the Chrome Web Store](https://chromewebstore.google.com/detail/ofiifokhgagjipcecifomkgblgmikfgd)
- **Safari:** the Mac App Store listing is coming. Until then, install from source below.

### Install from source

```sh
npm install
npm run build
```

Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the `dist` folder.

Before and after, using the real `cleanUrl`:

![Before and after examples](store/screenshots/02-before-after.png)

### Firefox

```sh
npm run build:firefox     # builds dist-firefox/
npm run package:firefox   # also zips it as mintylink-firefox.zip
```

Open `about:debugging`, choose **This Firefox**, then **Load Temporary Add-on**, and select `dist-firefox/manifest.json`. Firefox needs 140 or newer.

## How it works

The logic lives in one pure function, `cleanUrl(url, rules)` in `src/core/clean.ts`. The extension is a thin wrapper around it, so the core can be reused or published on its own.

- The query string is edited in place instead of re-serialised, so encoding on the parameters you keep is never changed.
- Matching is case-insensitive.
- Parameters that look like tracking but are not are left alone. For example, `?ref=main` on GitHub is a branch, and Medium's `sk` is a friend-link token that would break the link if removed.
- Non-web URLs (`mailto:`, `javascript:`, plain text) are returned unchanged.

### Rules

Rules are data, in `src/core/rules.json`:

| Field | Meaning |
| --- | --- |
| `global`, `globalPrefixes` | Removed on every site |
| `hosts[].remove`, `removePrefixes` | Removed only on that site (and its subdomains) |
| `hosts[].keepOnly` | Remove everything except these |
| `hosts[].pathMatch` | Only apply the rule when the path matches |
| `hosts[].pathReplace` | Regex edits to the path (for example Amazon's `/ref=...` segment) |

To add a site, add a host entry and a test case in `test/clean.test.ts`.

#### Rule builder

A visual editor for host rules lives in `tools/rule-builder/`. It is a developer tool and is not shipped in the extension.

```sh
npm run rule-builder        # builds tools/rule-builder/dist/, then open index.html in a browser
npm run rule-builder:watch  # rebuild on changes, including edits to rules.json
```

Paste a link with tracking on it, click each parameter to keep it, remove it, or remove its whole prefix (`ga_*`), and choose hosts and an optional path pattern by clicking the link's parts. The preview runs the real `cleanUrl` against your rule plus the existing ones. The tool also flags problems such as invalid regexes, a host that does not match the example, or another rule's `keepOnly` overriding yours. It gives you the rule JSON, the whole `rules.json` with the rule spliced in (other lines unchanged), and a ready-to-paste test case. Choose "Start from" to edit an existing rule instead.

## Develop

```sh
npm test            # unit tests (vitest)
npm run typecheck
npm run build       # bundles to dist/
npm run package     # dist/ as mintylink.zip for the Chrome Web Store
npm run rule-builder        # visual editor for rules.json (see Rules above)
npm run rule-builder:watch  # same, rebuilding on changes
```

## Roadmap

- User-defined parameters and per-site allow-list in an options page
- Unwrap redirect links (`?url=https://...`)
- Safari build via `xcrun safari-web-extension-converter`
- Publish `cleanUrl` as a standalone npm package

## License

MIT
