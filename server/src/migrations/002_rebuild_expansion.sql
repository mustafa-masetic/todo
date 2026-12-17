ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1));

ALTER TABLE issues ADD COLUMN priority TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'low', 'medium', 'high', 'urgent'));

INSERT INTO workflow_states (id, project_id, name, category, position)
SELECT upper(hex(randomblob(13))),
       projects.id,
       'Canceled',
       'canceled',
       COALESCE((SELECT MAX(position) + 1 FROM workflow_states WHERE project_id = projects.id), 0)
FROM projects
WHERE NOT EXISTS (
  SELECT 1 FROM workflow_states
  WHERE workflow_states.project_id = projects.id AND workflow_states.category = 'canceled'
);

CREATE TABLE labels (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL CHECK (color IN ('gray', 'brown', 'green', 'teal', 'blue', 'purple')),
  created_by TEXT NOT NULL REFERENCES actors(id),
  created_at TEXT NOT NULL,
  UNIQUE (project_id, name COLLATE NOCASE)
);

CREATE INDEX labels_project_idx ON labels(project_id, name);

CREATE TABLE issue_labels (
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  label_id TEXT NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
  PRIMARY KEY (issue_id, label_id)
);

CREATE INDEX issue_labels_label_idx ON issue_labels(label_id);

CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  uploader_actor_id TEXT NOT NULL REFERENCES actors(id),
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  storage_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE INDEX attachments_issue_idx ON attachments(issue_id, created_at);

CREATE VIRTUAL TABLE issue_search USING fts5(
  title,
  body_md,
  content='issues',
  content_rowid='rowid'
);

INSERT INTO issue_search(issue_search) VALUES('rebuild');

CREATE TRIGGER issues_search_insert AFTER INSERT ON issues BEGIN
  INSERT INTO issue_search(rowid, title, body_md) VALUES (new.rowid, new.title, new.body_md);
END;

CREATE TRIGGER issues_search_delete AFTER DELETE ON issues BEGIN
  INSERT INTO issue_search(issue_search, rowid, title, body_md) VALUES('delete', old.rowid, old.title, old.body_md);
END;

CREATE TRIGGER issues_search_update AFTER UPDATE ON issues BEGIN
  INSERT INTO issue_search(issue_search, rowid, title, body_md) VALUES('delete', old.rowid, old.title, old.body_md);
  INSERT INTO issue_search(rowid, title, body_md) VALUES (new.rowid, new.title, new.body_md);
END;
