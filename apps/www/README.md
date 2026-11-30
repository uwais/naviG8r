# NaviG8r marketing site (`apps/www`)

Public marketing site for **navig8r.org**.

| Path | Market | Product |
|------|--------|---------|
| `/` | United States (default) | Dock-to-door orchestration + AI supply chain manager |
| `/in/` | India | FTL freight marketplace |

Market routing:
- Path is authoritative (`/` = US, `/in/` = India).
- `navig8r_market` cookie/localStorage remembers an explicit switcher choice (stand-in for customer profile until signed-in profile routing exists).
- First-time India visitors may be soft-sent to `/in/` (Cloudflare `CF-IPCountry` at nginx when present; otherwise client geo / `Asia/Kolkata` hint).
- Force with `?market=in` or `?market=us`.
- Legacy `/us/*` URLs 301 to the US root paths.

## Local

```bash
cd apps/www
npm install
npm run dev
```

- US: http://localhost:5173/
- India: http://localhost:5173/in/

## Build

```bash
cd apps/www
npm install
npm run build
# output: apps/www/dist  (US static from public/ + India at dist/in/)
```

## Contact form

India (`/in/`) and US (`/demo/`) both post to [FormSubmit](https://formsubmit.co) using their random string (not a naked email). Mail lands at `hello@navig8r.org`.

Until Cloudflare Turnstile is configured (`VITE_TURNSTILE_SITE_KEY`), submit uses **FormSubmit’s reCAPTCHA**. After Turnstile is set, India contact stays on-page and skips that captcha screen.

Next backend if we leave FormSubmit: **Formspree** (Render integration). See [`docs/MARKETING_SITE.md`](../../docs/MARKETING_SITE.md).

## Preview vs production

1. Deploy the Render service `navig8r-www` (see root `render.yaml`).
2. Share the `*.onrender.com` preview URL for design/copy sign-off.
3. Custom domains `navig8r.org` / `www.navig8r.org` in Render DNS.
