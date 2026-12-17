import { describe, expect, it } from "vitest";
import { decide } from "./decide.js";
import { countChecklist, toggleChecklistItem } from "./checklist.js";
import { canReadProject, effectiveRole } from "./permissions.js";
import {
  type Actor,
  type ActorContext,
  type DomainState,
  type Issue,
  type Project,
  type Role,
  type WorkflowState
} from "./types.js";

const AT = "2026-01-01T10:00:00.000Z";
const id = (value: number) => String(value).padStart(26, "0");

const actors: Actor[] = [
  { id: id(1), kind: "human", name: "Mustafa", createdAt: AT },
  { id: id(2), kind: "human", name: "Mina", createdAt: AT },
  { id: id(3), kind: "agent", name: "Builder", createdAt: AT },
  { id: id(4), kind: "human", name: "Reader", createdAt: AT },
  { id: id(5), kind: "agent", name: "Reviewer", createdAt: AT }
];

const project: Project = {
  id: id(10),
  key: "VG",
  name: "VerityGate",
  descriptionMd: "Project tracker",
  nextNumber: 2,
  createdBy: actors[0]!.id,
  createdAt: AT,
  archivedAt: null
};

const states: WorkflowState[] = [
  { id: id(20), projectId: project.id, name: "Backlog", category: "backlog", position: 0 },
  { id: id(21), projectId: project.id, name: "Todo", category: "todo", position: 1 },
  { id: id(22), projectId: project.id, name: "In progress", category: "in_progress", position: 2 },
  { id: id(23), projectId: project.id, name: "Review", category: "review", position: 3 },
  { id: id(24), projectId: project.id, name: "Done", category: "done", position: 4 },
  { id: id(25), projectId: project.id, name: "Canceled", category: "canceled", position: 5 }
];

const issue: Issue = {
  id: id(30),
  projectId: project.id,
  number: 1,
  title: "Write the first test",
  bodyMd: "Before\n\n- [ ] first task\n- [x] second task\n\nAfter",
  stateId: states[1]!.id,
  assigneeActorId: null,
  parentIssueId: null,
  rank: 1024,
  createdBy: actors[0]!.id,
  createdAt: AT,
  updatedAt: AT,
  priority: "none",
  version: 7
};

function domainState(overrides: Partial<DomainState> = {}): DomainState {
  return {
    actors,
    users: actors.map((actor, index) => ({
      actorId: actor.id,
      email: `user${index}@example.com`,
      theme: "system" as const,
      active: true
    })),
    credentials: [
      {
        id: id(80),
        actorId: actors[0]!.id,
        type: "password",
        createdAt: AT,
        lastUsedAt: null
      }
    ],
    memberships: [
      { actorId: actors[0]!.id, scope: "global", role: "owner" },
      { actorId: actors[0]!.id, scope: project.id, role: "owner" },
      { actorId: actors[1]!.id, scope: project.id, role: "member" },
      { actorId: actors[2]!.id, scope: project.id, role: "agent" },
      { actorId: actors[3]!.id, scope: project.id, role: "viewer" }
    ],
    projects: [project],
    workflowStates: states,
    issues: [issue],
    comments: [],
    labels: [],
    issueLabels: [],
    attachments: [],
    ...overrides
  };
}

function actorFor(role: Role, scope: string = project.id): ActorContext {
  const actorId = { owner: actors[0]!, member: actors[1]!, agent: actors[2]!, viewer: actors[3]! }[role].id;
  const kind = role === "agent" ? "agent" : "human";
  return { id: actorId, kind, memberships: [{ scope, role }] };
}

function ownerActor(): ActorContext {
  return { id: actors[0]!.id, kind: "human", memberships: [{ scope: "global", role: "owner" }] };
}

let commandNumber = 100;
function command(type: string, payload: Record<string, unknown>, expectedVersion?: number) {
  commandNumber += 1;
  return {
    id: id(commandNumber),
    type,
    payload: { at: AT, ...payload },
    ...(expectedVersion === undefined ? {} : { expectedVersion })
  };
}

