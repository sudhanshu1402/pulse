# Cloudflare staging notes

This directory contains an example, with no account or database identifiers. No secret belongs in source control. Use an isolated database for Pulse.

## Bindings and review

- The [configuration example](wrangler.example.jsonc) points to the TypeScript Worker and the static site generated in `dist/site` by `npm run build`. Its five-minute schedule uses UTC. The [schema](schema.sql) describes one row per installation. The database binding is `DB` and the asset binding is `ASSETS`.
- The optional secret bindings are `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`. Set both privately through Cloudflare's secret controls after starting a chat with your own bot. Leave both absent to disable messaging. Do not put their values in chat, a config file or a screenshot.
- A confirmed outage and a recovery each create a message at check time. A failure can take nearly ten minutes to confirm. Messages are sent only for status changes. Delivery failures carry over to the next sweep, up to 3,800 characters. A lost acknowledgement can duplicate a message. The public API omits delivery state and secrets.
- The public GET endpoint is `/api/summary`. It allows anonymous cross-origin reads. Anyone can see the monitored URLs, timing, states and latest incident per page. There is no public probe or write route. The sample is sized for the four default pages. Check payload size and CPU before expanding it.

## Release order

Review the Worker bundle, target list and schema first. The isolated D1 database must exist and have its schema before the schedule can collect results. Confirm a successful scheduled run and a fresh public summary before exposing the portfolio integration. Verify the static page and lab served from the same origin. Check actual resource usage and any existing account load. A local benchmark cannot establish the hosted free-tier margin.

Only once the Worker address exists, use its HTTPS origin without a trailing slash in the portfolio's Pulse data-origin attribute. A missing origin keeps the integration hidden. The local portfolio preview uses the loopback report. Publishing the portfolio automatically triggers GitHub Pages. Removing the integration hides the panel without affecting the status service. Disabling the schedule stops new checks and alerts.

## References

[Scheduled handlers](https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/) · [Worker limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 bindings](https://developers.cloudflare.com/d1/worker-api/prepared-statements/) · [Bot API](https://core.telegram.org/bots/api#sendmessage)
