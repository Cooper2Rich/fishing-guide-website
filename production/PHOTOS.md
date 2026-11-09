# Website image management

Open **Guide workspace → Photos** (`/guide/photos`) in the production Workers application. Both configured administrators can replace the public site's images, grouped by page. The logo and favicon share one site-wide replacement. Testimonials and merchandise retain their dedicated editors.

Select **Change image**, choose a JPEG or PNG, and review its preview. Optional crop controls offer original proportions, 16:9, 4:3, or square, plus zoom and position. Enter an accessible image description, optional credit/permission source, confirm publication permission, then **Save image live**. Changes apply to the current environment without rebuilding. The public layout may crop further to fit its image area. Without JavaScript, original uploads and descriptions still work; cropping requires JavaScript.

**Restore original image** returns that location to its bundled image and original description. It retains replaced uploads and revision history. It does not delete media or release storage reservations. Each upload is limited to 8 MB and 20 megapixels; logos should be PNG when transparency is needed.

## Storage and operations

This feature requires the existing D1, R2 `MEDIA`, staff authentication, media capacity budgets, and migrations through `0017_testimonials.sql` (normal deployments should apply all existing migrations). No new binding, secret, or migration is needed. Static read-only public-review builds have no guide workspace or database and do not consume these replacements; they remain bundled snapshots.

Website images reuse the bounded image validator, capacity reservation, upload journal, finite provider deadlines, atomic revision/audit save, and recovery pipeline used by testimonials. Page records use `content.kind='page'`, with `title='site-photo:<location>'`; uploads use the `site-photos/<environment>/` R2 prefix. The shared journal/revision tables retain their historical `testimonial_*` names. They are included in the existing database backups and asset references. Preview and live image identities are separate.

The photo editor detects concurrent saves before uploading and uses a version check again in the atomic save. An unknown upload retains its operation and storage reservation. Reopen the same editor and choose **Check retained upload**; a verified stored upload can be selected with **Use retained replacement** without another object write. If a save cannot be verified, review the current image before retrying. Media URLs serve only the current published asset in the current environment; replacement or restoration revokes earlier public URLs.

Photo credits distinguish custom images from bundled original provenance. Each page/source/occurrence has a stable location key; changing static image assignments or ordering duplicate uses requires reviewing those keys and existing replacements. New bundled images are discovered from the public page templates automatically. Public HTML reads fail back to bundled originals if image settings cannot be loaded.

The public merchandise route owns its product imagery, so the unused merchandise template's placeholder photo is excluded from Photos. Its product photographs remain in Featured merchandise. Static photos surrounding a testimonial gallery remain page images; each testimonial's uploaded photograph remains in Testimonials.

## Validation

See [release and rollback handoff](PHOTO-RELEASE.md) for the integrated evidence,
safe Windows packaging command, backup limits and remaining account prerequisites.

`node --test test/site-photos.test.ts test/testimonials.test.ts` covers inventory, authentication/CSRF, permission, independent page replacements, branding/favicon, environment separation, public media, stale edits, replacement revocation, restoration, revisions, and retained-upload recovery, alongside existing media admission/recovery tests. Run `npm run check` for the full application checks.
