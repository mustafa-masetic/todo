import cookieParser from "cookie-parser";
import bcrypt from "bcryptjs";
import express, { type NextFunction, type Request, type Response } from "express";
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ulid } from "ulid";
import {
  canManageGlobal,
  canManageProject,
  canReadProject,
  canWriteProject,
  countChecklist,
  decide,
  workflowCategories,
  priorities,
  ULID_PATTERN,
  type Actor,
  type ActorContext,
  type Attachment,
  type DomainEffect,
  type Label,
  type Project,
  type WorkflowCategory
} from "@veritygate/domain";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSession,
  destroyAllSessions,
  destroySession,
  destroyOtherSessions,
  findPasswordCredential,
  markCredentialUsed,
  normalizeEmail,
  userForSession,
  verifyPassword,
  type AuthenticatedUser
} from "./auth.js";
import {
  attachmentPath,
  removeStoredAttachment,
  signedAttachmentPath,
  storeMultipartFile,
  verifyAttachmentSignature,
  UploadError
} from "./attachments.js";
import {
  actorContextFor,
  applyDomainEffect,
  attachmentsPathFromEnv,
  loadDomainState,
  mapActor,
  mapAttachment,
  mapComment,
  mapIssue,
  mapLabel,
  mapProject,
  mapWorkflowState,
  openDatabase,
  type SqliteDatabase
} from "./db.js";

interface AuthedRequest extends Request {
  auth?: AuthenticatedUser;
}

interface CreateAppOptions {
  databasePath?: string;
  attachmentsPath?: string;
  clientDist?: string;
  sessionCookieSecure?: boolean;
}

const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;

class LoginRateLimiter {
  private readonly failures = new Map<string, { count: number; resetAt: number }>();

  isLimited(key: string): boolean {
    const current = this.failures.get(key);
    if (!current) return false;
    if (current.resetAt <= Date.now()) {
      this.failures.delete(key);
      return false;
    }
    return current.count >= LOGIN_MAX_FAILURES;
  }

  recordFailure(key: string): void {
    const now = Date.now();
    const current = this.failures.get(key);
    if (!current || current.resetAt <= now) {
      this.failures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
      return;
    }
    current.count += 1;
  }

  clear(key: string): void {
    this.failures.delete(key);
  }
}

function publicUser(user: AuthenticatedUser) {
  return {
    id: user.actor.id,
    kind: user.actor.kind,
    name: user.actor.name,
    createdAt: user.actor.createdAt,
    email: user.email,
    theme: user.theme,
    active: user.active,
    memberships: user.actorContext.memberships
  };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.auth) {
    res.status(401).json({ message: "Sign in required." });
    return;
  }
  next();
}

function requireGlobalOwner(req: AuthedRequest, res: Response, next: NextFunction): void {
  const auth = req.auth as AuthenticatedUser | undefined;
  if (!auth || !canManageGlobal(auth.actorContext)) {
    res.status(403).json({ message: "Only a global owner may use the dashboard.", code: "forbidden" });
    return;
  }
  next();
}

function errorStatus(code: string): number {
  switch (code) {
    case "validation":
      return 400;
    case "forbidden":
      return 403;
    case "not_found":
      return 404;
    case "conflict":
      return 409;
    default:
      return 400;
  }
}

function emptyCategoryCounts(): Record<WorkflowCategory, number> {
  return { backlog: 0, todo: 0, in_progress: 0, review: 0, done: 0, canceled: 0 };
}

function projectCounts(db: SqliteDatabase, projectId: string): Record<WorkflowCategory, number> {
  const counts = emptyCategoryCounts();
  const rows = db
    .prepare(
      `SELECT workflow_states.category, COUNT(issues.id) AS count
       FROM workflow_states
       LEFT JOIN issues ON issues.state_id = workflow_states.id
       WHERE workflow_states.project_id = ?
       GROUP BY workflow_states.category`
    )
    .all(projectId) as Array<{ category: WorkflowCategory; count: number }>;
  for (const row of rows) counts[row.category] = Number(row.count);
  return counts;
}

function projectByKey(db: SqliteDatabase, key: string): Project | null {
  const row = db.prepare("SELECT * FROM projects WHERE key = ?").get(key) as Record<string, unknown> | undefined;
  return row ? mapProject(row) : null;
}

