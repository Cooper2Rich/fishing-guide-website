# Provider capability enablement

The October 31, 2026 owner amendment permits website launch with provider
capabilities disabled. Provider validation is a pre-enable gate for each feature,
not a prerequisite for launching public information and unpaid request intake.
This document supersedes older US-028 whole-site sandbox prerequisites in
LAUNCH.md and VERIFICATION.md; their validation matrices and private evidence remain.

## Current release behavior and exact controls

The launch configuration (`wrangler.jsonc`) explicitly sets `PROVIDER_MODE=disabled`,
`STRIPE_SANDBOX_ENABLED=false`, `RESEND_SANDBOX_ENABLED=false`, and
`SQUARE_CATALOG_ENABLED=false`. Keep these values at launch. No Printful outbound
adapter or activation flag exists: supplier checkout stays pending behind the
Square storefront and fulfillment validation. Never infer activation from a key,
dashboard URL, cached listing, or another provider's flag.

`APP_ENV=live` permits public pages and unpaid intake; it does not enable any
provider. Current adapters accept only `APP_ENV=preview` with
`PROVIDER_MODE=disabled` and their own explicit sandbox flag plus validated
configuration. Live Stripe, Resend and Square activation is intentionally not
implemented. Do not change PROVIDER_MODE to live or weaken test-key guards.
Production enablement needs a separately reviewed implementation after the
evidence and authorization below, not merely a flag flip.

The separately published administrator-setup wrapper (`wrangler.admin.jsonc`,
`src/admin-preview.ts`) intentionally serves a preparation page instead of public
forms. It is not the Option A launch entry point. An authorized website launch
must use the full `src/index.ts` entry point with configured D1, current intake
capacity and INTAKE_SECRET. This story does not deploy or replace that existing
administrator setup site.

Google administration is independent: `GOOGLE_AUTH_ENABLED=false` by default;
approved Google client ID, distinct Tyson/Cooper subjects, D1 provisioning and
existing authentication validation are required to enable it. Provider failures
must not disable configured administrator sign-in. Real Google authentication
still requires its own approved setup; local fixtures do not prove that setup.

Unpaid forms MUST remain open with configured D1, current prices/capacity and
INTAKE_SECRET. They persist requests and estimates, not reservations or payments.
Tyson checks `/guide/requests` **DAILY**, follows up manually, and records follow-up.
There is **NO email alert**, to staff or customers. Keep the on-screen reference;
call (903) 286-3878 for booking/payment arrangements or urgent follow-up.
Queued outbox rows are pending work, never proof of notification. Disabling mail
must not undo intake or consume pending delivery attempts. Review old queues and
obsolete/time-sensitive messages before any future enablement; never bulk-send
the launch backlog without review. Merchandise stays coming soon/pending, with
nothing purchasable. Approval and payment must not expose old checkout URLs.

## Required procedure for each capability

1. Record the current release commit, then create a dedicated test branch from
   that exact release (for example `validation/stripe-<release>`). Run
   `git switch -c validation/stripe-<release> <release-commit>` in the remote
   checkout when that separate validation task is authorized. Scope the branch
   to one capability; creating it does not authorize deployment.
2. Keep every unrelated flag false. For Stripe set only
   STRIPE_SANDBOX_ENABLED=true in isolated preview with test keys, webhook secret
   and exact HTTPS STRIPE_RETURN_ORIGIN. For Resend set only
   RESEND_SANDBOX_ENABLED=true with the existing guarded RESEND_API_KEY,
   RESEND_WEBHOOK_SECRET, RESEND_FROM, TYSON_ALERT_EMAIL, MAIL_ORIGIN and
   RESEND_TEST_RECIPIENT configuration. Current code permits provider-owned test
   recipients only; broader controlled recipients require separate reviewed code.
   For commerce set only SQUARE_CATALOG_ENABLED=true with scoped token, exact
   SQUARE_STORE_ORIGIN and SQUARE_ONLINE_CHANNEL. SQUARE_FULFILLMENT_PROOF is not
   verified-us028 until the full commerce matrix is accepted. A Square catalog
   flag alone is not permission to sell or place Printful orders.
3. With explicit authorization for controlled provider testing, validate the
   matrix below. No live-mode calls, real customer messages, paid upgrade or
   supplier purchases are implied by this runbook. Save private receipts under
   `.codex/ralph/logs/<capability>-<date>/`; do not publish secrets or raw PII.
4. Bind receipts to exact commit, source/config/input hashes (non-secret values
   and secret version identifiers only), provider/API versions, environment,
   timestamps, test cases and outcomes. Record measured CPU, requests, D1/R2,
   provider quotas, account-wide usage/headroom and free-plan fit per capability.
   Measure actual provider runs; offline wall time and mocks are not CPU or
   sandbox proof. No paid upgrade. Keep failures and unknown outcomes explicit.
5. Run the full offline check and applicable local browser matrix on the final
   revision. Rebase/release changes invalidate affected evidence. Existing sandbox
   receipts may be reused only after proving all relevant inputs unchanged;
   preserve original receipts and document the comparison. Mocks prove guards,
   not provider delivery, fulfillment, payment or free-budget fit.
6. Obtain explicit owner authorization naming capability, exact revision,
   environment, evidence and activation scope. Implement/review any required live
   adapter support separately. Review final config diff: enabling one capability
   must never enable Google, payment, mail or commerce alongside it. Re-run
   disabled-route/webhook/outbound tests for all unrelated capabilities.
7. Before an authorized activation, snapshot configuration and pending business
   states. Roll back the single capability flag first, retain data/webhook facts,
   reconcile ambiguous provider outcomes manually, and show phone/pending copy.
   Do not restore an old database over new requests or treat a disabled webhook
   refusal as a processed payment. Arrange controlled replay/reconciliation after
   review. No automatic retries against live providers during rollback.

## Pre-enable matrices (required independently)

* Stripe: 31-minute and 72-hour approvals; day-2/day-3 renewal and hosted payment;
  final 30-minute window; concurrent creation, lost responses, expiry/payment
  races; idempotency, refunds and reconciliation. Preserve sandbox key guards.
  Browser success alone is not payment proof. Record per-path CPU/free-budget fit.
* Resend: verified domain/sender, explicitly controlled recipients only; delivery,
  bounce, complaint and webhook events/signatures/replay; lost-response retry and
  suppression. Prove no customer or staff sends when disabled. Record measured
  CPU, daily/monthly free allowance and account-wide headroom.
* Square/Printful: stocked, supplier and mixed fulfillment; variants, stock,
  US50/DC eligibility, item/tax/shipping/final totals, branding and working return
  links. Verify supplier mapping/funding and split-order expectations with no paid
  upgrade. Record measured CPU/free-plan fit and provider account-wide quotas.

Outstanding native sandbox cases remain pending until those receipts exist.
Website launch authorization and future per-capability activation authorization
are distinct. This runbook grants neither deployment nor provider-call authority.
