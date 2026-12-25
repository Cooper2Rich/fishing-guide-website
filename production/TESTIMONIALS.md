# Protected testimonial photographs

Both enabled administrators use **Testimonials** in the workspace. Add one
business-supplied JPEG/PNG with a title (80 characters), transcript (500), image
description (160), credit/permission source (200), and draft/publication state.
Publishing requires an explicit permission confirmation. Demo entries stay out
of the ordinary public collection; the two existing labeled layout samples remain
available only in preview. Production must receive actual approved owner content.

Save a private draft to see its protected photo preview. Leaving the file picker
empty retains the current saved photograph. On a stale save, entered text and an
explicit uploaded replacement remain available; review the displayed current
version before applying the draft. A text-only retry keeps the latest current
photo. File pickers cannot be repopulated by the server.

## Storage and recovery

The private `MEDIA` R2 binding must have public bucket and `r2.dev` access disabled.
Generated opaque keys never contain the supplied filename. Public responses use
only `/media/testimonials/{story}/photo/{asset}`; private previews require a current
administrator session. Each public GET checks linked story state, permission,
environment and demo status, including after the R2 await. Unpublish/replacement
revokes future responses at the old URL. Responses are `private, no-store` with a
fixed image MIME and `nosniff`. HEAD uses database metadata without an R2 read.
Range requests deliberately receive the full 200 response; no multipart ranges.

`testimonial_uploads` is written with capacity reservations **before** one PUT.
A failed/timed-out PUT or lost database acknowledgement leaves an unknown outcome
with its original key and storage reservation. Replaying never sends a second
PUT. **Upload recovery → Check original upload** makes one separately metered
GET of that key and verifies R2's native SHA-256, size and MIME metadata. The
enabled-actor check, recovery audit, asset row, journal transition and original
reservation settlement commit together. A timed-out/missing/unverifiable result
keeps capacity reserved. A recovery intent dispatches once; use a new visible
check action for a later review. Each R2 binding call has a ten-second deadline.

The original uploader can choose **Continue with retained photo** after successful
recovery or an interrupted save. Existing text drafts should be copied before
leaving an error page. This flow does not delete objects, release uncertain
storage, or retry uploads automatically. Historical, orphaned and replaced assets
remain accounted and retained for governed retention and future backups. Existing
backup asset references and testimonial revision foreign keys protect references.

In addition to fresh account-wide `intake-*` request/read/write/storage/CPU
budgets, trusted usage ingestion must provision these exact budget IDs:

| ID | Resource | Requirement |
| --- | --- | --- |
| `media-r2-storage` | `r2-storage` | Total app storage below 6 GB; nonzero reserved backup headroom |
| `media-r2-writes` | `r2-class-a` | At most 100 application operations/day |
| `media-r2-reads` | `r2-class-b` | Measured account allowance including preview and out-of-band use |

Admission reserves worst-case costs before object operations. `media_usage`
counts all stored photo bytes and outstanding upload reservations in constant
time, enforcing the 2 GB media cap without scanning historical assets. Unknown,
stale or paused measurements refuse affected work and show the phone fallback.
New uploads use new-work thresholds; ordinary serving/recovery uses existing-work
budgets and at most one R2 GET per response/check. Counter overhead is included.
No remote storage/configuration has been enabled by this implementation.

## Validation and accessibility

Files are bounded to 8 MiB compressed and 20,000,000 pixels using actual signatures,
PNG IHDR dimensions/header integrity and chunk framing, or JPEG frame dimensions
and marker/scan framing. Filename, MIME claims and browser dimensions are ignored.
PNG ancillary metadata and JPEG APP/COM metadata are accepted. Static PNG and
8-bit baseline/extended/progressive JPEG with 1/3/4 components are supported;
APNG and unknown critical PNG chunks are rejected. Trailing payloads are rejected.
The parser does not decompress pixel data or certify every compressed pixel;
the browser decoder validates/render pixels. Native SHA-256 records admitted bytes.
See the [PNG specification](https://www.w3.org/TR/png/),
[PNG chunk structure](https://www.w3.org/TR/PNG-Structure.html), and
[libjpeg-turbo color-space documentation](https://github.com/libjpeg-turbo/libjpeg-turbo/blob/main/src/turbojpeg.h).

All photo/transcript pairs are server rendered. Without JavaScript, keyboard/native
horizontal scrolling exposes the complete page. Enhanced galleries with multiple
stories have large previous/next/pause controls, a non-live count, and polite
announcements only for manual navigation. Playback is five seconds, pauses on
hover/focus/background tabs, and preserves explicit pause. Reduced motion starts
paused; an explicit Play opts in. Runtime reduced-motion changes pause again.
Zero/one-story pages have no redundant controls. Bounded keyset pages preserve
equal-timestamp entries.

`npm run check` runs types, lint, all tests and the offline Worker build.
`node --test test/testimonials.test.ts test/testimonial-d1.test.ts` covers upload
bounds, auth/CSRF, CAS/receipts, failures/recovery, capacities and actual isolated
local D1/R2. `node test/testimonial-browser-fixture.ts` runs the synthetic RSA/local
storage browser harness on port 8788; it is never imported by the Worker.

The 8 MiB local structural-validation/SHA-256 timings are Node wall time, **not**
deployed Worker CPU proof. Aggregate free-plan CPU/request/D1/R2 profiling remains
the US-025 launch gate. Real Cloudflare private-bucket configuration, owner assets,
permissions and live setup remain US-028/029 gates. No live provider call, public
publication, deployment, provider billing cap or overall free-plan fit is claimed.

## Publishing and removal

Open Testimonials in the guide workspace. Published lists stories visible in the gallery. Not published lists drafts and unpublished stories. Both administrators can edit a story, publish it, or unpublish it from either list or the editor. Publishing requires a title, story, business-supplied photo, photo description, credit, and permission. If a requirement is missing, the editor shows what to finish.

Choose Remove to review and confirm removal. Unpublish keeps a story available for editing later. Removing a story takes it out of both lists and the gallery. Unpublishing or removing it closes its public photo address. The stored photo, revisions, and audit history are retained.

Replacing the photograph in a published story updates the gallery after save. Upload recovery appears only for uploads that need review. Use the original operation to check and reuse a stored photo. Testimonial photos come from the business.
