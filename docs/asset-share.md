# Asset share snapshots

The ticker popup's Share action loads a nested sheet on demand. PNGs (1080 × 1350,
4:5) are rendered locally with Canvas; no image is uploaded. Native file sharing
is offered only when the browser supports it. Download is always available;
image clipboard support is feature-detected. OS share cancellation does not
trigger a download. Other share/clipboard failures fall back to download.

## Data contract

- Independent `/api/history/[symbol]?range=3M` endpoint; no schema migration,
  database write, scheduled updater change, or ticker-info cache change.
- Allowlisted ASCII ticker symbols (up to 12 characters), eight explicit ranges,
  USD only. A foreign currency, wrong instrument, malformed/empty provider result,
  or Yahoo failure is unavailable, never a synthetic chart or dollar relabeling.
- Yahoo chart raw close prices, **not dividend-adjusted total returns**. The
  headline price and change end at the last plotted bar, not a separately timed
  regularMarketPrice quote. High/low labels are **bar closes**, not intrabar highs.
- 1D means latest provider session, not necessarily today; uses Yahoo's session
  `chartPreviousClose`. 1W uses Yahoo's five-session chart, 30-minute bars.
  1M/3M/6M/1Y use daily bars; 5Y uses weekly bars. These periods compare first
  available close to last available close (not the persisted dashboard's return
  convention). Weekly boundaries can precede the nominal start date.
- YTD fetches two years of daily bars to retain the actual last prior-year close,
  including late December. It filters the current calendar year in the provider's
  IANA exchange timezone; DST and Jan 1 are not inferred with fixed UTC offsets.
  Missing 1D/YTD baseline yields unavailable change, not first-bar substitution.
- The image gives the final **bar timestamp** in exchange time, not a claim about
  quote freshness. A daily bar's timestamp can denote session open; a weekly bar
  can denote week start. All prices may be delayed.
- The six lower tiles are explicitly labeled **stored dashboard returns**; their
  refresh time and methodology can differ from the chart. When history fails,
  the fallback price is explicitly stored, with update time unavailable.
- Sampling retains first/last/extreme closes with a strict 240-point ceiling.
  The line is sampled; it is not a full-resolution trading chart.

## Bounds and failure behavior

Only two fixed HTTPS Yahoo hosts are used, redirects are refused, each attempt
has a 6-second abort deadline including body reads, and decompressed body reads
are capped at 2 MB. Parser arrays are bounded. Concurrent duplicate requests are
coalesced; unique requests are capped at 16 per server instance (503 when busy).
Server cache: at most 400 payloads, five-minute TTL; browser cache: at most 80,
five-minute TTL. HTTP responses use no-store so an outer CDN does not extend the
bar's freshness. These are instance-local limits, not an authenticated global
rate limiter; public-provider quotas remain a production consideration.

Sheet focus is trapped and restored to the trigger on close. The parent popup
is inert while sharing. Escape closes the sheet before the parent, while the
parent's existing iOS scroll lock remains active. Old fetch/render completions
are ignored after cancellation and export is disabled until the current
symbol/range/theme image is ready. Object URLs are revoked on replacement and
unmount; image-generation errors are visible rather than an endless spinner.

## Verification

Offline regression suite and project typecheck:

```sh
npm test
npx tsc --noEmit --incremental false
npm run build
```

Optional isolated browser suite, using an **already installed** Python
Playwright and Chrome (defaults to `/usr/bin/google-chrome`; adjust that path for
your machine). It runs actual TSX, renderer, theme and watchlist modules with
fixture transport, adapting only `next/dynamic` to React lazy/Suspense. It does
not claim a full Next deployment test. Use a scratch directory outside Git:

```sh
OUT="$HOME/.hermes/cache/scratch/eagleview-share-browser"
node tests/share-browser-harness.cjs "$OUT"
npx tailwindcss -i app/globals.css -o "$OUT/style.css"
python tests/share_browser.py "$OUT"
```

Checks desktop/mobile layouts, saved PNGs, range/theme changes, unavailable
history, focus trap/restoration, nested Escape, native cancellation, share and
clipboard rejection download fallbacks, and canvas failure state. Fixture
prices/images are test data, **not live prices**. No Playwright app dependency
was added; this optional suite needs the external Python/browser tools.

Read-only opt-in Yahoo probe (not part of offline tests):

```sh
node tests/share-live.cjs "$HOME/.hermes/cache/scratch/eagleview-share-live"
```

Integration verification on 2026-12-03: all eight AAPL range requests through the
actual GET implementation returned HTTP 200 with valid parsed chart payloads.
Latest returned session was December 2, not a fabricated December 3 quote. YTD
baseline came from the previous year's chart close. Provider availability is
not guaranteed by this one probe.

Local build compiled and typechecked, then failed prerendering database-backed
pages because `supabaseUrl` is not configured. No fake Supabase URL/key was
supplied to manufacture a successful build. Existing Market Pulse and key-stat
regressions remain in the full node suite. Real Safari/iOS OS share-sheet and
clipboard permissions still need device testing; headless Chrome mocks verify
application fallback behavior, not operating-system delivery.
