import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { canManageGlobal, workflowCategories, type Role, type WorkflowCategory } from "@veritygate/domain";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  createUser,
  getDashboardIssues,
  getDashboardOverview,
  getDashboardProjects,
  getDashboardUsers,
  listProjects,
  type DashboardProject,
  type IssueSummary
} from "../api";
import { ConfirmDeleteDialog } from "../components/ConfirmDeleteDialog";
import { PlusIcon, TrashIcon } from "../components/Icons";
import { PriorityIcon } from "../components/PriorityIcon";
import { StatusIcon } from "../components/StatusIcon";
import { makeCommand, useDomainCommand } from "../lib/commands";
import { formatDate, formatDateTime, initials, roleLabel } from "../lib/format";
import { actorContextFromUser, useMe } from "../lib/session";

const userRoles: Role[] = ["owner", "member", "viewer"];

function DashboardHead({ active, action }: { active: string; action?: ReactNode }) {
  const tabs = [
    ["/dashboard", "Overview", "overview"],
    ["/dashboard/users", "Users", "users"],
    ["/dashboard/projects", "Projects", "projects"],
    ["/dashboard/issues", "Issues", "issues"]
  ] as const;
  return (
    <>
      <div className="head">
        <div>
          <div className="kicker">// dashboard</div>
          <h1>Dashboard</h1>
        </div>
        {action}
      </div>
      <nav className="tabs" aria-label="Dashboard sections">
        {tabs.map(([href, label, key]) => (
          <Link key={key} to={href} data-test-id={`dashboard-tab-${key}`} aria-current={active === key ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
    </>
  );
}

function OverviewTab() {
  const overviewQuery = useQuery({ queryKey: ["dashboard", "overview"], queryFn: getDashboardOverview });
  if (overviewQuery.isLoading) return <p className="muted">Loading overview…</p>;
  if (!overviewQuery.data) return <div className="card empty">Overview unavailable.</div>;
  const { counts, latest } = overviewQuery.data;
  const kpis = [
    ["/dashboard/users", counts.activeUsers, "active users", ""],
    ["/dashboard/projects", counts.projects, "projects", ""],
    ["/dashboard/issues", counts.openIssues, "open issues", ""],
    ["/dashboard/issues", counts.inReview, "in review", "rv"],
    ["/dashboard", counts.changesToday, "changes today", ""]
  ] as const;

  return (
    <div data-test-id="dashboard-overview">
      <div className="kpis">
        {kpis.map(([href, value, label, tone]) => (
          <Link className={`card kpi ${tone}`} key={label} to={href}>
            <span className="v">{value}</span>
            <span className="l">{label}</span>
          </Link>
        ))}
      </div>
      <div className="card">
        <h3>Recent changes</h3>
        <ul className="chg" data-test-id="recent-changes">
          {latest.map((entry) => (
            <li key={entry.id}>
              <span className="avatar">{initials(entry.actorName)}</span>
              <span>
                <b>{entry.actorName}</b> {typeof entry.payload.text === "string" ? entry.payload.text : entry.command}
              </span>
              <time dateTime={entry.at}>{formatDateTime(entry.at)}</time>
            </li>
          ))}
        </ul>
      </div>
      <p className="hint">Every change has an author, human or agent. This list reads the same change log that issue history uses.</p>
    </div>
  );
}

function NewUserDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("member");
  const mutation = useMutation({
    mutationFn: createUser,
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      onClose();
    }
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate({ name, email, password, role });
  }

  return (
    <div className="modal-backdrop" data-test-id="new-user-dialog">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="new-user-title">
        <form className="modal-form" onSubmit={submit}>
          <div>
            <div className="kicker">// new user</div>
            <h2 id="new-user-title">Create a user</h2>
          </div>
          <label className="field">
            <span>Name</span>
            <input className="input" data-test-id="new-user-name" value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" autoFocus required />
          </label>
          <label className="field">
            <span>Email</span>
            <input className="input" data-test-id="new-user-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="off" required />
          </label>
          <div className="keyrow">
            <label className="field">
              <span>Global role</span>
              <select className="input" data-test-id="new-user-role" value={role} onChange={(event) => setRole(event.target.value as Role)}>
                {userRoles.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {roleLabel(candidate)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Initial password</span>
              <input className="input" data-test-id="new-user-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required />
            </label>
          </div>
          <p className="hint" style={{ margin: 0 }}>
            Share the initial password yourself. The user changes it after the first sign-in.
          </p>
          {mutation.error ? <p className="form-error">{mutation.error.message}</p> : null}
          <div className="bar">
            <button className="btn" type="button" data-test-id="new-user-cancel" onClick={onClose}>
              Cancel
            </button>
            <button className="btn primary" type="submit" data-test-id="create-user-submit" disabled={mutation.isPending}>
              Create user
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function UsersTab() {
  const me = useMe();
  const usersQuery = useQuery({ queryKey: ["dashboard", "users"], queryFn: getDashboardUsers });
  const command = useDomainCommand();
  const [newUserOpen, setNewUserOpen] = useState(false);

  return (
    <div data-test-id="dashboard-users">
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
        <button className="btn primary" type="button" data-test-id="new-user-button" onClick={() => setNewUserOpen(true)}>
          <PlusIcon />
          New user
        </button>
      </div>
      {usersQuery.isLoading ? <p className="muted">Loading users…</p> : null}
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="tbl">
          <thead>
            <tr>
              <th>User</th>
              <th>Global role</th>
              <th>Status</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(usersQuery.data ?? []).map((user) => (
              <tr key={user.id} data-test-id={`user-row-${user.id}`}>
                <td>
                  <div className="who2">
                    <span className="avatar">{initials(user.name)}</span>
                    <div>
                      <b>{user.name}</b>
                      <span>{user.email}</span>
                    </div>
                  </div>
                </td>
                <td>
                  <select
                    className="input"
                    data-test-id={`user-role-${user.id}`}
                    value={user.globalRole ?? "member"}
                    disabled={command.isPending}
                    onChange={(event) =>
                      command.mutate({ command: makeCommand("user.setGlobalRole", { actorId: user.id, role: event.target.value }) })
                    }
                    aria-label={`Global role for ${user.name}`}
                  >
                    {userRoles.map((role) => (
                      <option key={role} value={role}>
                        {roleLabel(role)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>{user.active ? <span className="pill">active</span> : <span className="pill">deactivated</span>}</td>
                <td className="mono muted">{formatDate(user.createdAt)}</td>
                <td style={{ textAlign: "right" }}>
                  {me.data?.id === user.id ? (
                    <span className="muted" style={{ fontSize: 13 }}>
                      You
                    </span>
                  ) : (
                    <button
                      className={user.active ? "btn ghost danger" : "btn ghost"}
                      type="button"
                      data-test-id={`user-active-${user.id}`}
                      onClick={() => command.mutate({ command: makeCommand("user.setActive", { actorId: user.id, active: !user.active }) })}
                    >
                      {user.active ? "Deactivate" : "Reactivate"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {command.error ? <p className="form-error">{command.error.message}</p> : null}
      <p className="hint">There is no public sign-up. Only owners create accounts here; a deactivated user cannot sign in and keeps their history.</p>
      {newUserOpen ? <NewUserDialog onClose={() => setNewUserOpen(false)} /> : null}
    </div>
  );
}

function ProjectsTab() {
  const projectsQuery = useQuery({ queryKey: ["dashboard", "projects"], queryFn: getDashboardProjects });
  const command = useDomainCommand();
  const [deleteTarget, setDeleteTarget] = useState<DashboardProject | null>(null);

  async function confirmDelete(project: DashboardProject) {
    await command.mutateAsync({ command: makeCommand("project.delete", { projectId: project.id }) });
  }

  return (
    <div data-test-id="dashboard-projects">
      {projectsQuery.isLoading ? <p className="muted">Loading projects…</p> : null}
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Project</th>
              <th>Open / all issues</th>
              <th>Members</th>
              <th>Created</th>
              <th>Last change</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(projectsQuery.data ?? []).map((project) => (
              <tr key={project.id} data-test-id={`dashboard-project-${project.key}`}>
                <td>
                  <div>
                    <span className="mono muted">{project.key}</span> <Link to={`/projects/${project.key}`}><b>{project.name}</b></Link>
                  </div>
                </td>
                <td className="mono">
                  {project.openIssues} / {project.totalIssues}
                </td>
                <td className="mono">{project.memberCount}</td>
                <td className="mono muted">{formatDate(project.createdAt)}</td>
                <td className="mono muted">{project.lastChangeAt ? formatDateTime(project.lastChangeAt) : "—"}</td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <Link className="btn ghost" to={`/projects/${project.key}/members`}>
                    Members
                  </Link>
                  <button className="btn ghost danger" type="button" data-test-id={`project-delete-${project.key}`} onClick={() => setDeleteTarget(project)}>
                    <TrashIcon />
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {!projectsQuery.isLoading && (projectsQuery.data ?? []).length === 0 ? (
              <tr>
                <td colSpan={6} className="muted">
                  No projects.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {command.error ? <p className="form-error">{command.error.message}</p> : null}
      <p className="hint">Deleting a project deletes its issues, comments, memberships and attachments.</p>
      {deleteTarget ? (
        <ConfirmDeleteDialog
          kind="project"
          title={`Delete ${deleteTarget.name}?`}
          text={`This deletes the project, its ${deleteTarget.totalIssues} issue${deleteTarget.totalIssues === 1 ? "" : "s"}, their comments and ${deleteTarget.memberCount} memberships.`}
          typeKey={deleteTarget.key}
          buttonLabel="Delete project"
          onConfirm={() => confirmDelete(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}

function IssuesTab() {
  const [searchParams, setSearchParams] = useSearchParams();
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: listProjects });
  const filters = useMemo(
    () => ({
      q: searchParams.get("q") ?? "",
      projectKey: searchParams.get("projectKey") ?? "",
      category: (searchParams.get("category") ?? "") as WorkflowCategory | ""
    }),
    [searchParams]
  );
  const issuesQuery = useQuery({ queryKey: ["dashboard", "issues", filters], queryFn: () => getDashboardIssues(filters) });
  const command = useDomainCommand();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const issues = issuesQuery.data ?? [];
  const selectedIssues = issues.filter((issue) => selected.has(issue.id));
  const allShownSelected = issues.length > 0 && issues.every((issue) => selected.has(issue.id));

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setSearchParams(next, { replace: true });
  }

  function toggleSelected(issue: IssueSummary, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(issue.id);
    else next.delete(issue.id);
    setSelected(next);
  }

  function toggleAll(checked: boolean) {
    const next = new Set(selected);
    for (const issue of issues) {
      if (checked) next.add(issue.id);
      else next.delete(issue.id);
    }
    setSelected(next);
  }

  async function confirmBulkDelete() {
    for (const issue of selectedIssues) {
      await command.mutateAsync({ command: makeCommand("issue.delete", { issueId: issue.id }) });
    }
    setSelected(new Set());
  }

  return (
    <div data-test-id="dashboard-issues">
      <form className="ftools" role="search" data-test-id="dashboard-issue-filters" onSubmit={(event) => event.preventDefault()}>
        <input
          className="input"
          type="search"
          data-test-id="dashboard-issue-search"
          placeholder="Search title or body"
          value={filters.q}
          onChange={(event) => updateParams({ q: event.target.value })}
          aria-label="Search issues"
        />
        <select className="input" data-test-id="dashboard-project-filter" value={filters.projectKey} onChange={(event) => updateParams({ projectKey: event.target.value })} aria-label="Project">
          <option value="">All projects</option>
          {(projectsQuery.data ?? []).map((project) => (
            <option key={project.id} value={project.key}>
              {project.name}
            </option>
          ))}
        </select>
        <select className="input" data-test-id="dashboard-status-filter" value={filters.category} onChange={(event) => updateParams({ category: event.target.value })} aria-label="Status">
          <option value="">All statuses</option>
          {workflowCategories.map((category) => (
            <option key={category} value={category}>
              {category.replace("_", " ")}
            </option>
          ))}
        </select>
      </form>
      <div className="card" style={{ overflowX: "auto" }}>
        {selected.size ? (
          <div className="bulk" data-test-id="bulk-bar">
            <b>{selected.size} selected</b>
            <button className="btn ghost" type="button" onClick={() => setSelected(new Set())}>
              Clear
            </button>
            <span className="sp" />
            <button className="btn dangerfill" type="button" data-test-id="bulk-delete" onClick={() => setBulkDeleteOpen(true)}>
              <TrashIcon />
              Delete selected
            </button>
          </div>
        ) : null}
        <table className="tbl">
          <thead>
            <tr>
              <th style={{ width: 44 }}>
                <input type="checkbox" data-test-id="select-all-issues" checked={allShownSelected} onChange={(event) => toggleAll(event.target.checked)} aria-label="Select all shown" />
              </th>
              <th>Key</th>
              <th>Title</th>
              <th>Project</th>
              <th>Status</th>
              <th>Priority</th>
              <th>Created by</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            {issues.map((issue) => (
              <tr key={issue.id} data-test-id={`dashboard-issue-${issue.key}`}>
                <td>
                  <input type="checkbox" data-test-id={`select-issue-${issue.key}`} checked={selected.has(issue.id)} onChange={(event) => toggleSelected(issue, event.target.checked)} aria-label={`Select ${issue.key}`} />
                </td>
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
                  <PriorityIcon priority={issue.priority} />
                </td>
                <td className="muted">{issue.createdByName}</td>
                <td className="mono muted">{formatDate(issue.updatedAt)}</td>
              </tr>
            ))}
            {!issuesQuery.isLoading && issues.length === 0 ? (
              <tr>
                <td colSpan={8} className="muted">
                  No issues match.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {command.error ? <p className="form-error">{command.error.message}</p> : null}
      <p className="hint">
        {issues.length} issues shown. Select across projects and delete in one go.
      </p>
      {bulkDeleteOpen ? (
        <ConfirmDeleteDialog
          kind="issues"
          title={`Delete ${selectedIssues.length} issue${selectedIssues.length === 1 ? "" : "s"}?`}
          text="These issues and their comments are deleted:"
          items={selectedIssues.map((issue) => (
            <span key={issue.id}>
              <span className="mono">{issue.key}</span> {issue.title}
            </span>
          ))}
          buttonLabel={`Delete ${selectedIssues.length} issue${selectedIssues.length === 1 ? "" : "s"}`}
          onConfirm={confirmBulkDelete}
          onClose={() => setBulkDeleteOpen(false)}
        />
      ) : null}
    </div>
  );
}

export function DashboardPage({ section }: { section: "overview" | "users" | "projects" | "issues" }) {
  const me = useMe();
  if (!me.data) return null;
  if (!canManageGlobal(actorContextFromUser(me.data))) {
    return <div className="card empty" data-test-id="dashboard-forbidden"><h2>Owners only</h2><p>The dashboard is available to global owners.</p></div>;
  }

  return (
    <div data-test-id="dashboard-page">
      <DashboardHead active={section} />
      {section === "overview" ? <OverviewTab /> : null}
      {section === "users" ? <UsersTab /> : null}
      {section === "projects" ? <ProjectsTab /> : null}
      {section === "issues" ? <IssuesTab /> : null}
    </div>
  );
}
