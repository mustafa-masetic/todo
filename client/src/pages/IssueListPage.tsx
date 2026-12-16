import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ulid } from "ulid";
import { getProject, listIssues, type IssueSummary } from "../api";
import { ProjectHeader } from "../components/ProjectHeader";
import { StatusIcon } from "../components/StatusIcon";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { useMe } from "../lib/session";

const groupCategoryOrder = ["review", "in_progress", "todo", "backlog", "done", "canceled"] as const;

function dateOnly(iso: string): string {
  return iso.slice(0, 10);
}

export function IssueListPage() {
  const { projectKey = "" } = useParams();
  const me = useMe();
  const projectQuery = useQuery({ queryKey: ["project", projectKey], queryFn: () => getProject(projectKey) });
  const issuesQuery = useQuery({ queryKey: ["issues", projectKey], queryFn: () => listIssues(projectKey) });
  const quickAdd = useDomainCommand();
  const [title, setTitle] = useState("");
  const [selectedStateId, setSelectedStateId] = useState("");
  const [filterStateId, setFilterStateId] = useState("all");

  const project = projectQuery.data;
  const states = useMemo(() => [...(project?.workflowStates ?? [])].sort((a, b) => a.position - b.position), [project]);
  const creatableStates = useMemo(
    () => states.filter((state) => state.category !== "done" && state.category !== "canceled"),
    [states]
  );
  const issues = useMemo(() => issuesQuery.data ?? [], [issuesQuery.data]);

  useEffect(() => {
    const todo = creatableStates.find((state) => state.category === "todo");
    setSelectedStateId(todo?.id ?? creatableStates[0]?.id ?? "");
  }, [project?.id, creatableStates]);

  if (!me.data) return null;

  function submitQuickAdd(event: FormEvent) {
    event.preventDefault();
    if (!project || !me.data || !title.trim() || !selectedStateId) return;
    const command = makeCommand("issue.create", {
      issueId: ulid(),
      projectId: project.id,
      stateId: selectedStateId,
      title: title.trim(),
      bodyMd: ""
    });
    quickAdd.mutate(
      {
        command,
        user: me.data,
        state: domainStateFrom({
          user: me.data,
          projects: [project],
          workflowStates: states,
          issues
        })
      },
      { onSuccess: () => setTitle("") }
    );
  }

  if (projectQuery.isLoading) return <div className="content-wide muted">Loading project…</div>;
  if (!project) return <div className="content-wide empty-state">Project not found.</div>;

  const filteredIssues = filterStateId === "all" ? issues : issues.filter((issue) => issue.stateId === filterStateId);
  const orderedStates = [...states].sort((left, right) => {
    const categoryOrder =
      groupCategoryOrder.indexOf(left.category) - groupCategoryOrder.indexOf(right.category);
    return categoryOrder || left.position - right.position;
  });
  const groups = orderedStates
    .map((state) => ({ state, issues: filteredIssues.filter((issue) => issue.stateId === state.id) }))
    .filter((group) => group.issues.length > 0);
  const firstKey = `${project.key}-1`;

  return (
    <div className="content-wide" data-test-id="issue-list-page">
      <ProjectHeader project={project} active="list" />

      <div className="filter-row" aria-label="Status filters">
        <button
          type="button"
          className={filterStateId === "all" ? "filter-chip active" : "filter-chip"}
          data-test-id="filter-all"
          onClick={() => setFilterStateId("all")}
        >
          All <span>{issues.length}</span>
        </button>
        {states.map((state) => {
          const count = issues.filter((issue) => issue.stateId === state.id).length;
          return (
            <button
              type="button"
              key={state.id}
              className={filterStateId === state.id ? "filter-chip active" : "filter-chip"}
              data-test-id={`filter-${state.name.toLowerCase().replaceAll(" ", "-")}`}
              onClick={() => setFilterStateId(state.id)}
            >
              <StatusIcon category={state.category} /> {state.name} <span>{count}</span>
            </button>
          );
        })}
      </div>

      <form className="quick-add" onSubmit={submitQuickAdd}>
        <input
          data-test-id="quick-add-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Add an issue by title"
          aria-label="Issue title"
        />
        <select
          data-test-id="quick-add-status"
          value={selectedStateId}
          onChange={(event) => setSelectedStateId(event.target.value)}
          aria-label="Initial status"
        >
          {creatableStates.map((state) => (
            <option key={state.id} value={state.id}>
              {state.name}
            </option>
          ))}
        </select>
        <button className="button button-primary" data-test-id="quick-add-submit" type="submit" disabled={!title.trim() || quickAdd.isPending}>
          Add
        </button>
      </form>
      {quickAdd.error ? <p className="form-error">{quickAdd.error.message}</p> : null}

      {issues.length === 0 ? (
        <section className="empty-state" data-test-id="empty-project">
          <h2>No issues yet</h2>
          <p>The first one becomes {firstKey}. Use quick add above to create it.</p>
        </section>
      ) : groups.length === 0 ? (
        <section className="empty-state" data-test-id="empty-filter">
          <h2>No issues in this status</h2>
          <p>Choose another status filter or add a new issue.</p>
        </section>
      ) : (
        <div className="issue-groups">
          {groups.map(({ state, issues: groupIssues }) => (
            <section className="issue-group" key={state.id} data-test-id={`group-${state.name.toLowerCase().replaceAll(" ", "-")}`}>
              <header className="issue-group-header">
                <StatusIcon category={state.category} />
                <h2>{state.name}</h2>
                <span className="count">{groupIssues.length}</span>
                {state.category === "review" ? <span className="waits-pill">waits for you</span> : null}
              </header>
              <div className="issue-rows">
                {groupIssues.map((issue: IssueSummary) => (
                  <Link className="issue-row" data-test-id={`issue-row-${issue.key}`} key={issue.id} to={`/issues/${issue.key}`}>
                    <StatusIcon category={issue.state?.category} />
                    <span className="issue-key">{issue.key}</span>
                    <span className="issue-title">{issue.title}</span>
                    {issue.checklist.total > 0 ? (
                      <span className="checklist-progress">
                        {issue.checklist.checked}/{issue.checklist.total}
                      </span>
                    ) : (
                      <span className="checklist-progress empty" />
                    )}
                    <span className="issue-date">{dateOnly(issue.updatedAt)}</span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