function success(result: ReturnType<typeof decide>) {
  if ("error" in result) throw new Error(`Expected success, got ${result.error.code}: ${result.error.message}`);
  return result.changes;
}

function failure(result: ReturnType<typeof decide>) {
  if (!("error" in result)) throw new Error("Expected a domain error");
  return result.error;
}

describe("decide project commands", () => {
  it("creates a project with exactly six default workflow states and one history record", () => {
    const result = decide(
      domainState({ projects: [], issues: [] }),
      command("project.create", {
        projectId: id(40),
        stateIds: [id(41), id(42), id(43), id(44), id(45), id(46)],
        key: "NEW",
        name: "New project",
        descriptionMd: "A **markdown** summary"
      }),
      ownerActor()
    );

    const changes = success(result);
    const insertedStates = changes.filter((change) => change.type === "workflowState.insert");
    expect(insertedStates).toHaveLength(6);
    expect(insertedStates.map((change) => change.type === "workflowState.insert" && change.state.category)).toEqual([
      "backlog",
      "todo",
      "in_progress",
      "review",
      "done",
      "canceled"
    ]);
    expect(changes.filter((change) => change.type === "change.record")).toHaveLength(1);
  });

  it("rejects duplicate project keys and invalid keys", () => {
    const duplicate = decide(
      domainState(),
      command("project.create", {
        projectId: id(40),
        stateIds: [id(41), id(42), id(43), id(44), id(45), id(46)],
        key: project.key,
        name: "Duplicate"
      }),
      ownerActor()
    );
    expect(failure(duplicate).code).toBe("conflict");

    const invalid = decide(
      domainState({ projects: [] }),
      command("project.create", {
        projectId: id(40),
        stateIds: [id(41), id(42), id(43), id(44), id(45), id(46)],
        key: "bad",
        name: "Invalid"
      }),
      ownerActor()
    );
    expect(failure(invalid).code).toBe("validation");
  });

  it("is deterministic for the same state, command, and actor", () => {
    const input = command("issue.rename", { issueId: issue.id, title: "A deterministic title" }, issue.version);
    expect(decide(domainState(), input, actorFor("member"))).toEqual(decide(domainState(), input, actorFor("member")));
  });

  it("records a user's theme choice as an authored command", () => {
    const changes = success(decide(domainState(), command("user.setTheme", { theme: "dark" }), actorFor("viewer")));
    expect(changes).toContainEqual({ type: "user.updateTheme", actorId: actors[3]!.id, theme: "dark" });
    expect(changes.filter((change) => change.type === "change.record")).toHaveLength(1);
  });

  it("rejects a theme command for an actor without a user account", () => {
    const result = decide(
      domainState({ users: [] }),
      command("user.setTheme", { theme: "dark" }),
      actorFor("agent")
    );
    expect(failure(result).code).toBe("not_found");
  });
});

