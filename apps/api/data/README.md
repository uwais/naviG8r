# Alpha and beta API seed stores

`store-alpha.json` and `store-beta.json` are synthetic, version-8 API stores for manual QA. They share the same test users, IDs, and phone numbers; beta adds extra boundary examples. Neither file is copied from production.

## Test accounts

All numbers use the default India country code (`+91`). Add the same ten numbers to the Firebase phone-auth test-number configuration used by alpha and beta, with the same fixed verification code. Do not put that code in this repository.

| Phone | Account | Main role |
| --- | --- | --- |
| `9000000101` | QA Platform Admin | `ADMIN` |
| `9000000102` | QA Platform Ops | `OPS` (`OPS_AGENT` membership) |
| `9000000103` | QA Platform Finance | `FINANCE` |
| `9000000104` | QA Platform Admin Finance | `ADMIN` + `FINANCE` |
| `9000000105` | QA Shipper Admin | Shipper admin for QA Shipper North |
| `9000000106` | QA Multi Organization User | Shipper member for North; shipper admin for South |
| `9000000107` | QA Solo Carrier Owner | Approved solo carrier, pending carrier, and rejected carrier memberships |
| `9000000108` | QA Fleet Owner | Fleet carrier owner |
| `9000000109` | QA Fleet Dispatcher | Fleet dispatcher |
| `9000000110` | QA Fleet Driver | Assigned fleet driver |

The multi-organization accounts should select an organization after sign-in; their permissions must not be combined across memberships. The inactive membership on the multi-organization account is intentional. The two platform admin-capable accounts support the last-admin protection flow.

## What the snapshots demonstrate

Both files include platform, shipper, solo-carrier, fleet-carrier, and carrier-review organizations; KYC states; role-specific users; trips; shipments; payments; ledger and bookkeeping payout examples; posted loads; conversations; and notifications. `store-beta.json` adds another open Load Board example and a synthetic integration failure event. POD photos are generated QA placeholders with matching files under `pod-photos/`, not real delivery documents. The API rebases example timestamps only in `NODE_ENV=alpha` or `NODE_ENV=beta`, preserving relative ages and date-only pickup windows; the checked-in files remain unchanged in the Docker image. Production does not run the rebase step.

These are UI/demo starting states. Denied actions, race conditions, retries, and exact timing boundaries remain covered by automated API tests; adding a record to a seed does not replace those tests.

## Docker and Render paths

The root `Dockerfile` copies `apps/api` into the image and sets `/app/apps/api` as its working directory. Render points `DATA_FILE` directly at the live JSON in the image using paths relative to that working directory:

- Alpha: `./data/store-alpha.json` (resolves to `/app/apps/api/data/store-alpha.json`)
- Beta: `./data/store-beta.json` (resolves to `/app/apps/api/data/store-beta.json`)

Alpha and beta do not attach Render disks. Their POD placeholder files are next to the JSON under `/app/apps/api/data/pod-photos/`. The API writes directly to these paths. Render's filesystem is ephemeral, so changes reset to the image's checked-in JSON and photos after a restart or redeploy. This is intentional for QA and avoids persistent-disk charges. Production keeps its separate `/data/store.json` disk configuration. `PERSISTENCE=DB` / Postgres does not read these JSON files.

For local runs, use a temporary working copy so the API does not modify the tracked fixture:

```bash
cp apps/api/data/store-alpha.json /tmp/store-alpha-runtime.json
mkdir -p /tmp/pod-photos
cp -R apps/api/data/pod-photos/. /tmp/pod-photos/
DATA_FILE=/tmp/store-alpha-runtime.json \
node --experimental-strip-types apps/api/src/index.ts
```

For a beta-style local run, copy `store-beta.json` to the same temporary path instead. Don't point a local `DATA_FILE` at the checked-in JSON unless you intend to change the fixture itself.

## Updating the seed data with product changes

When a change adds or changes a store field, role, permission, status, or user-visible workflow:

1. Update both snapshots to keep the same ten account IDs and phone numbers. If a test phone changes, update Firebase's alpha/beta test-number configuration at the same time.
2. Add or update at least one linked example for each new visible state, and keep all IDs and relationships valid across organizations, memberships, vehicles, trips, shipments, payments, ledger lines, payout batches, and notifications.
3. Keep financial rows synthetic and internally consistent. Use `MOCK` payment records and `BOOKKEEPING` payout examples; never add live Razorpay IDs, bank details, integration secrets, OTP challenges, auth sessions, Firebase UIDs, push tokens, or production data.
4. Refresh the seed examples and their dates when a workflow's expiry or timing rules change. A fresh container shifts timestamps and calendar dates by the same age offset from `seedTimestampUtcMs` before the API loads the live store.
5. Update this README when the account roster or sign-in steps change.

The snapshots are intentionally committed despite the broader `apps/api/data/*.json` ignore rule. Keep runtime stores and local photo uploads out of Git.
