import {
  DndContext,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent
} from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuery } from "@tanstack/react-query";
import type { WorkflowState } from "@veritygate/domain";
import { useMemo, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { getProject, listIssues, type IssueSummary } from "../api";
import { ProjectHeader } from "../components/ProjectHeader";
import { StatusIcon } from "../components/StatusIcon";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { useMe } from "../lib/session";

const columnPrefix = "column:";

function rankForPosition(orderedIssues: IssueSummary[], index: number): number {
  const before = orderedIssues[index - 1];
  const after = orderedIssues[index + 1];
  if (!before && !after) return 1024;
  if (!before) return (after?.rank ?? 2048) - 1024;
  if (!after) return before.rank + 1024;
  return before.rank + (after.rank - before.rank) / 2;
}

function SortableIssueCard({
  issue,
  states,
  moveDisabled,
  onMoveToState
}: {
  issue: IssueSummary;
  states: WorkflowState[];
  moveDisabled: boolean;
  onMoveToState: (issue: IssueSummary, stateId: string) => void;
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: issue.id,
    data: { issue }
  });
  const style = {
    transform: CSS.Translate.toString(transform),
    transition
  };

  return (
    <article
      {...listeners}
      ref={setNodeRef}
      style={style}
      className={isDragging ? "board-card dragging" : "board-card"}
      data-test-id={`board-card-${issue.key}`}
    >
      <div className="board-card-meta">
        <span className="issue-key">{issue.key}</span>
        {issue.checklist.total > 0 ? (
          <span className="checklist-progress">
            {issue.checklist.checked}/{issue.checklist.total}
          </span>
        ) : null}
      </div>
      <Link to={`/issues/${issue.key}`} className="board-card-title" data-test-id={`board-card-link-${issue.key}`}>
        {issue.title}
      </Link>
      <select
        className="card-move-select"
        data-test-id={`board-card-status-${issue.key}`}
        aria-label={`Move ${issue.key} to status`}
        value={issue.stateId}
        disabled={moveDisabled}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
        onChange={(event) => onMoveToState(issue, event.target.value)}
      >
        {states.map((state) => (
          <option key={state.id} value={state.id}>
            {state.name}
          </option>
        ))}
      </select>
    </article>
  );
}

function BoardColumn({ state, issues, children }: { state: WorkflowState; issues: IssueSummary[]; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `${columnPrefix}${state.id}`, data: { stateId: state.id } });
  const review = state.category === "review";

  return (
    <section
      ref={setNodeRef}
      className={`${review ? "board-column board-column-review" : "board-column"}${isOver ? " column-over" : ""}`}
      data-test-id={`board-column-${state.name.toLowerCase().replaceAll(" ", "-")}`}
    >
      <header className="board-column-header">
        <StatusIcon category={state.category} />
        <h2>{state.name}</h2>
        <span className="count">{issues.length}</span>
        {review ? <span className="waits-label">waits for you</span> : null}
      </header>
      <SortableContext items={issues.map((issue) => issue.id)} strategy={verticalListSortingStrategy}>
        <div className="board-cards">{children}</div>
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
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const project = projectQuery.data;
  const states = useMemo(() => [...(project?.workflowStates ?? [])].sort((a, b) => a.position - b.position), [project]);
  const issues = useMemo(
    () => [...(issuesQuery.data ?? [])].sort((a, b) => a.rank - b.rank || a.number - b.number),
    [issuesQuery.data]
  );

  if (!me.data) return null;
  if (projectQuery.isLoading) return <div className="content-board muted">Loading board…</div>;
  if (!project) return <div className="content-board empty-state">Project not found.</div>;

  function sendMove(activeIssue: IssueSummary, targetStateId: string, rank: number) {
    if (!me.data || !project) return;
    const command = makeCommand(
      "issue.move",
      { issueId: activeIssue.id, stateId: targetStateId, rank },
      activeIssue.version
    );
    moveCommand.mutate({
      command,
      user: me.data,
      state: domainStateFrom({ user: me.data, projects: [project], workflowStates: states, issues })
    });
  }

  function moveIssueToState(activeIssue: IssueSummary, targetStateId: string) {
    if (targetStateId === activeIssue.stateId) return;
    const orderedTarget = issues.filter((issue) => issue.stateId === targetStateId && issue.id !== activeIssue.id);
    orderedTarget.push(activeIssue);
    sendMove(activeIssue, targetStateId, rankForPosition(orderedTarget, orderedTarget.length - 1));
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

    const rank = rankForPosition(orderedTarget, targetIndex);
    sendMove(activeIssue, targetStateId, rank);
  }

  return (
    <div className="content-board" data-test-id="board-page">
      <ProjectHeader project={project} active="board" />
      {moveCommand.error ? <p className="form-error">{moveCommand.error.message}</p> : null}
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
        <div className="board-scroll">
          <div className="board-grid" style={{ gridTemplateColumns: `repeat(${states.length}, minmax(236px, 1fr))` }}>
            {states.map((state) => {
              const columnIssues = issues.filter((issue) => issue.stateId === state.id);
              return (
                <BoardColumn key={state.id} state={state} issues={columnIssues}>
                  {columnIssues.map((issue) => (
                    <SortableIssueCard
                      key={issue.id}
                      issue={issue}
                      states={states}
                      moveDisabled={moveCommand.isPending || issuesQuery.isFetching}
                      onMoveToState={moveIssueToState}
                    />
                  ))}
                </BoardColumn>
              );
            })}
          </div>
        </div>
      </DndContext>
    </div>
  );
}
