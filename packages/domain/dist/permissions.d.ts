import { type ActorContext, type Role } from "./types.js";
export declare function effectiveRole(actor: ActorContext, projectId?: string): Role | null;
export declare function canReadProject(actor: ActorContext, projectId: string): boolean;
export declare function canWriteProject(actor: ActorContext, projectId: string): boolean;
export declare function canMoveOutOfReview(actor: ActorContext, projectId: string): boolean;
export declare function canDeleteIssues(actor: ActorContext, projectId: string): boolean;
export declare function canCreateProjects(actor: ActorContext): boolean;
export declare function canManageProject(actor: ActorContext, projectId: string): boolean;
export declare function canManageGlobal(actor: ActorContext): boolean;
//# sourceMappingURL=permissions.d.ts.map