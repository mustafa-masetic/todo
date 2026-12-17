import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuery } from "@tanstack/react-query";
import type { WorkflowState } from "@veritygate/domain";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { getProject, listIssues, type IssueSummary } from "../api";
import { ChecklistIcon, PaperclipIcon } from "../components/Icons";
import { LabelChip } from "../components/LabelChip";
import { PriorityIcon } from "../components/PriorityIcon";
import { ProjectHeader } from "../components/ProjectHeader";
import { StatusIcon } from "../components/StatusIcon";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { formatDate } from "../lib/format";
import { useMe } from "../lib/session";

const columnPrefix = "column:";

function slug(name: string): string {
  return name.toLowerCase().replaceAll(" ", "-");
}

function rankForPosition(orderedIssues: IssueSummary[], index: number): number {
  const before = orderedIssues[index - 1];
  const after = orderedIssues[index + 1];
  if (!before && !after) return 1024;
  if (!before) return (after?.rank ?? 2048) - 1024;
  if (!after) return before.rank + 1024;
  return before.rank + (after.rank - before.rank) / 2;
}

function SortableIssueCard({ issue }: { issue: IssueSummary }) {
  const { listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: issue.id,
    data: { issue }
  });
  const style = {
    transform: CSS.Translate.toString(transform),
    transition
  };

  return (
    <article ref={setNodeRef} style={style} className={isDragging ? "card kc dragging" : "card kc"} data-test-id={`board-card-${issue.key}`}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span className="mono muted">{issue.key}</span>
        <span className="sp" />
        <PriorityIcon priority={issue.priority} />
        <button
          ref={setActivatorNodeRef}
          {...listeners}
          className="btn ghost drag-handle"
          type="button"
          aria-label={`Drag ${issue.key}`}
          data-test-id={`board-card-drag-${issue.key}`}
          style={{ minHeight: 24, height: 24, width: 24, padding: 0 }}
        >
          ⋮⋮
        </button>
      </div>
      <Link to={`/issues/${issue.key}`} className="t" data-test-id={`board-card-link-${issue.key}`}>
        {issue.title}
      </Link>
      {issue.labels.length > 0 ? (
        <span className="meta-labels">
          {issue.labels.map((label) => (
            <LabelChip key={label.id} label={label} />
          ))}
        </span>
      ) : null}
      <span className="m">
        {issue.checklist.total > 0 ? (
          <span className="prog mono">
            <ChecklistIcon />
            {issue.checklist.checked}/{issue.checklist.total}
          </span>
        ) : issue.attachmentCount > 0 ? (
          <span className="prog mono">
            <PaperclipIcon />
            {issue.attachmentCount}
          </span>
        ) : (
          <span />
        )}
        <span className="mono">{formatDate(issue.updatedAt)}</span>
      </span>
    </article>
  );
}

function BoardColumn({ state, issues, children }: { state: WorkflowState; issues: IssueSummary[]; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `${columnPrefix}${state.id}`, data: { stateId: state.id } });
  const review = state.category === "review";

  return (
    <section
      ref={setNodeRef}
      className={`${review ? "col review" : "col"}${isOver ? " over" : ""}`}
      data-test-id={`board-column-${slug(state.name)}`}
      aria-label={state.name}
    >
      <div className="chead">
        <StatusIcon category={state.category} />
        {state.name}
        <span className="n">{issues.length}</span>
      </div>
      {review ? <div className="sub">waits for you</div> : null}
      <SortableContext items={issues.map((issue) => issue.id)} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </section>
  );
}

