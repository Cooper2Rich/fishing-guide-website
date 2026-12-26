# Verification

From the repository root with Node 24 and npm 11:

```sh
npm --prefix production ci
npm --prefix production audit --audit-level=moderate
node production/scripts/check.ts --all
```

The check typechecks the Worker, browser and tooling, runs lint and the Node
suite, and builds both the Worker and the read-only Pages package with offline
dry runs. Tests cover production handlers with isolated SQLite, local D1 and
R2, synthetic Google credentials, and stored historical payment fixtures.
For local edits, omit `--all` to reuse successful results for unchanged inputs.
Run just the Node suite with `npm --prefix production test`.

For a browser check, start `npm --prefix production run dev` and run
`node production/scripts/verify-preview.ts`. Playwright needs an installed
Chromium build. Set `PREVIEW_CHROMIUM` to use an installed browser executable.
The check visits every public route at three widths and verifies image loading,
horizontal fit and keyboard access to FAQ answers with JavaScript disabled.

The release-era acceptance matrix and original browser fixtures are available at
commit `c555706`. See [LAUNCH.md](LAUNCH.md) for deployment verification and
[PHOTO-RELEASE.md](PHOTO-RELEASE.md) for preserved image release evidence.
