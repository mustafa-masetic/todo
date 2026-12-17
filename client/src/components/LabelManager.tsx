import { canManageProject, labelColors, type LabelColor } from "@veritygate/domain";
import { useState, type FormEvent } from "react";
import { ulid } from "ulid";
import type { ProjectDetail, SessionUser } from "../api";
import { makeCommand, useDomainCommand } from "../lib/commands";
import { actorContextFromUser } from "../lib/session";
import { LabelChip } from "./LabelChip";
import { PlusIcon, TrashIcon } from "./Icons";

export function LabelManager({ project, user }: { project: ProjectDetail; user: SessionUser }) {
  const command = useDomainCommand();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<LabelColor>("gray");
  const canManage = canManageProject(actorContextFromUser(user), project.id);

  function createLabel(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    command.mutate(
      { command: makeCommand("label.create", { labelId: ulid(), projectId: project.id, name: name.trim(), color }) },
      { onSuccess: () => setName("") }
    );
  }

  function updateLabel(labelId: string, patch: { name?: string; color?: LabelColor }) {
    command.mutate({ command: makeCommand("label.update", { labelId, ...patch }) });
  }

  function deleteLabel(labelId: string) {
    command.mutate({ command: makeCommand("label.delete", { labelId }) });
  }

  return (
    <div style={{ marginBottom: 18 }} data-test-id="label-manager">
      <button className="btn ghost" type="button" data-test-id="label-manager-toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        Labels <span className="mono muted">{project.labels.length}</span>
      </button>
      {open ? (
        <div className="card" style={{ marginTop: 8, padding: 14, display: "grid", gap: 10 }}>
          {project.labels.length === 0 ? <p className="muted" style={{ margin: 0 }}>No labels yet.</p> : null}
          {project.labels.map((label) => (
            <div key={label.id} data-test-id={`label-row-${label.id}`} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <LabelChip label={label} />
              {canManage ? (
                <>
                  <input
                    key={`${label.id}:${label.name}`}
                    className="input"
                    style={{ width: 180, minHeight: 32 }}
                    data-test-id={`label-name-${label.id}`}
                    defaultValue={label.name}
                    onBlur={(event) => {
                      const nextName = event.target.value.trim();
                      if (nextName && nextName !== label.name) updateLabel(label.id, { name: nextName });
                    }}
                    aria-label={`Name for ${label.name}`}
                  />
                  <select
                    className="input"
                    style={{ width: "auto", minHeight: 32 }}
                    data-test-id={`label-color-${label.id}`}
                    value={label.color}
                    onChange={(event) => updateLabel(label.id, { color: event.target.value as LabelColor })}
                    aria-label={`Colour for ${label.name}`}
                  >
                    {labelColors.map((candidate) => (
                      <option key={candidate} value={candidate}>
                        {candidate}
                      </option>
                    ))}
                  </select>
                  <button className="btn ghost danger" type="button" data-test-id={`label-delete-${label.id}`} aria-label={`Delete ${label.name}`} onClick={() => deleteLabel(label.id)}>
                    <TrashIcon />
                  </button>
                </>
              ) : null}
            </div>
          ))}
          {canManage ? (
            <form className="addrow" style={{ padding: "12px 0 0" }} data-test-id="label-create-form" onSubmit={createLabel}>
              <input className="input" style={{ flex: "1 1 180px", width: "auto" }} data-test-id="label-create-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Label name" />
              <select className="input" style={{ flex: "0 0 auto" }} data-test-id="label-create-color" value={color} onChange={(event) => setColor(event.target.value as LabelColor)} aria-label="Label colour">
                {labelColors.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {candidate}
                  </option>
                ))}
              </select>
              <button className="btn primary" type="submit" data-test-id="label-create-submit" disabled={!name.trim() || command.isPending}>
                <PlusIcon />
                Add label
              </button>
            </form>
          ) : (
            <p className="hint" style={{ margin: 0 }}>Project owners manage labels.</p>
          )}
          {command.error ? <p className="form-error">{command.error.message}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
