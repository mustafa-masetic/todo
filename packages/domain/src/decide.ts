import { commandSchema, MAX_ATTACHMENT_SIZE_BYTES, type Command } from "./commands.js";
import { toggleChecklistItem } from "./checklist.js";
import {
  canCreateProjects,
  canDeleteIssues,
  canManageGlobal,
  canManageProject,
  canMoveOutOfReview,
  canWriteProject,
  effectiveRole
} from "./permissions.js";
import {
  type Actor,
  type ActorContext,
  type Attachment,
  type ChangeRecord,
  type Comment,
  type Credential,
  type DomainState,
  type Issue,
  type Label,
  type Membership,
  type Project,
  type ThemeChoice,
  type WorkflowCategory,
  type WorkflowState
} from "./types.js";

export type DecideErrorCode = "validation" | "forbidden" | "not_found" | "conflict";

export interface DecideError {
  code: DecideErrorCode;
  message: string;
}

type StoredCredential = Credential & { secretHash: string };

export type DomainEffect =
  | { type: "actor.insert"; actor: Actor }
  | { type: "user.insert"; user: { actorId: string; email: string; theme: ThemeChoice; active: boolean } }
  | { type: "user.updateActive"; actorId: string; active: boolean }
  | { type: "user.updateTheme"; actorId: string; theme: ThemeChoice }
  | { type: "credential.insert"; credential: StoredCredential }
  | { type: "credential.updatePassword"; credentialId: string; secretHash: string }
  | { type: "project.insert"; project: Project }
  | { type: "project.setNextNumber"; projectId: string; nextNumber: number }
  | { type: "project.delete"; projectId: string; attachmentStorageKeys: string[] }
  | { type: "workflowState.insert"; state: WorkflowState }
  | { type: "issue.insert"; issue: Issue }
  | {
      type: "issue.update";
      issueId: string;
      patch: Partial<
        Pick<Issue, "title" | "bodyMd" | "stateId" | "assigneeActorId" | "priority" | "rank" | "updatedAt" | "version">
      >;
    }
  | { type: "issue.delete"; issueId: string; attachmentStorageKeys: string[] }
  | { type: "issueLabels.replace"; issueId: string; labelIds: string[] }
  | { type: "comment.insert"; comment: Comment }
  | { type: "membership.upsert"; membership: Membership }
  | { type: "membership.delete"; actorId: string; scope: "global" | string }
  | { type: "label.insert"; label: Label }
  | { type: "label.update"; labelId: string; patch: Partial<Pick<Label, "name" | "color">> }
  | { type: "label.delete"; labelId: string }
  | { type: "attachment.insert"; attachment: Attachment }
  | { type: "attachment.delete"; attachmentId: string; storageKey: string }
  | { type: "change.record"; record: ChangeRecord };

export type DecideResult = { changes: DomainEffect[] } | { error: DecideError };

const defaultStates: Array<{ name: string; category: WorkflowCategory; position: number }> = [
  { name: "Backlog", category: "backlog", position: 0 },
  { name: "Todo", category: "todo", position: 1 },
  { name: "In progress", category: "in_progress", position: 2 },
  { name: "Review", category: "review", position: 3 },
  { name: "Done", category: "done", position: 4 },
  { name: "Canceled", category: "canceled", position: 5 }
];

function error(code: DecideErrorCode, message: string): DecideResult {
  return { error: { code, message } };
}

