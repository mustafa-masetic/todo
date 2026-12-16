import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type SqliteDatabase } from "./db.js";

const migrationFilePattern = /^(\d+)_.*\.sql$/;

export function defaultMigrationsDir(): string {
  return fileURLToPath(new URL("./migrations/", import.meta.url));
}

export function migrateDatabase(db: SqliteDatabase, migrationsDir = defaultMigrationsDir()): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);

  const appliedRows = db.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((row) => row.version));
  const migrations = readdirSync(migrationsDir)
    .map((fileName) => {
      const match = migrationFilePattern.exec(fileName);
      return match ? { version: Number(match[1]), fileName } : null;
    })
    .filter((migration): migration is { version: number; fileName: string } => migration !== null)
    .sort((left, right) => left.version - right.version);

  for (const migration of migrations) {
    if (applied.has(migration.version)) continue;
    const sql = readFileSync(join(migrationsDir, migration.fileName), "utf8");
    const apply = db.transaction(() => {
      db.exec(sql);
      db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(
        migration.version,
        new Date().toISOString()
      );
    });
    apply();
  }
}