describe("decide issue commands", () => {
  it("assigns per-project numbers from nextNumber and increments it in the same change set", () => {
    const changes = success(
      decide(
        domainState({ issues: [] }),
        command("issue.create", {
          issueId: id(50),
          projectId: project.id,
          stateId: states[1]!.id,
          title: "First issue"
        }),
        actorFor("member")
      )
    );

    const inserted = changes.find((change) => change.type === "issue.insert");
    const numberChange = changes.find((change) => change.type === "project.setNextNumber");
    expect(inserted?.type).toBe("issue.insert");
    if (inserted?.type === "issue.insert") expect(inserted.issue.number).toBe(2);
    expect(numberChange).toMatchObject({ nextNumber: 3 });
  });

  it("appends new issues after the current highest rank in their state", () => {
    const higherRankIssue = { ...issue, rank: 4096 };
    const changes = success(
      decide(
        domainState({ issues: [higherRankIssue] }),
        command("issue.create", {
          issueId: id(50),
          projectId: project.id,
          stateId: states[1]!.id,
          title: "Ranked issue"
        }),
        actorFor("agent")
      )
    );
    const inserted = changes.find((change) => change.type === "issue.insert");
    if (inserted?.type !== "issue.insert") throw new Error("missing insert");
    expect(inserted.issue.rank).toBe(5120);
  });

  it("rejects direct creation in Done or Canceled", () => {
    for (const stateIndex of [4, 5] as const) {
      const result = decide(
        domainState({ issues: [] }),
        command("issue.create", {
          issueId: id(50),
          projectId: project.id,
          stateId: states[stateIndex]!.id,
          title: "Already complete"
        }),
        actorFor("owner")
      );
      expect(failure(result).code).toBe("forbidden");
    }
  });

  it("returns a conflict when expectedVersion does not match", () => {
    const result = decide(
      domainState(),
      command("issue.rename", { issueId: issue.id, title: "Stale edit" }, issue.version - 1),
      actorFor("member")
    );
    expect(failure(result)).toMatchObject({ code: "conflict" });
  });

  it("rejects malformed commands before looking at permissions", () => {
    const result = decide(
      domainState(),
      { id: "not-a-ulid", type: "issue.rename", payload: { issueId: issue.id, title: "Bad", at: AT } },
      actorFor("member")
    );
    expect(failure(result).code).toBe("validation");
  });

  it.each([
    [
      "project.create",
      { projectId: id(40), stateIds: [id(41), id(42), id(43), id(44)], key: "NEW", name: "New project" }
    ],
    ["workflowState.create", { stateId: "bad", projectId: project.id, name: "Hold", category: "backlog", position: 6 }],
    ["membership.set", { actorId: "bad", scope: project.id, role: "agent" }],
    ["user.setTheme", { theme: "blue" }],
    ["issue.create", { issueId: "bad", projectId: project.id, stateId: states[1]!.id, title: "Invalid" }],
    ["issue.rename", { issueId: issue.id, title: "" }],
    ["issue.editBody", { issueId: "bad", bodyMd: "edited" }],
    ["issue.toggleChecklistItem", { issueId: issue.id, itemIndex: -1 }],
    ["issue.move", { issueId: issue.id, stateId: states[3]!.id, rank: Number.POSITIVE_INFINITY }],
    ["issue.assign", { issueId: issue.id, assigneeActorId: "bad" }],
    ["issue.delete", { issueId: "bad" }],
    ["comment.add", { commentId: id(60), issueId: issue.id, bodyMd: "   " }]
  ] as const)("validates the payload shape of %s", (type, payload) => {
    const result = decide(domainState(), command(type, payload), actorFor("owner"));
    expect(failure(result).code).toBe("validation");
  });

  it.each([
    command("issue.rename", { issueId: issue.id, title: "Stale" }, issue.version - 1),
    command("issue.editBody", { issueId: issue.id, bodyMd: "Stale" }, issue.version - 1),
    command("issue.toggleChecklistItem", { issueId: issue.id, itemIndex: 0 }, issue.version - 1),
    command("issue.move", { issueId: issue.id, stateId: states[3]!.id, rank: 2048 }, issue.version - 1),
    command("issue.assign", { issueId: issue.id, assigneeActorId: null }, issue.version - 1),
    command("issue.delete", { issueId: issue.id }, issue.version - 1)
  ])("rejects stale expected versions for $type", (input) => {
    const result = decide(domainState(), input, actorFor("member"));
    expect(failure(result).code).toBe("conflict");
  });

  it("toggles checklist items by index against the current body", () => {
    const changes = success(
      decide(
        domainState(),
        command("issue.toggleChecklistItem", { issueId: issue.id, itemIndex: 0 }, issue.version),
        actorFor("agent")
      )
    );
    const update = changes.find((change) => change.type === "issue.update");
    if (update?.type !== "issue.update") throw new Error("missing issue update");
    expect(update.patch.bodyMd).toContain("- [x] first task");
    expect(update.patch.bodyMd).toContain("- [x] second task");

    const history = changes.find((change) => change.type === "change.record");
    if (history?.type !== "change.record") throw new Error("missing history");
    expect(history.record.payload).toMatchObject({ itemIndex: 0, checked: true, itemText: "first task" });
  });

  it("rejects a checklist index that is not present in the current body", () => {
    const result = decide(
      domainState(),
      command("issue.toggleChecklistItem", { issueId: issue.id, itemIndex: 2 }, issue.version),
      actorFor("member")
    );
    expect(failure(result)).toMatchObject({ code: "validation" });
  });

  it("moves an issue with an explicit rank and records both state names", () => {
    const changes = success(
      decide(
        domainState(),
        command("issue.move", { issueId: issue.id, stateId: states[3]!.id, rank: 1536 }, issue.version),
        actorFor("agent")
      )
    );
    const history = changes.find((change) => change.type === "change.record");
    if (history?.type !== "change.record") throw new Error("missing history");
    expect(history.record.payload).toMatchObject({
      fromStateName: "Todo",
      toStateName: "Review",
      rank: 1536,
      version: issue.version + 1
    });
  });

  it("validates that the assignee exists", () => {
    const result = decide(
      domainState(),
      command("issue.assign", { issueId: issue.id, assigneeActorId: id(99) }, issue.version),
      actorFor("member")
    );
    expect(failure(result).code).toBe("validation");
  });

  it("adds a comment as an authored change without mutating issue concurrency state", () => {
    const changes = success(
      decide(
        domainState(),
        command("comment.add", { commentId: id(60), issueId: issue.id, bodyMd: "A useful comment" }),
        actorFor("agent")
      )
    );
    expect(changes.some((change) => change.type === "comment.insert")).toBe(true);
    expect(changes.some((change) => change.type === "issue.update")).toBe(false);
  });
});

