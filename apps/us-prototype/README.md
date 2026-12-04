# NaviG8r US prototype (`apps/us-prototype`)

A clickable, synthetic-data prototype of the NaviG8r US product (PRD v3.2). It walks through 10 dock-to-door journeys on fictitious sites, carriers, trailers, and people. The UI is labelled **Prototype · synthetic data**. This is not the production product.

Hash routing is used (`#/j/1` through `#/j/10`). Query flags:

| Flag | Effect |
|------|--------|
| `?demo=1` | Shortens animation and simulated-latency timings |
| `?reset=1` | Clears `n8r.*` localStorage so every visit starts from the same scenario |

A good share link opens journey 1: `/?demo=1&reset=1#/j/1`.

## Local

This app is excluded from the root npm workspaces (`!apps/us-prototype`) so `npm ci` here uses this directory's lockfile. The monorepo root still installs `apps/api` and `apps/www` only.

```bash
cd apps/us-prototype
npm ci
npm run dev
```

Then open http://localhost:5173/?demo=1&reset=1#/j/1

Build a production bundle (output: `apps/us-prototype/dist`):

```bash
cd apps/us-prototype
npm ci
npm run build
npm run preview
```

Vite `base` is `/`, which is correct for a dedicated Render static site (not a subpath on navig8r.org).

## Render

The root Blueprint (`render.yaml`) declares a static site named `navig8r-us-prototype`:

- `rootDir`: `apps/us-prototype`
- `buildCommand`: `npm ci && npm run build`
- `staticPublishPath`: `dist`
- SPA rewrite: `/*` to `/index.html`
- `buildFilter` paths: `apps/us-prototype/**` so other monorepo commits do not rebuild this site

This service is a Git-built static site. It is an exception to the image-backed Alpha/Beta/Production release model used by the API, customer-web, and www services. Applying the Blueprint (or creating an equivalent static site in the Render dashboard) will provision it. Do not change or replace those existing services when you apply the Blueprint. Review the sync diff first.

Once created, the site is served at `https://navig8r-us-prototype.onrender.com` (Render may add a suffix if that name is taken). It does not expire.

## Linking from navig8r.org

The live marketing site can point a nav item or CTA at the Render URL, for example:

`https://navig8r-us-prototype.onrender.com/?demo=1&reset=1#/j/1`

Optional follow-up (not in this PR): attach a custom subdomain such as `demo.navig8r.org` in the Render dashboard and add the DNS records Render shows. See Render custom domains. Leave `navig8r.org` / `www.navig8r.org` on the existing www service.
