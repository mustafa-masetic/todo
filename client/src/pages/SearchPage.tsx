import { useQuery } from "@tanstack/react-query";
import { priorities, workflowCategories, type WorkflowCategory } from "@veritygate/domain";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { listActors, listLabels, listProjects, searchIssues } from "../api";
import { LabelChip } from "../components/LabelChip";
import { PriorityIcon } from "../components/PriorityIcon";
import { StatusIcon } from "../components/StatusIcon";
import { formatDate } from "../lib/format";

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(
    () => ({
      q: searchParams.get("q") ?? "",
      projectKey: searchParams.get("projectKey") ?? "",
      category: (searchParams.get("category") ?? "") as WorkflowCategory | "",
      labelId: searchParams.get("labelId") ?? "",
      priority: searchParams.get("priority") ?? "",
      assigneeId: searchParams.get("assigneeId") ?? ""
    }),
    [searchParams]
  );
  const issuesQuery = useQuery({ queryKey: ["search", filters], queryFn: () => searchIssues(filters) });
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: listProjects });
  const labelsQuery = useQuery({ queryKey: ["labels"], queryFn: listLabels });
  const actorsQuery = useQuery({ queryKey: ["actors"], queryFn: listActors });

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setSearchParams(next, { replace: true });
  }

  const issues = issuesQuery.data ?? [];

  return (
    <div data-test-id="search-page">
      <div className="head">
        <div>
          <div className="kicker">// search</div>
          <h1>Search issues</h1>
        </div>
      </div>
      <form className="ftools" role="search" data-test-id="global-search-form" onSubmit={(event) => event.preventDefault()}>
        <input
          className="input"
          type="search"
          data-test-id="global-search-input"
          placeholder="Search titles and bodies"
          aria-label="Search issues"
          value={filters.q}
          onChange={(event) => updateParams({ q: event.target.value })}
          autoFocus
        />
        <select className="input" data-test-id="search-project-filter" value={filters.projectKey} onChange={(event) => updateParams({ projectKey: event.target.value })} aria-label="Project filter">
          <option value="">All projects</option>
          {(projectsQuery.data ?? []).map((project) => (
            <option key={project.id} value={project.key}>
              {project.name}
            </option>
          ))}
        </select>
        <select className="input" data-test-id="search-status-filter" value={filters.category} onChange={(event) => updateParams({ category: event.target.value })} aria-label="Status filter">
          <option value="">All statuses</option>
          {workflowCategories.map((category) => (
            <option key={category} value={category}>
              {category.replace("_", " ")}
            </option>
          ))}
        </select>
        <select className="input" data-test-id="search-label-filter" value={filters.labelId} onChange={(event) => updateParams({ labelId: event.target.value })} aria-label="Label filter">
          <option value="">All labels</option>
          {(labelsQuery.data ?? []).map((label) => (
            <option key={label.id} value={label.id}>
              {label.projectKey} · {label.name}
            </option>
          ))}
        </select>
        <select className="input" data-test-id="search-priority-filter" value={filters.priority} onChange={(event) => updateParams({ priority: event.target.value })} aria-label="Priority filter">
          <option value="">All priorities</option>
          {priorities.map((priority) => (
            <option key={priority} value={priority}>
              {priority === "none" ? "No priority" : priority}
            </option>
          ))}
        </select>
        <select className="input" data-test-id="search-assignee-filter" value={filters.assigneeId} onChange={(event) => updateParams({ assigneeId: event.target.value })} aria-label="Assignee filter">
          <option value="">All assignees</option>
          <option value="unassigned">Unassigned</option>
          {(actorsQuery.data ?? []).map((actor) => (
            <option key={actor.id} value={actor.id}>
              {actor.name}
            </option>
          ))}
        </select>
      </form>

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Key</th>
              <th>Title</th>
              <th>Project</th>
              <th>Status</th>
              <th>Labels</th>
              <th>Priority</th>
              <th>Assignee</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            {issues.map((issue) => (
              <tr key={issue.id} data-test-id={`search-result-${issue.key}`}>
                <td className="mono muted">
                  <Link to={`/issues/${issue.key}`}>{issue.key}</Link>
                </td>
                <td className="t">{issue.title}</td>
                <td>{issue.projectName}</td>
                <td>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <StatusIcon category={issue.state?.category} />
                    {issue.state?.name ?? "Unknown"}
                  </span>
                </td>
                <td>
                  <span className="prop-value-labels">
                    {issue.labels.map((label) => (
                      <LabelChip key={label.id} label={label} />
                    ))}
                  </span>
                </td>
                <td>
                  <PriorityIcon priority={issue.priority} />
                </td>
                <td>{issue.assignee?.name ?? <span className="muted">Unassigned</span>}</td>
                <td className="mono muted">{formatDate(issue.updatedAt)}</td>
              </tr>
            ))}
            {!issuesQuery.isLoading && issues.length === 0 ? (
              <tr>
                <td colSpan={8} className="muted" data-test-id="search-empty">
                  No issues match.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="hint">Filters combine and live in the URL, so this view can be bookmarked.</p>
    </div>
  );
}
