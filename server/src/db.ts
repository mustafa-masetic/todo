import DatabaseConstructor from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Actor,
  type ActorContext,
  type Attachment,
  type Comment,
  type Credential,
  type DomainEffect,
  type DomainState,
  type Issue,
  type IssueLabel,
  type Label,
  type Membership,
  type Project,
  type ThemeChoice,
  type User,
  type WorkflowState
} from "@veritygate/domain";
import { migrateDatabase } from "./migrations.js";

export type SqliteDatabase = InstanceType<typeof DatabaseConstructor>;

export interface UserAccount {
  actor: Actor;
  email: string;
  theme: ThemeChoice;
  active: boolean;
}

export function databasePathFromEnv(): string {
  const configured = process.env.DATABASE_PATH;
  if (configured) return resolve(configured);
  return fileURLToPath(new URL("../data/veritygate.db", import.meta.url));
}

export function attachmentsPathFromEnv(databasePath = databasePathFromEnv()): string {
  const configured = process.env.ATTACHMENTS_PATH;
  if (configured) return resolve(configured);
  if (databasePath === ":memory:") return fileURLToPath(new URL("../data/attachments/", import.meta.url));
  return resolve(dirname(databasePath), "attachments");
}

export function openDatabase(databasePath = databasePathFromEnv()): SqliteDatabase {
  if (databasePath !== ":memory:") {
    mkdirSync(dirname(databasePath), { recursive: true });
  }
  const db = new DatabaseConstructor(databasePath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrateDatabase(db);
  return db;
}

export function loadDomainState(db: SqliteDatabase): DomainState {
  return {
    actors: (db.prepare("SELECT * FROM actors").all() as Array<Record<string, unknown>>).map(mapActor),
    users: (db.prepare("SELECT * FROM users").all() as Array<Record<string, unknown>>).map(mapUser),
    credentials: (db.prepare("SELECT * FROM credentials").all() as Array<Record<string, unknown>>).map(mapCredential),
    memberships: (db.prepare("SELECT * FROM memberships").all() as Array<Record<string, unknown>>).map(mapMembership),
    projects: (db.prepare("SELECT * FROM projects").all() as Array<Record<string, unknown>>).map(mapProject),
    workflowStates: (db.prepare("SELECT * FROM workflow_states").all() as Array<Record<string, unknown>>).map(
      mapWorkflowState
    ),
    issues: (db.prepare("SELECT * FROM issues").all() as Array<Record<string, unknown>>).map(mapIssue),
    comments: (db.prepare("SELECT * FROM comments").all() as Array<Record<string, unknown>>).map(mapComment),
    labels: (db.prepare("SELECT * FROM labels").all() as Array<Record<string, unknown>>).map(mapLabel),
    issueLabels: (db.prepare("SELECT * FROM issue_labels").all() as Array<Record<string, unknown>>).map(mapIssueLabel),
    attachments: (db.prepare("SELECT * FROM attachments").all() as Array<Record<string, unknown>>).map(mapAttachment)
  };
}

export function membershipsForActor(db: SqliteDatabase, actorId: string): Membership[] {
  return (db.prepare("SELECT * FROM memberships WHERE actor_id = ?").all(actorId) as Array<Record<string, unknown>>).map(
    mapMembership
  );
}

export function actorContextFor(db: SqliteDatabase, actor: Actor): ActorContext {
  return {
    id: actor.id,
    kind: actor.kind,
    memberships: membershipsForActor(db, actor.id).map(({ scope, role }) => ({ scope, role }))
  };
}

export function mapActor(row: Record<string, unknown>): Actor {
  return {
    id: String(row.id),
    kind: row.kind as Actor["kind"],
    name: String(row.name),
    createdAt: String(row.created_at)
  };
}

export function mapMembership(row: Record<string, unknown>): Membership {
  return {
    actorId: String(row.actor_id),
    scope: String(row.scope),
    role: row.role as Membership["role"]
  };
}

export function mapUser(row: Record<string, unknown>): User {
  return {
    actorId: String(row.actor_id),
    email: String(row.email),
    theme: row.theme as ThemeChoice,
    active: Boolean(row.active)
  };
}

export function mapCredential(row: Record<string, unknown>): Credential {
  return {
    id: String(row.id),
    actorId: String(row.actor_id),
    type: row.type as Credential["type"],
    createdAt: String(row.created_at),
    lastUsedAt: row.last_used_at === null ? null : String(row.last_used_at)
  };
}

export function mapProject(row: Record<string, unknown>): Project {
  return {
    id: String(row.id),
    key: String(row.key),
    name: String(row.name),
    descriptionMd: String(row.description_md),
    nextNumber: Number(row.next_number),
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    archivedAt: row.archived_at === null ? null : String(row.archived_at)
  };
}

export function mapWorkflowState(row: Record<string, unknown>): WorkflowState {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    name: String(row.name),
    category: row.category as WorkflowState["category"],
    position: Number(row.position)
  };
}

