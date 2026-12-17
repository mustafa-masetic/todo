# Development Notes

Quick recovery guide for future development sessions.

## Current architecture

This repository is now the first VerityGate personal project/issue tracker, not the old collaborative todo app.

- `packages/domain` is pure TypeScript. Business rules belong in `decide`; it must stay deterministic and must not use Node, React, HTTP, SQL, or the clock.
- `server` owns authentication, SQLite migrations, command persistence, and read queries. Domain writes use only `POST /api/commands`.
- `client` owns presentation. It imports the domain package and runs `decide` before sending a command.
- There is no registration route. Create the owner with `pnpm --filter server setup:owner`.
- Do not edit `.github/workflows/`, the Dockerfiles, or `infra/` unless the owner explicitly asks. `deploy.yml` remains the legacy `main` deployment path; `deploy-staging-rebuild.yml` is the rebuild-only staging deployment path.

## Local commands

```powershell
pnpm install
pnpm dev
pnpm verify
```

`pnpm verify` is the authoritative local verification command. It creates a fresh temporary database and owner, seeds through the API, and runs Playwright in desktop and mobile projects.

Useful narrower commands:

```powershell
pnpm typecheck
pnpm lint
pnpm test:domain:node
pnpm test:domain:browser
pnpm test:api
```

## Windows notes

This workspace is commonly developed in Windows PowerShell. Do not use bash heredocs in shell commands. `rg` may not be installed; use the editor/search tools or PowerShell. `pnpm` is a `.cmd` shim on Windows, which matters when spawning it from Node scripts.

## Test credentials and databases

Playwright tests require:

- `PLAYWRIGHT_BASE_URL`
- `E2E_OWNER_EMAIL`
- `E2E_OWNER_PASSWORD`

Never commit real credentials. The verify command generates a disposable owner password for its temporary database.

## Before deleting forgotten work

Inspect first:

```powershell
git status --short
git diff --stat
git diff --name-only
```

If unsure, stash instead of deleting:

```powershell
git stash push -u -m "forgotten WIP before cleanup"
```

Recover later with:

```powershell
git stash list
git stash show --stat stash@{0}
git stash apply stash@{0}
```
