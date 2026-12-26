# Tyson Rich Outdoors Worker

The public site, guide workspace, and local tools use TypeScript. Cloudflare
Workers serves the site, D1 stores records, and R2 holds private media. The
browser build combines JavaScript from `browser/`, CSS from `styles/`, and
static files from `public/` in `dist/worker-assets/`.

## Develop and verify

From the repository root with Node 24 and npm 11:

```sh
npm --prefix production ci
npm --prefix production run db:migrate
npm --prefix production run dev
node production/scripts/check.ts
```

Add `--all` to verify every step and test file. The default check reruns work
affected by your edits.

The local Worker listens on http://127.0.0.1:8787. Run
`npm --prefix production run intake:local` to prepare isolated request intake
and local capacity measurements. Start dev after setup so it picks up the
ignored local intake key. The [verification guide](VERIFICATION.md) covers
browser checks and packaging.

## Live operations

The production entry point uses `wrangler.launch.jsonc`. See the
[launch](LAUNCH.md), [rollback](ROLLBACK.md), and [recovery](RECOVERY.md)
runbooks. Google sign-in requires the configured and enabled administrator
identities. Booking and recommendation requests depend on current intake
capacity. The guide workspace supports phone reservations, direct balance
records, capacity review, images, and record export and deletion. Public
payments, automated email, and provider catalog refresh are unavailable.

D1 migrations preserve existing booking, payment, notification, and photo
history. Provider webhook routes retain their unavailable responses. Use the
[recovery runbook](RECOVERY.md) for isolated restores and historical data.

## Historical tools

The Java demo, local photo review, temporary administrator setup, sandbox
Stripe, Resend and Square adapters, and release-era verifier are available at
commit `c555706`. See the [legacy import runbook](MIGRATION.md) for the demo's
private data.