export function mapIssue(row: Record<string, unknown>): Issue {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    number: Number(row.number),
    title: String(row.title),
    bodyMd: String(row.body_md),
    stateId: String(row.state_id),
    assigneeActorId: row.assignee_actor_id === null ? null : String(row.assignee_actor_id),
    parentIssueId: row.parent_issue_id === null ? null : String(row.parent_issue_id),
    priority: row.priority as Issue["priority"],
    rank: Number(row.rank),
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    version: Number(row.version)
  };
}

export function mapComment(row: Record<string, unknown>): Comment {
  return {
    id: String(row.id),
    issueId: String(row.issue_id),
    actorId: String(row.actor_id),
    bodyMd: String(row.body_md),
    createdAt: String(row.created_at),
    editedAt: row.edited_at === null ? null : String(row.edited_at)
  };
}

export function mapLabel(row: Record<string, unknown>): Label {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    name: String(row.name),
    color: row.color as Label["color"],
    createdBy: String(row.created_by),
    createdAt: String(row.created_at)
  };
}

export function mapIssueLabel(row: Record<string, unknown>): IssueLabel {
  return {
    issueId: String(row.issue_id),
    labelId: String(row.label_id)
  };
}

export function mapAttachment(row: Record<string, unknown>): Attachment {
  return {
    id: String(row.id),
    issueId: String(row.issue_id),
    uploaderActorId: String(row.uploader_actor_id),
    fileName: String(row.file_name),
    contentType: String(row.content_type),
    sizeBytes: Number(row.size_bytes),
    storageKey: String(row.storage_key),
    createdAt: String(row.created_at)
  };
}