describe("assignee write rule", () => {
  it("accepts an assignee who can write in the project", () => {
    const result = decide(
      domainState(),
      command("issue.assign", { issueId: issue.id, assigneeActorId: actors[1]!.id }, issue.version),
      actorFor("owner")
    );
    expect(success(result).some((change) => change.type === "issue.update")).toBe(true);
  });

  it("rejects an assignee whose project role is read-only", () => {
    const result = decide(
      domainState(),
      command("issue.assign", { issueId: issue.id, assigneeActorId: actors[3]!.id }, issue.version),
      actorFor("owner")
    );
    expect(failure(result)).toMatchObject({ code: "validation" });
  });

  it("rejects a read-only assignee during issue creation", () => {
    const result = decide(
      domainState({ issues: [] }),
      command("issue.create", {
        issueId: id(50),
        projectId: project.id,
        stateId: states[1]!.id,
        title: "Invalid assignment",
        assigneeActorId: actors[3]!.id
      }),
      actorFor("member")
    );
    expect(failure(result)).toMatchObject({ code: "validation" });
  });

  it("rejects a deactivated assignee even when the role could write", () => {
    const users = domainState().users.map((user) =>
      user.actorId === actors[1]!.id ? { ...user, active: false } : user
    );
    const result = decide(
      domainState({ users }),
      command("issue.assign", { issueId: issue.id, assigneeActorId: actors[1]!.id }, issue.version),
      actorFor("owner")
    );
    expect(failure(result)).toMatchObject({ code: "validation" });
  });
});

