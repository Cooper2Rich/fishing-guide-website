# Local photo rework

Branch: `photo-rework` (Git branch names cannot contain spaces).

Run `npm --prefix production run photo:dev`, then open:

- Website: http://127.0.0.1:8790
- Photo index: http://127.0.0.1:8790/photo-map

Every public page has a number. Each photograph is labeled in document order
with a letter, e.g. `1A`, `1B`, `5E`. After Z, letters continue AA, AB, etc.
Pages without photos keep their numbers. Brand logos are excluded. Different
placements of the same original file have separate IDs.

Browse thumbnails and source filenames in the index, or use the numbered page
menu on the site. Send replacement images with their IDs and optional alt text,
e.g. “Replace 1A and 7B with this image.” Keep page order and structure unchanged
while collecting replacements: inserting photos shifts later letters. Page
numbers are fixed in the explicit registry in `src/photo-review.ts`.

For local replacement previews, put the new file in `public/assets/` and add an
entry to `photoReplacements` in `src/photo-review.ts`, for example
`'1A': { src: '/assets/home-catch.jpg', alt: 'Angler holding a bass' }`.
Restart after editing the registry or overrides. Refresh after replacing image
bytes. These overrides and labels are local-only; approved photos must later
be applied to the public templates for release.

This separate loopback server renders informational pages without database or
provider access. Bookings and mutations are disabled. It does not change the
existing app, public deployment, photos or business records.

## Shareable image guide

Run `npm --prefix production run photo:export` on Windows (Node and Windows
PowerShell are required; no extra packages). It creates both
`dist/photo-review/tyson-photo-guide.png` and `dist/photo-review/tyson-photo-guide.jpg`.
Every thumbnail includes its ID, page name, route, photo position and source
filename. Original photo credits appear at the bottom. Use the PNG/JPEG download
links in the local review toolbar to save and share the generated files.
Rerun the export after changing replacements; the files are snapshots, not live
documents. Restart an already running review server after installing this update.