export function applyDomainEffect(db: SqliteDatabase, effect: DomainEffect): void {
  switch (effect.type) {
    case "actor.insert":
      db.prepare("INSERT INTO actors (id, kind, name, created_at) VALUES (?, ?, ?, ?)").run(
        effect.actor.id,
        effect.actor.kind,
        effect.actor.name,
        effect.actor.createdAt
      );
      return;

    case "user.insert":
      db.prepare("INSERT INTO users (actor_id, email, theme, active) VALUES (?, ?, ?, ?)").run(
        effect.user.actorId,
        effect.user.email,
        effect.user.theme,
        effect.user.active ? 1 : 0
      );
      return;

    case "user.updateActive":
      db.prepare("UPDATE users SET active = ? WHERE actor_id = ?").run(effect.active ? 1 : 0, effect.actorId);
      return;

    case "user.updateTheme":
      db.prepare("UPDATE users SET theme = ? WHERE actor_id = ?").run(effect.theme, effect.actorId);
      return;

    case "credential.insert":
      db.prepare(
        `INSERT INTO credentials (id, actor_id, type, secret_hash, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        effect.credential.id,
        effect.credential.actorId,
        effect.credential.type,
        effect.credential.secretHash,
        effect.credential.createdAt,
        effect.credential.lastUsedAt
      );
      return;

    case "credential.updatePassword":
      db.prepare("UPDATE credentials SET secret_hash = ?, last_used_at = NULL WHERE id = ? AND type = 'password'").run(
        effect.secretHash,
        effect.credentialId
      );
      return;

    case "project.insert":
      db.prepare(
        `INSERT INTO projects (id, key, name, description_md, next_number, created_by, created_at, archived_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        effect.project.id,
        effect.project.key,
        effect.project.name,
        effect.project.descriptionMd,
        effect.project.nextNumber,
        effect.project.createdBy,
        effect.project.createdAt,
        effect.project.archivedAt
      );
      return;

    case "project.setNextNumber":
      db.prepare("UPDATE projects SET next_number = ? WHERE id = ?").run(effect.nextNumber, effect.projectId);
      return;

    case "project.delete":
      db.prepare("DELETE FROM memberships WHERE scope = ?").run(effect.projectId);
      db.prepare("DELETE FROM projects WHERE id = ?").run(effect.projectId);
      return;

    case "workflowState.insert":
      db.prepare(
        `INSERT INTO workflow_states (id, project_id, name, category, position)
         VALUES (?, ?, ?, ?, ?)`
      ).run(effect.state.id, effect.state.projectId, effect.state.name, effect.state.category, effect.state.position);
      return;

    case "issue.insert":
      db.prepare(
        `INSERT INTO issues (
           id, project_id, number, title, body_md, state_id, assignee_actor_id, parent_issue_id, priority,
           rank, created_by, created_at, updated_at, version
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        effect.issue.id,
        effect.issue.projectId,
        effect.issue.number,
        effect.issue.title,
        effect.issue.bodyMd,
        effect.issue.stateId,
        effect.issue.assigneeActorId,
        effect.issue.parentIssueId,
        effect.issue.priority,
        effect.issue.rank,
        effect.issue.createdBy,
        effect.issue.createdAt,
        effect.issue.updatedAt,
        effect.issue.version
      );
      return;

    case "issue.update": {
      const columns: Record<string, string> = {
        title: "title",
        bodyMd: "body_md",
        stateId: "state_id",
        assigneeActorId: "assignee_actor_id",
        priority: "priority",
        rank: "rank",
        updatedAt: "updated_at",
        version: "version"
      };
      const entries = Object.entries(effect.patch).filter(([, value]) => value !== undefined);
      if (entries.length === 0) return;
      const assignments = entries.map(([key]) => `${columns[key]} = ?`).join(", ");
      db.prepare(`UPDATE issues SET ${assignments} WHERE id = ?`).run(
        ...entries.map(([, value]) => value),
        effect.issueId
      );
      return;
    }

    case "issue.delete":
      db.prepare("DELETE FROM issues WHERE id = ?").run(effect.issueId);
      return;

    case "issueLabels.replace":
      db.prepare("DELETE FROM issue_labels WHERE issue_id = ?").run(effect.issueId);
      for (const labelId of effect.labelIds) {
        db.prepare("INSERT INTO issue_labels (issue_id, label_id) VALUES (?, ?)").run(effect.issueId, labelId);
      }
      return;

    case "comment.insert":
      db.prepare(
        `INSERT INTO comments (id, issue_id, actor_id, body_md, created_at, edited_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        effect.comment.id,
        effect.comment.issueId,
        effect.comment.actorId,
        effect.comment.bodyMd,
        effect.comment.createdAt,
        effect.comment.editedAt
      );
      return;

    case "membership.upsert":
      db.prepare(
        `INSERT INTO memberships (actor_id, scope, role) VALUES (?, ?, ?)
         ON CONFLICT(actor_id, scope) DO UPDATE SET role = excluded.role`
      ).run(effect.membership.actorId, effect.membership.scope, effect.membership.role);
      return;

    case "membership.delete":
      db.prepare("DELETE FROM memberships WHERE actor_id = ? AND scope = ?").run(effect.actorId, effect.scope);
      return;

    case "label.insert":
      db.prepare(
        `INSERT INTO labels (id, project_id, name, color, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(effect.label.id, effect.label.projectId, effect.label.name, effect.label.color, effect.label.createdBy, effect.label.createdAt);
      return;

    case "label.update": {
      const columns: Record<string, string> = { name: "name", color: "color" };
      const entries = Object.entries(effect.patch).filter(([, value]) => value !== undefined);
      if (entries.length === 0) return;
      const assignments = entries.map(([key]) => `${columns[key]} = ?`).join(", ");
      db.prepare(`UPDATE labels SET ${assignments} WHERE id = ?`).run(
        ...entries.map(([, value]) => value),
        effect.labelId
      );
      return;
    }

    case "label.delete":
      db.prepare("DELETE FROM labels WHERE id = ?").run(effect.labelId);
      return;

    case "attachment.insert":
      db.prepare(
        `INSERT INTO attachments (
           id, issue_id, uploader_actor_id, file_name, content_type, size_bytes, storage_key, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        effect.attachment.id,
        effect.attachment.issueId,
        effect.attachment.uploaderActorId,
        effect.attachment.fileName,
        effect.attachment.contentType,
        effect.attachment.sizeBytes,
        effect.attachment.storageKey,
        effect.attachment.createdAt
      );
      return;

    case "attachment.delete":
      db.prepare("DELETE FROM attachments WHERE id = ?").run(effect.attachmentId);
      return;

    case "change.record":
      db.prepare(
        `INSERT INTO changes (id, at, actor_id, command, entity_type, entity_id, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        effect.record.id,
        effect.record.at,
        effect.record.actorId,
        effect.record.command,
        effect.record.entityType,
        effect.record.entityId,
        JSON.stringify(effect.record.payload)
      );
      return;
  }
}
