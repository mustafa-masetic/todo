import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ulid } from "ulid";
import {
  getIssue,
  getIssueHistory,
  listIssues,
  listProjectActors,
  type HistoryEntry
} from "../api";
import { Markdown } from "../components/Markdown";
import { StatusIcon } from "../components/StatusIcon";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { useMe } from "../lib/session";

function dateOnly(iso: string): string {
  return iso.slice(0, 10);
}

function historyLine(entry: HistoryEntry): string {
  const text = entry.payload.text;
  if (typeof text === "string" && text.length > 0) return text;
  switch (entry.command) {
    case "issue.create":
      return "created it";
    case "issue.rename":
      return "renamed it";
    case "issue.editBody":
      return "edited the body";
    case "issue.move":
      return "moved it";
    case "issue.assign":
      return "changed the assignee";
    case "comment.add":
      return "commented";
    default:
      return entry.command;
  }
}

export function IssueDetailPage() {
  const { issueKey = "" } = useParams();
  const me = useMe();
  const issueQuery = useQuery({ queryKey: ["issue", issueKey], queryFn: () => getIssue(issueKey) });
  const historyQuery = useQuery({ queryKey: ["history", issueKey], queryFn: () => getIssueHistory(issueKey) });
  const issue = issueQuery.data;
  const projectKey = issue?.projectKey ?? "";
  const projectIssuesQuery = useQuery({
    queryKey: ["issues", projectKey],
    queryFn: () => listIssues(projectKey),
    enabled: Boolean(projectKey)
  });
  const actorsQuery = useQuery({
    queryKey: ["actors", projectKey],
    queryFn: () => listProjectActors(projectKey),
    enabled: Boolean(projectKey)
  });
  const commandMutation = useDomainCommand();
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [commentBody, setCommentBody] = useState("");

  useEffect(() => {
    if (!issue) return;
    setDraftTitle(issue.title);
    setDraftBody(issue.bodyMd);
  }, [issue?.id]);

  const state = useMemo(() => {
    if (!issue || !me.data) return null;
    const issues = projectIssuesQuery.data && projectIssuesQuery.data.length > 0 ? projectIssuesQuery.data : [issue];
    return domainStateFrom({
      user: me.data,
      actors: actorsQuery.data,
      projects: [issue.project],
      workflowStates: issue.workflowStates,
      issues,
      comments: issue.comments
    });
  }, [actorsQuery.data, issue, me.data, projectIssuesQuery.data]);

  if (!me.data) return null;
  if (issueQuery.isLoading) return <div className="content-narrow muted">Loading issue…</div>;
  if (!issue || !state) return <div className="content-narrow empty-state">Issue not found.</div>;

  const currentState = issue.workflowStates.find((workflowState) => workflowState.id === issue.stateId) ?? issue.state;
  const history = historyQuery.data ?? [];
  const canToggle = !commandMutation.isPending && !issueQuery.isFetching;

  function mutateIssue(command: unknown) {
    if (!me.data || !state) return;
    commandMutation.mutate({ command, state, user: me.data });
  }

  function toggleChecklist(itemIndex: number) {
    if (!issue) return;
    mutateIssue(
      makeCommand("issue.toggleChecklistItem", { issueId: issue.id, itemIndex }, issue.version)
    );
  }

  async function saveEdit() {
    if (!issue || !me.data || !state) return;
    let version = issue.version;
    let workingState = state;
    try {
      if (draftTitle.trim() !== issue.title) {
        const response = await commandMutation.mutateAsync({
          command: makeCommand("issue.rename", { issueId: issue.id, title: draftTitle.trim() }, version),
          state: workingState,
          user: me.data
        });
        version = typeof response.payload.version === "number" ? response.payload.version : version + 1;
        workingState = {
          ...workingState,
          issues: workingState.issues.map((candidate) =>
            candidate.id === issue.id ? { ...candidate, title: draftTitle.trim(), version } : candidate
          )
        };
      }
      if (draftBody !== issue.bodyMd) {
        await commandMutation.mutateAsync({
          command: makeCommand("issue.editBody", { issueId: issue.id, bodyMd: draftBody }, version),
          state: workingState,
          user: me.data
        });
      }
      setEditing(false);
    } catch (saveError) {
      void saveError;
    }
  }

  function changeStatus(stateId: string) {
    if (!issue) return;
    const targetIssues = (projectIssuesQuery.data ?? [issue]).filter(
      (candidate) => candidate.stateId === stateId && candidate.id !== issue.id
    );
    const rank = targetIssues.length === 0 ? 1024 : Math.max(...targetIssues.map((candidate) => candidate.rank)) + 1024;
    mutateIssue(makeCommand("issue.move", { issueId: issue.id, stateId, rank }, issue.version));
  }

  function changeAssignee(assigneeActorId: string) {
    if (!issue) return;
    mutateIssue(
      makeCommand(
        "issue.assign",
        { issueId: issue.id, assigneeActorId: assigneeActorId || null },
        issue.version
      )
    );
  }

  function submitComment(event: FormEvent) {
    event.preventDefault();
    if (!issue || !commentBody.trim() || !me.data || !state) return;
    commandMutation.mutate(
      {
        command: makeCommand("comment.add", { commentId: ulid(), issueId: issue.id, bodyMd: commentBody.trim() }),
        state,
        user: me.data
      },
      { onSuccess: () => setCommentBody("") }
    );
  }

  return (
    <div className="content-wide" data-test-id="issue-detail-page">
      <div className="breadcrumb-row">
        <Link to={`/projects/${issue.projectKey}`} className="text-link">
          {issue.projectKey}
        </Link>
        <span className="muted">/</span>
        <span className="issue-key">{issue.key}</span>
      </div>

      <div className="issue-detail-grid">
        <article className="issue-main-card">
          {editing ? (
            <div className="form-stack" data-test-id="issue-edit-form">
              <label className="field">
                <span>Title</span>
                <input data-test-id="issue-title-input" value={draftTitle} onChange={(event) => setDraftTitle(event.target.value)} />
              </label>
              <label className="field">
                <span>Body</span>
                <textarea
                  data-test-id="issue-body-input"
                  value={draftBody}
                  onChange={(event) => setDraftBody(event.target.value)}
                  rows={14}
                />
              </label>
              {commandMutation.error ? <p className="form-error">{commandMutation.error.message}</p> : null}
              <div className="button-row">
                <button className="button button-secondary" type="button" data-test-id="cancel-edit" onClick={() => setEditing(false)}>
                  Cancel
                </button>
                <button
                  className="button button-primary"
                  type="button"
                  data-test-id="save-edit"
                  disabled={!draftTitle.trim() || commandMutation.isPending}
                  onClick={() => void saveEdit()}
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="issue-title-row">
                <h1 data-test-id="issue-title">{issue.title}</h1>
                <button className="button button-secondary" type="button" data-test-id="edit-issue" onClick={() => setEditing(true)}>
                  Edit
                </button>
              </div>
              {issue.bodyMd ? (
                <Markdown body={issue.bodyMd} onChecklistToggle={canToggle ? toggleChecklist : undefined} />
              ) : (
                <p className="muted" data-test-id="empty-body">
                  No description yet. Use Edit to write markdown and checklist items.
                </p>
              )}
              {commandMutation.error ? <p className="form-error">{commandMutation.error.message}</p> : null}
            </>
          )}
        </article>

        <aside className="issue-side-panel" data-test-id="issue-side-panel">
          <div className="side-field">
            <span className="kicker">// status</span>
            <div className="status-control-line">
              <StatusIcon category={currentState?.category} />
              <select
                data-test-id="status-select"
                value={issue.stateId}
                disabled={!canToggle}
                onChange={(event) => changeStatus(event.target.value)}
              >
                {issue.workflowStates.map((workflowState) => (
                  <option key={workflowState.id} value={workflowState.id}>
                    {workflowState.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="side-field">
            <span className="kicker">// assignee</span>
            <select
              data-test-id="assignee-select"
              value={issue.assigneeActorId ?? ""}
              disabled={!canToggle}
              onChange={(event) => changeAssignee(event.target.value)}
            >
              <option value="">Unassigned</option>
              {(actorsQuery.data ?? []).map((actor) => (
                <option key={actor.id} value={actor.id}>
                  {actor.name}
                </option>
              ))}
            </select>
          </div>
          <div className="side-field">
            <span className="kicker">// checklist</span>
            <span className="side-value mono" data-test-id="checklist-progress">
              {issue.checklist.checked}/{issue.checklist.total}
            </span>
          </div>
          <div className="side-field">
            <span className="kicker">// project</span>
            <Link className="text-link" to={`/projects/${issue.projectKey}`}>
              {issue.project.name}
            </Link>
          </div>
          <div className="side-field">
            <span className="kicker">// created</span>
            <span className="side-value mono">{dateOnly(issue.createdAt)}</span>
          </div>
        </aside>
      </div>

      <div className="issue-lower-grid">
        <section className="comments-card" data-test-id="comments-section">
          <div className="section-heading">
            <span className="kicker">// comments</span>
            <h2>Comments</h2>
          </div>
          {issue.comments.length === 0 ? <p className="muted">No comments yet.</p> : null}
          <div className="comment-list">
            {issue.comments.map((comment) => (
              <article className="comment" key={comment.id} data-test-id={`comment-${comment.id}`}>
                <header>
                  <span className="avatar" aria-hidden="true">
                    {comment.actorName.slice(0, 1).toUpperCase()}
                  </span>
                  <strong>{comment.actorName}</strong>
                  <span className="mono muted">{dateOnly(comment.createdAt)}</span>
                </header>
                <Markdown body={comment.bodyMd} compact />
              </article>
            ))}
          </div>
          <form className="comment-composer" onSubmit={submitComment}>
            <textarea
              data-test-id="comment-input"
              value={commentBody}
              onChange={(event) => setCommentBody(event.target.value)}
              rows={4}
              placeholder="Write a markdown comment"
            />
            <button className="button button-primary" data-test-id="comment-submit" type="submit" disabled={!commentBody.trim() || commandMutation.isPending}>
              Comment
            </button>
          </form>
        </section>

        <section className="history-card" data-test-id="history-section">
          <div className="section-heading">
            <span className="kicker">// history</span>
            <h2>History</h2>
          </div>
          <ol className="history-list">
            {history.map((entry) => (
              <li key={entry.id} data-test-id={`history-${entry.command}-${entry.id}`}>
                <span className="history-text">
                  <strong>{entry.actorName}</strong> {historyLine(entry)}
                </span>
                <time className="mono muted" dateTime={entry.at}>
                  {dateOnly(entry.at)}
                </time>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
