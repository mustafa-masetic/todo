# VerityGate tasks

A personal project and issue tracker built as a pnpm workspace:

- `packages/domain`: pure TypeScript domain rules, command schemas, workflow categories, permissions, and `decide`.
- `server`: Express, SQLite (`better-sqlite3`), sessions, migrations, command application, and read queries.
- `client`: React, Vite, TanStack Query, React Router, plain CSS VerityGate design system, markdown, checklists, and a kanban board.

Registration is closed. Humans and agents are actors; every domain write goes through `POST /api/commands` and is recorded in the append-only `changes` table with its author.

## Quick start

Install dependencies:

```bash
pnpm install
```

Create the first owner. The password must come from `OWNER_PASSWORD` or standard input, never a command-line argument:

```bash
OWNER_PASSWORD='choose a long password' pnpm --filter server setup:owner --email owner@example.com --name "Owner"
```

On Windows PowerShell, set the variable in the current shell first:

```powershell
$env:OWNER_PASSWORD = 'choose a long password'
pnpm --filter server setup:owner --email owner@example.com --name "Owner"
```

Run the client and server development servers:

```bash
pnpm dev
```

Open `http://127.0.0.1:5173`. The Vite server proxies API requests to `http://127.0.0.1:4000`.

The server stores its SQLite database in `server/data/veritygate.db` by default. Set `DATABASE_PATH` to use another file.

## Production-style local run

```bash
pnpm build
DATABASE_PATH=/path/to/veritygate.db PORT=4000 node server/dist/index.js
```

The compiled server serves both the API and `client/dist`.

## Owner setup inside the production container

The deployment image includes the compiled setup command. Use `--ensure-owner` for idempotent provisioning: it creates the first global owner and exits successfully without changing anything when an owner already exists. Pass the password through the `OWNER_PASSWORD` environment variable, never as a command-line argument. With `OWNER_PASSWORD` exported in the shell:

```bash
docker compose exec -T -e OWNER_PASSWORD todo-server node dist/setup-owner.js --ensure-owner --email owner@example.com --name "Owner"
```

Without `--ensure-owner`, the command refuses to create a second global owner.

## Seed data

The seed uses only the public API. It creates a `DEMO` project when needed and enriches an existing one idempotently with labels, priorities, an attachment, canceled work, and a second project member:

```bash
SEED_API_BASE_URL=http://127.0.0.1:4000 \
SEED_EMAIL=owner@example.com \
SEED_PASSWORD='the owner password' \
pnpm seed:data
```

`E2E_OWNER_EMAIL` and `E2E_OWNER_PASSWORD` are also accepted as fallbacks.

## Verification and tests

Run everything from scratch with one command:

```bash
pnpm verify
```

This performs a frozen-lockfile install, typecheck, lint, domain tests in Node and browser mode, API integration tests, build, owner setup against a fresh temporary database, seeding, app startup, Playwright on desktop Chrome and Pixel 7 emulation, and shutdown.

Individual suites:

```bash
pnpm test:domain:node
pnpm test:domain:browser
pnpm test:api
pnpm typecheck
pnpm lint
```

To run Playwright manually, start the app and provide the base URL and owner credentials:

```bash
PLAYWRIGHT_BASE_URL=http://127.0.0.1:5173 \
E2E_OWNER_EMAIL=owner@example.com \
E2E_OWNER_PASSWORD='the owner password' \
pnpm test:e2e
```

Useful variants are `pnpm test:e2e:headed`, `pnpm test:e2e:ui`, and `pnpm test:e2e:install`.

Screenshots of the seeded screens in light, dark, desktop, and mobile widths are in `docs/screenshots/`.

## Deployment note

`.github/workflows/`, the Dockerfiles, and `infra/` intentionally remain unchanged in this rebuild. They still contain assumptions from the previous application and must be updated before this branch is merged or deployed.
