import { priorities, type Priority, type WorkflowState } from "@veritygate/domain";
import { useEffect, useRef, useState } from "react";
import { ulid } from "ulid";
import type { ProjectDetail } from "../api";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { useMe } from "../lib/session";
import { CheckIcon, CloseIcon, TagIcon } from "./Icons";
import { Popover } from "./Popover";
import { PriorityIcon } from "./PriorityIcon";
import { StatusIcon } from "./StatusIcon";

type ChipKind = "status" | "priority" | "labels";

function slug(name: string): string {
  return name.toLowerCase().replaceAll(" ", "-");
}

function priorityName(priority: Priority): string {
  return priority === "none" ? "No priority" : priority.charAt(0).toUpperCase() + priority.slice(1);
}

export function NewIssueDialog({
  project,
  states,
  initialStateId,
  onClose
}: {
  project: ProjectDetail;
  states: WorkflowState[];
  initialStateId: string;
  onClose: () => void;
}) {
  const me = useMe();
  const create = useDomainCommand();
  const titleRef = useRef<HTMLInputElement>(null);
  const chipRefs = useRef<Partial<Record<ChipKind, HTMLButtonElement | null>>>({});
  const [title, setTitle] = useState("");
  const [bodyMd, setBodyMd] = useState("");
  const [stateId, setStateId] = useState(initialStateId);
  const [priority, setPriority] = useState<Priority>("none");
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [createMore, setCreateMore] = useState(false);
  const [menu, setMenu] = useState<ChipKind | null>(null);

  const state = states.find((candidate) => candidate.id === stateId);
  const selectedLabels = project.labels.filter((label) => labelIds.includes(label.id));
  const canCreate = title.trim().length > 0 && !create.isPending;

  function submit() {
    if (!canCreate || !me.data) return;
    create.mutate(
      {
        command: makeCommand("issue.create", {
          issueId: ulid(),
          projectId: project.id,
          stateId,
          title: title.trim(),
          bodyMd,
          priority,
          labelIds
        }),
        user: me.data,
        state: domainStateFrom({ user: me.data, projects: [project], workflowStates: states })
      },
      {
        onSuccess: () => {
          if (!createMore) {
            onClose();
            return;
          }
          setTitle("");
          setBodyMd("");
          titleRef.current?.focus();
        }
      }
    );
  }

  const submitRef = useRef(submit);
  submitRef.current = submit;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
      } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        submitRef.current();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const anchor = menu ? chipRefs.current[menu] : null;

  return (
    <div className="modal-backdrop" data-test-id="new-issue-dialog">
      <section className="modal-card nid-card" role="dialog" aria-modal="true" aria-label="New issue">
        <div className="nid">
          <div className="row1">
            <input
              ref={titleRef}
              className="ttl"
              data-test-id="new-issue-title"
              placeholder="Issue title"
              aria-label="Issue title"
              autoComplete="off"
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
            <button type="button" className="ib" data-test-id="new-issue-close" aria-label="Close" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
          <textarea
            data-test-id="new-issue-description"
            placeholder="Add description… (markdown)"
            aria-label="Description"
            value={bodyMd}
            onChange={(event) => setBodyMd(event.target.value)}
          />
          <div className="chips">
            <button
              type="button"
              className="chp"
              ref={(node) => {
                chipRefs.current.status = node;
              }}
              data-test-id="new-issue-status"
              aria-haspopup="menu"
              aria-expanded={menu === "status"}
              onClick={() => setMenu(menu === "status" ? null : "status")}
            >
              <StatusIcon category={state?.category} />
              {state?.name ?? "Status"}
            </button>
            <button
              type="button"
              className="chp"
              ref={(node) => {
                chipRefs.current.priority = node;
              }}
              data-test-id="new-issue-priority"
              aria-haspopup="menu"
              aria-expanded={menu === "priority"}
              onClick={() => setMenu(menu === "priority" ? null : "priority")}
            >
              <PriorityIcon priority={priority} />
              {priority === "none" ? <span className="muted">Priority</span> : priorityName(priority)}
            </button>
            <button
              type="button"
              className="chp"
              ref={(node) => {
                chipRefs.current.labels = node;
              }}
              data-test-id="new-issue-labels"
              aria-haspopup="menu"
              aria-expanded={menu === "labels"}
              onClick={() => setMenu(menu === "labels" ? null : "labels")}
            >
              <TagIcon />
              {selectedLabels.length > 0 ? selectedLabels.map((label) => label.name).join(", ") : <span className="muted">Labels</span>}
            </button>
          </div>
          {create.error ? <p className="form-error">{create.error.message}</p> : null}
        </div>
        <div className="nifoot">
          <label className="sw">
            <input type="checkbox" data-test-id="new-issue-more" checked={createMore} onChange={(event) => setCreateMore(event.target.checked)} />
            Create more
          </label>
          <button type="button" className="btn primary" data-test-id="new-issue-submit" disabled={!canCreate} onClick={submit}>
            Create issue
          </button>
        </div>
      </section>
      {menu && anchor ? (
        <Popover anchor={anchor} label={`${menu} options`} testId={`new-issue-menu-${menu}`} onClose={() => setMenu(null)}>
          {menu === "status"
            ? states.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={candidate.id === stateId}
                  data-test-id={`new-issue-status-${slug(candidate.name)}`}
                  onClick={() => {
                    setStateId(candidate.id);
                    setMenu(null);
                  }}
                >
                  <StatusIcon category={candidate.category} />
                  {candidate.name}
                  {candidate.id === stateId ? <span className="ck"><CheckIcon /></span> : null}
                </button>
              ))
            : null}
          {menu === "priority"
            ? priorities.map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  role="menuitemradio"
                  aria-checked={candidate === priority}
                  data-test-id={`new-issue-priority-${candidate}`}
                  onClick={() => {
                    setPriority(candidate);
                    setMenu(null);
                  }}
                >
                  <PriorityIcon priority={candidate} />
                  {priorityName(candidate)}
                  {candidate === priority ? <span className="ck"><CheckIcon /></span> : null}
                </button>
              ))
            : null}
          {menu === "labels" ? (
            project.labels.length > 0 ? (
              project.labels.map((label) => {
                const checked = labelIds.includes(label.id);
                return (
                  <button
                    key={label.id}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={checked}
                    data-test-id={`new-issue-label-${label.id}`}
                    onClick={() => setLabelIds(checked ? labelIds.filter((id) => id !== label.id) : [...labelIds, label.id])}
                  >
                    <span className={`label-chip label-${label.color}`}>{label.name}</span>
                    {checked ? <span className="ck"><CheckIcon /></span> : null}
                  </button>
                );
              })
            ) : (
              <p className="muted" style={{ margin: 0, padding: "6px 10px", fontSize: 13 }}>
                This project has no labels yet.
              </p>
            )
          ) : null}
        </Popover>
      ) : null}
    </div>
  );
}
