import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { ulid } from "ulid";
import { type Actor, type ThemeChoice } from "@veritygate/domain";
import { actorContextFor, mapActor, type SqliteDatabase, type UserAccount } from "./db.js";

export const SESSION_COOKIE = "vg_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthenticatedUser {
  actor: Actor;
  actorContext: ReturnType<typeof actorContextFor>;
  email: string;
  theme: ThemeChoice;
  active: boolean;
  sessionId: string;
}

export function normalizeEmail(email: unknown): string {
  return String(email ?? "").trim().toLowerCase();
}

export function validateOwnerPassword(password: string): string | null {
  if (password.length < 12) return "The owner password must be at least 12 characters.";
  if (password.length > 256) return "The owner password must be at most 256 characters.";
  return null;
}

export function ownerExists(db: SqliteDatabase): boolean {
  const row = db.prepare("SELECT 1 AS present FROM memberships WHERE scope = 'global' AND role = 'owner' LIMIT 1").get();
  return row !== undefined;
}

export function createOwnerAccount(
  db: SqliteDatabase,
  input: { email: string; name: string; password: string; at?: string }
): UserAccount {
  const email = normalizeEmail(input.email);
  const name = input.name.trim();
  const at = input.at ?? new Date().toISOString();

  if (!email.includes("@")) throw new Error("A valid email is required.");
  if (name.length < 1) throw new Error("A name is required.");
  const passwordError = validateOwnerPassword(input.password);
  if (passwordError) throw new Error(passwordError);
  if (ownerExists(db)) throw new Error("An owner already exists; setup refuses to create another one.");

  const actorId = ulid();
  const credentialId = ulid();
  const secretHash = bcrypt.hashSync(input.password, 12);

  const create = db.transaction(() => {
    db.prepare("INSERT INTO actors (id, kind, name, created_at) VALUES (?, 'human', ?, ?)").run(actorId, name, at);
    db.prepare("INSERT INTO users (actor_id, email, theme, active) VALUES (?, ?, 'system', 1)").run(actorId, email);
    db.prepare(
      `INSERT INTO credentials (id, actor_id, type, secret_hash, created_at, last_used_at)
       VALUES (?, ?, 'password', ?, ?, NULL)`
    ).run(credentialId, actorId, secretHash, at);
    db.prepare("INSERT INTO memberships (actor_id, scope, role) VALUES (?, 'global', 'owner')").run(actorId);
  });
  create();

  return {
    actor: { id: actorId, kind: "human", name, createdAt: at },
    email,
    theme: "system",
    active: true
  };
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSession(db: SqliteDatabase, actorId: string): { token: string; expiresAt: string } {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
  db.prepare("INSERT INTO sessions (id, actor_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)").run(
    hashSessionToken(token),
    actorId,
    now.toISOString(),
    expiresAt,
    now.toISOString()
  );
  return { token, expiresAt };
}

export function destroySession(db: SqliteDatabase, token: string | undefined): void {
  if (!token) return;
  db.prepare("DELETE FROM sessions WHERE id = ?").run(hashSessionToken(token));
}

export function destroyOtherSessions(db: SqliteDatabase, actorId: string, keepSessionId: string): void {
  db.prepare("DELETE FROM sessions WHERE actor_id = ? AND id != ?").run(actorId, keepSessionId);
}

export function destroyAllSessions(db: SqliteDatabase, actorId: string): void {
  db.prepare("DELETE FROM sessions WHERE actor_id = ?").run(actorId);
}

export function userForSession(db: SqliteDatabase, token: string | undefined): AuthenticatedUser | null {
  if (!token) return null;
  const sessionHash = hashSessionToken(token);
  const row = db
    .prepare(
      `SELECT sessions.id AS session_id, sessions.expires_at, actors.id, actors.kind, actors.name, actors.created_at,
              users.email, users.theme, users.active
       FROM sessions
       JOIN actors ON actors.id = sessions.actor_id
       JOIN users ON users.actor_id = actors.id
       WHERE sessions.id = ? AND users.active = 1`
    )
    .get(sessionHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  const now = new Date();
  if (Date.parse(String(row.expires_at)) <= now.getTime()) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionHash);
    return null;
  }

  db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(now.toISOString(), sessionHash);
  const actor = mapActor(row);
  return {
    actor,
    actorContext: actorContextFor(db, actor),
    email: String(row.email),
    theme: row.theme as ThemeChoice,
    active: Boolean(row.active),
    sessionId: String(row.session_id)
  };
}

export function findPasswordCredential(
  db: SqliteDatabase,
  email: string
): { actor: Actor; secretHash: string; credentialId: string } | null {
  const row = db
    .prepare(
      `SELECT credentials.id AS credential_id, credentials.secret_hash, actors.id, actors.kind, actors.name, actors.created_at
       FROM users
       JOIN actors ON actors.id = users.actor_id
       JOIN credentials ON credentials.actor_id = actors.id AND credentials.type = 'password'
       WHERE users.email = ? AND users.active = 1`
    )
    .get(normalizeEmail(email)) as Record<string, unknown> | undefined;

  if (!row) return null;
  return {
    actor: mapActor(row),
    secretHash: String(row.secret_hash),
    credentialId: String(row.credential_id)
  };
}

export async function verifyPassword(password: string, secretHash: string): Promise<boolean> {
  return bcrypt.compare(password, secretHash);
}

export function markCredentialUsed(db: SqliteDatabase, credentialId: string): void {
  db.prepare("UPDATE credentials SET last_used_at = ? WHERE id = ?").run(new Date().toISOString(), credentialId);
}
