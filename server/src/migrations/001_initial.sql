DROP TABLE IF EXISTS task_attachments;
DROP TABLE IF EXISTS task_comments;
DROP TABLE IF EXISTS task_subtasks;
DROP TABLE IF EXISTS todos;
DROP TABLE IF EXISTS space_invites;
DROP TABLE IF EXISTS space_members;
DROP TABLE IF EXISTS spaces;
DROP TABLE IF EXISTS users;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE actors (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('human', 'agent')),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE users (
  actor_id TEXT PRIMARY KEY REFERENCES actors(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system'))
);

CREATE TABLE credentials (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('password', 'passkey', 'totp', 'cert', 'api_token')),
  secret_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);

CREATE INDEX credentials_actor_type_idx ON credentials(actor_id, type);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX sessions_actor_idx ON sessions(actor_id);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE memberships (
  actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member', 'agent', 'viewer')),
  PRIMARY KEY (actor_id, scope)
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE CHECK (length(key) BETWEEN 2 AND 5),
  name TEXT NOT NULL,
  description_md TEXT NOT NULL DEFAULT '',
  next_number INTEGER NOT NULL CHECK (next_number > 0),
  created_by TEXT NOT NULL REFERENCES actors(id),
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE workflow_states (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('backlog', 'todo', 'in_progress', 'review', 'done', 'canceled')),
  position INTEGER NOT NULL
);

CREATE INDEX workflow_states_project_idx ON workflow_states(project_id, position);

CREATE TABLE issues (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  body_md TEXT NOT NULL DEFAULT '',
  state_id TEXT NOT NULL REFERENCES workflow_states(id),
  assignee_actor_id TEXT REFERENCES actors(id),
  parent_issue_id TEXT REFERENCES issues(id),
  rank REAL NOT NULL,
  created_by TEXT NOT NULL REFERENCES actors(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  UNIQUE (project_id, number)
);

CREATE INDEX issues_project_state_rank_idx ON issues(project_id, state_id, rank);
CREATE INDEX issues_assignee_idx ON issues(assignee_actor_id);

CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id),
  body_md TEXT NOT NULL,
  created_at TEXT NOT NULL,
  edited_at TEXT
);

CREATE INDEX comments_issue_idx ON comments(issue_id, created_at);

CREATE TABLE changes (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actors(id),
  command TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload_json TEXT NOT NULL
);

CREATE INDEX changes_entity_idx ON changes(entity_type, entity_id, at);
CREATE INDEX changes_actor_idx ON changes(actor_id, at);
