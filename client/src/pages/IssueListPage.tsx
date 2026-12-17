import { useQuery } from "@tanstack/react-query";
import { priorities, type Priority } from "@veritygate/domain";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ulid } from "ulid";
import { getProject, listIssues, listProjectActors, type IssueSummary } from "../api";
import { ChecklistIcon, PlusIcon, SearchIcon } from "../components/Icons";
import { LabelChip } from "../components/LabelChip";
import { LabelManager } from "../components/LabelManager";
import { PriorityIcon } from "../components/PriorityIcon";
import { ProjectHeader } from "../components/ProjectHeader";
import { StatusIcon } from "../components/StatusIcon";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { formatDate } from "../lib/format";
import { useMe } from "../lib/session";

const groupCategoryOrder = ["review", "in_progress", "todo", "backlog", "done", "canceled"] as const;

function slug(name: string): string {
  return name.toLowerCase().replaceAll(" ", "-");
}

export function IssueListPage() {
  const { projectKey = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const me = useMe();
  const projectQuery = useQuery({ queryKey: ["project", projectKey], queryFn: () => getProject(projectKey) });
  const actorsQuery = useQuery({ queryKey: ["actors", projectKey], queryFn: () => listProjectActors(projectKey) });
  const filters = useMemo(
    () => ({
      q: searchParams.get("q") ?? "",
      stateId: searchParams.get("stateId") ?? "",
      labelId: searchParams.get("labelId") ?? "",
      priority: searchParams.get("priority") ?? "",
      assigneeId: searchParams.get("assigneeId") ?? ""
    }),
    [searchParams]
  );
  const issuesQuery = useQuery({
    queryKey: ["issues", projectKey, filters],
    queryFn: () => listIssues(projectKey, filters)
  });
  const allIssuesQuery = useQuery({ queryKey: ["issues", projectKey, "counts"], queryFn: () => listIssues(projectKey) });
  const quickAdd = useDomainCommand();
  const [title, setTitle] = useState("");
  const [selectedStateId, setSelectedStateId] = useState("");
  const [searchText, setSearchText] = useState(filters.q);

  const project = projectQuery.data;
  const states = useMemo(() => [...(project?.workflowStates ?? [])].sort((a, b) => a.position - b.position), [project]);
  const creatableStates = useMemo(
    () => states.filter((state) => state.category !== "done" && state.category !== "canceled"),
    [states]
  );
  const issues = useMemo(() => issuesQuery.data ?? [], [issuesQuery.data]);
  const allIssues = useMemo(() => allIssuesQuery.data ?? [], [allIssuesQuery.data]);

  useEffect(() => {
    const selectedFilter = filters.stateId ? creatableStates.find((state) => state.id === filters.stateId) : undefined;
    const todo = selectedFilter ?? creatableStates.find((state) => state.category === "todo");
    setSelectedStateId(todo?.id ?? creatableStates[0]?.id ?? "");
  }, [project?.id, creatableStates, filters.stateId]);

  useEffect(() => {
    setSearchText(filters.q);
  }, [filters.q]);

  if (!me.data) return null;

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setSearchParams(next, { replace: true });
  }

  function submitQuickAdd(event: FormEvent) {
    event.preventDefault();
    if (!project || !me.data || !title.trim() || !selectedStateId) return;
    quickAdd.mutate(
      {
        command: makeCommand("issue.create", {
          issueId: ulid(),
          projectId: project.id,
          stateId: selectedStateId,
          title: title.trim(),
          bodyMd: ""
        }),
        user: me.data,
        state: domainStateFrom({ user: me.data, projects: [project], workflowStates: states, issues })
      },
      { onSuccess: () => setTitle("") }
    );
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    updateParams({ q: searchText.trim() });
  }

  if (projectQuery.isLoading) return <div className="muted">Loading project…</div>;
  if (!project) return <div className="card empty">Project not found.</div>;

  const orderedStates = [...states].sort((left, right) => {
    const categoryOrder = groupCategoryOrder.indexOf(left.category) - groupCategoryOrder.indexOf(right.category);
    return categoryOrder || left.position - right.position;
  });
  const visibleStates = filters.stateId ? orderedStates.filter((state) => state.id === filters.stateId) : orderedStates;
  const groups = visibleStates.map((state) => ({ state, issues: issues.filter((issue) => issue.stateId === state.id) }));
  const hasFilter = Boolean(filters.q || filters.stateId || filters.labelId || filters.priority || filters.assigneeId);
  const firstKey = `${project.key}-1`;

  return (
    <div data-test-id="issue-list-page">
      <ProjectHeader project={project} active="list" />
      <LabelManager project={project} user={me.data} />

      <div className="filters" role="group" aria-label="Filter by status">
        <button
          type="button"
          className="chip"
          data-test-id="filter-all"
          aria-pressed={!filters.stateId}
          onClick={() => updateParams({ stateId: "" })}
        >
          All <span className="n">{allIssues.length}</span>
        </button>
        {states.map((state) => {
          const count = allIssues.filter((issue) => issue.stateId === state.id).length;
          return (
            <button
              type="button"
              key={state.id}
              className="chip"
              data-test-id={`filter-${slug(state.name)}`}
              aria-pressed={filters.stateId === state.id}
              onClick={() => updateParams({ stateId: state.id })}
            >
              <StatusIcon category={state.category} />
              {state.name} <span className="n">{count}</span>
            </button>
          );
        })}
      </div>

      <form className="searchbar" role="search" data-test-id="issue-filter-bar" onSubmit={submitSearch}>
        <input
          className="input"
          type="search"
          data-test-id="list-search"
          value={searchText}
          onChange={(event) => {
            setSearchText(event.target.value);
            updateParams({ q: event.target.value.trim() });
          }}
          placeholder="Search title or body"
          aria-label="Search issues"
        />
        <select
          className="input"
          data-test-id="filter-label"
          value={filters.labelId}
          onChange={(event) => updateParams({ labelId: event.target.value })}
          aria-label="Label filter"
        >
          <option value="">All labels</option>
          {project.labels.map((label) => (
            <option key={label.id} value={label.id}>
              {label.name}
            </option>
          ))}
        </select>
        <select
          className="input"
          data-test-id="filter-priority"
          value={filters.priority}
          onChange={(event) => updateParams({ priority: event.target.value })}
          aria-label="Priority filter"
        >
          <option value="">All priorities</option>
          {priorities.map((priority) => (
            <option key={priority} value={priority}>
              {priority === "none" ? "No priority" : priority}
            </option>
          ))}
        </select>
        <select
          className="input"
          data-test-id="filter-assignee"
          value={filters.assigneeId}
          onChange={(event) => updateParams({ assigneeId: event.target.value })}
          aria-label="Assignee filter"
        >
          <option value="">All assignees</option>
          <option value="unassigned">Unassigned</option>
          {(actorsQuery.data ?? []).map((actor) => (
            <option key={actor.id} value={actor.id}>
              {actor.name}
            </option>
          ))}
        </select>
        <button className="btn" type="submit" aria-label="Search">
          <SearchIcon />
          Search
        </button>
      </form>

      <form className="quick" onSubmit={submitQuickAdd}>
        <label className="sr-only" htmlFor="quick-add-title">
          New issue title
        </label>
        <input
          className="input"
          id="quick-add-title"
          data-test-id="quick-add-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Add an issue, press Enter"
          autoComplete="off"
        />
        <select
          className="input"
          data-test-id="quick-add-status"
          value={selectedStateId}
          onChange={(event) => setSelectedStateId(event.target.value)}
          aria-label="Status for the new issue"
        >
          {creatableStates.map((state) => (
            <option key={state.id} value={state.id}>
              {state.name}
            </option>
          ))}
        </select>
        <button className="btn" data-test-id="quick-add-submit" type="submit">
          <PlusIcon />
          Add
        </button>
      </form>
      {quickAdd.error ? <p className="form-error">{quickAdd.error.message}</p> : null}

      {allIssues.length === 0 ? (
        <section className="card empty" data-test-id="empty-project">
          <div className="kicker">// empty</div>
          <h2>No issues yet</h2>
          <p>
            Type a title above and press Enter. The first issue becomes <span className="mono">{firstKey}</span>.
          </p>
        </section>
      ) : issues.length === 0 ? (
        <section className="card empty" data-test-id="empty-filter">
          <h2>No issues match</h2>
          <p>{hasFilter ? "Change the search or filters, or add a new issue." : "Choose another status filter or add a new issue."}</p>
        </section>
      ) : (
        <div>
          {groups.map(({ state, issues: groupIssues }) => (
            <section className="group" key={state.id} data-test-id={`group-${slug(state.name)}`}>
              <div className={state.category === "review" ? "ghead review" : "ghead"}>
                <StatusIcon category={state.category} />
                {state.name}
                <span className="n">{groupIssues.length}</span>
                {state.category === "review" && groupIssues.length > 0 ? <span className="wait">waits for you</span> : null}
              </div>
              {groupIssues.length ? (
                <ul className="rows card">
                  {groupIssues.map((issue: IssueSummary) => (
                    <li key={issue.id}>
                      <Link className="row" data-test-id={`issue-row-${issue.key}`} to={`/issues/${issue.key}`}>
                        <StatusIcon category={issue.state?.category} />
                        <span className="mono muted">{issue.key}</span>
                        <span className="t">
                          {issue.title}
                          {issue.labels.length > 0 ? (
                            <span className="extra optional" style={{ marginLeft: 8 }}>
                              {issue.labels.map((label) => (
                                <LabelChip key={label.id} label={label} />
                              ))}
                            </span>
                          ) : null}
                        </span>
                        <span className="optional">
                          <PriorityIcon priority={issue.priority as Priority} />
                        </span>
                        {issue.checklist.total > 0 ? (
                          <span className="prog mono">
                            <ChecklistIcon />
                            {issue.checklist.checked}/{issue.checklist.total}
                          </span>
                        ) : (
                          <span className="optional" />
                        )}
                        <span className="d mono">{formatDate(issue.updatedAt)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="card empty" style={{ padding: 28 }}>
                  <p>No issues in {state.name}.</p>
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
