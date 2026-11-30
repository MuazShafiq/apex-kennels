# Apex public booking alias (Cloudflare Pages)

The existing `apexkennels.pages.dev` project forwards to the Apex Worker via its `APEX_BACKEND` service binding.

## Protected staff gateway

- Staff forwarding requires `APEX_STAFF_PAGES_ENABLED=true`, the canonical HTTPS Pages origin, and a Cloudflare Access assertion. Versioned deployment URLs and previews stay closed. The Worker validates the signature, issuer, audience and allowlisted email and validates same-origin mutations.
- The existing Apex Staff application covers the canonical `/staff` and `/staff/*` destinations alongside its original Worker hostname. Its audience and allow policy apply to both. Keep `/` and `/book` public.
- Capture the current deployment before deploying this project from `gateway/pages` using `npx wrangler pages deploy site --project-name apexkennels --branch main`. Wrangler discovers the nested `wrangler.jsonc` in that directory. Check signed-out, valid unallowlisted and allowlisted staff sessions, including queue, direct detail links, Studio assets, Settings and PDF. Keep the original Worker staff URLs active. If a check fails, roll back in the Pages dashboard and verify both hosts again.

## Restricted gateway

- `GET /` forwards to the public homepage. `/site/*` serves shared public assets and `/book` serves the booking preview.
- The only exposed API paths are `GET /api/book/config`, `GET /api/rate-card/current`, `POST /api/book/location`, and `POST /api/book`.
- Intake, webhook, health, demo and all other routes return local 404 without reaching the Worker.
- The `APEX_BACKEND` Service Binding points to `apex-kennels-api` within Cloudflare; no public external proxy, new database, API key or broader CORS.
- The existing upstream booking feature flag remains authoritative. **This gateway does not enable public submissions.**

The Pages Wrangler configuration is nested to keep Pages deployment separate from the Worker.

## Verification

From repo root, run `node --test gateway/pages/gateway.test.mjs` and `npm.cmd run cf:check`. Node tests cover restricted routes and proxy behavior, not actual Pages deployment or the Turnstile hostname.

## Production smoke

Run `node scripts/check-production.mjs` from the repo root. Both booking origins must return closed config and reject the empty booking POST with 503. Signed-out Pages staff must redirect to the Apex Access team. Pages intake, webhook and demo routes return 404. The original Worker remains the Form target.
