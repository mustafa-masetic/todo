import DatabaseConstructor from "better-sqlite3";
import bcrypt from "bcryptjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type AddressInfo } from "node:net";
import { ulid } from "ulid";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createOwnerAccount } from "./auth.js";
import { createApp } from "./app.js";
import { type SqliteDatabase } from "./db.js";
import { type Server } from "node:http";

const OWNER_EMAIL = "owner@example.com";
const OWNER_PASSWORD = "correct horse battery";

let directory = "";
let db: SqliteDatabase;
let server: Server;
let baseUrl = "";

function command(type: string, payload: Record<string, unknown>, expectedVersion?: number) {
  return {
    id: ulid(),
    type,
    payload: { at: new Date().toISOString(), ...payload },
    ...(expectedVersion === undefined ? {} : { expectedVersion })
  };
}

async function api(path: string, options: RequestInit = {}, cookie?: string) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      ...options.headers
    }
  });
  const text = await response.text();
  return {
    response,
    body: text ? JSON.parse(text) : null,
    status: response.status
  };
}

async function login(email = OWNER_EMAIL, password = OWNER_PASSWORD): Promise<string> {
  const result = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
  expect(result.status).toBe(200);
  const setCookie = result.response.headers.get("set-cookie");
  expect(setCookie).toContain("HttpOnly");
  expect(setCookie).toContain("Secure");
  expect(setCookie).toContain("SameSite=Lax");
  return setCookie?.split(";")[0] ?? "";
}

async function send(input: ReturnType<typeof command>, cookie: string, expectedStatus = 201) {
  const result = await api("/api/commands", { method: "POST", body: JSON.stringify(input) }, cookie);
  expect(result.status).toBe(expectedStatus);
  return result;
}

async function createProject(cookie: string, key = "TST") {
  const projectId = ulid();
  const stateIds = [ulid(), ulid(), ulid(), ulid(), ulid()];
  const [backlog, todo, inProgress, review, done] = stateIds;
  const created = await send(
    command("project.create", { projectId, stateIds, key, name: "Test project", descriptionMd: "Testing" }),
    cookie
  );
  expect(created.body.entityId).toBe(projectId);
  return { projectId, backlog, todo, inProgress, review, done };
}

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "veritygate-api-"));
  const created = createApp({ databasePath: join(directory, "test.db"), clientDist: join(directory, "no-client") });
  db = created.db;
  createOwnerAccount(db, { email: OWNER_EMAIL, name: "Mustafa", password: OWNER_PASSWORD });
  server = created.app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.close();
  rmSync(directory, { recursive: true, force: true });
});

