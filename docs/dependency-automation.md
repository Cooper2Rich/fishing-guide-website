# Dependency update automation

## Coverage and activation

`.github/dependabot.yml` requests version-update pull requests for npm manifests
and the lockfile in `/production`, Maven dependencies and plugins in `/`, and
GitHub Actions in `/.github/workflows`. Each ecosystem checks on Mondays at 06:00
America/Chicago, with at most ten open version-update PRs per ecosystem. ESLint
and Cloudflare packages are grouped separately to update related tooling together;
major updates are not ignored. npm's `increase` strategy updates pinned manifest
versions as well as the lockfile. These updates do not bump the application's own
version, merge PRs, or deploy the site.

Dependabot reads this file from the default branch (`main`). Local files alone
do not enable scheduled updates: review, commit, push, and merge them first.
After merging, inspect **Insights > Dependency graph > Dependabot** and use
**Check for updates** for each ecosystem to request an immediate check. The
**Actions > Dependabot Updates** logs establish whether an updater actually ran
and whether it opened a PR or found no updates. An empty PR list alone is not
proof of failure or success.

Repository inspection on 2026-11-07 confirmed GitHub Actions enabled, all actions
allowed, and the default workflow token read-only. Those settings need no change.
The CI workflow deliberately needs only `contents: read`, no repository/provider
secrets, no automatic PR approval, and no `pull_request_target` execution. Native
Dependabot opens PRs itself; enabling Actions to create/approve PRs is unnecessary.

## Pull request checks

`.github/workflows/ci.yml` runs on every pull request, pushes to `main`, and manual
dispatch. There are no author or path filters that would skip Dependabot PRs.

| Check | Verification |
| --- | --- |
| Automation configuration | Python 3.13; pinned check-jsonschema validates both YAML files against its bundled schemas. |
| Production typecheck, lint, tests and build | Node 24 / npm 11; clean `npm ci`; `npm audit --audit-level=moderate` checks runtime and development dependencies; the existing `npm run check` runs typecheck, lint, all Node tests and both Wrangler dry-run builds, including the Python 3 archive builder supplied by the Ubuntu runner. No deployment occurs. |
| Java demo build (legacy tests excluded) | Temurin JDK 21; Maven `-DskipTests verify` compiles application and test sources and packages the demo. It does not execute the known-failing legacy regression tests. |

Actions are pinned to full commit SHAs: checkout v7.0.1, setup-node v7.1.0,
setup-python v7.1.0, and setup-java v6.2.0. Dependabot maintains these pins.
The validator's pinned Python package is not covered by these ecosystems; review
its pin when updating automation tooling.

