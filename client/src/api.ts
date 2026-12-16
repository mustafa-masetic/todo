import type {
  Actor,
  Comment,
  Issue,
  Membership,
  Project,
  ThemeChoice,
  WorkflowCategory,
  WorkflowState
} from "@veritygate/domain";

export interface SessionUser {
  id: string;
  kind: Actor["kind"];
  name: string;
  createdAt: string;
  email: string;
  theme: ThemeChoice;
  memberships: Array<Pick<Membership, "scope" | "role">>;
}

export interface ProjectCounts {
  backlog: number;
  todo: number;
  in_progress: number;
  review: number;
  done: number;
  canceled: number;
}

export interface ProjectSummary extends Project {
  counts: ProjectCounts;
}

export interface ProjectDetail extends ProjectSummary {
  workflowStates: WorkflowState[];
}

export interface IssueSummary extends Issue {
  key: string;
  projectKey: string;
  state: WorkflowState | null;
  assignee: Actor | null;
  checklist: { checked: number; total: number };
}

export interface IssueComment extends Comment {
  actorName: string;
  actorKind: Actor["kind"];
}

export interface IssueDetail extends IssueSummary {
  project: Project;
  workflowStates: WorkflowState[];
  comments: IssueComment[];
}

export interface ProjectActor extends Actor {
  memberships: Array<Pick<Membership, "scope" | "role">>;
  canWrite: boolean;
}

export interface HistoryEntry {
  id: string;
  at: string;
  actorId: string;
  actorName: string;
  command: string;
  payload: Record<string, unknown>;
}

export interface CommandResponse {
  ok: true;
  id: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...options.headers
    }
  });

  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;
    let code: string | undefined;
    try {
      const body = (await response.json()) as { message?: string; code?: string };
      message = body.message ?? message;
      code = body.code;
    } catch (parseError) {
      void parseError;
    }
    throw new ApiError(response.status, message, code);
  }

  return (await response.json()) as T;
}

export async function getMe(): Promise<SessionUser | null> {
  try {
    const body = await apiFetch<{ user: SessionUser }>("/api/me");
    return body.user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export async function signIn(email: string, password: string): Promise<SessionUser> {
  const body = await apiFetch<{ user: SessionUser }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password })
  });
  return body.user;
}

export async function signOut(): Promise<void> {
  await apiFetch<{ ok: true }>("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
}

export async function updateTheme(theme: ThemeChoice): Promise<SessionUser> {
  const body = await apiFetch<{ user: SessionUser }>("/api/me/theme", {
    method: "PATCH",
    body: JSON.stringify({ theme })
  });
  return body.user;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const body = await apiFetch<{ projects: ProjectSummary[] }>("/api/projects");
  return body.projects;
}

export async function getProject(projectKey: string): Promise<ProjectDetail> {
  const body = await apiFetch<{ project: ProjectDetail }>(`/api/projects/${encodeURIComponent(projectKey)}`);
  return body.project;
}

export async function listIssues(projectKey: string, filter?: { category?: WorkflowCategory; stateId?: string }): Promise<IssueSummary[]> {
  const params = new URLSearchParams();
  if (filter?.category) params.set("category", filter.category);
  if (filter?.stateId) params.set("stateId", filter.stateId);
  const suffix = params.size > 0 ? `?${params.toString()}` : "";
  const body = await apiFetch<{ issues: IssueSummary[] }>(
    `/api/projects/${encodeURIComponent(projectKey)}/issues${suffix}`
  );
  return body.issues;
}

export async function listProjectActors(projectKey: string): Promise<ProjectActor[]> {
  const body = await apiFetch<{ actors: ProjectActor[] }>(`/api/projects/${encodeURIComponent(projectKey)}/actors`);
  return body.actors;
}

export async function getIssue(issueKey: string): Promise<IssueDetail> {
  const body = await apiFetch<{ issue: IssueDetail }>(`/api/issues/${encodeURIComponent(issueKey)}`);
  return body.issue;
}

export async function getIssueHistory(issueKey: string): Promise<HistoryEntry[]> {
  const body = await apiFetch<{ history: HistoryEntry[] }>(`/api/issues/${encodeURIComponent(issueKey)}/history`);
  return body.history;
}

export async function sendCommand(command: unknown): Promise<CommandResponse> {
  return apiFetch<CommandResponse>("/api/commands", { method: "POST", body: JSON.stringify(command) });
}
