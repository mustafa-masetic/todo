import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useQuery } from "@tanstack/react-query";
import { canWriteProject, type Priority, type WorkflowState } from "@veritygate/domain";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { getProject, listIssues, type IssueSummary } from "../api";
import { CheckIcon, ChecklistIcon, DotsIcon, PaperclipIcon, PlusIcon } from "../components/Icons";
import { LabelChip } from "../components/LabelChip";
import { NewIssueDialog } from "../components/NewIssueDialog";
import { Popover } from "../components/Popover";
import { PriorityIcon } from "../components/PriorityIcon";
import { ProjectHeader } from "../components/ProjectHeader";
import { StatusIcon } from "../components/StatusIcon";
import { useBoardPrefs } from "../lib/boardPrefs";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { formatDate } from "../lib/format";
import { actorContextFromUser, useMe } from "../lib/session";

const columnPrefix = "column:";
const scrollbarHideMs = 900;
let lastDragEndAt = 0;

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

const collisionDetection: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length > 0 ? within : closestCorners(args);
};

function CardContent({ issue }: { issue: IssueSummary }) {
  return (
    <>
      <div className="top">
        <span className="mono muted">{issue.key}</span>
        {issue.priority !== "none" ? <PriorityIcon priority={issue.priority as Priority} /> : null}
      </div>
      <Link
        to={`/issues/${issue.key}`}
        className="t"
        data-test-id={`board-card-link-${issue.key}`}
        draggable={false}
        onClick={(event) => {
          if (Date.now() - lastDragEndAt < 250) event.preventDefault();
        }}
      >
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
    </>
  );
}

function SortableIssueCard({ issue, canWrite }: { issue: IssueSummary; canWrite: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: issue.id,
    data: { issue },
    disabled: !canWrite
  });

  return (
    <article
      ref={(node) => {
        setNodeRef(node);
        setActivatorNodeRef(node);
      }}
      {...attributes}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={isDragging ? "card kc slot dragging" : "card kc"}
      aria-label={`${issue.key} ${issue.title}`}
      data-test-id={`board-card-${issue.key}`}
    >
      <CardContent issue={issue} />
    </article>
  );
}

function BoardColumn({
  state,
  issues,
  over,
  menuOpen,
  canWrite,
  onAdd,
  onMenu,
  children
}: {
  state: WorkflowState;
  issues: IssueSummary[];
  over: boolean;
  menuOpen: boolean;
  canWrite: boolean;
  onAdd: () => void;
  onMenu: (anchor: HTMLButtonElement) => void;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: `${columnPrefix}${state.id}`, data: { stateId: state.id } });
  const review = state.category === "review";
  const [scrolling, setScrolling] = useState(false);
  const scrollTimer = useRef<number | undefined>(undefined);
  const name = slug(state.name);
  const canCreate = canWrite && state.category !== "done" && state.category !== "canceled";

  useEffect(() => () => window.clearTimeout(scrollTimer.current), []);

  function onScroll() {
    setScrolling(true);
    window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => setScrolling(false), scrollbarHideMs);
  }

  return (
    <section
      ref={setNodeRef}
      className={`${review ? "col review" : "col"}${over ? " over" : ""}`}
      data-test-id={`board-column-${name}`}
      aria-label={state.name}
    >
      <div className="chead">
        <StatusIcon category={state.category} />
        {state.name}
        <span className="n" data-test-id={`board-count-${name}`}>
          {issues.length}
        </span>
        <span className="sp" />
        <button
          type="button"
          className="ib"
          data-test-id={`board-menu-${name}`}
          aria-label={`${state.name} column options`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={(event) => onMenu(event.currentTarget)}
        >
          <DotsIcon />
        </button>
        <button
          type="button"
          className="ib"
          data-test-id={`board-add-${name}`}
          aria-label={`New issue in ${state.name}`}
          title={canCreate ? undefined : canWrite ? `New issues cannot start in ${state.name}` : "You have read-only access"}
          disabled={!canCreate}
          onClick={onAdd}
        >
          <PlusIcon />
        </button>
      </div>
      {review ? <div className="sub">waits for you</div> : null}
      <div className={scrolling ? "list active" : "list"} data-test-id={`board-list-${name}`} onScroll={onScroll}>
        <SortableContext items={issues.map((issue) => issue.id)} strategy={verticalListSortingStrategy}>
          {children}
        </SortableContext>
      </div>
    </section>
  );
}

function CanceledToggle({ stateId, count, over, onClick }: { stateId: string; count: number; over: boolean; onClick: () => void }) {
  const { setNodeRef } = useDroppable({ id: `${columnPrefix}${stateId}`, data: { stateId } });
  return (
    <button
      ref={setNodeRef}
      className={over ? "btn canceled-toggle over" : "btn canceled-toggle"}
      type="button"
      data-test-id="board-canceled-toggle"
      onClick={onClick}
    >
      <StatusIcon category="canceled" />
      Canceled <span className="mono muted">{count}</span>
    </button>
  );
}

