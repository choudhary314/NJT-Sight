# NJT Sight — Cloudflare Worker Proxy ($0/month)

This lightweight Cloudflare Worker proxies **NJ Transit's live RailData API** (`raildata.njtransit.com`) with strict CORS headers so your Even Realities G2 `.ehpk` package can display **real-time departures, delays, cancellations, and live NY Penn / Hoboken track numbers** with zero cold starts on Cloudflare's free tier (**100,000 requests/day**).

Choose either **Public Multi-User Mode** (zero hardcoded NJT credentials—safe to share your `.ehpk` with everyone) or **Personal Zero-Login Mode** (just for yourself).

---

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

---

## 2. Choose Your Credential Mode

### Option A: Public Multi-User Mode (Recommended for Sharing)

Store **zero** NJ Transit credentials on the server. Set only one random encryption key:

```bash
npx wrangler secret put SESSION_SECRET -c worker/wrangler.toml
```

*(Generate a strong random secret with `openssl rand -hex 32`.)*

How it works for every commuter who installs your `.ehpk`:
- Each user signs in on their phone with **their own** free [NJ Transit Developer Portal](https://developer.njtransit.com/) account.
- Your Worker exchanges their login for a 24-hour NJT token, seals it inside an **AES-256-GCM encrypted token** keyed by `SESSION_SECRET`, and never stores any password or user data on Cloudflare.
- **24-hour session (default):** Saved privately inside the Even app on the user's phone—their password is never stored anywhere.
- **Opt-in 30-day Stay Signed In:** When checked, the Worker seals an auto-refreshing encrypted token capped strictly at 30 days. Whenever NJ Transit expires the daily 24-hour token, the Worker silently fetches a fresh one and returns an updated sealed token via `X-Refreshed-Session-Token` so commuters stay signed in for a full month without re-typing their login.
- A shared 25-second departure cache protects NJ Transit's API when multiple commuters check the same station.

### Option B: Personal Single-User Mode (Zero Phone Login)

If this Worker is just for yourself, store your NJ Transit login directly as encrypted Cloudflare secrets so your glasses show live trains immediately with no phone sign-in at all:

```bash
npx wrangler secret put NJT_USERNAME -c worker/wrangler.toml
npx wrangler secret put NJT_PASSWORD -c worker/wrangler.toml
```

> **Optional settings:** Change `NJT_API_ENV = "test"` in `worker/wrangler.toml` to use NJ Transit's sandbox, or set `PROXY_ACCESS_KEY` via `wrangler secret put` if you want to restrict access to callers sending `X-Proxy-Key`.

Verify your Worker is live by opening `https://njt-sight-proxy.<your-subdomain>.workers.dev/` in a browser—you should see `"ok": true`.

---

## 3. Connect Your Even Hub `.ehpk` Package

In your GitHub repository go to **Settings → Secrets and variables → Actions → Variables** and add:

| Variable Name | Value |
|---|---|
| `VITE_API_BASE_URL` | `https://njt-sight-proxy.<your-subdomain>.workers.dev` |

Then run the **Build & Release Even Hub Package** workflow (or bump `app.json` version and push). The GitHub Action automatically:
1. Bakes your Worker URL into the app (`VITE_API_BASE_URL`).
2. Adds your Worker origin to `app.json`'s `network` permission whitelist inside the `.ehpk` bundle.
3. Publishes a ready-to-install `njt-sight.ehpk` that works out of the box on phones.

Users can also paste or switch their Worker URL anytime inside the phone app under **Account & Setup → Cloudflare Worker Proxy URL**.

### Optional: Auto-Deploy Worker from GitHub Actions

Add `CLOUDFLARE_API_TOKEN` (and optionally `CLOUDFLARE_ACCOUNT_ID`) under **Settings → Secrets and variables → Actions → Secrets**. The included `.github/workflows/deploy-worker.yml` workflow will automatically redeploy the Worker whenever files in `worker/` change.
