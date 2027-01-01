# Pulse

A web page can return HTTP 200 and still be broken. Pulse checks for the content a visitor expects, tracks response times and confirms failures before raising an incident.

**Try it locally** · [Status report](http://127.0.0.1:4320/) · [Stop a worker](http://127.0.0.1:4320/#experiment) · [Operations dashboard](http://127.0.0.1:4317/)

## Run it

Use Node.js 22.13 or newer. Review [targets.json](targets.json) first. Starting the local monitor sends one GET per configured page, then repeats every five minutes.

```sh
npm ci
npm run dev
```

In another terminal in the same directory, run `npm run preview`. The operations dashboard listens on port 4317 and the public view on port 4320. Both bind to loopback. Stop each with Ctrl+C.

Open the recovery lab. Start the sample order, stop the worker, then resume. The browser terminates a real Web Worker. A second worker uses [Keel](https://github.com/sudhanshu1402/keel) to restore the run from two saved steps. Verify that the issue count stays at one when delivery completes. The checkpoint lives in the current tab and is lost on refresh. No payment, email or real order is involved.

## Two ways to collect checks

```mermaid
flowchart LR
    A[Local timer] --> B[Keel workflow]
    B --> C[HTTPS and content checks]
    C --> D[Local history]
    D --> E[Dashboard and CSV]
    D --> F[Report preview]
    G[Cloudflare schedule] --> H[Worker]
    H --> I[HTTPS and content checks]
    I --> J[(D1 snapshot)]
    J --> K[Public summary API]
    K --> L[Status and portfolio]
    J --> M[Optional Telegram alerts]
```

The local collector saves each measured batch with Keel before updating the history file. Resuming an interrupted publish reuses saved measurements. A crash before that checkpoint can repeat the GETs. Run one local process per working directory. History covers seven days and open incidents. The dashboard checks for updates every 15 seconds. Optional browser alerts require permission and an open tab. Sleeping computers miss checks.

The Worker is a separate collector. It keeps 90 UTC day buckets and the most recent 24 hours of individual measurements in one bounded snapshot for the four configured pages. It uses a conditional update per time slot. A repeated event after a successful write skips probes. Overlapping events can issue extra GETs, but only the winning write can send alerts. The [cloud guide](cloud/README.md) describes staging and limits. The local preview uses local history only and never backfills cloud data.

## What counts as healthy

- A check needs a 2xx response and a case-sensitive marker in the first 256 KiB of the body within eight seconds. Redirects fail. Pulse does not execute page JavaScript.
- The four HTML targets also check same-origin stylesheet, script and image references. Pulse samples up to 128 bytes per file and checks status, MIME type and HTML fallbacks. Each page needs a stylesheet and a script. More than ten unique references fails the check before any asset request. The whole page shares the eight-second deadline.
- This covers static tags in the first 256 KiB. It cannot detect a JavaScript exception, a missing dynamic import or a broken layout. The bounded parser assumes ordinary static markup and document-relative URLs.
- Response time runs from request start until all enabled checks finish or the first one fails. The public chart shows passing checks and daily means. The local dashboard reports the median of passing checks.
- A second failure within 7½ minutes confirms an incident. The first successful check resolves it. Duration starts at the first observed failure.
- Missing checks stay blank. The percentage counts recorded checks and does not guarantee continuous availability. Readings older than 7½ minutes are marked unknown. A shared host or a local network outage can affect multiple pages.
- Keep the target file trusted. Use public HTTPS pages you control, with no credentials or query parameters. Give a changed marker or address a fresh ID when switching targets. The public report includes page names, addresses, HTTP results and timing.

## Reproduce the tests

```sh
npm run check
npm test
npm run bench
```

The main tests and benchmark use temporary files, in-memory SQLite and synthetic responses. For the optional Cloudflare runtime check, install the isolated tools with `npm ci --prefix verify`, then run `(cd verify && node edge.mjs)`. The emulator intercepts outbound probes, uses ephemeral D1 and replays a scheduled event. It needs no Cloudflare account.

### Local benchmark

A recorded run on macOS arm64 with Node 22.23.2 processed **1,000 synthetic sweeps** of four pages each. After seeding 90 UTC days, median processing time was **0.238 ms** per sweep and p95 was **0.300 ms**. The final snapshot was 39,584 bytes. [The harness](tools/bench.mjs) includes serialization, aggregation and in-memory SQLite reads and writes. It excludes websites, Telegram, hosted D1 and network time. Cloud CPU usage still requires a hosted measurement.

## License

[MIT](LICENSE). The browser build includes the license for the pinned Keel runtime.
