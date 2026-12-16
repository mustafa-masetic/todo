import { type ActorContext, type ChangeRecord, type Comment, type DomainState, type Issue, type Membership, type Project, type WorkflowState } from "./types.js";
export type DecideErrorCode = "validation" | "forbidden" | "not_found" | "conflict";
export interface DecideError {
    code: DecideErrorCode;
    message: string;
}
export type DomainEffect = {
    type: "project.insert";
    project: Project;
} | {
    type: "project.setNextNumber";
    projectId: string;
    nextNumber: number;
} | {
    type: "workflowState.insert";
    state: WorkflowState;
} | {
    type: "issue.insert";
    issue: Issue;
} | {
    type: "issue.update";
    issueId: string;
    patch: Partial<Pick<Issue, "title" | "bodyMd" | "stateId" | "assigneeActorId" | "rank" | "updatedAt" | "version">>;
} | {
    type: "issue.delete";
    issueId: string;
} | {
    type: "comment.insert";
    comment: Comment;
} | {
    type: "membership.upsert";
    membership: Membership;
} | {
    type: "change.record";
    record: ChangeRecord;
};
export type DecideResult = {
    changes: DomainEffect[];
} | {
    error: DecideError;
};
export declare function decide(state: DomainState, input: unknown, actor: ActorContext): DecideResult;
export declare function assertReadAccess(state: DomainState, actor: ActorContext, projectId: string): boolean;
//# sourceMappingURL=decide.d.ts.map