export function BoardPage() {
  const { projectKey = "" } = useParams();
  const me = useMe();
  const projectQuery = useQuery({ queryKey: ["project", projectKey], queryFn: () => getProject(projectKey) });
  const issuesQuery = useQuery({ queryKey: ["issues", projectKey], queryFn: () => listIssues(projectKey) });
  const moveCommand = useDomainCommand();
  const { prefs, hideColumn, showColumn, toggleDoneRecency } = useBoardPrefs(me.data?.id, projectKey);
  const [showCanceled, setShowCanceled] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overStateId, setOverStateId] = useState<string | null>(null);
  const [pendingMove, setPendingMove] = useState<{ id: string; stateId: string; rank: number } | null>(null);
  const [menu, setMenu] = useState<{ stateId: string; anchor: HTMLElement } | null>(null);
  const [newIssueStateId, setNewIssueStateId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const project = projectQuery.data;
  const states = useMemo(() => [...(project?.workflowStates ?? [])].sort((a, b) => a.position - b.position), [project]);
  const issues = useMemo(
    () =>
      [...(issuesQuery.data ?? [])]
        .map((issue) => (pendingMove?.id === issue.id ? { ...issue, stateId: pendingMove.stateId, rank: pendingMove.rank } : issue))
        .sort((a, b) => a.rank - b.rank || a.number - b.number),
    [issuesQuery.data, pendingMove]
  );

  if (!me.data) return null;
  if (projectQuery.isLoading) return <div className="muted">Loading board…</div>;
  if (!project) return <div className="card empty">Project not found.</div>;

  const canWrite = canWriteProject(actorContextFromUser(me.data), project.id);
  const recencyFor = (state: WorkflowState) => state.category === "done" && prefs.doneByRecency;

  function columnIssues(state: WorkflowState): IssueSummary[] {
    const inColumn = issues.filter((issue) => issue.stateId === state.id);
    return recencyFor(state)
      ? [...inColumn].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.number - a.number)
      : inColumn;
  }

  function sendMove(activeIssue: IssueSummary, targetStateId: string, rank: number) {
    if (!me.data || !project) return;
    setPendingMove({ id: activeIssue.id, stateId: targetStateId, rank });
    moveCommand.mutate(
      {
        command: makeCommand("issue.move", { issueId: activeIssue.id, stateId: targetStateId, rank }, activeIssue.version),
        user: me.data,
        state: domainStateFrom({ user: me.data, projects: [project], workflowStates: states, issues })
      },
      { onSettled: () => setPendingMove(null) }
    );
  }

  function stateIdForOver(over: DragOverEvent["over"]): string | null {
    if (!over) return null;
    const overId = String(over.id);
    if (overId.startsWith(columnPrefix)) return overId.slice(columnPrefix.length);
    return issues.find((issue) => issue.id === overId)?.stateId ?? null;
  }

  function resetDrag() {
    lastDragEndAt = Date.now();
    setActiveId(null);
    setOverStateId(null);
  }

  function onDragEnd(event: DragEndEvent) {
    resetDrag();
    if (!me.data || !project) return;
    const activeIssue = issues.find((issue) => issue.id === String(event.active.id));
    if (!activeIssue || !event.over) return;

    const overId = String(event.over.id);
    const overIssue = issues.find((issue) => issue.id === overId);
    const targetStateId = overId.startsWith(columnPrefix) ? overId.slice(columnPrefix.length) : overIssue?.stateId;
    const targetState = states.find((state) => state.id === targetStateId);
    if (!targetState) return;

    const sourceState = states.find((state) => state.id === activeIssue.stateId);
    const sourceIssues = sourceState ? columnIssues(sourceState) : [];
    let orderedTarget: IssueSummary[];
    let targetIndex: number;

    if (targetState.id === activeIssue.stateId) {
      if (recencyFor(targetState)) return;
      const oldIndex = sourceIssues.findIndex((issue) => issue.id === activeIssue.id);
      const overIndex = overIssue ? sourceIssues.findIndex((issue) => issue.id === overIssue.id) : sourceIssues.length - 1;
      if (oldIndex === overIndex) return;
      orderedTarget = arrayMove(sourceIssues, oldIndex, Math.max(overIndex, 0));
      targetIndex = orderedTarget.findIndex((issue) => issue.id === activeIssue.id);
    } else {
      const byRank = recencyFor(targetState);
      orderedTarget = (byRank ? issues.filter((issue) => issue.stateId === targetState.id) : columnIssues(targetState)).filter(
        (issue) => issue.id !== activeIssue.id
      );
      const insertAt = overIssue && !byRank ? orderedTarget.findIndex((issue) => issue.id === overIssue.id) : orderedTarget.length;
      orderedTarget.splice(insertAt < 0 ? orderedTarget.length : insertAt, 0, activeIssue);
      targetIndex = orderedTarget.findIndex((issue) => issue.id === activeIssue.id);
    }

    sendMove(activeIssue, targetState.id, rankForPosition(orderedTarget, targetIndex));
  }

  const hiddenIds = new Set(prefs.hidden);
  const normalStates = states.filter((state) => state.category !== "canceled");
  const canceledStates = states.filter((state) => state.category === "canceled");
  const canceledCount = issues.filter((issue) => canceledStates.some((state) => state.id === issue.stateId)).length;
  const visibleNormal = normalStates.filter((state) => !hiddenIds.has(state.id));
  const renderedStates = showCanceled ? [...visibleNormal, ...canceledStates] : visibleNormal;
  const hiddenStates = normalStates.filter((state) => hiddenIds.has(state.id));
  const creatableStates = states.filter((state) => state.category !== "done" && state.category !== "canceled");
  const activeIssue = activeId ? issues.find((issue) => issue.id === activeId) : undefined;
  const menuState = menu ? states.find((state) => state.id === menu.stateId) : undefined;
  const isOverTarget = (stateId: string) => Boolean(activeIssue) && overStateId === stateId && activeIssue?.stateId !== stateId;

  return (
    <div className="board-page" data-test-id="board-page">
      <ProjectHeader project={project} active="board" />
      {moveCommand.error ? <p className="form-error">{moveCommand.error.message}</p> : null}
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={(event) => setActiveId(String(event.active.id))}
        onDragOver={(event) => setOverStateId(stateIdForOver(event.over))}
        onDragEnd={onDragEnd}
        onDragCancel={resetDrag}
      >
        <div
          className={showCanceled ? "board with-canceled" : "board"}
          data-test-id="board"
          style={{ gridTemplateColumns: `repeat(${Math.max(renderedStates.length, 1)}, minmax(240px, 1fr))` }}
        >
          {renderedStates.map((state) => {
            const stateIssues = columnIssues(state);
            return (
              <BoardColumn
                key={state.id}
                state={state}
                issues={stateIssues}
                over={isOverTarget(state.id)}
                menuOpen={menu?.stateId === state.id}
                canWrite={canWrite}
                onAdd={() => setNewIssueStateId(state.id)}
                onMenu={(anchor) => setMenu(menu?.stateId === state.id ? null : { stateId: state.id, anchor })}
              >
                {state.category === "canceled" ? (
                  <button className="btn ghost" type="button" data-test-id="board-canceled-collapse" onClick={() => setShowCanceled(false)}>
                    Hide canceled
                  </button>
                ) : null}
                {stateIssues.map((issue) => (
                  <SortableIssueCard key={issue.id} issue={issue} canWrite={canWrite} />
                ))}
              </BoardColumn>
            );
          })}
          {!showCanceled && canceledStates[0] ? (
            <CanceledToggle
              stateId={canceledStates[0].id}
              count={canceledCount}
              over={isOverTarget(canceledStates[0].id)}
              onClick={() => setShowCanceled(true)}
            />
          ) : null}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeIssue ? (
            <article className="card kc ghost" data-test-id="board-drag-overlay">
              <CardContent issue={activeIssue} />
            </article>
          ) : null}
        </DragOverlay>
      </DndContext>
      {hiddenStates.length > 0 ? (
        <div className="hidden-cols" data-test-id="board-hidden-columns">
          Hidden columns:
          {hiddenStates.map((state) => (
            <button key={state.id} type="button" data-test-id={`board-show-${slug(state.name)}`} onClick={() => showColumn(state.id)}>
              {state.name} · show
            </button>
          ))}
        </div>
      ) : null}
      <p className="hint">Grab any card and drop it on another column to change its status. Use + on a column to add an issue there.</p>
      {menu && menuState ? (
        <Popover anchor={menu.anchor} label={`${menuState.name} column options`} testId="board-menu" onClose={() => setMenu(null)}>
          <button
            type="button"
            role="menuitem"
            data-test-id="board-menu-hide"
            onClick={() => {
              if (menuState.category === "canceled") setShowCanceled(false);
              else hideColumn(menuState.id);
              setMenu(null);
            }}
          >
            Hide column
          </button>
          {menuState.category === "done" ? (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={prefs.doneByRecency}
              data-test-id="board-menu-recency"
              onClick={() => {
                toggleDoneRecency();
                setMenu(null);
              }}
            >
              Order completed by recency
              {prefs.doneByRecency ? (
                <span className="ck">
                  <CheckIcon />
                </span>
              ) : null}
            </button>
          ) : null}
        </Popover>
      ) : null}
      {newIssueStateId ? (
        <NewIssueDialog project={project} states={creatableStates} initialStateId={newIssueStateId} onClose={() => setNewIssueStateId(null)} />
      ) : null}
    </div>
  );
}