describe("migration 001", () => {
  it("drops every legacy application table before creating the new schema", () => {
    const legacyDirectory = mkdtempSync(join(tmpdir(), "veritygate-legacy-"));
    const databasePath = join(legacyDirectory, "legacy.db");
    const legacy = new DatabaseConstructor(databasePath);
    legacy.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE users (id INTEGER PRIMARY KEY);
      CREATE TABLE spaces (id INTEGER PRIMARY KEY, owner_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE);
      CREATE TABLE space_members (
        space_id INTEGER REFERENCES spaces(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE TABLE space_invites (
        id INTEGER PRIMARY KEY,
        space_id INTEGER REFERENCES spaces(id) ON DELETE CASCADE,
        invited_by_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE TABLE todos (
        id INTEGER PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        space_id INTEGER REFERENCES spaces(id) ON DELETE CASCADE,
        assignee_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE TABLE task_subtasks (id INTEGER PRIMARY KEY, task_id INTEGER REFERENCES todos(id) ON DELETE CASCADE);
      CREATE TABLE task_comments (
        id INTEGER PRIMARY KEY,
        task_id INTEGER REFERENCES todos(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE TABLE task_attachments (
        id INTEGER PRIMARY KEY,
        task_id INTEGER REFERENCES todos(id) ON DELETE CASCADE,
        uploaded_by_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE
      );
      INSERT INTO users (id) VALUES (1);
      INSERT INTO spaces (id, owner_user_id) VALUES (1, 1);
      INSERT INTO space_members (space_id, user_id) VALUES (1, 1);
      INSERT INTO space_invites (id, space_id, invited_by_user_id) VALUES (1, 1, 1);
      INSERT INTO todos (id, user_id, space_id, assignee_user_id) VALUES (1, 1, 1, 1);
      INSERT INTO task_subtasks (id, task_id) VALUES (1, 1);
      INSERT INTO task_comments (id, task_id, user_id) VALUES (1, 1, 1);
      INSERT INTO task_attachments (id, task_id, uploaded_by_user_id) VALUES (1, 1, 1);
    `);
    legacy.close();

    const migrated = createApp({ databasePath, clientDist: join(legacyDirectory, "no-client") });
    const tableNames = new Set(
      (migrated.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map(
        (row) => row.name
      )
    );
    migrated.db.close();

    expect(tableNames.has("users")).toBe(true);
    for (const legacyTable of [
      "spaces",
      "space_members",
      "space_invites",
      "todos",
      "task_subtasks",
      "task_comments",
      "task_attachments"
    ]) {
      expect(tableNames.has(legacyTable)).toBe(false);
    }
    expect(tableNames.has("actors")).toBe(true);
    expect(tableNames.has("changes")).toBe(true);
    rmSync(legacyDirectory, { recursive: true, force: true });
  });
});

describe("authentication API", () => {
  it("has no registration route", async () => {
    const result = await api("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: "new@example.com", password: "not accepted" })
    });
    expect(result.status).toBe(404);
  });

  it("rejects a wrong password and accepts the owner password", async () => {
    const wrong = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: OWNER_EMAIL, password: "wrong password" })
    });
    expect(wrong.status).toBe(401);

    const cookie = await login();
    expect(cookie.startsWith("vg_session=")).toBe(true);
    const rawToken = cookie.split("=")[1] ?? "";
    const sessionRow = db.prepare("SELECT id FROM sessions").get() as { id: string };
    expect(sessionRow.id).not.toBe(rawToken);
    expect(sessionRow.id).toMatch(/^[a-f0-9]{64}$/);

    const me = await api("/api/me", {}, cookie);
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ email: OWNER_EMAIL, name: "Mustafa" });
  });

  it("can disable secure session cookies for plain-HTTP deployments", async () => {
    const insecureDirectory = mkdtempSync(join(tmpdir(), "veritygate-insecure-cookie-"));
    const insecureApp = createApp({
      databasePath: join(insecureDirectory, "test.db"),
      clientDist: join(insecureDirectory, "no-client"),
      sessionCookieSecure: false
    });
    createOwnerAccount(insecureApp.db, { email: OWNER_EMAIL, name: "Mustafa", password: OWNER_PASSWORD });
    const insecureServer = insecureApp.app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => insecureServer.once("listening", resolve));

    try {
      const port = (insecureServer.address() as AddressInfo).port;
      const response = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PASSWORD })
      });
      expect(response.status).toBe(200);
      const setCookie = response.headers.get("set-cookie");
      expect(setCookie).toContain("HttpOnly");
      expect(setCookie).not.toContain("Secure");
      expect(setCookie).toContain("SameSite=Lax");
    } finally {
      await new Promise<void>((resolve) => insecureServer.close(() => resolve()));
      insecureApp.db.close();
      rmSync(insecureDirectory, { recursive: true, force: true });
    }
  });

  it("requires a session for commands and reads", async () => {
    expect((await api("/api/projects")).status).toBe(401);
    expect((await api("/api/commands", { method: "POST", body: JSON.stringify({}) })).status).toBe(401);
  });

  it("revokes the server-side session on logout", async () => {
    const cookie = await login();
    expect((await api("/api/auth/logout", { method: "POST", body: "{}" }, cookie)).status).toBe(200);
    expect((await api("/api/me", {}, cookie)).status).toBe(401);
  });

  it("rate limits repeated password failures", async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const result = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: OWNER_EMAIL, password: `wrong ${attempt}` })
      });
      expect(result.status).toBe(401);
    }

    const limited = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PASSWORD })
    });
    expect(limited.status).toBe(429);
  });
});

describe("commands and queries API", () => {
  it("creates projects with default workflow states", async () => {
    const cookie = await login();
    const project = await createProject(cookie);
    const detail = await api("/api/projects/TST", {}, cookie);
    expect(detail.status).toBe(200);
    expect(detail.body.project.workflowStates.map((state: { category: string }) => state.category)).toEqual([
      "backlog",
      "todo",
      "in_progress",
      "review",
      "done"
    ]);
    expect(detail.body.project.id).toBe(project.projectId);
  });

  it("numbers issues per project and rejects stale versions", async () => {
    const cookie = await login();
    const project = await createProject(cookie);
    const first = await send(
      command("issue.create", { issueId: ulid(), projectId: project.projectId, stateId: project.todo, title: "First" }),
      cookie
    );
    const second = await send(
      command("issue.create", { issueId: ulid(), projectId: project.projectId, stateId: project.todo, title: "Second" }),
      cookie
    );
    expect(first.body.payload.key).toBe("TST-1");
    expect(second.body.payload.key).toBe("TST-2");

    const edit = command("issue.editBody", { issueId: first.body.entityId, bodyMd: "- [ ] check me" }, 1);
    expect((await send(edit, cookie)).status).toBe(201);
    const stale = command("issue.rename", { issueId: first.body.entityId, title: "Stale" }, 1);
    const staleResult = await send(stale, cookie, 409);
    expect(staleResult.body.code).toBe("conflict");
  });

  it("stores checklist, move, and comment history with authors", async () => {
    const cookie = await login();
    const project = await createProject(cookie);
    const created = await send(
      command("issue.create", {
        issueId: ulid(),
        projectId: project.projectId,
        stateId: project.todo,
        title: "Historical",
        bodyMd: "- [ ] check me"
      }),
      cookie
    );

    await send(command("issue.toggleChecklistItem", { issueId: created.body.entityId, itemIndex: 0 }, 1), cookie);
    await send(command("issue.move", { issueId: created.body.entityId, stateId: project.review, rank: 1024 }, 2), cookie);
    await send(command("issue.move", { issueId: created.body.entityId, stateId: project.done, rank: 1024 }, 3), cookie);
    await send(command("comment.add", { commentId: ulid(), issueId: created.body.entityId, bodyMd: "Looks correct" }), cookie);

    const detail = await api("/api/issues/TST-1", {}, cookie);
    expect(detail.status).toBe(200);
    expect(detail.body.issue.checklist).toEqual({ checked: 1, total: 1 });
    expect(detail.body.issue.state.category).toBe("done");
    expect(detail.body.issue.comments).toHaveLength(1);

    const history = await api("/api/issues/TST-1/history", {}, cookie);
    expect(history.status).toBe(200);
    expect(history.body.history.map((entry: { command: string }) => entry.command)).toEqual([
      "comment.add",
      "issue.move",
      "issue.move",
      "issue.toggleChecklistItem",
      "issue.create"
    ]);
    expect(history.body.history.every((entry: { actorName: string }) => entry.actorName === "Mustafa")).toBe(true);
    expect(history.body.history.map((entry: { payload: { text?: string } }) => entry.payload.text)).toContain(
      "moved it from Review to Done"
    );
  });

  it("filters issues by workflow category", async () => {
    const cookie = await login();
    const project = await createProject(cookie);
    await send(
      command("issue.create", { issueId: ulid(), projectId: project.projectId, stateId: project.todo, title: "Todo issue" }),
      cookie
    );
    await send(
      command("issue.create", { issueId: ulid(), projectId: project.projectId, stateId: project.review, title: "Review issue" }),
      cookie
    );

    const result = await api("/api/projects/TST/issues?category=review", {}, cookie);
    expect(result.status).toBe(200);
    expect(result.body.issues).toHaveLength(1);
    expect(result.body.issues[0].title).toBe("Review issue");
  });

  it("changes theme only through a domain command", async () => {
    const cookie = await login();
    expect((await api("/api/me/theme", { method: "PATCH", body: JSON.stringify({ theme: "dark" }) }, cookie)).status).toBe(404);

    await send(command("user.setTheme", { theme: "dark" }), cookie);
    const me = await api("/api/me", {}, cookie);
    expect(me.body.user.theme).toBe("dark");
    const change = db.prepare("SELECT command FROM changes WHERE entity_type = 'user'").get() as { command: string };
    expect(change.command).toBe("user.setTheme");
  });

  it("enforces the Review gate for an authenticated agent", async () => {
    const cookie = await login();
    const project = await createProject(cookie);
    const created = await send(
      command("issue.create", {
        issueId: ulid(),
        projectId: project.projectId,
        stateId: project.review,
        title: "Agent boundary"
      }),
      cookie
    );

    const agentId = ulid();
    const now = new Date().toISOString();
    db.prepare("INSERT INTO actors (id, kind, name, created_at) VALUES (?, 'agent', ?, ?)").run(agentId, "Builder", now);
    db.prepare("INSERT INTO users (actor_id, email, theme) VALUES (?, ?, 'system')").run(agentId, "agent@example.com");
    db.prepare(
      "INSERT INTO credentials (id, actor_id, type, secret_hash, created_at, last_used_at) VALUES (?, ?, 'password', ?, ?, NULL)"
    ).run(ulid(), agentId, bcrypt.hashSync("agent password", 12), now);
    db.prepare("INSERT INTO memberships (actor_id, scope, role) VALUES (?, ?, 'agent')").run(agentId, project.projectId);
    const agentCookie = await login("agent@example.com", "agent password");

    const result = await send(
      command("issue.move", { issueId: created.body.entityId, stateId: project.done, rank: 1024 }, 1),
      agentCookie,
      403
    );
    expect(result.body.code).toBe("forbidden");
  });
});
