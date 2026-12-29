# NJT Sight — Cloudflare Worker Proxy ($0/month)

This lightweight Cloudflare Worker proxies **NJ Transit's live RailData API** (`raildata.njt.gov`) with proper CORS headers so your Even Realities G2 `.ehpk` package can display **real-time departures, delays, cancellations, and live NY Penn / Hoboken track numbers** with zero cold starts on Cloudflare's free tier (100,000 requests/day).

## 1. Deploy in 2 Minutes (CLI)

From the repo root:

```bash
# Sign in to your free Cloudflare account (opens browser)
npx wrangler login

# Deploy the Worker
npx wrangler deploy -c worker/wrangler.toml
```

Wrangler prints your live Worker URL, for example:
`https://njt-sight-proxy.<your-subdomain>.workers.dev`

## 2. Add Your NJ Transit Credentials as Encrypted Secrets

Store your NJ Transit Developer Portal login directly in Cloudflare so you never have to re-enter it on your phone:

```bash
npx wrangler secret put NJT_USERNAME -c worker/wrangler.toml
npx wrangler secret put NJT_PASSWORD -c worker/wrangler.toml
```

> **Optional:** If you want to test against NJ Transit's sandbox first, change `NJT_API_ENV = "test"` in `worker/wrangler.toml`. If you'd rather sign in from your phone instead of storing secrets, set a random `SESSION_SECRET` (`npx wrangler secret put SESSION_SECRET -c worker/wrangler.toml`) so phone sessions work across all edge nodes.

Verify it's live by opening `https://njt-sight-proxy.<your-subdomain>.workers.dev/` in a browser — you should see `"configured": true, "provider": "njtransit"`.

## 3. Connect Your Even Hub `.ehpk` Package

In your GitHub repository go to **Settings → Secrets and variables → Actions → Variables** and add:

| Variable Name | Value |
|---|---|
| `VITE_API_BASE_URL` | `https://njt-sight-proxy.<your-subdomain>.workers.dev` |

Then run the **Build & Release Even Hub Package** workflow (or bump `app.json` version and push). The GitHub Action automatically:
1. Bakes your Worker URL into the app (`VITE_API_BASE_URL`).
2. Adds your Worker origin to `app.json`'s `network` permission whitelist inside the `.ehpk` bundle.
3. Publishes a ready-to-install `njt-sight.ehpk` that connects straight to your live NJ Transit feed on launch.

You can also enter or switch your Worker URL anytime inside the phone app under **Account & Setup → Cloudflare Worker Proxy**.