The legacy Java assertion failures are documented in
[`production/VERIFICATION.md`](../production/VERIFICATION.md#java-preservation-and-baseline-regression).
The Java build check is not a claim of passing regression coverage. To assess
them separately, install Chrome/Chromium and run `mvn --batch-mode verify`,
optionally setting `DEMO_BROWSER_EXECUTABLE` to the browser executable and
`DEMO_DATA_DIR` to a fresh temporary directory. Never use original demo data.

## Repeatable local verification

Use a disposable clean checkout if the working tree contains unrelated edits or
a development server is holding files in `production/node_modules` open.

```sh
python -m pip install check-jsonschema==0.39.0
check-jsonschema --builtin-schema vendor.dependabot .github/dependabot.yml
check-jsonschema --builtin-schema vendor.github-workflows .github/workflows/*.yml
actionlint .github/workflows/ci.yml
npm --prefix production ci --no-audit --no-fund
npm --prefix production audit --audit-level=moderate
npm --prefix production run check
mvn --batch-mode --no-transfer-progress -DskipTests verify
```

Use actionlint 1.7.12 for the additional workflow semantics/expression check.
On Windows, `verify.ps1` locates the portable Maven installation, but runs the full
legacy suite; invoke `.tools/maven/bin/mvn.cmd` directly with `-DskipTests verify`
to reproduce the build-only CI job. The production archive builder needs `python3`
on `PATH` (not just the Windows Store execution alias).

## Security-update remediation

Before this configuration was added, security-update runs 42427425679 (undici)
and 42427426235 (minimatch) on 2026-11-07 started successfully on hosted runners
but failed dependency resolution. The logs identify miniflare/wrangler pinned to
undici 7.29.1 while the patch requires 7.30.1, and ESLint dependency ranges requiring
minimatch 10 while the patch requires 11.0.1. Dependabot rejected downgrade paths.
These were dependency compatibility problems, not disabled Actions or missing
write permissions. There were no open Dependabot PRs when remediation started.
The security patch upgrades wrangler to 4.158.0, miniflare to 5.20261104.0-beta,
and matching workers-types to 5.20261104.1. This moves undici to patched 7.30.1
without overriding Cloudflare's pinned dependency.

Current ESLint releases and typescript-eslint still require minimatch v10.
The root npm override deliberately selects patched minimatch 11.0.1 for all
consumers to address GHSA-g3hv-75wg-m249. This crosses the upstream declared major
range, so retaining the override requires successful real ESLint runs over this
repository, typechecking, the full application tests, and both builds. Review
and remove it once all upstream consumers declare a patched version; do not
remove it merely to silence npm's override information. The CI audit gate checks
development dependencies as well as runtime dependencies and rejects moderate
or higher advisories without dismissing GitHub alerts.

## Hosted acceptance checklist

1. Merge the configuration and workflow into `main`.
2. Confirm all three CI jobs complete; retain their run URL and tested commit SHA.
3. Request one update check for each ecosystem and inspect each updater's result.
4. For an available update, confirm a Dependabot-authored PR contains the expected
   manifest/lockfile or Action-pin changes and all three CI jobs run on that PR.
5. Review compatibility and security impact before manually merging. These checks
   are not required branch-protection checks unless configured separately.

Local schema/lint/build success is not evidence that a hosted scheduled update
or Dependabot PR has run. Record those results only after publication.

## Local verification receipt (2026-11-07)

Validated on Windows with Node 24.19.0, npm 11.17.0 and JDK 21. Application
verification used an isolated archive of commit
`d431b13a01c63c2403b78569dd4a83248a9a994e`, rather than including unrelated,
uncommitted photo-review work. The new YAML files were validated from this working
tree. Ubuntu-hosted execution remains an acceptance step after publication.

- Dependabot and workflow bundled-schema validation: passed.
- actionlint 1.7.12 semantic/expression validation: passed. The local invocation
  disabled optional external shellcheck/pyflakes integrations, not actionlint's
  built-in checks.
- Manifest coverage, weekly schedules, unfiltered PR triggers, read-only token,
  full Action SHA pins, and production engine/command alignment: passed.
- Negative controls: invalid update schedule and runner were rejected by their
  schemas; a nonexistent job dependency was rejected by actionlint.
- Clean `npm ci --no-audit --no-fund`: passed, 133 packages installed.
- `npm run check`: passed typecheck, lint, 310/310 tests (zero skipped), both
  Wrangler dry-run builds and the public-review ZIP archive builder.
- `mvn --batch-mode --no-transfer-progress -DskipTests verify`: passed application
  and test compilation and JAR packaging; legacy tests were intentionally not run.

Ignored local evidence files at the repository root:
`.codex-dependency-clean-install.log`, `.codex-dependency-production-check.log`,
`.codex-dependency-java-build.log`, `.codex-dependency-policy-validation.log`,
`.codex-dependabot-undici.log`, and `.codex-dependabot-minimatch.log`.

## Security patch verification receipt (2026-11-07)

Prepared from a separate clean checkout of remote `main` at
`d431b13a01c63c2403b78569dd4a83248a9a994e`; unrelated photo-review changes were
not included. At inspection there were no open Dependabot PRs and nine open
GitHub security alerts. No alerts were dismissed.

- Patched dependency graph: every installed/locked minimatch is 11.0.1 and
  undici is 7.30.1. npm reports minimatch as intentionally overridden for ESLint,
  config-array, and typescript-estree.
- A fresh `npm ci` installed 134 packages successfully.
- `npm audit --json` returned success and zero vulnerabilities at every severity,
  including development dependencies.
- The patched application's `npm run check` passed typechecking, real ESLint
  execution, all 310 tests with zero skipped, both dry-run builds, and ZIP creation.
- Both automation schemas and actionlint passed; JDK 21 Maven build-only
  verification also passed. Existing legacy Java regressions were not executed.
- The production CI job now runs `npm audit --audit-level=moderate` before the
  application checks so vulnerable development tooling cannot silently pass.

Local evidence is retained in ignored repository-root
`.codex-security-clean-install.log`, `.codex-security-production-check.log`, and
`.codex-security-java-build.log`. The before/after audit JSON files are under
ignored `.build/security/audit-before.json` and `.build/security/audit-after.json`.
Hosted workflow execution and GitHub alert closure must be confirmed against the
pushed commit, not inferred from this local receipt.

## Published remediation receipt

The security fixes and automation were pushed directly to `main` as authorized:
[`6258a9298b8f383a2e60b5a9a285c5ca534d9afb`](https://github.com/Cooper2Rich/fishing-guide-website/commit/6258a9298b8f383a2e60b5a9a285c5ca534d9afb).
GitHub marked all nine existing alerts (numbers 1 through 9) fixed at
2026-11-08 04:18 UTC; the open-alert API returned zero, with no dismissals.
The [hosted main CI run](https://github.com/Cooper2Rich/fishing-guide-website/actions/runs/42446248947)
passed all three jobs: configuration validation, production audit/typecheck/lint/
310 tests/both dry-run builds, and Java build-only verification.

The initial native update jobs all completed successfully:
[npm](https://github.com/Cooper2Rich/fishing-guide-website/actions/runs/42446251909),
[Maven](https://github.com/Cooper2Rich/fishing-guide-website/actions/runs/42446252316),
and [GitHub Actions](https://github.com/Cooper2Rich/fishing-guide-website/actions/runs/42446252568).
Dependabot generated version-update PRs, establishing that scheduled-update
configuration, updater execution, and PR creation work on this repository.
Those newly generated version upgrades are separate from the resolved security
alerts and are not automatically merged, especially major compiler/type changes.