function projectById(db: SqliteDatabase, id: string): Project | null {
  const row = db.prepare("SELECT * FROM projects WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return row ? mapProject(row) : null;
}

function canSee(actor: ActorContext, project: Project): boolean {
  return canReadProject(actor, project.id);
}

function workflowStatesForProject(db: SqliteDatabase, projectId: string) {
  return (db
    .prepare("SELECT * FROM workflow_states WHERE project_id = ? ORDER BY position ASC")
    .all(projectId) as Array<Record<string, unknown>>).map(mapWorkflowState);
}

function labelsForProject(db: SqliteDatabase, projectId: string): Label[] {
  return (db
    .prepare("SELECT * FROM labels WHERE project_id = ? ORDER BY name COLLATE NOCASE ASC")
    .all(projectId) as Array<Record<string, unknown>>).map(mapLabel);
}

function labelsForIssue(db: SqliteDatabase, issueId: string): Label[] {
  return (db
    .prepare(
      `SELECT labels.* FROM labels
       JOIN issue_labels ON issue_labels.label_id = labels.id
       WHERE issue_labels.issue_id = ?
       ORDER BY labels.name COLLATE NOCASE ASC`
    )
    .all(issueId) as Array<Record<string, unknown>>).map(mapLabel);
}

function attachmentResponse(db: SqliteDatabase, row: Record<string, unknown>, actorId: string) {
  const attachment = mapAttachment(row);
  const uploaderRow = db.prepare("SELECT name FROM actors WHERE id = ?").get(attachment.uploaderActorId) as
    | { name: string }
    | undefined;
  return {
    ...attachment,
    uploaderName: uploaderRow?.name ?? "Unknown",
    downloadUrl: signedAttachmentPath(attachment.id, actorId)
  };
}

function attachmentsForIssue(db: SqliteDatabase, issueId: string, actorId: string) {
  return (db
    .prepare("SELECT * FROM attachments WHERE issue_id = ? ORDER BY created_at ASC")
    .all(issueId) as Array<Record<string, unknown>>).map((row) => attachmentResponse(db, row, actorId));
}

function issueResponse(db: SqliteDatabase, row: Record<string, unknown>, project: Project) {
  const issue = mapIssue(row);
  const stateRow = db.prepare("SELECT * FROM workflow_states WHERE id = ?").get(issue.stateId) as
    | Record<string, unknown>
    | undefined;
  const assigneeRow = issue.assigneeActorId
    ? (db.prepare("SELECT * FROM actors WHERE id = ?").get(issue.assigneeActorId) as Record<string, unknown> | undefined)
    : undefined;
  const checklist = countChecklist(issue.bodyMd);
  const attachmentCount = Number(
    (db.prepare("SELECT COUNT(*) AS count FROM attachments WHERE issue_id = ?").get(issue.id) as { count: number }).count
  );
  const creatorRow = db.prepare("SELECT name FROM actors WHERE id = ?").get(issue.createdBy) as { name: string } | undefined;
  return {
    ...issue,
    key: `${project.key}-${issue.number}`,
    projectKey: project.key,
    projectName: project.name,
    createdByName: creatorRow?.name ?? "Unknown",
    state: stateRow ? mapWorkflowState(stateRow) : null,
    assignee: assigneeRow ? mapActor(assigneeRow) : null,
    checklist,
    labels: labelsForIssue(db, issue.id),
    attachmentCount
  };
}

function parseIssueKey(issueKey: string): { projectKey: string; number: number } | null {
  const match = /^([A-Z]{2,5})-(\d+)$/.exec(issueKey);
  if (!match) return null;
  return { projectKey: match[1] as string, number: Number(match[2]) };
}

function routeParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function booleanEnvironmentSetting(name: string, defaultValue: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  throw new Error(`${name} must be true or false.`);
}

function commandWithServerTime(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  const source = raw as Record<string, unknown>;
  const payload =
    typeof source.payload === "object" && source.payload !== null && !Array.isArray(source.payload)
      ? { ...(source.payload as Record<string, unknown>) }
      : {};
  payload.at = new Date().toISOString();
  return { ...source, payload };
}

interface CommandSuccess {
  ok: true;
  record: Extract<DomainEffect, { type: "change.record" }>["record"];
  effects: DomainEffect[];
}

interface CommandFailure {
  ok: false;
  status: number;
  message: string;
  code: string;
}

function executeCommand(
  db: SqliteDatabase,
  attachmentsDirectory: string,
  actorContext: ActorContext,
  rawCommand: unknown
): CommandSuccess | CommandFailure {
  const result = decide(loadDomainState(db), commandWithServerTime(rawCommand), actorContext);
  if ("error" in result) {
    return {
      ok: false,
      status: errorStatus(result.error.code),
      message: result.error.message,
      code: result.error.code
    };
  }

  try {
    const write = db.transaction(() => {
      for (const effect of result.changes) applyDomainEffect(db, effect);
    });
    write();
  } catch (caught) {
    const code = typeof caught === "object" && caught !== null && "code" in caught ? String(caught.code) : "";
    if (code === "SQLITE_CONSTRAINT_PRIMARYKEY" || code === "SQLITE_CONSTRAINT_UNIQUE") {
      return { ok: false, status: 409, message: "The command id or entity already exists.", code: "conflict" };
    }
    throw caught;
  }

  cleanupAttachmentFiles(db, attachmentsDirectory, result.changes);

  const recordEffect = result.changes.find((change) => change.type === "change.record");
  if (recordEffect?.type !== "change.record") {
    return { ok: false, status: 500, message: "The domain did not produce a history record.", code: "internal" };
  }
  return { ok: true, record: recordEffect.record, effects: result.changes };
}

function cleanupAttachmentFiles(db: SqliteDatabase, directory: string, effects: DomainEffect[]): void {
  void db;
  const keys: string[] = [];
  for (const effect of effects) {
    if (effect.type === "project.delete" || effect.type === "issue.delete") keys.push(...effect.attachmentStorageKeys);
    if (effect.type === "attachment.delete") keys.push(effect.storageKey);
  }
  for (const key of new Set(keys)) {
    const path = attachmentPath(directory, key);
    if (!path) continue;
    try {
      unlinkSync(path);
    } catch {
      continue;
    }
  }
}

function commandCreatedResponse(execution: CommandSuccess) {
  return {
    ok: true as const,
    id: execution.record.id,
    entityType: execution.record.entityType,
    entityId: execution.record.entityId,
    payload: execution.record.payload
  };
}

function sendCommandFailure(res: Response, execution: CommandFailure): void {
  res.status(execution.status).json({ message: execution.message, code: execution.code });
}

function ftsQuery(input: string): string {
  const terms = input.match(/[\p{L}\p{N}_-]+/gu) ?? [];
  return terms
    .slice(0, 12)
    .map((term) => `"${term.replaceAll('"', '""')}"`)
    .join(" ");
}

interface IssueFilters {
  q?: string;
  projectKey?: string;
  category?: string;
  stateId?: string;
  status?: string;
  labelId?: string;
  priority?: string;
  assigneeId?: string;
}

function visibleProjects(db: SqliteDatabase, actorContext: ActorContext): Project[] {
  return (db.prepare("SELECT * FROM projects ORDER BY created_at ASC").all() as Array<Record<string, unknown>>)
    .map(mapProject)
    .filter((project) => project.archivedAt === null && canSee(actorContext, project));
}

function queryIssues(
  db: SqliteDatabase,
  actorContext: ActorContext,
  filters: IssueFilters,
  restrictedProject?: Project
) {
  let projects = restrictedProject ? [restrictedProject] : visibleProjects(db, actorContext);
  if (!restrictedProject && filters.projectKey) {
    projects = projects.filter((project) => project.key === filters.projectKey);
  }
  const projectIds = projects.map((project) => project.id);
  if (projectIds.length === 0) return [];

  const clauses = [`issues.project_id IN (${projectIds.map(() => "?").join(", ")})`];
  const values: unknown[] = [...projectIds];
  const search = typeof filters.q === "string" ? ftsQuery(filters.q) : "";
  if (search) {
    clauses.push("issues.rowid IN (SELECT rowid FROM issue_search WHERE issue_search MATCH ?)");
    values.push(search);
  }

  const stateFilter = filters.stateId || filters.status;
  if (stateFilter && ULID_PATTERN.test(stateFilter)) {
    clauses.push("issues.state_id = ?");
    values.push(stateFilter);
  } else if (filters.category && workflowCategories.includes(filters.category as WorkflowCategory)) {
    clauses.push("issues.state_id IN (SELECT id FROM workflow_states WHERE category = ?)");
    values.push(filters.category);
  }

  if (filters.labelId && ULID_PATTERN.test(filters.labelId)) {
    clauses.push("EXISTS (SELECT 1 FROM issue_labels WHERE issue_labels.issue_id = issues.id AND issue_labels.label_id = ?)");
    values.push(filters.labelId);
  }
  if (filters.priority && priorities.includes(filters.priority as never)) {
    clauses.push("issues.priority = ?");
    values.push(filters.priority);
  }
  if (filters.assigneeId === "unassigned") {
    clauses.push("issues.assignee_actor_id IS NULL");
  } else if (filters.assigneeId && ULID_PATTERN.test(filters.assigneeId)) {
    clauses.push("issues.assignee_actor_id = ?");
    values.push(filters.assigneeId);
  }

  const rows = db
    .prepare(`SELECT issues.* FROM issues WHERE ${clauses.join(" AND ")} ORDER BY issues.rank ASC, issues.number ASC`)
    .all(...values) as Array<Record<string, unknown>>;
  const byId = new Map(projects.map((project) => [project.id, project]));
  return rows.flatMap((row) => {
    const project = byId.get(String(row.project_id));
    return project ? [issueResponse(db, row, project)] : [];
  });
}

function filtersFromQuery(query: Request["query"]): IssueFilters {
  const pick = (name: string) => (typeof query[name] === "string" ? String(query[name]) : undefined);
  return {
    q: pick("q"),
    projectKey: pick("projectKey"),
    category: pick("category"),
    stateId: pick("stateId"),
    status: pick("status"),
    labelId: pick("labelId"),
    priority: pick("priority"),
    assigneeId: pick("assigneeId")
  };
}

function resolveIssue(db: SqliteDatabase, issueKey: string) {
  const parsed = parseIssueKey(issueKey);
  const project = parsed ? projectByKey(db, parsed.projectKey) : null;
  if (!parsed || !project) return null;
  const row = db
    .prepare("SELECT * FROM issues WHERE project_id = ? AND number = ?")
    .get(project.id, parsed.number) as Record<string, unknown> | undefined;
  return row ? { project, row } : null;
}

function mapChangeRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    at: String(row.at),
    actorId: String(row.actor_id),
    actorName: String(row.actor_name),
    command: String(row.command),
    entityType: String(row.entity_type),
    entityId: String(row.entity_id),
    payload: JSON.parse(String(row.payload_json)) as Record<string, unknown>
  };
}