function recordChange(
  command: Command,
  actor: ActorContext,
  at: string,
  entityType: string,
  entityId: string,
  payload: Record<string, unknown>
): DomainEffect {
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

function actorExists(state: DomainState, actor: ActorContext): boolean {
  return state.actors.some((candidate) => candidate.id === actor.id && candidate.kind === actor.kind);
}

function findActor(state: DomainState, actorId: string): Actor | undefined {
  return state.actors.find((candidate) => candidate.id === actorId);
}

function findProject(state: DomainState, projectId: string): Project | undefined {
  return state.projects.find((project) => project.id === projectId);
}

function findIssue(state: DomainState, issueId: string): Issue | undefined {
  return state.issues.find((issue) => issue.id === issueId);
}

function findLabel(state: DomainState, labelId: string): Label | undefined {
  return state.labels.find((label) => label.id === labelId);
}

function findAttachment(state: DomainState, attachmentId: string): Attachment | undefined {
  return state.attachments.find((attachment) => attachment.id === attachmentId);
}

function stateById(state: DomainState, stateId: string): WorkflowState | undefined {
  return state.workflowStates.find((workflowState) => workflowState.id === stateId);
}

function versionConflict(command: Command, issue: Issue): DecideResult | null {
  if (command.expectedVersion !== undefined && command.expectedVersion !== issue.version) {
    return error(
      "conflict",
      `Issue version conflict: expected ${command.expectedVersion}, but the current version is ${issue.version}.`
    );
  }
  return null;
}

function userIsActive(state: DomainState, actorId: string): boolean {
  return state.users.find((user) => user.actorId === actorId)?.active !== false;
}

function requireKnownActor(state: DomainState, actor: ActorContext): DecideResult | null {
  if (!actorExists(state, actor)) {
    return error("forbidden", "The authenticated actor is not part of the domain state.");
  }
  if (!userIsActive(state, actor.id)) {
    return error("forbidden", "This user account is deactivated.");
  }
  return null;
}

function requireWriteAccess(state: DomainState, actor: ActorContext, projectId: string): DecideResult | null {
  if (!canWriteProject(actor, projectId)) {
    return error("forbidden", "This role may not create or edit issues in the project.");
  }
  return null;
}

function issueContext(state: DomainState, issueId: string): { issue: Issue; project: Project } | { failure: DecideResult } {
  const issue = findIssue(state, issueId);
  if (!issue) return { failure: error("not_found", "Issue not found.") };
  const project = findProject(state, issue.projectId);
  if (!project) return { failure: error("not_found", "Issue project not found.") };
  return { issue, project };
}

function nextIssueRank(state: DomainState, stateId: string): number {
  const ranks = state.issues.filter((issue) => issue.stateId === stateId).map((issue) => issue.rank);
  return ranks.length === 0 ? 1024 : Math.max(...ranks) + 1024;
}

function actorName(state: DomainState, actorId: string | null): string | null {
  if (!actorId) return null;
  return state.actors.find((actor) => actor.id === actorId)?.name ?? null;
}

function contextForActorId(state: DomainState, actorId: string): ActorContext | null {
  const target = findActor(state, actorId);
  if (!target) return null;
  return {
    id: target.id,
    kind: target.kind,
    memberships: state.memberships
      .filter((membership) => membership.actorId === actorId)
      .map(({ scope, role }) => ({ scope, role }))
  };
}

function validateAssignee(state: DomainState, projectId: string, assigneeActorId: string | null | undefined): DecideResult | null {
  if (!assigneeActorId) return null;
  const targetContext = contextForActorId(state, assigneeActorId);
  if (!targetContext) return error("validation", "The assignee actor does not exist.");
  if (!userIsActive(state, assigneeActorId)) {
    return error("validation", "The assignee user is deactivated.");
  }
  if (!canWriteProject(targetContext, projectId)) {
    return error("validation", "The assignee must be able to write in the project.");
  }
  return null;
}

function validateLabelIds(state: DomainState, projectId: string, labelIds: string[]): DecideResult | null {
  for (const labelId of labelIds) {
    const label = findLabel(state, labelId);
    if (!label || label.projectId !== projectId) {
      return error("validation", "Every label must belong to the issue's project.");
    }
  }
  return null;
}

function activeGlobalOwnerIds(state: DomainState): string[] {
  return state.memberships
    .filter((membership) => membership.scope === "global" && membership.role === "owner" && userIsActive(state, membership.actorId))
    .map((membership) => membership.actorId);
}

function isLastActiveGlobalOwner(state: DomainState, actorId: string): boolean {
  const owners = activeGlobalOwnerIds(state);
  return owners.length === 1 && owners[0] === actorId;
}

function validateMembershipRemoval(state: DomainState, actorId: string, scope: "global" | string): DecideResult | null {
  if (scope === "global" && isLastActiveGlobalOwner(state, actorId)) {
    return error("forbidden", "The last active global owner cannot lose the owner role.");
  }
  return null;
}

function issueKey(project: Project, issue: Issue): string {
  return `${project.key}-${issue.number}`;
}

function attachmentKeysForIssues(state: DomainState, issueIds: string[]): string[] {
  const ids = new Set(issueIds);
  return state.attachments.filter((attachment) => ids.has(attachment.issueId)).map((attachment) => attachment.storageKey);
}

export function decide(state: DomainState, input: unknown, actor: ActorContext): DecideResult {
  const parsed = commandSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return error("validation", first ? `${first.path.join(".") || "command"}: ${first.message}` : "Invalid command.");
  }

  const command = parsed.data;
  const knownActorFailure = requireKnownActor(state, actor);
  if (knownActorFailure) return knownActorFailure;

  switch (command.type) {
    case "project.create": {
      if (!canCreateProjects(actor)) {
        return error("forbidden", "Only a global owner may create projects.");
      }
      if (state.projects.some((project) => project.key === command.payload.key)) {
        return error("conflict", `Project key ${command.payload.key} is already in use.`);
      }

      const project: Project = {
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
        id: command.payload.stateIds[index] as string,
        projectId: project.id,
        name: template.name,
        category: template.category,
        position: template.position
      }));

      return {
        changes: [
          { type: "project.insert", project },
          ...states.map((workflowState) => ({ type: "workflowState.insert" as const, state: workflowState })),
          recordChange(command, actor, command.payload.at, "project", project.id, {
            key: project.key,
            name: project.name,
            text: `created project ${project.key}`
          })
        ]
      };
    }

    case "project.delete": {
      const project = findProject(state, command.payload.projectId);
      if (!project) return error("not_found", "Project not found.");
      if (!canManageGlobal(actor)) {
        return error("forbidden", "Only a global owner may delete projects.");
      }
      const projectIssues = state.issues.filter((issue) => issue.projectId === project.id);
      const keys = attachmentKeysForIssues(state, projectIssues.map((issue) => issue.id));
      return {
        changes: [
          { type: "project.delete", projectId: project.id, attachmentStorageKeys: keys },
          recordChange(command, actor, command.payload.at, "project", project.id, {
            key: project.key,
            name: project.name,
            issueCount: projectIssues.length,
            text: `deleted project ${project.key} “${project.name}” with ${projectIssues.length} issue${projectIssues.length === 1 ? "" : "s"}`
          })
        ]
      };
    }

    case "user.create": {
      if (!canManageGlobal(actor)) return error("forbidden", "Only a global owner may create users.");
      const email = command.payload.email.trim().toLowerCase();
      if (state.users.some((user) => user.email.toLowerCase() === email)) {
        return error("conflict", "A user with this email already exists.");
      }
      if (findActor(state, command.payload.actorId)) return error("conflict", "Actor id already exists.");
      if (state.credentials.some((credential) => credential.id === command.payload.credentialId)) {
        return error("conflict", "Credential id already exists.");
      }

      const newActor: Actor = {
        id: command.payload.actorId,
        kind: "human",
        name: command.payload.name.trim(),
        createdAt: command.payload.at
      };
      const credential: StoredCredential = {
        id: command.payload.credentialId,
        actorId: newActor.id,
        type: "password",
        createdAt: command.payload.at,
        lastUsedAt: null,
        secretHash: command.payload.secretHash
      };
      const membership: Membership = { actorId: newActor.id, scope: "global", role: command.payload.role };
      return {
        changes: [
          { type: "actor.insert", actor: newActor },
          {
            type: "user.insert",
            user: { actorId: newActor.id, email, theme: "system", active: true }
          },
          { type: "credential.insert", credential },
          { type: "membership.upsert", membership },
          recordChange(command, actor, command.payload.at, "user", newActor.id, {
            actorId: newActor.id,
            name: newActor.name,
            email,
            role: command.payload.role,
            text: `created user ${newActor.name}`
          })
        ]
      };
    }

    case "user.setGlobalRole": {
      if (!canManageGlobal(actor)) return error("forbidden", "Only a global owner may manage users.");
      const target = findActor(state, command.payload.actorId);
      if (!target) return error("not_found", "User not found.");
      if (command.payload.role !== "owner" && isLastActiveGlobalOwner(state, target.id)) {
        return error("forbidden", "The last active global owner cannot be demoted.");
      }
      const membership: Membership = { actorId: target.id, scope: "global", role: command.payload.role };
      return {
        changes: [
          { type: "membership.upsert", membership },
          recordChange(command, actor, command.payload.at, "user", target.id, {
            actorId: target.id,
            actorName: target.name,
            role: command.payload.role,
            text: `set ${target.name}'s global role to ${command.payload.role}`
          })
        ]
      };
    }

    case "user.setActive": {
      if (!canManageGlobal(actor)) return error("forbidden", "Only a global owner may manage users.");
      const target = findActor(state, command.payload.actorId);
      const targetUser = state.users.find((user) => user.actorId === command.payload.actorId);
      if (!target || !targetUser) return error("not_found", "User not found.");
      if (!command.payload.active && target.id === actor.id) {
        return error("forbidden", "You cannot deactivate your own account.");
      }
      if (!command.payload.active && isLastActiveGlobalOwner(state, target.id)) {
        return error("forbidden", "The last active global owner cannot be deactivated.");
      }
      return {
        changes: [
          { type: "user.updateActive", actorId: target.id, active: command.payload.active },
          recordChange(command, actor, command.payload.at, "user", target.id, {
            actorId: target.id,
            actorName: target.name,
            active: command.payload.active,
            text: `${command.payload.active ? "reactivated" : "deactivated"} user ${target.name}`
          })
        ]
      };
    }

    case "user.changePassword": {
      const credential = state.credentials.find((candidate) => candidate.id === command.payload.credentialId);
      if (!credential || credential.type !== "password") return error("not_found", "Password credential not found.");
      if (credential.actorId !== actor.id) {
        return error("forbidden", "A password can only be changed by its owner.");
      }
      return {
        changes: [
          { type: "credential.updatePassword", credentialId: credential.id, secretHash: command.payload.secretHash },
          recordChange(command, actor, command.payload.at, "user", actor.id, {
            actorId: actor.id,
            text: "changed the password"
          })
        ]
      };
    }

    case "workflowState.create": {
      const project = findProject(state, command.payload.projectId);
      if (!project) return error("not_found", "Project not found.");
      if (!canManageProject(actor, project.id)) {
        return error("forbidden", "Only an owner may manage workflow states.");
      }
      if (state.workflowStates.some((workflowState) => workflowState.id === command.payload.stateId)) {
        return error("conflict", "Workflow state id already exists.");
      }

      const workflowState: WorkflowState = {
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
      const target = findActor(state, command.payload.actorId);
      if (!target) return error("not_found", "Target actor not found.");

      const isGlobal = command.payload.scope === "global";
      if (isGlobal) {
        if (!canManageGlobal(actor)) return error("forbidden", "Only a global owner may manage global memberships.");
        if (command.payload.role !== "owner" && isLastActiveGlobalOwner(state, target.id)) {
          return error("forbidden", "The last active global owner cannot be demoted.");
        }
      } else {
        const project = findProject(state, command.payload.scope);
        if (!project) return error("not_found", "Project not found for membership scope.");
        if (!canManageProject(actor, project.id)) {
          return error("forbidden", "Only an owner may manage project memberships.");
        }
      }

      const membership: Membership = {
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

    case "membership.remove": {
      const target = findActor(state, command.payload.actorId);
      if (!target) return error("not_found", "Target actor not found.");
      const existing = state.memberships.some(
        (membership) => membership.actorId === target.id && membership.scope === command.payload.scope
      );
      if (!existing) return error("not_found", "Membership not found.");

      if (command.payload.scope === "global") {
        if (!canManageGlobal(actor)) return error("forbidden", "Only a global owner may manage global memberships.");
      } else {
        const project = findProject(state, command.payload.scope);
        if (!project) return error("not_found", "Project not found for membership scope.");
        if (!canManageProject(actor, project.id)) {
          return error("forbidden", "Only an owner may manage project memberships.");
        }
      }
      const removalFailure = validateMembershipRemoval(state, target.id, command.payload.scope);
      if (removalFailure) return removalFailure;

      return {
        changes: [
          { type: "membership.delete", actorId: target.id, scope: command.payload.scope },
          recordChange(command, actor, command.payload.at, "membership", `${command.payload.scope}:${target.id}`, {
            actorId: target.id,
            actorName: target.name,
            scope: command.payload.scope,
            text: `removed ${target.name}'s membership`
          })
        ]
      };
    }

    case "user.setTheme": {
      const user = state.users.find((candidate) => candidate.actorId === actor.id);
      if (!user) return error("not_found", "The actor does not have a user account.");
      return {
        changes: [
          { type: "user.updateTheme", actorId: actor.id, theme: command.payload.theme },
          recordChange(command, actor, command.payload.at, "user", actor.id, {
            theme: command.payload.theme,
            text: `set theme to ${command.payload.theme}`
          })
        ]
      };
    }

    case "issue.create": {
      const project = findProject(state, command.payload.projectId);
      if (!project) return error("not_found", "Project not found.");
      if (project.archivedAt) return error("conflict", "Archived projects cannot accept new issues.");
      const writeFailure = requireWriteAccess(state, actor, project.id);
      if (writeFailure) return writeFailure;

      const workflowState = stateById(state, command.payload.stateId);
      if (!workflowState || workflowState.projectId !== project.id) {
        return error("validation", "The target state does not belong to the project.");
      }
      if (workflowState.category === "done" || workflowState.category === "canceled") {
        return error("forbidden", "New issues cannot be created in a completed state; create the issue in Review before completing it.");
      }
      const assigneeFailure = validateAssignee(state, project.id, command.payload.assigneeActorId);
      if (assigneeFailure) return assigneeFailure;
      const labelFailure = validateLabelIds(state, project.id, command.payload.labelIds);
      if (labelFailure) return labelFailure;

      const number = project.nextNumber;
      const issue: Issue = {
        id: command.payload.issueId,
        projectId: project.id,
        number,
        title: command.payload.title.trim(),
        bodyMd: command.payload.bodyMd,
        stateId: workflowState.id,
        assigneeActorId: command.payload.assigneeActorId ?? null,
        parentIssueId: null,
        priority: command.payload.priority,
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
          { type: "issueLabels.replace", issueId: issue.id, labelIds: command.payload.labelIds },
          { type: "project.setNextNumber", projectId: project.id, nextNumber: number + 1 },
          recordChange(command, actor, command.payload.at, "issue", issue.id, {
            key,
            projectId: project.id,
            projectKey: project.key,
            number,
            title: issue.title,
            stateId: workflowState.id,
            stateName: workflowState.name,
            priority: issue.priority,
            labelIds: command.payload.labelIds,
            version: issue.version,
            text: `created ${key}`
          })
        ]
      };
    }

    case "issue.rename": {
      const context = issueContext(state, command.payload.issueId);
      if ("failure" in context) return context.failure;
      const writeFailure = requireWriteAccess(state, actor, context.project.id);
      if (writeFailure) return writeFailure;
      const conflict = versionConflict(command, context.issue);
      if (conflict) return conflict;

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
      if ("failure" in context) return context.failure;
      const writeFailure = requireWriteAccess(state, actor, context.project.id);
      if (writeFailure) return writeFailure;
      const conflict = versionConflict(command, context.issue);
      if (conflict) return conflict;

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
      if ("failure" in context) return context.failure;
      const writeFailure = requireWriteAccess(state, actor, context.project.id);
      if (writeFailure) return writeFailure;
      const conflict = versionConflict(command, context.issue);
      if (conflict) return conflict;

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
      if ("failure" in context) return context.failure;
      const writeFailure = requireWriteAccess(state, actor, context.project.id);
      if (writeFailure) return writeFailure;
      const conflict = versionConflict(command, context.issue);
      if (conflict) return conflict;

      const targetState = stateById(state, command.payload.stateId);
      if (!targetState || targetState.projectId !== context.project.id) {
        return error("validation", "The target state does not belong to the issue's project.");
      }
      const sourceState = stateById(state, context.issue.stateId);
      if (!sourceState) return error("not_found", "The issue's current state no longer exists.");

      const changesWorkflowState = targetState.id !== sourceState.id;
      if (
        changesWorkflowState &&
        (targetState.category === "done" || targetState.category === "canceled") &&
        (sourceState.category !== "review" || !canMoveOutOfReview(actor, context.project.id))
      ) {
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
            text:
              targetState.id === sourceState.id
                ? `reordered it in ${targetState.name}`
                : `moved it from ${sourceState.name} to ${targetState.name}`
          })
        ]
      };
    }

    case "issue.assign": {
      const context = issueContext(state, command.payload.issueId);
      if ("failure" in context) return context.failure;
      const writeFailure = requireWriteAccess(state, actor, context.project.id);
      if (writeFailure) return writeFailure;
      const conflict = versionConflict(command, context.issue);
      if (conflict) return conflict;

      const assigneeFailure = validateAssignee(state, context.project.id, command.payload.assigneeActorId);
      if (assigneeFailure) return assigneeFailure;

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

    case "issue.setPriority": {
      const context = issueContext(state, command.payload.issueId);
      if ("failure" in context) return context.failure;
      const writeFailure = requireWriteAccess(state, actor, context.project.id);
      if (writeFailure) return writeFailure;
      const conflict = versionConflict(command, context.issue);
      if (conflict) return conflict;

      const nextVersion = context.issue.version + 1;
      return {
        changes: [
          {
            type: "issue.update",
            issueId: context.issue.id,
            patch: { priority: command.payload.priority, updatedAt: command.payload.at, version: nextVersion }
          },
          recordChange(command, actor, command.payload.at, "issue", context.issue.id, {
            priority: command.payload.priority,
            version: nextVersion,
            text: `set priority to ${command.payload.priority}`
          })
        ]
      };
    }

    case "issue.setLabels": {
      const context = issueContext(state, command.payload.issueId);
      if ("failure" in context) return context.failure;
      const writeFailure = requireWriteAccess(state, actor, context.project.id);
      if (writeFailure) return writeFailure;
      const conflict = versionConflict(command, context.issue);
      if (conflict) return conflict;
      const labelFailure = validateLabelIds(state, context.project.id, command.payload.labelIds);
      if (labelFailure) return labelFailure;

      const nextVersion = context.issue.version + 1;
      const names = command.payload.labelIds.map((labelId) => findLabel(state, labelId)?.name ?? labelId);
      return {
        changes: [
          { type: "issueLabels.replace", issueId: context.issue.id, labelIds: command.payload.labelIds },
          {
            type: "issue.update",
            issueId: context.issue.id,
            patch: { updatedAt: command.payload.at, version: nextVersion }
          },
          recordChange(command, actor, command.payload.at, "issue", context.issue.id, {
            labelIds: command.payload.labelIds,
            labelNames: names,
            version: nextVersion,
            text: names.length ? `set labels to ${names.join(", ")}` : "cleared the labels"
          })
        ]
      };
    }

    case "issue.delete": {
      const context = issueContext(state, command.payload.issueId);
      if ("failure" in context) return context.failure;
      if (!canDeleteIssues(actor, context.project.id)) {
        return error("forbidden", "Only an owner or member may delete issues.");
      }
      const conflict = versionConflict(command, context.issue);
      if (conflict) return conflict;
      const keys = attachmentKeysForIssues(state, [context.issue.id]);
      const key = issueKey(context.project, context.issue);

      return {
        changes: [
          { type: "issue.delete", issueId: context.issue.id, attachmentStorageKeys: keys },
          recordChange(command, actor, command.payload.at, "issue", context.issue.id, {
            key,
            projectId: context.project.id,
            projectKey: context.project.key,
            title: context.issue.title,
            number: context.issue.number,
            text: `deleted ${key} “${context.issue.title}”`
          })
        ]
      };
    }

    case "comment.add": {
      const context = issueContext(state, command.payload.issueId);
      if ("failure" in context) return context.failure;
      const writeFailure = requireWriteAccess(state, actor, context.project.id);
      if (writeFailure) return writeFailure;

      const comment: Comment = {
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

    case "label.create": {
      const project = findProject(state, command.payload.projectId);
      if (!project) return error("not_found", "Project not found.");
      if (!canManageProject(actor, project.id)) {
        return error("forbidden", "Only an owner may manage project labels.");
      }
      const normalizedName = command.payload.name.trim().toLowerCase();
      if (state.labels.some((label) => label.projectId === project.id && label.name.toLowerCase() === normalizedName)) {
        return error("conflict", "A label with this name already exists in the project.");
      }
      const label: Label = {
        id: command.payload.labelId,
        projectId: project.id,
        name: command.payload.name.trim(),
        color: command.payload.color,
        createdBy: actor.id,
        createdAt: command.payload.at
      };
      return {
        changes: [
          { type: "label.insert", label },
          recordChange(command, actor, command.payload.at, "label", label.id, {
            projectId: project.id,
            projectKey: project.key,
            name: label.name,
            color: label.color,
            text: `created label ${label.name}`
          })
        ]
      };
    }

    case "label.update": {
      const label = findLabel(state, command.payload.labelId);
      if (!label) return error("not_found", "Label not found.");
      const project = findProject(state, label.projectId);
      if (!project) return error("not_found", "Label project not found.");
      if (!canManageProject(actor, project.id)) {
        return error("forbidden", "Only an owner may manage project labels.");
      }
      const nextName = command.payload.name?.trim() ?? label.name;
      if (
        state.labels.some(
          (candidate) =>
            candidate.id !== label.id && candidate.projectId === project.id && candidate.name.toLowerCase() === nextName.toLowerCase()
        )
      ) {
        return error("conflict", "A label with this name already exists in the project.");
      }
      const patch: Partial<Pick<Label, "name" | "color">> = {};
      if (command.payload.name !== undefined) patch.name = nextName;
      if (command.payload.color !== undefined) patch.color = command.payload.color;
      return {
        changes: [
          { type: "label.update", labelId: label.id, patch },
          recordChange(command, actor, command.payload.at, "label", label.id, {
            projectId: project.id,
            projectKey: project.key,
            fromName: label.name,
            toName: nextName,
            color: patch.color ?? label.color,
            text: `updated label ${nextName}`
          })
        ]
      };
    }

    case "label.delete": {
      const label = findLabel(state, command.payload.labelId);
      if (!label) return error("not_found", "Label not found.");
      const project = findProject(state, label.projectId);
      if (!project) return error("not_found", "Label project not found.");
      if (!canManageProject(actor, project.id)) {
        return error("forbidden", "Only an owner may manage project labels.");
      }
      return {
        changes: [
          { type: "label.delete", labelId: label.id },
          recordChange(command, actor, command.payload.at, "label", label.id, {
            projectId: project.id,
            projectKey: project.key,
            name: label.name,
            text: `deleted label ${label.name}`
          })
        ]
      };
    }

    case "attachment.create": {
      const context = issueContext(state, command.payload.issueId);
      if ("failure" in context) return context.failure;
      const writeFailure = requireWriteAccess(state, actor, context.project.id);
      if (writeFailure) return writeFailure;
      if (command.payload.sizeBytes > MAX_ATTACHMENT_SIZE_BYTES) {
        return error("validation", "Attachments are limited to 20 MB per file.");
      }

      const attachment: Attachment = {
        id: command.payload.attachmentId,
        issueId: context.issue.id,
        uploaderActorId: actor.id,
        fileName: command.payload.fileName.trim(),
        contentType: command.payload.contentType,
        sizeBytes: command.payload.sizeBytes,
        storageKey: command.payload.storageKey,
        createdAt: command.payload.at
      };
      return {
        changes: [
          { type: "attachment.insert", attachment },
          recordChange(command, actor, command.payload.at, "attachment", attachment.id, {
            issueId: context.issue.id,
            issueKey: issueKey(context.project, context.issue),
            fileName: attachment.fileName,
            sizeBytes: attachment.sizeBytes,
            text: `attached ${attachment.fileName} to ${issueKey(context.project, context.issue)}`
          })
        ]
      };
    }

    case "attachment.delete": {
      const attachment = findAttachment(state, command.payload.attachmentId);
      if (!attachment) return error("not_found", "Attachment not found.");
      const context = issueContext(state, attachment.issueId);
      if ("failure" in context) return context.failure;
      const writeFailure = requireWriteAccess(state, actor, context.project.id);
      if (writeFailure) return writeFailure;

      return {
        changes: [
          { type: "attachment.delete", attachmentId: attachment.id, storageKey: attachment.storageKey },
          recordChange(command, actor, command.payload.at, "attachment", attachment.id, {
            issueId: context.issue.id,
            issueKey: issueKey(context.project, context.issue),
            fileName: attachment.fileName,
            sizeBytes: attachment.sizeBytes,
            text: `deleted attachment ${attachment.fileName} from ${issueKey(context.project, context.issue)}`
          })
        ]
      };
    }
  }
}

export function assertReadAccess(state: DomainState, actor: ActorContext, projectId: string): boolean {
  return effectiveRole(actor, projectId) !== null && actorExists(state, actor);
}
