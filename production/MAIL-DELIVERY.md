# Mail delivery history

The Resend sandbox implementation is available at commit `c555706`. The current Worker keeps the queue, delivery history, and authenticated status controls. Email delivery is disabled.

US-020 implements local sender behavior. No real Resend request, domain setup,
account provisioning or customer message was performed. Actual verified-domain
delivery and signed callback proof remain US-028 owner-controlled sandbox gates;
live activation remains US-029. Aggregate cron CPU/D1/free-plan fit remains
US-025, including the existing financial recovery phases.

## Configuration and recipient boundary

Missing configuration disables provider calls. The independent preview gate
requires APP_ENV=preview, PROVIDER_MODE=disabled, RESEND_SANDBOX_ENABLED=true,
RESEND_API_KEY, RESEND_WEBHOOK_SECRET, RESEND_FROM, TYSON_ALERT_EMAIL,
RESEND_TEST_RECIPIENT and an exact HTTPS MAIL_ORIGIN. Do not put secrets in
Wrangler vars, Git, screenshots or logs. CUSTOMER_ACCESS_SECRET is independently
required to reconstruct the original approval link issuances.

The logical recipient is resolved from server-owned configuration or the approved
inquiry. Request/recommendation alerts resolve only to Tyson. Neither Cooper nor
the guest is copied on initial intake. Phone drafts also create no customer mail;
Tyson's final phone confirmation queues a truthful zero-online-deposit notice.
Preview always substitutes the chosen provider-owned test inbox; an arbitrary
guest or staff mailbox cannot be used as RESEND_TEST_RECIPIENT. The only accepted
values are delivered@resend.dev, bounced@resend.dev, complained@resend.dev and
suppressed@resend.dev. The adapter also refuses extra cc/bcc/reply-to/header fields.
Live customer delivery has no activation path in this implementation.

## Durable requests and delivery facts

One event/recipient creates one immutable outbox intent. The first dispatch
freezes a versioned recipe and SHA-256 body digest, plus a random correlation ID
used for its permanent `mail-<uuid>` idempotency key. The recipe stores fixed
non-bearer content, sender/test-recipient, a logical recipient digest and issuance
references. Full and payment-only bearer URLs exist only in the transient request
body, reconstructed using the independent customer secret. Retry bodies must
match the original digest and current recipient, approval, state and issuance.
Revocation, payment, cancellation, expiry or replacement suppresses an obsolete
new attempt. A possibly dispatched obsolete message instead keeps a
reconcile-required exception. A terminal verified refund notice is still eligible
after a later request workflow; it does not require the original approval to be
current. A stale refund-pending notice is suppressed after verified success.

Application retries use 1/5/15/60 minutes, then hourly, bounded by the original
24-hour intent window. Uncertain sends stop before the provider's 24-hour key
retention boundary (a five-minute margin); no automatic replacement key is issued.
Provider response bodies and webhook bodies are capped at16KiB. Requests abort
after10 seconds; signed webhook input reads are bounded at5 seconds. Rate-limited
responses honor bounded Retry-After seconds; a shared durable circuit admits at
most one dispatch per second and pauses after five transient failures or one
permanent error. Each scheduler invocation attempts at most one provider request.

The webhook verifies the exact raw UTF-8 bytes using Svix's ID, delivery timestamp
and HMAC-SHA256 signature, with a five-minute freshness tolerance. Only supported
authenticated status facts are retained; raw bodies and private mail are absent.
An early event can bind before the POST response only if its random intent tag,
preview tag, exact sender, single recipient, subject, dispatch witness and unique
provider message ID match the frozen recipe inside the same transaction. Unknown
or conflicting identity remains unmatched. Duplicate IDs with a different payload
digest abort the transaction. A bounce dominates delivery/sent; delivery dominates
failed/sent; stale events cannot reset the resulting delivery state or failure
reason. `sent` means accepted by Resend, while `delivered` means recipient-server
acceptance, not an inbox-placement guarantee.

## Capacity and schedules

Each dispatch atomically claims both day and month capacity before the external
request. When the exact approval has remaining projected capacity, one unit is
consumed from that reservation rather than reserved twice. Partial consumption
increments used, decrements reserved and retains the immutable original units.
Trusted measurements must carry all outstanding reservations into a new window;
dispatch still requires fresh current day/month measurements and checks hard
limits in SQL. Elapsed reservation expiry never forgives an uncertain cost.
Unused mail headroom releases one resolved/superseded approval per pass after
related queued messages are resolved; current unpaid holds and ambiguous sends
retain their protection. Later independent reminders reserve fresh capacity.

A schedule is indexed from the durable confirmation mutation time: original
deposit_confirmations.confirmed_at, phone confirmation audit time, or the
replacement's own change_operations.created_at. Query-only provider payment
observations cannot invent that witness. The due point is start_at minus exactly
86,400,000ms, including across Chicago DST. Confirmation must strictly precede
that point. A message is eligible only in the first60 seconds after it, with
current approval/state/allocation revalidation before dispatch. Late confirmations,
old approvals, late retries and duplicate minute jobs cannot cause catch-up mail.
An indexed current-window selection takes priority over the old history queue;
cleanup touches at most100 overdue schedule rows per pass.

## Operator recovery

Service status shows pending/sending/sent/delivered/bounced/failed/suppressed and
exceptions without exposing bearer links or contact headers. Check the provider
dashboard and trip record before resuming. Refresh trusted measurements and fix
configuration for pending retries. Phone customers for bounces. Reconcile unknown
outcomes against the original provider request/receipt; do not create a fresh key
for an uncertain message. Reissue full-record links from the approved record when
necessary. The circuit resume form requires authenticated same-origin CSRF,
enabled administrator authority, fresh quota in both windows and the reviewed
circuit version. Its audit receipt prevents an old form replay from clearing a
later failure. No mail failure rolls back payment, approval, cancellation or the
protected calendar allocation.

## Official protocol evidence checked October19,2026

- [Send Email REST contract](https://resend.com/docs/api-reference/emails/send-email):
  unversioned POST https://api.resend.com/emails, bearer authorization, text body,
  single-recipient array, tags as an array of name/value objects, returned email ID
  and Idempotency-Key header. No invented API-version header is sent.
- [Idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys):
  24-hour retention, identical request replay and distinct changed/concurrent409
  errors. Only concurrent_idempotent_requests is automatically retried for409.
- [Usage limits](https://resend.com/docs/api-reference/rate-limit): team-wide rate
  limits, Retry-After seconds and UTC-day quotas. The current documented default
  is10 requests/second; this application's shared gate uses1/second. Both sent
  and received mail consume provider quotas, so measurements must be account-wide.
- [Resend test inboxes](https://resend.dev/): the four provider-owned simulated
  delivery/bounce/complaint/suppression addresses used by the preview allowlist.
- [Verify webhook requests](https://resend.com/docs/webhooks/verify-webhooks-requests)
  and [Svix manual verification](https://docs.svix.com/receiving/verifying-payloads/how-manual):
  exact raw payload and ID.timestamp.body signature input, base64-decoded whsec
  secret, HMAC-SHA256 and constant-time verification.
- [Event types](https://resend.com/docs/webhooks/event-types),
  [delivered payload](https://resend.com/docs/webhooks/emails/delivered) and
  [bounce payload](https://resend.com/docs/webhooks/emails/bounced): email_id,
  sender/recipient/subject and tags as a map on delivery events. The local adapter
  also exposes complaint/suppression as failure states for operator review.

These sources establish the implemented protocol assumptions. Offline transports,
cryptographic fixtures and local D1 do not establish actual provider deliverability.
