export function effectiveRole(actor, projectId) {
    if (projectId) {
        const projectRole = actor.memberships.find((membership) => membership.scope === projectId)?.role;
        if (projectRole)
            return projectRole;
    }
    return actor.memberships.find((membership) => membership.scope === "global")?.role ?? null;
}
export function canReadProject(actor, projectId) {
    return effectiveRole(actor, projectId) !== null;
}
export function canWriteProject(actor, projectId) {
    const role = effectiveRole(actor, projectId);
    return role === "owner" || role === "member" || role === "agent";
}
export function canMoveOutOfReview(actor, projectId) {
    const role = effectiveRole(actor, projectId);
    return role === "owner" || role === "member";
}
export function canDeleteIssues(actor, projectId) {
    const role = effectiveRole(actor, projectId);
    return role === "owner" || role === "member";
}
export function canCreateProjects(actor) {
    return actor.memberships.some((membership) => membership.scope === "global" && membership.role === "owner");
}
export function canManageProject(actor, projectId) {
    return effectiveRole(actor, projectId) === "owner";
}
export function canManageGlobal(actor) {
    return canCreateProjects(actor);
}
//# sourceMappingURL=permissions.js.map