describe("user administration commands", () => {
  const secretHash = `$2b$12$${"a".repeat(53)}`;

  function globalActor(role: Role, actor = actors[1]!): ActorContext {
    return { id: actor.id, kind: actor.kind, memberships: [{ scope: "global", role }] };
  }

  it("creates a user with a credential and global role without recording the secret", () => {
    const changes = success(
      decide(
        domainState(),
        command("user.create", {
          actorId: id(90),
          credentialId: id(91),
          name: "New user",
          email: "New@Example.com",
          secretHash,
          role: "member"
        }),
        ownerActor()
      )
    );

    expect(changes).toContainEqual({
      type: "actor.insert",
      actor: { id: id(90), kind: "human", name: "New user", createdAt: AT }
    });
    expect(changes).toContainEqual({
      type: "user.insert",
      user: { actorId: id(90), email: "new@example.com", theme: "system", active: true }
    });
    expect(changes).toContainEqual({
      type: "membership.upsert",
      membership: { actorId: id(90), scope: "global", role: "member" }
    });
    const history = changes.find((change) => change.type === "change.record");
    if (history?.type !== "change.record") throw new Error("missing history");
    expect(JSON.stringify(history.record.payload)).not.toContain(secretHash);
    expect(history.record.payload.text).toBe("created user New user");
  });

  it("rejects duplicate user email case-insensitively and non-owners", () => {
    const input = command("user.create", {
      actorId: id(90),
      credentialId: id(91),
      name: "Duplicate",
      email: "USER0@example.com",
      secretHash,
      role: "member"
    });
    expect(failure(decide(domainState(), input, ownerActor())).code).toBe("conflict");
    expect(failure(decide(domainState(), input, globalActor("member"))).code).toBe("forbidden");
  });

  it("changes a global role and protects the last active owner", () => {
    const promote = decide(
      domainState(),
      command("user.setGlobalRole", { actorId: actors[1]!.id, role: "owner" }),
      ownerActor()
    );
    expect(success(promote)).toContainEqual({
      type: "membership.upsert",
      membership: { actorId: actors[1]!.id, scope: "global", role: "owner" }
    });

    const demoteLastOwner = decide(
      domainState(),
      command("user.setGlobalRole", { actorId: actors[0]!.id, role: "member" }),
      ownerActor()
    );
    expect(failure(demoteLastOwner).code).toBe("forbidden");
  });

  it("deactivates and reactivates users but never the acting or last owner", () => {
    const deactivate = decide(
      domainState(),
      command("user.setActive", { actorId: actors[1]!.id, active: false }),
      ownerActor()
    );
    expect(success(deactivate)).toContainEqual({ type: "user.updateActive", actorId: actors[1]!.id, active: false });

    const reactivate = decide(
      domainState(),
      command("user.setActive", { actorId: actors[1]!.id, active: true }),
      ownerActor()
    );
    expect(success(reactivate)).toContainEqual({ type: "user.updateActive", actorId: actors[1]!.id, active: true });

    expect(
      failure(decide(domainState(), command("user.setActive", { actorId: actors[0]!.id, active: false }), ownerActor())).code
    ).toBe("forbidden");
  });

  it("changes only the actor's own password credential and keeps the hash out of history", () => {
    const input = command("user.changePassword", { credentialId: id(80), secretHash });
    const changes = success(decide(domainState(), input, ownerActor()));
    expect(changes).toContainEqual({ type: "credential.updatePassword", credentialId: id(80), secretHash });
    const history = changes.find((change) => change.type === "change.record");
    if (history?.type !== "change.record") throw new Error("missing history");
    expect(JSON.stringify(history.record.payload)).not.toContain(secretHash);

    const foreign = decide(domainState(), input, actorFor("member"));
    expect(failure(foreign).code).toBe("forbidden");
  });

  it("removes project memberships and protects the last global owner", () => {
    const removeMember = decide(
      domainState(),
      command("membership.remove", { actorId: actors[1]!.id, scope: project.id }),
      actorFor("owner")
    );
    expect(success(removeMember)).toContainEqual({
      type: "membership.delete",
      actorId: actors[1]!.id,
      scope: project.id
    });

    const removeLastGlobalOwner = decide(
      domainState(),
      command("membership.remove", { actorId: actors[0]!.id, scope: "global" }),
      ownerActor()
    );
    expect(failure(removeLastGlobalOwner).code).toBe("forbidden");
  });
});

