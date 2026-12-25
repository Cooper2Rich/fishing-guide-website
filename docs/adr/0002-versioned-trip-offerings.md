# Store versioned trip offerings

The trip catalog replaces the fixed list of services and rates for public requests and phone booking. The migration copies the four existing offerings, lake eligibility, the current price schedule and Tyson’s saved readiness settings. The catalog stores the current version of each offering and retains every subsequent revision, including removed offerings and photo references.

One catalog version covers every published offering and the shared third-angler price. A public estimate identifies that version, and request acceptance checks it in the same transaction as the quote and inquiry. Staff changes check the saved offering version. A concurrent change requires the administrator to review the latest version before saving.

Existing quote records retain their original selection and price schedule. New quotes snapshot the offered name, lake or meeting area, rate and relevant season so later edits cannot change a customer record or receipt. The existing price version key remains on quotes for compatibility with older records and recovery.

Tyson controls seasonal eligibility. Removing a lake retains its last season settings. Adding it back requires Tyson to review that season before it opens again. The current offering has the effective season settings, and each revision retains only the season entries changed by that edit so unchanged notes are not repeatedly copied into backups. Removing an offering hides it from new requests and keeps prior records and revisions available. The retirement of the fixed matrix supersedes the service list in P-007.
