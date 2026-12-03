# Contributing

Thanks for improving Feishu Auth RBAC.

## Development

Requirements: Node.js 22+.

```bash
npm test
```

There are no runtime dependencies. The SQLite store uses the built-in
`node:sqlite` module.

## Pull requests

- Keep the module framework-neutral; do not add Express, Next.js or database
  client dependencies to the core.
- Add tests for permission, session or Feishu identity changes.
- Do not include real Feishu App IDs, App Secrets, cookies or user data.
- Keep public API changes backwards compatible when possible; call them out in
  the pull request.
- Update `README.md` and `SECURITY.md` when behavior or security assumptions
  change.

## Commit style

Prefer a short imperative subject, for example:

```text
feat: support union_id-only Feishu profiles
fix: reject expired sessions before loading the user
```