describe("project deletion command", () => {
  it("deletes a project as a global owner and carries attachment cleanup keys", () => {
    const attachment = {
      id: id(95),
      issueId: issue.id,
      uploaderActorId: actors[0]!.id,
      fileName: "backup.txt",
      contentType: "text/plain",
      sizeBytes: 12,
      storageKey: "00000000000000000000000097",
      createdAt: AT
    };
    const changes = success(
      decide(domainState({ attachments: [attachment] }), command("project.delete", { projectId: project.id }), ownerActor())
    );
    expect(changes).toContainEqual({
      type: "project.delete",
      projectId: project.id,
      attachmentStorageKeys: ["00000000000000000000000097"]
    });
    const history = changes.find((change) => change.type === "change.record");
    if (history?.type !== "change.record") throw new Error("missing history");
    expect(history.record.payload.text).toContain("deleted project VG");
  });

  it("rejects project deletion for a project owner who is not a global owner", () => {
    const result = decide(domainState(), command("project.delete", { projectId: project.id }), actorFor("owner"));
    expect(failure(result).code).toBe("forbidden");
  });
});

describe("label and priority commands", () => {
  const label = {
    id: id(70),
    projectId: project.id,
    name: "ops",
    color: "teal" as const,
    createdBy: actors[0]!.id,
    createdAt: AT
  };

  it("creates, updates, and deletes project labels with history", () => {
    const created = success(
      decide(
        domainState(),
        command("label.create", { labelId: label.id, projectId: project.id, name: "ops", color: "teal" }),
        actorFor("owner")
      )
    );
    expect(created).toContainEqual({ type: "label.insert", label });

    const updated = success(
      decide(
        domainState({ labels: [label] }),
        command("label.update", { labelId: label.id, name: "operations", color: "blue" }),
        actorFor("owner")
      )
    );
    expect(updated).toContainEqual({
      type: "label.update",
      labelId: label.id,
      patch: { name: "operations", color: "blue" }
    });

    const deleted = success(
      decide(domainState({ labels: [label] }), command("label.delete", { labelId: label.id }), actorFor("owner"))
    );
    expect(deleted).toContainEqual({ type: "label.delete", labelId: label.id });
  });

  it("restricts label management to project owners", () => {
    const result = decide(
      domainState(),
      command("label.create", { labelId: label.id, projectId: project.id, name: "ops", color: "teal" }),
      actorFor("member")
    );
    expect(failure(result).code).toBe("forbidden");
  });

  it("creates an issue with priority and labels", () => {
    const changes = success(
      decide(
        domainState({ issues: [], labels: [label] }),
        command("issue.create", {
          issueId: id(50),
          projectId: project.id,
          stateId: states[1]!.id,
          title: "Prioritised",
          priority: "urgent",
          labelIds: [label.id]
        }),
        actorFor("member")
      )
    );
    const inserted = changes.find((change) => change.type === "issue.insert");
    if (inserted?.type !== "issue.insert") throw new Error("missing issue insert");
    expect(inserted.issue.priority).toBe("urgent");
    expect(changes).toContainEqual({ type: "issueLabels.replace", issueId: id(50), labelIds: [label.id] });
  });

  it("sets priority through a versioned command", () => {
    const changes = success(
      decide(
        domainState(),
        command("issue.setPriority", { issueId: issue.id, priority: "high" }, issue.version),
        actorFor("member")
      )
    );
    expect(changes).toContainEqual({
      type: "issue.update",
      issueId: issue.id,
      patch: { priority: "high", updatedAt: AT, version: issue.version + 1 }
    });
  });

  it("sets labels and rejects labels from another project", () => {
    const foreignLabel = { ...label, id: id(71), projectId: id(99) };
    const valid = decide(
      domainState({ labels: [label] }),
      command("issue.setLabels", { issueId: issue.id, labelIds: [label.id] }, issue.version),
      actorFor("member")
    );
    expect(success(valid)).toContainEqual({ type: "issueLabels.replace", issueId: issue.id, labelIds: [label.id] });

    const invalid = decide(
      domainState({ labels: [foreignLabel] }),
      command("issue.setLabels", { issueId: issue.id, labelIds: [foreignLabel.id] }, issue.version),
      actorFor("member")
    );
    expect(failure(invalid).code).toBe("validation");
  });
});