export function BoardPage() {
  const { projectKey = "" } = useParams();
  const me = useMe();
  const projectQuery = useQuery({ queryKey: ["project", projectKey], queryFn: () => getProject(projectKey) });
  const issuesQuery = useQuery({ queryKey: ["issues", projectKey], queryFn: () => listIssues(projectKey) });
  const moveCommand = useDomainCommand();
  const [showCanceled, setShowCanceled] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const project = projectQuery.data;
  const states = useMemo(() => [...(project?.workflowStates ?? [])].sort((a, b) => a.position - b.position), [project]);
  const issues = useMemo(
    () => [...(issuesQuery.data ?? [])].sort((a, b) => a.rank - b.rank || a.number - b.number),
    [issuesQuery.data]
  );

  if (!me.data) return null;
  if (projectQuery.isLoading) return <div className="muted">Loading board…</div>;
  if (!project) return <div className="card empty">Project not found.</div>;

  function sendMove(activeIssue: IssueSummary, targetStateId: string, rank: number) {
    if (!me.data || !project) return;
    moveCommand.mutate({
      command: makeCommand("issue.move", { issueId: activeIssue.id, stateId: targetStateId, rank }, activeIssue.version),
      user: me.data,
      state: domainStateFrom({ user: me.data, projects: [project], workflowStates: states, issues })
    });
  }

  function onDragEnd(event: DragEndEvent) {
    if (!me.data || !project) return;
    const activeIssue = issues.find((issue) => issue.id === String(event.active.id));
    if (!activeIssue || !event.over) return;

    const overId = String(event.over.id);
    const overIssue = issues.find((issue) => issue.id === overId);
    const targetStateId = overId.startsWith(columnPrefix) ? overId.slice(columnPrefix.length) : overIssue?.stateId;
    if (!targetStateId) return;

    const sourceIssues = issues.filter((issue) => issue.stateId === activeIssue.stateId);
    const targetIssues = issues.filter((issue) => issue.stateId === targetStateId);
    let orderedTarget: IssueSummary[];
    let targetIndex: number;

    if (targetStateId === activeIssue.stateId) {
      const oldIndex = sourceIssues.findIndex((issue) => issue.id === activeIssue.id);
      const overIndex = overIssue ? sourceIssues.findIndex((issue) => issue.id === overIssue.id) : sourceIssues.length - 1;
      if (oldIndex === overIndex) return;
      orderedTarget = arrayMove(sourceIssues, oldIndex, Math.max(overIndex, 0));
      targetIndex = orderedTarget.findIndex((issue) => issue.id === activeIssue.id);
    } else {
      orderedTarget = targetIssues.filter((issue) => issue.id !== activeIssue.id);
      const insertAt = overIssue ? orderedTarget.findIndex((issue) => issue.id === overIssue.id) : orderedTarget.length;
      orderedTarget.splice(insertAt < 0 ? orderedTarget.length : insertAt, 0, activeIssue);
      targetIndex = orderedTarget.findIndex((issue) => issue.id === activeIssue.id);
    }

    sendMove(activeIssue, targetStateId, rankForPosition(orderedTarget, targetIndex));
  }

  const normalStates = states.filter((state) => state.category !== "canceled");
  const canceledStates = states.filter((state) => state.category === "canceled");
  const canceledCount = issues.filter((issue) => canceledStates.some((state) => state.id === issue.stateId)).length;
  const renderedStates = showCanceled ? [...normalStates, ...canceledStates] : normalStates;

  return (
    <div className="board-page" data-test-id="board-page">
      <ProjectHeader project={project} active="board" />
      {moveCommand.error ? <p className="form-error">{moveCommand.error.message}</p> : null}
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
        <div className={showCanceled ? "board with-canceled" : "board"} style={{ gridTemplateColumns: `repeat(${renderedStates.length}, minmax(240px, 1fr))` }}>
          {renderedStates.map((state) => {
            const columnIssues = issues.filter((issue) => issue.stateId === state.id);
            return (
              <BoardColumn key={state.id} state={state} issues={columnIssues}>
                {state.category === "canceled" ? (
                  <button className="btn ghost" type="button" data-test-id="board-canceled-collapse" onClick={() => setShowCanceled(false)}>
                    Hide canceled
                  </button>
                ) : null}
                {columnIssues.map((issue) => (
                  <SortableIssueCard key={issue.id} issue={issue} />
                ))}
              </BoardColumn>
            );
          })}
          {!showCanceled && canceledStates.length > 0 ? (
            <button className="btn canceled-toggle" type="button" data-test-id="board-canceled-toggle" onClick={() => setShowCanceled(true)}>
              <StatusIcon category="canceled" />
              Canceled <span className="mono muted">{canceledCount}</span>
            </button>
          ) : null}
        </div>
      </DndContext>
      <p className="hint">Drag a card to another column to change its status.</p>
    </div>
  );
}
