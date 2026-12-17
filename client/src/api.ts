import type {
  Actor,
  Attachment,
  Comment,
  Issue,
  Label,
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
  active: boolean;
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
  labels: Label[];
}

export interface IssueSummary extends Issue {
  key: string;
  projectKey: string;
  projectName: string;
  createdByName: string;
  state: WorkflowState | null;
  assignee: Actor | null;
  checklist: { checked: number; total: number };
  labels: Label[];
  attachmentCount: number;
}

export interface IssueComment extends Comment {
  actorName: string;
  actorKind: Actor["kind"];
}

export interface AttachmentSummary extends Attachment {
  uploaderName: string;
  downloadUrl: string;
}

export interface IssueDetail extends IssueSummary {
  project: Project;
  workflowStates: WorkflowState[];
  projectLabels: Label[];
  comments: IssueComment[];
  attachments: AttachmentSummary[];
}

export interface ProjectActor extends Actor {
  memberships: Array<Pick<Membership, "scope" | "role">>;
  canWrite: boolean;
}

export interface ProjectLabel extends Label {
  projectKey: string;
  projectName: string;
}

export interface ProjectMember extends Actor {
  email: string;
  active: boolean;
  projectRole: string | null;
  globalRole: string | null;
  role: string;
}

export interface AdminUser extends Actor {
  email: string;
  theme: ThemeChoice;
  active: boolean;
  globalRole: string | null;
}

export interface DashboardProject extends Project {
  counts: ProjectCounts;
  openIssues: number;
  totalIssues: number;
  memberCount: number;
  lastChangeAt: string | null;
}

export interface DashboardOverview {
  counts: {
    activeUsers: number;
    projects: number;
    openIssues: number;
    inReview: number;
    changesToday: number;
  };
  latest: HistoryEntry[];
}

export interface HistoryEntry {
  id: string;
  at: string;
  actorId: string;
  actorName: string;
  command: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
}

export interface CommandResponse {
  ok: true;
  id: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
}

export interface IssueFilters {
  q?: string;
  projectKey?: string;
  category?: WorkflowCategory | "";
  stateId?: string;
  status?: string;
  labelId?: string;
  priority?: string;
  assigneeId?: string;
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
  const isFormData = options.body instanceof FormData;
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body && !isFormData ? { "content-type": "application/json" } : {}),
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

function queryString(filters?: IssueFilters): string {
  if (!filters) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  const rendered = params.toString();
  return rendered ? `?${rendered}` : "";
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

export async function changePassword(currentPassword: string, newPassword: string, confirmPassword: string): Promise<void> {
  await apiFetch<{ ok: true }>("/api/me/password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword, confirmPassword })
  });
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const body = await apiFetch<{ projects: ProjectSummary[] }>("/api/projects");
  return body.projects;
}

export async function getProject(projectKey: string): Promise<ProjectDetail> {
  const body = await apiFetch<{ project: ProjectDetail }>(`/api/projects/${encodeURIComponent(projectKey)}`);
  return body.project;
}

export async function listIssues(projectKey: string, filters?: IssueFilters): Promise<IssueSummary[]> {
  const body = await apiFetch<{ issues: IssueSummary[] }>(
    `/api/projects/${encodeURIComponent(projectKey)}/issues${queryString(filters)}`
  );
  return body.issues;
}

export async function searchIssues(filters: IssueFilters, projectKey?: string): Promise<IssueSummary[]> {
  const path = projectKey ? `/api/projects/${encodeURIComponent(projectKey)}/search` : "/api/search";
  const body = await apiFetch<{ issues: IssueSummary[] }>(`${path}${queryString(filters)}`);
  return body.issues;
}

export async function listLabels(): Promise<ProjectLabel[]> {
  const body = await apiFetch<{ labels: ProjectLabel[] }>("/api/labels");
  return body.labels;
}

export async function listActors(): Promise<Actor[]> {
  const body = await apiFetch<{ actors: Actor[] }>("/api/actors");
  return body.actors;
}

export async function listProjectActors(projectKey: string): Promise<ProjectActor[]> {
  const body = await apiFetch<{ actors: ProjectActor[] }>(`/api/projects/${encodeURIComponent(projectKey)}/actors`);
  return body.actors;
}

export async function listProjectMembers(projectKey: string): Promise<ProjectMember[]> {
  const body = await apiFetch<{ members: ProjectMember[] }>(`/api/projects/${encodeURIComponent(projectKey)}/members`);
  return body.members;
}

export async function listMemberCandidates(projectKey: string): Promise<AdminUser[]> {
  const body = await apiFetch<{ users: AdminUser[] }>(`/api/projects/${encodeURIComponent(projectKey)}/member-candidates`);
  return body.users;
}

export async function getIssue(issueKey: string): Promise<IssueDetail> {
  const body = await apiFetch<{ issue: IssueDetail }>(`/api/issues/${encodeURIComponent(issueKey)}`);
  return body.issue;
}

export async function getIssueHistory(issueKey: string): Promise<HistoryEntry[]> {
  const body = await apiFetch<{ history: HistoryEntry[] }>(`/api/issues/${encodeURIComponent(issueKey)}/history`);
  return body.history;
}

export async function getDashboardOverview(): Promise<DashboardOverview> {
  return apiFetch<DashboardOverview>("/api/dashboard/overview");
}

export async function getDashboardUsers(): Promise<AdminUser[]> {
  const body = await apiFetch<{ users: AdminUser[] }>("/api/dashboard/users");
  return body.users;
}

export async function getDashboardProjects(): Promise<DashboardProject[]> {
  const body = await apiFetch<{ projects: DashboardProject[] }>("/api/dashboard/projects");
  return body.projects;
}

export async function getDashboardIssues(filters: IssueFilters): Promise<IssueSummary[]> {
  const body = await apiFetch<{ issues: IssueSummary[] }>(`/api/dashboard/issues${queryString(filters)}`);
  return body.issues;
}

export async function createUser(input: { name: string; email: string; password: string; role: string }): Promise<AdminUser> {
  const body = await apiFetch<{ user: AdminUser }>("/api/users", { method: "POST", body: JSON.stringify(input) });
  return body.user;
}

export async function uploadAttachment(issueKey: string, file: File): Promise<AttachmentSummary> {
  const form = new FormData();
  form.set("file", file, file.name);
  const body = await apiFetch<{ attachment: AttachmentSummary }>(`/api/issues/${encodeURIComponent(issueKey)}/attachments`, {
    method: "POST",
    body: form
  });
  return body.attachment;
}

export async function deleteAttachment(attachmentId: string): Promise<void> {
  await apiFetch<{ ok: true }>(`/api/attachments/${encodeURIComponent(attachmentId)}`, { method: "DELETE" });
}

export async function sendCommand(command: unknown): Promise<CommandResponse> {
  return apiFetch<CommandResponse>("/api/commands", { method: "POST", body: JSON.stringify(command) });
}
