import { commandSchema } from "./commands.js";
import { toggleChecklistItem } from "./checklist.js";
import { canCreateProjects, canDeleteIssues, canManageGlobal, canManageProject, canMoveOutOfReview, canWriteProject, effectiveRole } from "./permissions.js";
const defaultStates = [
    { name: "Backlog", category: "backlog", position: 0 },
    { name: "Todo", category: "todo", position: 1 },
    { name: "In progress", category: "in_progress", position: 2 },
    { name: "Review", category: "review", position: 3 },
    { name: "Done", category: "done", position: 4 }
];
function error(code, message) {
    return { error: { code, message } };
}
function recordChange(command, actor, at, entityType, entityId, payload) {
    return {
        type: "change.record",
        record: {
            id: command.id,
            at,
            actorId: actor.id,
            command: command.type,
            entityType,
            entityId,
            payload
        }
    };
}
function actorExists(state, actor) {
    return state.actors.some((candidate) => candidate.id === actor.id && candidate.kind === actor.kind);
}
function findProject(state, projectId) {
    return state.projects.find((project) => project.id === projectId);
}
function findIssue(state, issueId) {
    return state.issues.find((issue) => issue.id === issueId);
}
function stateById(state, stateId) {
    return state.workflowStates.find((workflowState) => workflowState.id === stateId);
}
function versionConflict(command, issue) {
    if (command.expectedVersion !== undefined && command.expectedVersion !== issue.version) {
        return error("conflict", `Issue version conflict: expected ${command.expectedVersion}, but the current version is ${issue.version}.`);
    }
    return null;
}
function requireKnownActor(state, actor) {
    if (!actorExists(state, actor)) {
        return error("forbidden", "The authenticated actor is not part of the domain state.");
    }
    return null;
}
function requireWriteAccess(state, actor, projectId) {
    if (!canWriteProject(actor, projectId)) {
        return error("forbidden", "This role may not create or edit issues in the project.");
    }
    return null;
}
function issueContext(state, issueId) {
    const issue = findIssue(state, issueId);
    if (!issue)
        return { failure: error("not_found", "Issue not found.") };
    const project = findProject(state, issue.projectId);
    if (!project)
        return { failure: error("not_found", "Issue project not found.") };
    return { issue, project };
}
function nextIssueRank(state, stateId) {
    const ranks = state.issues.filter((issue) => issue.stateId === stateId).map((issue) => issue.rank);
    return ranks.length === 0 ? 1024 : Math.max(...ranks) + 1024;
}
function actorName(state, actorId) {
    if (!actorId)
        return null;
    return state.actors.find((actor) => actor.id === actorId)?.name ?? null;
}
export function decide(state, input, actor) {
    const parsed = commandSchema.safeParse(input);
    if (!parsed.success) {
        const first = parsed.error.issues[0];
        return error("validation", first ? `${first.path.join(".") || "command"}: ${first.message}` : "Invalid command.");
    }
    const command = parsed.data;
    const knownActorFailure = requireKnownActor(state, actor);
    if (knownActorFailure)
        return knownActorFailure;
    switch (command.type) {
        case "project.create": {
            if (!canCreateProjects(actor)) {
                return error("forbidden", "Only a global owner may create projects.");
            }
            if (state.projects.some((project) => project.key === command.payload.key)) {
                return error("conflict", `Project key ${command.payload.key} is already in use.`);
            }
            const project = {
                id: command.payload.projectId,
                key: command.payload.key,
                name: command.payload.name.trim(),
                descriptionMd: command.payload.descriptionMd,
                nextNumber: 1,
                createdBy: actor.id,
                createdAt: command.payload.at,
                archivedAt: null
            };
            const states = defaultStates.map((template, index) => ({
                id: command.payload.stateIds[index],
                projectId: project.id,
                name: template.name,
                category: template.category,
                position: template.position
            }));
            return {
                changes: [
                    { type: "project.insert", project },
                    ...states.map((workflowState) => ({ type: "workflowState.insert", state: workflowState })),
                    recordChange(command, actor, command.payload.at, "project", project.id, {
                        key: project.key,
                        name: project.name,
                        text: `created project ${project.key}`
                    })
                ]
            };
        }
        case "workflowState.create": {
            const project = findProject(state, command.payload.projectId);
            if (!project)
                return error("not_found", "Project not found.");
            if (!canManageProject(actor, project.id)) {
                return error("forbidden", "Only an owner may manage workflow states.");
            }
            if (state.workflowStates.some((workflowState) => workflowState.id === command.payload.stateId)) {
                return error("conflict", "Workflow state id already exists.");
            }
            const workflowState = {
                id: command.payload.stateId,
                projectId: project.id,
                name: command.payload.name.trim(),
                category: command.payload.category,
                position: command.payload.position
            };
            return {
                changes: [
                    { type: "workflowState.insert", state: workflowState },
                    recordChange(command, actor, command.payload.at, "workflow_state", workflowState.id, {
                        projectId: project.id,
                        projectKey: project.key,
                        name: workflowState.name,
                        category: workflowState.category,
                        position: workflowState.position,
                        text: `created state ${workflowState.name}`
                    })
                ]
            };
        }
        case "membership.set": {
            const target = state.actors.find((candidate) => candidate.id === command.payload.actorId);
            if (!target)
                return error("not_found", "Target actor not found.");
            const isGlobal = command.payload.scope === "global";
            if (isGlobal) {
                if (!canManageGlobal(actor))
                    return error("forbidden", "Only a global owner may manage global memberships.");
            }
            else {
                const project = findProject(state, command.payload.scope);
                if (!project)
                    return error("not_found", "Project not found for membership scope.");
                if (!canManageProject(actor, project.id)) {
                    return error("forbidden", "Only an owner may manage project memberships.");
                }
            }
            const membership = {
                actorId: target.id,
                scope: command.payload.scope,
                role: command.payload.role
            };
            return {
                changes: [
                    { type: "membership.upsert", membership },
                    recordChange(command, actor, command.payload.at, "membership", `${membership.scope}:${membership.actorId}`, {
                        actorId: target.id,
                        actorName: target.name,
                        scope: membership.scope,
                        role: membership.role,
                        text: `set ${target.name}'s role to ${membership.role}`
                    })
                ]
            };
        }
        case "issue.create": {
            const project = findProject(state, command.payload.projectId);
            if (!project)
                return error("not_found", "Project not found.");
            if (project.archivedAt)
                return error("conflict", "Archived projects cannot accept new issues.");
            const writeFailure = requireWriteAccess(state, actor, project.id);
            if (writeFailure)
                return writeFailure;
            const workflowState = stateById(state, command.payload.stateId);
            if (!workflowState || workflowState.projectId !== project.id) {
                return error("validation", "The target state does not belong to the project.");
            }
            if (command.payload.assigneeActorId && !state.actors.some((candidate) => candidate.id === command.payload.assigneeActorId)) {
                return error("validation", "The assignee actor does not exist.");
            }
            const number = project.nextNumber;
            const issue = {
                id: command.payload.issueId,
                projectId: project.id,
                number,
                title: command.payload.title.trim(),
                bodyMd: command.payload.bodyMd,
                stateId: workflowState.id,
                assigneeActorId: command.payload.assigneeActorId ?? null,
                parentIssueId: null,
                rank: nextIssueRank(state, workflowState.id),
                createdBy: actor.id,
                createdAt: command.payload.at,
                updatedAt: command.payload.at,
                version: 1
            };
            const key = `${project.key}-${number}`;
            return {
                changes: [
                    { type: "issue.insert", issue },
                    { type: "project.setNextNumber", projectId: project.id, nextNumber: number + 1 },
                    recordChange(command, actor, command.payload.at, "issue", issue.id, {
                        key,
                        projectId: project.id,
                        projectKey: project.key,
                        number,
                        title: issue.title,
                        stateId: workflowState.id,
                        stateName: workflowState.name,
                        version: issue.version,
                        text: `created ${key}`
                    })
                ]
            };
        }
        case "issue.rename": {
            const context = issueContext(state, command.payload.issueId);
            if ("failure" in context)
                return context.failure;
            const writeFailure = requireWriteAccess(state, actor, context.project.id);
            if (writeFailure)
                return writeFailure;
            const conflict = versionConflict(command, context.issue);
            if (conflict)
                return conflict;
            const nextVersion = context.issue.version + 1;
            const nextTitle = command.payload.title.trim();
            return {
                changes: [
                    {
                        type: "issue.update",
                        issueId: context.issue.id,
                        patch: { title: nextTitle, updatedAt: command.payload.at, version: nextVersion }
                    },
                    recordChange(command, actor, command.payload.at, "issue", context.issue.id, {
                        fromTitle: context.issue.title,
                        toTitle: nextTitle,
                        version: nextVersion,
                        text: `renamed it from ${context.issue.title} to ${nextTitle}`
                    })
                ]
            };
        }
        case "issue.editBody": {
            const context = issueContext(state, command.payload.issueId);
            if ("failure" in context)
                return context.failure;
            const writeFailure = requireWriteAccess(state, actor, context.project.id);
            if (writeFailure)
                return writeFailure;
            const conflict = versionConflict(command, context.issue);
            if (conflict)
                return conflict;
            const nextVersion = context.issue.version + 1;
            return {
                changes: [
                    {
                        type: "issue.update",
                        issueId: context.issue.id,
                        patch: { bodyMd: command.payload.bodyMd, updatedAt: command.payload.at, version: nextVersion }
                    },
                    recordChange(command, actor, command.payload.at, "issue", context.issue.id, {
                        version: nextVersion,
                        text: "edited the body"
                    })
                ]
            };
        }
        case "issue.toggleChecklistItem": {
            const context = issueContext(state, command.payload.issueId);
            if ("failure" in context)
                return context.failure;
            const writeFailure = requireWriteAccess(state, actor, context.project.id);
            if (writeFailure)
                return writeFailure;
            const conflict = versionConflict(command, context.issue);
            if (conflict)
                return conflict;
            const toggled = toggleChecklistItem(context.issue.bodyMd, command.payload.itemIndex);
            if (!toggled) {
                return error("validation", `Checklist item ${command.payload.itemIndex} does not exist in the current body.`);
            }
            const nextVersion = context.issue.version + 1;
            return {
                changes: [
                    {
                        type: "issue.update",
                        issueId: context.issue.id,
                        patch: { bodyMd: toggled.bodyMd, updatedAt: command.payload.at, version: nextVersion }
                    },
                    recordChange(command, actor, command.payload.at, "issue", context.issue.id, {
                        itemIndex: command.payload.itemIndex,
                        itemText: toggled.text,
                        checked: toggled.checked,
                        version: nextVersion,
                        text: `${toggled.checked ? "checked" : "unchecked"} ${toggled.text}`
                    })
                ]
            };
        }
        case "issue.move": {
            const context = issueContext(state, command.payload.issueId);
            if ("failure" in context)
                return context.failure;
            const writeFailure = requireWriteAccess(state, actor, context.project.id);
            if (writeFailure)
                return writeFailure;
            const conflict = versionConflict(command, context.issue);
            if (conflict)
                return conflict;
            const targetState = stateById(state, command.payload.stateId);
            if (!targetState || targetState.projectId !== context.project.id) {
                return error("validation", "The target state does not belong to the issue's project.");
            }
            const sourceState = stateById(state, context.issue.stateId);
            if (!sourceState)
                return error("not_found", "The issue's current state no longer exists.");
            const changesWorkflowCategory = targetState.id !== sourceState.id;
            if (changesWorkflowCategory &&
                (targetState.category === "done" || targetState.category === "canceled") &&
                (sourceState.category !== "review" || !canMoveOutOfReview(actor, context.project.id))) {
                return error("forbidden", "Only an owner or member may move an issue from Review to Done or Canceled.");
            }
            const nextVersion = context.issue.version + 1;
            return {
                changes: [
                    {
                        type: "issue.update",
                        issueId: context.issue.id,
                        patch: {
                            stateId: targetState.id,
                            rank: command.payload.rank,
                            updatedAt: command.payload.at,
                            version: nextVersion
                        }
                    },
                    recordChange(command, actor, command.payload.at, "issue", context.issue.id, {
                        fromStateId: sourceState.id,
                        fromStateName: sourceState.name,
                        toStateId: targetState.id,
                        toStateName: targetState.name,
                        rank: command.payload.rank,
                        version: nextVersion,
                        text: `moved it from ${sourceState.name} to ${targetState.name}`
                    })
                ]
            };
        }
        case "issue.assign": {
            const context = issueContext(state, command.payload.issueId);
            if ("failure" in context)
                return context.failure;
            const writeFailure = requireWriteAccess(state, actor, context.project.id);
            if (writeFailure)
                return writeFailure;
            const conflict = versionConflict(command, context.issue);
            if (conflict)
                return conflict;
            if (command.payload.assigneeActorId && !state.actors.some((candidate) => candidate.id === command.payload.assigneeActorId)) {
                return error("validation", "The assignee actor does not exist.");
            }
            const nextVersion = context.issue.version + 1;
            const assigneeName = actorName(state, command.payload.assigneeActorId);
            return {
                changes: [
                    {
                        type: "issue.update",
                        issueId: context.issue.id,
                        patch: {
                            assigneeActorId: command.payload.assigneeActorId,
                            updatedAt: command.payload.at,
                            version: nextVersion
                        }
                    },
                    recordChange(command, actor, command.payload.at, "issue", context.issue.id, {
                        assigneeActorId: command.payload.assigneeActorId,
                        assigneeName,
                        version: nextVersion,
                        text: assigneeName ? `assigned it to ${assigneeName}` : "cleared the assignee"
                    })
                ]
            };
        }
        case "issue.delete": {
            const context = issueContext(state, command.payload.issueId);
            if ("failure" in context)
                return context.failure;
            if (!canDeleteIssues(actor, context.project.id)) {
                return error("forbidden", "Only an owner or member may delete issues.");
            }
            const conflict = versionConflict(command, context.issue);
            if (conflict)
                return conflict;
            return {
                changes: [
                    { type: "issue.delete", issueId: context.issue.id },
                    recordChange(command, actor, command.payload.at, "issue", context.issue.id, {
                        title: context.issue.title,
                        number: context.issue.number,
                        text: `deleted ${context.issue.title}`
                    })
                ]
            };
        }
        case "comment.add": {
            const context = issueContext(state, command.payload.issueId);
            if ("failure" in context)
                return context.failure;
            const writeFailure = requireWriteAccess(state, actor, context.project.id);
            if (writeFailure)
                return writeFailure;
            const comment = {
                id: command.payload.commentId,
                issueId: context.issue.id,
                actorId: actor.id,
                bodyMd: command.payload.bodyMd.trim(),
                createdAt: command.payload.at,
                editedAt: null
            };
            return {
                changes: [
                    { type: "comment.insert", comment },
                    recordChange(command, actor, command.payload.at, "issue", context.issue.id, {
                        commentId: comment.id,
                        excerpt: comment.bodyMd.slice(0, 140),
                        text: "commented"
                    })
                ]
            };
        }
    }
}
export function assertReadAccess(state, actor, projectId) {
    return effectiveRole(actor, projectId) !== null && actorExists(state, actor);
}
//# sourceMappingURL=decide.js.map