describe("attachment commands", () => {
  const attachmentInput = {
    attachmentId: id(96),
    issueId: issue.id,
    fileName: "restore-log.txt",
    contentType: "text/plain",
    sizeBytes: 128,
    storageKey: "00000000000000000000000098"
  };
  const attachment = {
    id: id(96),
    issueId: issue.id,
    uploaderActorId: actors[1]!.id,
    fileName: "restore-log.txt",
    contentType: "text/plain",
    sizeBytes: 128,
    storageKey: "00000000000000000000000098",
    createdAt: AT
  };

  it("creates an attachment through a write command with authored history", () => {
    const changes = success(decide(domainState(), command("attachment.create", attachmentInput), actorFor("member")));
    expect(changes).toContainEqual({ type: "attachment.insert", attachment });
    const history = changes.find((change) => change.type === "change.record");
    if (history?.type !== "change.record") throw new Error("missing history");
    expect(history.record.actorId).toBe(actors[1]!.id);
    expect(history.record.payload.text).toContain("attached restore-log.txt");
  });

  it("rejects attachments for read-only roles", () => {
    const result = decide(domainState(), command("attachment.create", attachmentInput), actorFor("viewer"));
    expect(failure(result).code).toBe("forbidden");
  });

  it("deletes an attachment and carries its storage key for cleanup", () => {
    const changes = success(
      decide(
        domainState({ attachments: [attachment] }),
        command("attachment.delete", { attachmentId: attachment.id }),
        actorFor("member")
      )
    );
    expect(changes).toContainEqual({
      type: "attachment.delete",
      attachmentId: attachment.id,
      storageKey: attachment.storageKey
    });
  });
});

describe("checklist helpers", () => {
  it("counts nested and unordered markdown checklist items", () => {
    expect(countChecklist("- [ ] one\n  - [x] two\n- [ ] three")).toEqual({ checked: 1, total: 3 });
  });

  it("preserves the rest of a checklist line when toggling", () => {
    const result = toggleChecklistItem("- [ ] one **bold** item\n- [ ] two", 0);
    expect(result?.bodyMd).toBe("- [x] one **bold** item\n- [ ] two");
  });

  it("ignores checklist-looking lines inside fenced code blocks", () => {
    const body = "```md\n- [ ] example in code\n```\n- [ ] real item";
    expect(countChecklist(body)).toEqual({ checked: 0, total: 1 });
    expect(toggleChecklistItem(body, 0)?.bodyMd).toBe("```md\n- [ ] example in code\n```\n- [x] real item");
  });

  it("counts ordered-list and blockquote checklist items in markdown order", () => {
    expect(countChecklist("1. [ ] ordered\n> - [x] quoted")).toEqual({ checked: 1, total: 2 });
  });
});

