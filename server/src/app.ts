import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  canReadProject,
  canWriteProject,
  countChecklist,
  decide,
  type Actor,
  type ActorContext,
  type Project,
  type WorkflowCategory
} from "@veritygate/domain";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSession,
  destroySession,
  findPasswordCredential,
  markCredentialUsed,
  normalizeEmail,
  userForSession,
  verifyPassword,
  type AuthenticatedUser
} from "./auth.js";
import {
  actorContextFor,
  loadDomainState,
  mapActor,
  mapComment,
  mapIssue,
  mapProject,
  mapWorkflowState,
  openDatabase,
  applyDomainEffect,
  type SqliteDatabase
} from "./db.js";

interface AuthedRequest extends Request {
  auth?: AuthenticatedUser;
}

interface CreateAppOptions {
  databasePath?: string;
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

function canSee(actor: ActorContext, project: Project): boolean {
  return canReadProject(actor, project.id);
}

function workflowStatesForProject(db: SqliteDatabase, projectId: string) {
  return (db
    .prepare("SELECT * FROM workflow_states WHERE project_id = ? ORDER BY position ASC")
    .all(projectId) as Array<Record<string, unknown>>).map(mapWorkflowState);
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
  return {
    ...issue,
    key: `${project.key}-${issue.number}`,
    projectKey: project.key,
    state: stateRow ? mapWorkflowState(stateRow) : null,
    assignee: assigneeRow ? mapActor(assigneeRow) : null,
    checklist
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

export function createApp(options: CreateAppOptions = {}) {
  const db = openDatabase(options.databasePath);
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

  app.post("/api/commands", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const result = decide(loadDomainState(db), req.body, auth.actorContext);
    if ("error" in result) {
      res.status(errorStatus(result.error.code)).json({ message: result.error.message, code: result.error.code });
      return;
    }

    try {
      const write = db.transaction(() => {
        for (const effect of result.changes) applyDomainEffect(db, effect);
      });
      write();
    } catch (caught) {
      const code = typeof caught === "object" && caught !== null && "code" in caught ? String(caught.code) : "";
      if (code === "SQLITE_CONSTRAINT_PRIMARYKEY" || code === "SQLITE_CONSTRAINT_UNIQUE") {
        res.status(409).json({ message: "The command id or entity already exists.", code: "conflict" });
        return;
      }
      throw caught;
    }

    const record = result.changes.find((change) => change.type === "change.record");
    if (record?.type !== "change.record") {
      res.status(500).json({ message: "The domain did not produce a history record." });
      return;
    }
    res.status(201).json({
      ok: true,
      id: record.record.id,
      entityType: record.record.entityType,
      entityId: record.record.entityId,
      payload: record.record.payload
    });
  });

  app.get("/api/projects", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const projects = (db.prepare("SELECT * FROM projects ORDER BY created_at ASC").all() as Array<Record<string, unknown>>)
      .map(mapProject)
      .filter((project) => project.archivedAt === null && canSee(auth.actorContext, project))
      .map((project) => ({ ...project, counts: projectCounts(db, project.id) }));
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
        workflowStates: workflowStatesForProject(db, project.id)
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

    const clauses = ["project_id = ?"];
    const values: unknown[] = [project.id];
    if (typeof req.query.category === "string" && req.query.category) {
      clauses.push(
        "state_id IN (SELECT id FROM workflow_states WHERE project_id = ? AND category = ?)"
      );
      values.push(project.id, req.query.category);
    }
    if (typeof req.query.stateId === "string" && req.query.stateId) {
      clauses.push("state_id = ?");
      values.push(req.query.stateId);
    }

    const rows = db
      .prepare(`SELECT * FROM issues WHERE ${clauses.join(" AND ")} ORDER BY rank ASC, number ASC`)
      .all(...values) as Array<Record<string, unknown>>;
    res.json({ issues: rows.map((row) => issueResponse(db, row, project)) });
  });

  app.get("/api/projects/:projectKey/actors", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const project = projectByKey(db, routeParam(req.params.projectKey));
    if (!project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Project not found." });
      return;
    }

    const actors = (db.prepare("SELECT * FROM actors ORDER BY name ASC").all() as Array<Record<string, unknown>>)
      .map(mapActor)
      .map((actor: Actor) => {
        const context = actorContextFor(db, actor);
        return { ...actor, memberships: context.memberships, canWrite: canWriteProject(context, project.id) };
      })
      .filter((actor) => actor.canWrite);
    res.json({ actors });
  });

  app.get("/api/issues/:issueKey", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const parsed = parseIssueKey(routeParam(req.params.issueKey));
    const project = parsed ? projectByKey(db, parsed.projectKey) : null;
    if (!parsed || !project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Issue not found." });
      return;
    }

    const row = db
      .prepare("SELECT * FROM issues WHERE project_id = ? AND number = ?")
      .get(project.id, parsed.number) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ message: "Issue not found." });
      return;
    }

    const issue = issueResponse(db, row, project);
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
        project,
        workflowStates: workflowStatesForProject(db, project.id),
        comments
      }
    });
  });

  app.get("/api/issues/:issueKey/history", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth as AuthenticatedUser;
    const parsed = parseIssueKey(routeParam(req.params.issueKey));
    const project = parsed ? projectByKey(db, parsed.projectKey) : null;
    if (!parsed || !project || !canSee(auth.actorContext, project)) {
      res.status(404).json({ message: "Issue not found." });
      return;
    }
    const issueRow = db
      .prepare("SELECT * FROM issues WHERE project_id = ? AND number = ?")
      .get(project.id, parsed.number) as Record<string, unknown> | undefined;
    if (!issueRow) {
      res.status(404).json({ message: "Issue not found." });
      return;
    }
    const issue = mapIssue(issueRow);

    const history = (db
      .prepare(
        `SELECT changes.*, actors.name AS actor_name
         FROM changes JOIN actors ON actors.id = changes.actor_id
         WHERE changes.entity_type = 'issue' AND changes.entity_id = ?
         ORDER BY changes.at DESC, changes.rowid DESC`
      )
      .all(issue.id) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      at: String(row.at),
      actorId: String(row.actor_id),
      actorName: String(row.actor_name),
      command: String(row.command),
      payload: JSON.parse(String(row.payload_json)) as Record<string, unknown>
    }));
    res.json({ history });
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
      res.sendFile(`${clientDist}/index.html`);
    });
  }

  app.use((caught: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(caught);
    res.status(500).json({ message: "Internal server error." });
  });

  return { app, db };
}