function projectMembers(db: SqliteDatabase, projectId: string) {
  const rows = db
    .prepare(
      `SELECT actors.*, users.email, users.active,
              project_memberships.role AS project_role,
              global_memberships.role AS global_role
       FROM actors
       JOIN users ON users.actor_id = actors.id
       LEFT JOIN memberships AS project_memberships
         ON project_memberships.actor_id = actors.id AND project_memberships.scope = ?
       LEFT JOIN memberships AS global_memberships
         ON global_memberships.actor_id = actors.id AND global_memberships.scope = 'global'
       WHERE project_memberships.actor_id IS NOT NULL
       ORDER BY actors.name COLLATE NOCASE ASC`
    )
    .all(projectId) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    ...mapActor(row),
    email: String(row.email),
    active: Boolean(row.active),
    projectRole: row.project_role === null ? null : String(row.project_role),
    globalRole: row.global_role === null ? null : String(row.global_role),
    role: String(row.project_role ?? row.global_role ?? "viewer")
  }));
}

function dashboardUsers(db: SqliteDatabase) {
  const rows = db
    .prepare(
      `SELECT actors.*, users.email, users.theme, users.active, memberships.role AS global_role
       FROM actors
       JOIN users ON users.actor_id = actors.id
       LEFT JOIN memberships ON memberships.actor_id = actors.id AND memberships.scope = 'global'
       ORDER BY actors.created_at ASC, actors.name COLLATE NOCASE ASC`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    ...mapActor(row),
    email: String(row.email),
    theme: String(row.theme),
    active: Boolean(row.active),
    globalRole: row.global_role === null ? null : String(row.global_role)
  }));
}

