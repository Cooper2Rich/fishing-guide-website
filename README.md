# Tyson Rich Outdoors

The TypeScript website runs on Cloudflare Workers. It includes the public site,
trip and lake recommendation requests, and the protected guide workspace.

Use Node 24 and npm 11. From the repository root:

```sh
npm --prefix production ci
npm --prefix production run db:migrate
npm --prefix production run dev
npm --prefix production run check
```

Local development starts at http://127.0.0.1:8787. See the [Worker documentation](production/README.md)
for configuration and the [launch runbook](production/LAUNCH.md) for production.

The retired Java demo is available in repository history at `c555706`. See
[legacy data migration](production/MIGRATION.md) for working with its private data.
