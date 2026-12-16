export declare const actorKinds: readonly ["human", "agent"];
export type ActorKind = (typeof actorKinds)[number];
export declare const roles: readonly ["owner", "member", "agent", "viewer"];
export type Role = (typeof roles)[number];
export declare const workflowCategories: readonly ["backlog", "todo", "in_progress", "review", "done", "canceled"];
export type WorkflowCategory = (typeof workflowCategories)[number];
export declare const themeChoices: readonly ["light", "dark", "system"];
export type ThemeChoice = (typeof themeChoices)[number];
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
export interface DomainState {
    actors: Actor[];
    projects: Project[];
    workflowStates: WorkflowState[];
    issues: Issue[];
    comments?: Comment[];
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
//# sourceMappingURL=types.d.ts.map