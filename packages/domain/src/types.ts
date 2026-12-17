export const actorKinds = ["human", "agent"] as const;
export type ActorKind = (typeof actorKinds)[number];

export const roles = ["owner", "member", "agent", "viewer"] as const;
export type Role = (typeof roles)[number];

export const workflowCategories = [
  "backlog",
  "todo",
  "in_progress",
  "review",
  "done",
  "canceled"
] as const;
export type WorkflowCategory = (typeof workflowCategories)[number];

export const themeChoices = ["light", "dark", "system"] as const;
export type ThemeChoice = (typeof themeChoices)[number];

export const priorities = ["none", "low", "medium", "high", "urgent"] as const;
export type Priority = (typeof priorities)[number];

export const labelColors = ["gray", "brown", "green", "teal", "blue", "purple"] as const;
export type LabelColor = (typeof labelColors)[number];

export interface Actor {
  id: string;
  kind: ActorKind;
  name: string;
  createdAt: string;
}

export interface ActorContext {
  id: string;
  kind: ActorKind;
  memberships: Array<{
    scope: "global" | string;
    role: Role;
  }>;
}

export interface Membership {
  actorId: string;
  scope: "global" | string;
  role: Role;
}

export interface User {
  actorId: string;
  email: string;
  theme: ThemeChoice;
  active: boolean;
}

export const credentialTypes = ["password", "passkey", "totp", "cert", "api_token"] as const;
export type CredentialType = (typeof credentialTypes)[number];

export interface Credential {
  id: string;
  actorId: string;
  type: CredentialType;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface Project {
  id: string;
  key: string;
  name: string;
  descriptionMd: string;
  nextNumber: number;
  createdBy: string;
  createdAt: string;
  archivedAt: string | null;
}

export interface WorkflowState {
  id: string;
  projectId: string;
  name: string;
  category: WorkflowCategory;
  position: number;
}

export interface Issue {
  id: string;
  projectId: string;
  number: number;
  title: string;
  bodyMd: string;
  stateId: string;
  assigneeActorId: string | null;
  parentIssueId: string | null;
  priority: Priority;
  rank: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface Comment {
  id: string;
  issueId: string;
  actorId: string;
  bodyMd: string;
  createdAt: string;
  editedAt: string | null;
}

export interface Label {
  id: string;
  projectId: string;
  name: string;
  color: LabelColor;
  createdBy: string;
  createdAt: string;
}

export interface IssueLabel {
  issueId: string;
  labelId: string;
}

export interface Attachment {
  id: string;
  issueId: string;
  uploaderActorId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  storageKey: string;
  createdAt: string;
}

export interface DomainState {
  actors: Actor[];
  users: User[];
  credentials: Credential[];
  memberships: Membership[];
  projects: Project[];
  workflowStates: WorkflowState[];
  issues: Issue[];
  comments: Comment[];
  labels: Label[];
  issueLabels: IssueLabel[];
  attachments: Attachment[];
}

export interface ChangeRecord {
  id: string;
  at: string;
  actorId: string;
  command: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
}