function projectDashboardRow(db: SqliteDatabase, project: Project) {
  const counts = projectCounts(db, project.id);
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const open = counts.backlog + counts.todo + counts.in_progress + counts.review;
  const memberCount = Number(
    (db.prepare("SELECT COUNT(*) AS count FROM memberships WHERE scope = ?").get(project.id) as { count: number }).count
  );
  const lastChange = db
    .prepare(
      `SELECT MAX(at) AS at FROM changes
       WHERE (entity_type = 'project' AND entity_id = ?)
          OR (entity_type = 'issue' AND entity_id IN (SELECT id FROM issues WHERE project_id = ?))`
    )
    .get(project.id, project.id) as { at: string | null };
  return {
    ...project,
    counts,
    openIssues: open,
    totalIssues: total,
    memberCount,
    lastChangeAt: lastChange.at
  };
}

export function createApp(options: CreateAppOptions = {}) {
  const databasePath = options.databasePath;
  const db = openDatabase(databasePath);
  const attachmentsDirectory = options.attachmentsPath ?? attachmentsPathFromEnv(databasePath);
  const app = express();
  const loginRateLimiter = new LoginRateLimiter();
  const sessionCookieSecure = options.sessionCookieSecure ?? booleanEnvironmentSetting("SESSION_COOKIE_SECURE", true);

  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.use((req: AuthedRequest, _res, next) => {
    const token = typeof req.cookies?.[SESSION_COOKIE] === "string" ? req.cookies[SESSION_COOKIE] : undefined;
    req.auth = userForSession(db, token) ?? undefined;
    next();
  });

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/auth/login", async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password ?? "");
    const ipKey = `ip:${req.ip ?? "unknown"}`;
    const emailKey = `email:${email || "missing"}`;

    if (!email || !password) {
      res.status(400).json({ message: "Email and password are required." });
      return;
    }
    if (loginRateLimiter.isLimited(ipKey) || loginRateLimiter.isLimited(emailKey)) {
      res.status(429).json({ message: "Too many sign-in attempts. Try again later." });
      return;
    }

    const credential = findPasswordCredential(db, email);
    const valid = credential ? await verifyPassword(password, credential.secretHash) : false;
    if (!credential || !valid) {
      loginRateLimiter.recordFailure(ipKey);
      loginRateLimiter.recordFailure(emailKey);
      res.status(401).json({ message: "Invalid credentials." });
      return;
    }

    loginRateLimiter.clear(ipKey);
    loginRateLimiter.clear(emailKey);
    markCredentialUsed(db, credential.credentialId);
    const session = createSession(db, credential.actor.id);
    res.cookie(SESSION_COOKIE, session.token, {
      httpOnly: true,
      secure: sessionCookieSecure,
      sameSite: "lax",
      path: "/",
      expires: new Date(Date.now() + SESSION_TTL_MS)
    });

    const user = userForSession(db, session.token);
    res.json({ user: user ? publicUser(user) : null });
  });

  app.post("/api/auth/logout", (req: AuthedRequest, res) => {
    const token = typeof req.cookies?.[SESSION_COOKIE] === "string" ? req.cookies[SESSION_COOKIE] : undefined;
    destroySession(db, token);
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: sessionCookieSecure, sameSite: "lax", path: "/" });
    res.json({ ok: true });
  });

  app.get("/api/me", requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: publicUser(req.auth as AuthenticatedUser) });
  });

  app.post("/api/me/password", requireAuth, async (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const currentPassword = String(req.body?.currentPassword ?? "");
    const newPassword = String(req.body?.newPassword ?? "");
    const confirmPassword = req.body?.confirmPassword === undefined ? newPassword : String(req.body.confirmPassword);
    if (!currentPassword || !newPassword) {
      res.status(400).json({ message: "Current and new passwords are required." });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ message: "The new passwords do not match." });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ message: "Use at least 8 characters for the new password." });
      return;
    }
    const credentialRow = db
      .prepare("SELECT * FROM credentials WHERE actor_id = ? AND type = 'password'")
      .get(auth.actor.id) as Record<string, unknown> | undefined;
    if (!credentialRow) {
      res.status(404).json({ message: "Password credential not found." });
      return;
    }
    const valid = await verifyPassword(currentPassword, String(credentialRow.secret_hash));
    if (!valid) {
      res.status(403).json({ message: "The current password is incorrect.", code: "forbidden" });
      return;
    }

    const secretHash = await bcrypt.hash(newPassword, 12);
    const execution = executeCommand(db, attachmentsDirectory, auth.actorContext, {
      id: ulid(),
      type: "user.changePassword",
      payload: { credentialId: String(credentialRow.id), secretHash }
    });
    if (!execution.ok) {
      sendCommandFailure(res, execution);
      return;
    }
    destroyOtherSessions(db, auth.actor.id, auth.sessionId);
    res.json({ ok: true, message: "Password changed. Other sessions were signed out." });
  });

  app.post("/api/users", requireAuth, requireGlobalOwner, async (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const name = String(req.body?.name ?? "").trim();
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password ?? "");
    const role = String(req.body?.role ?? "member");
    if (!name || !email || !password) {
      res.status(400).json({ message: "Name, email and initial password are required." });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ message: "Use at least 8 characters for the initial password." });
      return;
    }

    const actorId = ulid();
    const credentialId = ulid();
    const secretHash = await bcrypt.hash(password, 12);
    const execution = executeCommand(db, attachmentsDirectory, auth.actorContext, {
      id: ulid(),
      type: "user.create",
      payload: { actorId, credentialId, name, email, secretHash, role }
    });
    if (!execution.ok) {
      sendCommandFailure(res, execution);
      return;
    }
    const user = dashboardUsers(db).find((row) => row.id === actorId);
    res.status(201).json({ ok: true, user, command: commandCreatedResponse(execution) });
  });

  app.post("/api/commands", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const execution = executeCommand(db, attachmentsDirectory, auth.actorContext, req.body);
    if (!execution.ok) {
      sendCommandFailure(res, execution);
      return;
    }

    const type = typeof req.body?.type === "string" ? req.body.type : "";
    if (type === "user.setActive" && req.body?.payload?.active === false) {
      const actorId = typeof req.body?.payload?.actorId === "string" ? req.body.payload.actorId : "";
      if (actorId) destroyAllSessions(db, actorId);
    }

    res.status(201).json(commandCreatedResponse(execution));
  });

  app.get("/api/dashboard/overview", requireAuth, requireGlobalOwner, (_req: AuthedRequest, res) => {
    const activeUsers = Number((db.prepare("SELECT COUNT(*) AS count FROM users WHERE active = 1").get() as { count: number }).count);
    const projectCount = Number(
      (db.prepare("SELECT COUNT(*) AS count FROM projects WHERE archived_at IS NULL").get() as { count: number }).count
    );
    const openIssues = Number(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS count FROM issues
             JOIN workflow_states ON workflow_states.id = issues.state_id
             WHERE workflow_states.category NOT IN ('done', 'canceled')`
          )
          .get() as { count: number }
      ).count
    );
    const inReview = Number(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS count FROM issues
             JOIN workflow_states ON workflow_states.id = issues.state_id
             WHERE workflow_states.category = 'review'`
          )
          .get() as { count: number }
      ).count
    );
    const today = new Date().toISOString().slice(0, 10);
    const changesToday = Number(
      (db.prepare("SELECT COUNT(*) AS count FROM changes WHERE substr(at, 1, 10) = ?").get(today) as { count: number }).count
    );
    const latest = (db
      .prepare(
        `SELECT changes.*, actors.name AS actor_name
         FROM changes JOIN actors ON actors.id = changes.actor_id
         ORDER BY changes.at DESC, changes.rowid DESC LIMIT 20`
      )
      .all() as Array<Record<string, unknown>>).map(mapChangeRow);
    res.json({ counts: { activeUsers, projects: projectCount, openIssues, inReview, changesToday }, latest });
  });

  app.get("/api/dashboard/users", requireAuth, requireGlobalOwner, (_req, res) => {
    res.json({ users: dashboardUsers(db) });
  });

  app.get("/api/dashboard/projects", requireAuth, requireGlobalOwner, (_req, res) => {
    const projects = (db.prepare("SELECT * FROM projects ORDER BY created_at ASC").all() as Array<Record<string, unknown>>)
      .map(mapProject)
      .filter((project) => project.archivedAt === null)
      .map((project) => projectDashboardRow(db, project));
    res.json({ projects });
  });

  app.get("/api/dashboard/issues", requireAuth, requireGlobalOwner, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    res.json({ issues: queryIssues(db, auth.actorContext, filtersFromQuery(req.query)) });
  });

  app.get("/api/projects", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const projects = visibleProjects(db, auth.actorContext).map((project) => ({
      ...project,
      counts: projectCounts(db, project.id)
    }));
    res.json({ projects });
  });

  app.get("/api/projects/:projectKey", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const project = projectByKey(db, routeParam(req.params.projectKey));
    if (!project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Project not found." });
      return;
    }
    res.json({
      project: {
        ...project,
        counts: projectCounts(db, project.id),
        workflowStates: workflowStatesForProject(db, project.id),
        labels: labelsForProject(db, project.id)
      }
    });
  });

  app.get("/api/projects/:projectKey/issues", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const project = projectByKey(db, routeParam(req.params.projectKey));
    if (!project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Project not found." });
      return;
    }
    res.json({ issues: queryIssues(db, auth.actorContext, filtersFromQuery(req.query), project) });
  });

  app.get("/api/projects/:projectKey/search", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const project = projectByKey(db, routeParam(req.params.projectKey));
    if (!project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Project not found." });
      return;
    }
    res.json({ issues: queryIssues(db, auth.actorContext, filtersFromQuery(req.query), project) });
  });

  app.get("/api/search", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    res.json({ issues: queryIssues(db, auth.actorContext, filtersFromQuery(req.query)) });
  });

  app.get("/api/labels", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const projects = visibleProjects(db, auth.actorContext);
    const labels = projects.flatMap((project) =>
      labelsForProject(db, project.id).map((label) => ({ ...label, projectKey: project.key, projectName: project.name }))
    );
    res.json({ labels });
  });

  app.get("/api/actors", requireAuth, (_req: AuthedRequest, res) => {
    const actors = (db
      .prepare(
        `SELECT actors.* FROM actors
         JOIN users ON users.actor_id = actors.id
         WHERE users.active = 1
         ORDER BY actors.name COLLATE NOCASE ASC`
      )
      .all() as Array<Record<string, unknown>>).map(mapActor);
    res.json({ actors });
  });

  app.get("/api/projects/:projectKey/actors", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const project = projectByKey(db, routeParam(req.params.projectKey));
    if (!project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Project not found." });
      return;
    }

    const actors = (
      db
        .prepare(
          `SELECT actors.*, COALESCE(users.active, 1) AS user_active
           FROM actors LEFT JOIN users ON users.actor_id = actors.id
           ORDER BY actors.name ASC`
        )
        .all() as Array<Record<string, unknown>>
    )
      .filter((row) => Boolean(row.user_active))
      .map(mapActor)
      .map((actor: Actor) => {
        const context = actorContextFor(db, actor);
        return { ...actor, memberships: context.memberships, canWrite: canWriteProject(context, project.id) };
      })
      .filter((actor) => actor.canWrite);
    res.json({ actors });
  });

  app.get("/api/projects/:projectKey/members", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const project = projectByKey(db, routeParam(req.params.projectKey));
    if (!project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Project not found." });
      return;
    }
    res.json({ members: projectMembers(db, project.id) });
  });

  app.get("/api/projects/:projectKey/member-candidates", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const project = projectByKey(db, routeParam(req.params.projectKey));
    if (!project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Project not found." });
      return;
    }
    if (!canManageProject(auth.actorContext, project.id)) {
      res.status(403).json({ message: "Only an owner may manage project members.", code: "forbidden" });
      return;
    }
    res.json({ users: dashboardUsers(db).filter((user) => user.active) });
  });

  app.get("/api/projects/:projectKey/labels", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const project = projectByKey(db, routeParam(req.params.projectKey));
    if (!project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Project not found." });
      return;
    }
    res.json({ labels: labelsForProject(db, project.id) });
  });

  app.get("/api/issues/:issueKey", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const resolved = resolveIssue(db, routeParam(req.params.issueKey));
    if (!resolved || !canSee(auth.actorContext, resolved.project)) {
      res.status(404).json({ message: "Issue not found." });
      return;
    }

    const issue = issueResponse(db, resolved.row, resolved.project);
    const comments = (db
      .prepare(
        `SELECT comments.*, actors.name AS actor_name, actors.kind AS actor_kind
         FROM comments JOIN actors ON actors.id = comments.actor_id
         WHERE comments.issue_id = ? ORDER BY comments.created_at ASC`
      )
      .all(issue.id) as Array<Record<string, unknown>>).map((commentRow) => ({
      ...mapComment(commentRow),
      actorName: String(commentRow.actor_name),
      actorKind: commentRow.actor_kind
    }));

    res.json({
      issue: {
        ...issue,
        project: resolved.project,
        workflowStates: workflowStatesForProject(db, resolved.project.id),
        projectLabels: labelsForProject(db, resolved.project.id),
        comments,
        attachments: attachmentsForIssue(db, issue.id, auth.actor.id)
      }
    });
  });

  app.get("/api/issues/:issueKey/history", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const resolved = resolveIssue(db, routeParam(req.params.issueKey));
    if (!resolved || !canSee(auth.actorContext, resolved.project)) {
      res.status(404).json({ message: "Issue not found." });
      return;
    }
    const issue = mapIssue(resolved.row);

    const history = (db
      .prepare(
        `SELECT changes.*, actors.name AS actor_name
         FROM changes JOIN actors ON actors.id = changes.actor_id
         WHERE (changes.entity_type = 'issue' AND changes.entity_id = ?)
            OR json_extract(changes.payload_json, '$.issueId') = ?
         ORDER BY changes.at DESC, changes.rowid DESC`
      )
      .all(issue.id, issue.id) as Array<Record<string, unknown>>).map(mapChangeRow);
    res.json({ history });
  });

  app.post("/api/issues/:issueKey/attachments", requireAuth, async (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const resolved = resolveIssue(db, routeParam(req.params.issueKey));
    if (!resolved || !canSee(auth.actorContext, resolved.project)) {
      res.status(404).json({ message: "Issue not found." });
      return;
    }
    if (!canWriteProject(auth.actorContext, resolved.project.id)) {
      res.status(403).json({ message: "You do not have write access to this project.", code: "forbidden" });
      return;
    }

    let stored;
    try {
      stored = await storeMultipartFile(req, attachmentsDirectory);
    } catch (caught) {
      if (caught instanceof UploadError) {
        res.status(caught.status).json({ message: caught.message });
        return;
      }
      throw caught;
    }

    const issue = mapIssue(resolved.row);
    const attachmentId = ulid();
    const execution = executeCommand(db, attachmentsDirectory, auth.actorContext, {
      id: ulid(),
      type: "attachment.create",
      payload: {
        attachmentId,
        issueId: issue.id,
        fileName: stored.fileName,
        contentType: stored.contentType,
        sizeBytes: stored.sizeBytes,
        storageKey: stored.storageKey
      }
    });
    if (!execution.ok) {
      await removeStoredAttachment(attachmentsDirectory, stored.storageKey);
      sendCommandFailure(res, execution);
      return;
    }

    const row = db.prepare("SELECT * FROM attachments WHERE id = ?").get(attachmentId) as Record<string, unknown>;
    res.status(201).json({ ok: true, attachment: attachmentResponse(db, row, auth.actor.id), command: commandCreatedResponse(execution) });
  });

  app.delete("/api/attachments/:attachmentId", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const attachmentId = routeParam(req.params.attachmentId);
    const row = db.prepare("SELECT * FROM attachments WHERE id = ?").get(attachmentId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ message: "Attachment not found." });
      return;
    }
    const attachment = mapAttachment(row);
    const issueRow = db.prepare("SELECT * FROM issues WHERE id = ?").get(attachment.issueId) as Record<string, unknown> | undefined;
    const project = issueRow ? projectById(db, String(issueRow.project_id)) : null;
    if (!project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Attachment not found." });
      return;
    }

    const execution = executeCommand(db, attachmentsDirectory, auth.actorContext, {
      id: ulid(),
      type: "attachment.delete",
      payload: { attachmentId }
    });
    if (!execution.ok) {
      sendCommandFailure(res, execution);
      return;
    }
    res.json({ ok: true, command: commandCreatedResponse(execution) });
  });

  app.get("/api/attachments/:attachmentId/download", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const attachmentId = routeParam(req.params.attachmentId);
    const row = db.prepare("SELECT * FROM attachments WHERE id = ?").get(attachmentId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ message: "Attachment not found." });
      return;
    }
    const attachment: Attachment = mapAttachment(row);
    const issueRow = db.prepare("SELECT * FROM issues WHERE id = ?").get(attachment.issueId) as Record<string, unknown> | undefined;
    const project = issueRow ? projectById(db, String(issueRow.project_id)) : null;
    if (!project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Attachment not found." });
      return;
    }

    const verification = verifyAttachmentSignature(attachment.id, auth.actor.id, req.query.expires, req.query.signature);
    if (verification === "invalid") {
      res.status(403).json({ message: "The download link is not valid for this session.", code: "invalid_signature" });
      return;
    }
    if (verification === "expired") {
      res.status(410).json({ message: "The download link expired. Refresh the issue and try again.", code: "expired" });
      return;
    }
    const path = attachmentPath(attachmentsDirectory, attachment.storageKey);
    if (!path || !existsSync(path)) {
      res.status(404).json({ message: "The stored file is missing." });
      return;
    }
    res.setHeader("content-type", attachment.contentType);
    res.setHeader("x-content-type-options", "nosniff");
    res.download(path, attachment.fileName);
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "Not found." });
  });

  const defaultClientDist = fileURLToPath(new URL("../../client/dist/", import.meta.url));
  const clientDist = options.clientDist ?? defaultClientDist;
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api")) {
        next();
        return;
      }
      res.sendFile(join(clientDist, "index.html"));
    });
  }

  app.use((caught: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(caught);
    res.status(500).json({ message: "Internal server error." });
  });

  return { app, db };
}