describe("role matrix", () => {
  const roleCases: Role[] = ["owner", "member", "agent", "viewer"];

  it.each(roleCases)("gives %s the expected read permission", (role) => {
    expect(canReadProject(actorFor(role), project.id)).toBe(true);
    expect(effectiveRole(actorFor(role), project.id)).toBe(role);
  });

  it.each([
    ["owner", true],
    ["member", true],
    ["agent", true],
    ["viewer", false]
  ] as const)("create/edit/checklist/comment permission for %s is %s", (role, allowed) => {
    const mutations = [
      command("issue.create", {
        issueId: id(50),
        projectId: project.id,
        stateId: states[1]!.id,
        title: "Permission probe"
      }),
      command("issue.rename", { issueId: issue.id, title: "Permission probe" }, issue.version),
      command("issue.editBody", { issueId: issue.id, bodyMd: "edited" }, issue.version),
      command("issue.toggleChecklistItem", { issueId: issue.id, itemIndex: 0 }, issue.version),
      command("comment.add", { commentId: id(60), issueId: issue.id, bodyMd: "probe" })
    ];

    for (const input of mutations) {
      const result = decide(domainState(), input, actorFor(role));
      expect("error" in result, `${role} / ${input.type}`).toBe(!allowed);
      if (!allowed && "error" in result) expect(result.error.code).toBe("forbidden");
    }
  });

  it.each([
    ["owner", true],
    ["member", true],
    ["agent", true],
    ["viewer", false]
  ] as const)("move into a state up to Review for %s is %s", (role, allowed) => {
    const result = decide(
      domainState(),
      command("issue.move", { issueId: issue.id, stateId: states[3]!.id, rank: 2048 }, issue.version),
      actorFor(role)
    );
    expect("error" in result).toBe(!allowed);
  });

  it.each([
    ["owner", true],
    ["member", true],
    ["agent", false],
    ["viewer", false]
  ] as const)("move out of Review to Done for %s is %s", (role, allowed) => {
    const reviewIssue = { ...issue, stateId: states[3]!.id };
    const result = decide(
      domainState({ issues: [reviewIssue] }),
      command("issue.move", { issueId: issue.id, stateId: states[4]!.id, rank: 2048 }, issue.version),
      actorFor(role)
    );
    expect("error" in result).toBe(!allowed);
  });

  it.each([
    ["owner", true],
    ["member", true],
    ["agent", false],
    ["viewer", false]
  ] as const)("move out of Review to Canceled for %s is %s", (role, allowed) => {
    const reviewIssue = { ...issue, stateId: states[3]!.id };
    const result = decide(
      domainState({ issues: [reviewIssue] }),
      command("issue.move", { issueId: issue.id, stateId: states[5]!.id, rank: 2048 }, issue.version),
      actorFor(role)
    );
    expect("error" in result).toBe(!allowed);
  });

  it.each([
    ["owner", true],
    ["member", true],
    ["agent", false],
    ["viewer", false]
  ] as const)("delete issue for %s is %s", (role, allowed) => {
    const result = decide(
      domainState(),
      command("issue.delete", { issueId: issue.id }, issue.version),
      actorFor(role)
    );
    expect("error" in result).toBe(!allowed);
  });

  it.each([
    ["owner", true],
    ["member", false],
    ["agent", false],
    ["viewer", false]
  ] as const)("create project for global %s is %s", (role, allowed) => {
    const actor: ActorContext = {
      id: { owner: actors[0]!, member: actors[1]!, agent: actors[2]!, viewer: actors[3]! }[role].id,
      kind: role === "agent" ? "agent" : "human",
      memberships: [{ scope: "global", role }]
    };
    const result = decide(
      domainState({ projects: [] }),
      command("project.create", {
        projectId: id(40),
        stateIds: [id(41), id(42), id(43), id(44), id(45), id(46)],
        key: "NEW",
        name: "New project"
      }),
      actor
    );
    expect("error" in result).toBe(!allowed);
  });

  it.each([
    ["owner", true],
    ["member", false],
    ["agent", false],
    ["viewer", false]
  ] as const)("manage states for %s is %s", (role, allowed) => {
    const result = decide(
      domainState(),
      command("workflowState.create", {
        stateId: id(70),
        projectId: project.id,
        name: "Hold",
        category: "backlog",
        position: 6
      }),
      actorFor(role)
    );
    expect("error" in result).toBe(!allowed);
  });

  it.each([
    ["owner", true],
    ["member", false],
    ["agent", false],
    ["viewer", false]
  ] as const)("manage memberships for %s is %s", (role, allowed) => {
    const result = decide(
      domainState(),
      command("membership.set", {
        actorId: actors[4]!.id,
        scope: project.id,
        role: "agent"
      }),
      actorFor(role)
    );
    expect("error" in result).toBe(!allowed);
  });

  it("prevents even owners and members from moving directly into Done without Review", () => {
    for (const role of ["owner", "member"] as const) {
      const result = decide(
        domainState(),
        command("issue.move", { issueId: issue.id, stateId: states[4]!.id, rank: 2048 }, issue.version),
        actorFor(role)
      );
      expect(failure(result).code).toBe("forbidden");
    }
  });
});
