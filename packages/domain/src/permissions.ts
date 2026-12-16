import { type ActorContext, type Role } from "./types.js";

export function effectiveRole(actor: ActorContext, projectId?: string): Role | null {
  if (projectId) {
    const projectRole = actor.memberships.find((membership) => membership.scope === projectId)?.role;
    if (projectRole) return projectRole;
  }

  return actor.memberships.find((membership) => membership.scope === "global")?.role ?? null;
}

export function canReadProject(actor: ActorContext, projectId: string): boolean {
  return effectiveRole(actor, projectId) !== null;
}

export function canWriteProject(actor: ActorContext, projectId: string): boolean {
  const role = effectiveRole(actor, projectId);
  return role === "owner" || role === "member" || role === "agent";
}

export function canMoveOutOfReview(actor: ActorContext, projectId: string): boolean {
  const role = effectiveRole(actor, projectId);
  return role === "owner" || role === "member";
}

export function canDeleteIssues(actor: ActorContext, projectId: string): boolean {
  const role = effectiveRole(actor, projectId);
  return role === "owner" || role === "member";
}

export function canCreateProjects(actor: ActorContext): boolean {
  return actor.memberships.some((membership) => membership.scope === "global" && membership.role === "owner");
}

export function canManageProject(actor: ActorContext, projectId: string): boolean {
  return effectiveRole(actor, projectId) === "owner";
}

export function canManageGlobal(actor: ActorContext): boolean {
  return canCreateProjects(actor);
}
