import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { canDeleteIssues, canWriteProject, priorities, type Priority } from "@veritygate/domain";
import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ulid } from "ulid";
import {
  deleteAttachment,
  getIssue,
  getIssueHistory,
  listIssues,
  listProjectActors,
  uploadAttachment,
  type HistoryEntry
} from "../api";
import { ConfirmDeleteDialog } from "../components/ConfirmDeleteDialog";
import { ChecklistIcon, DownloadIcon, EditIcon, PaperclipIcon, TrashIcon } from "../components/Icons";
import { Markdown } from "../components/Markdown";
import { PriorityIcon } from "../components/PriorityIcon";
import { StatusIcon } from "../components/StatusIcon";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { formatBytes, formatDateTime, initials } from "../lib/format";
import { actorContextFromUser, useMe } from "../lib/session";

function historyLine(entry: HistoryEntry): string {
  const text = entry.payload.text;
  if (typeof text === "string" && text.length > 0) return text;
  switch (entry.command) {
    case "issue.create":
      return "created it";
    case "issue.rename":
      return "renamed it";
    case "issue.editBody":
      return "edited the description";
    case "issue.move":
      return "moved it";
    case "issue.assign":
      return "changed the assignee";
    case "issue.setPriority":
      return "changed the priority";
    case "issue.setLabels":
      return "changed the labels";
    case "comment.add":
      return "commented";
    default:
      return entry.command;
  }
}

export function IssueDetailPage() {
  const { issueKey = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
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
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [copiedAttachment, setCopiedAttachment] = useState("");
  const fileInput = useRef<HTMLInputElement | null>(null);

  const uploadMutation = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) await uploadAttachment(issueKey, file);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
    }
  });
  const deleteAttachmentMutation = useMutation({
    mutationFn: deleteAttachment,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["issue", issueKey] });
    }
  });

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
      comments: issue.comments,
      labels: issue.projectLabels,
      issueLabels: issues.flatMap((candidate) => candidate.labels.map((label) => ({ issueId: candidate.id, labelId: label.id }))),
      attachments: issue.attachments
    });
  }, [actorsQuery.data, issue, me.data, projectIssuesQuery.data]);

  if (!me.data) return null;
  if (issueQuery.isLoading) return <div className="muted">Loading issue…</div>;
  if (!issue || !state) return <div className="card empty">Issue not found.</div>;

  const actorContext = actorContextFromUser(me.data);
  const canWrite = canWriteProject(actorContext, issue.projectId);
  const canDelete = canDeleteIssues(actorContext, issue.projectId);
  const currentState = issue.workflowStates.find((workflowState) => workflowState.id === issue.stateId) ?? issue.state;
  const history = historyQuery.data ?? [];
  const canMutate = canWrite && !commandMutation.isPending && !issueQuery.isFetching;

  function mutateIssue(command: unknown) {
    if (!me.data || !state) return;
    commandMutation.mutate({ command, state, user: me.data });
  }

  function toggleChecklist(itemIndex: number) {
    if (!issue || !canWrite) return;
    mutateIssue(makeCommand("issue.toggleChecklistItem", { issueId: issue.id, itemIndex }, issue.version));
  }

  async function saveEdit() {
    if (!issue || !me.data || !state) return;
    let version = issue.version;
    try {
      if (draftTitle.trim() !== issue.title) {
        const response = await commandMutation.mutateAsync({
          command: makeCommand("issue.rename", { issueId: issue.id, title: draftTitle.trim() }, version),
          state,
          user: me.data
        });
        version = typeof response.payload.version === "number" ? response.payload.version : version + 1;
      }
      if (draftBody !== issue.bodyMd) {
        await commandMutation.mutateAsync({
          command: makeCommand("issue.editBody", { issueId: issue.id, bodyMd: draftBody }, version),
          state,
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
    mutateIssue(makeCommand("issue.assign", { issueId: issue.id, assigneeActorId: assigneeActorId || null }, issue.version));
  }

  function changePriority(priority: string) {
    if (!issue) return;
    mutateIssue(makeCommand("issue.setPriority", { issueId: issue.id, priority }, issue.version));
  }

  function toggleLabel(labelId: string, checked: boolean) {
    if (!issue) return;
    const current = issue.labels.map((label) => label.id);
    const labelIds = checked ? [...current, labelId] : current.filter((id) => id !== labelId);
    mutateIssue(makeCommand("issue.setLabels", { issueId: issue.id, labelIds }, issue.version));
  }

  function submitComment(event: FormEvent) {
    event.preventDefault();
    if (!issue || !commentBody.trim() || !me.data || !state || !canWrite) return;
    commandMutation.mutate(
      {
        command: makeCommand("comment.add", { commentId: ulid(), issueId: issue.id, bodyMd: commentBody.trim() }),
        state,
        user: me.data
      },
      { onSuccess: () => setCommentBody("") }
    );
  }

  function chooseFiles(files: FileList | null) {
    if (!files || files.length === 0 || !canWrite) return;
    uploadMutation.mutate([...files]);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragOver(false);
    chooseFiles(event.dataTransfer.files);
  }

  async function copyAttachmentMarkdown(attachmentId: string, fileName: string) {
    const markdown = `![${fileName}](attachment://${attachmentId})`;
    await navigator.clipboard.writeText(markdown);
    setCopiedAttachment(attachmentId);
    window.setTimeout(() => setCopiedAttachment(""), 1600);
  }

  async function confirmDeleteIssue() {
    if (!issue || !me.data || !state) return;
    await commandMutation.mutateAsync({
      command: makeCommand("issue.delete", { issueId: issue.id }),
      state,
      user: me.data
    });
    navigate(`/projects/${issue.projectKey}`);
  }

  return (
    <div data-test-id="issue-detail-page">
      <div className="detail">
        <div>
          {editing ? (
            <form
              className="editor"
              data-test-id="issue-edit-form"
              onSubmit={(event) => {
                event.preventDefault();
                void saveEdit();
              }}
            >
              <label className="field">
                <span>Title</span>
                <input
                  className="input"
                  data-test-id="issue-title-input"
                  value={draftTitle}
                  onChange={(event) => setDraftTitle(event.target.value)}
                  style={{ fontFamily: "'Space Grotesk'", fontWeight: 700, fontSize: 20, height: 46 }}
                />
              </label>
              <label className="field">
                <span>
                  Description <span className="muted">markdown</span>
                </span>
                <textarea
                  className="input"
                  data-test-id="issue-body-input"
                  value={draftBody}
                  onChange={(event) => setDraftBody(event.target.value)}
                  rows={18}
                />
              </label>
              {commandMutation.error ? <p className="form-error">{commandMutation.error.message}</p> : null}
              <div className="bar">
                <span className="hint" style={{ margin: "0 auto 0 0" }}>
                  Headings, lists, <span className="mono">- [ ]</span> checklists, <span className="mono">`code`</span> and fenced
                  code blocks.
                </span>
                <button className="btn" type="button" data-test-id="cancel-edit" onClick={() => setEditing(false)}>
                  Cancel
                </button>
                <button className="btn primary" type="submit" data-test-id="save-edit" disabled={!draftTitle.trim() || commandMutation.isPending}>
                  Save
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="dtop">
                <div>
                  <div className="mono muted" style={{ marginBottom: 6 }}>
                    {issue.key}
                  </div>
                  <h1 data-test-id="issue-title">{issue.title}</h1>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {canWrite ? (
                    <button className="btn" type="button" data-test-id="edit-issue" onClick={() => setEditing(true)}>
                      <EditIcon />
                      Edit
                    </button>
                  ) : null}
                  {canDelete ? (
                    <button className="btn ghost danger" type="button" data-test-id="delete-issue" aria-label="Delete issue" onClick={() => setDeleteOpen(true)}>
                      <TrashIcon />
                    </button>
                  ) : null}
                </div>
              </div>
              {issue.bodyMd ? (
                <Markdown body={issue.bodyMd} attachments={issue.attachments} onChecklistToggle={canMutate ? toggleChecklist : undefined} />
              ) : (
                <p className="muted" data-test-id="empty-body">
                  No description yet. Use Edit to write markdown and checklist items.
                </p>
              )}
              {commandMutation.error ? <p className="form-error">{commandMutation.error.message}</p> : null}

              <section className="sec" aria-labelledby="attachments-heading" data-test-id="attachments-section">
                <h2 id="attachments-heading">
                  Attachments <span className="n">{issue.attachments.length}</span>
                </h2>
                <div className="attachments">
                  {issue.attachments.map((attachment) => (
                    <div className="attachment-row" key={attachment.id} data-test-id={`attachment-row-${attachment.id}`}>
                      <PaperclipIcon />
                      <div>
                        <div className="name">{attachment.fileName}</div>
                        <div className="meta">
                          {formatBytes(attachment.sizeBytes)} · {attachment.uploaderName} · {formatDateTime(attachment.createdAt)}
                        </div>
                      </div>
                      <span style={{ display: "flex", gap: 4 }}>
                        <a className="btn ghost" href={attachment.downloadUrl} data-test-id={`attachment-download-${attachment.id}`} aria-label={`Download ${attachment.fileName}`}>
                          <DownloadIcon />
                        </a>
                        <button
                          className="btn ghost"
                          type="button"
                          data-test-id={`attachment-markdown-${attachment.id}`}
                          onClick={() => void copyAttachmentMarkdown(attachment.id, attachment.fileName)}
                        >
                          {copiedAttachment === attachment.id ? "Copied" : "Copy markdown"}
                        </button>
                      </span>
                      {canWrite ? (
                        <button
                          className="btn ghost danger"
                          type="button"
                          data-test-id={`attachment-delete-${attachment.id}`}
                          aria-label={`Delete ${attachment.fileName}`}
                          onClick={() => deleteAttachmentMutation.mutate(attachment.id)}
                        >
                          <TrashIcon />
                        </button>
                      ) : (
                        <span />
                      )}
                    </div>
                  ))}
                </div>
                {canWrite ? (
                  <div
                    className={dragOver ? "dropzone over" : "dropzone"}
                    data-test-id="attachment-dropzone"
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={onDrop}
                  >
                    <span>{uploadMutation.isPending ? "Uploading…" : "Drop files here, or choose them. Maximum 20 MB each."}</span>
                    <input
                      ref={fileInput}
                      type="file"
                      multiple
                      className="sr-only"
                      data-test-id="attachment-upload-input"
                      onChange={(event) => {
                        chooseFiles(event.target.files);
                        event.target.value = "";
                      }}
                    />
                    <button className="btn" type="button" data-test-id="attachment-upload-button" onClick={() => fileInput.current?.click()}>
                      <PaperclipIcon />
                      Upload
                    </button>
                  </div>
                ) : null}
                {uploadMutation.error ? <p className="form-error">{uploadMutation.error.message}</p> : null}
                {deleteAttachmentMutation.error ? <p className="form-error">{deleteAttachmentMutation.error.message}</p> : null}
                <p className="hint">Embed an image with the copied markdown, for example ![image](attachment://…).</p>
              </section>

              <section className="sec" aria-labelledby="comments-heading" data-test-id="comments-section">
                <h2 id="comments-heading">
                  Comments <span className="n">{issue.comments.length}</span>
                </h2>
                {issue.comments.length === 0 ? <p className="muted">No comments yet.</p> : null}
                {issue.comments.map((comment) => (
                  <article className="comment" key={comment.id} data-test-id={`comment-${comment.id}`}>
                    <span className="avatar" aria-hidden="true">
                      {initials(comment.actorName)}
                    </span>
                    <div>
                      <div className="who">
                        {comment.actorName}
                        <span>{formatDateTime(comment.createdAt)}</span>
                      </div>
                      <Markdown body={comment.bodyMd} compact />
                    </div>
                  </article>
                ))}
                {canWrite ? (
                  <form className="compose" onSubmit={submitComment}>
                    <label className="sr-only" htmlFor="comment-input">
                      Comment
                    </label>
                    <textarea
                      className="input"
                      id="comment-input"
                      data-test-id="comment-input"
                      value={commentBody}
                      onChange={(event) => setCommentBody(event.target.value)}
                      rows={3}
                      placeholder="Write a comment in markdown"
                    />
                    <div className="bar">
                      <span className="hint" style={{ margin: 0 }}>
                        Markdown works here too.
                      </span>
                      <button className="btn primary" data-test-id="comment-submit" type="submit" disabled={!commentBody.trim() || commandMutation.isPending}>
                        Comment
                      </button>
                    </div>
                  </form>
                ) : null}
              </section>
            </>
          )}
        </div>

        <aside className="side" data-test-id="issue-side-panel">
          <div className="card props">
            <div className="prop">
              <label className="l" htmlFor="status-select">
                Status
              </label>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <StatusIcon category={currentState?.category} />
                <select
                  className="input"
                  id="status-select"
                  data-test-id="status-select"
                  value={issue.stateId}
                  disabled={!canMutate}
                  onChange={(event) => changeStatus(event.target.value)}
                >
                  {issue.workflowStates.map((workflowState) => (
                    <option key={workflowState.id} value={workflowState.id}>
                      {workflowState.name}
                    </option>
                  ))}
                </select>
              </span>
            </div>
            <div className="prop">
              <label className="l" htmlFor="assignee-select">
                Assignee
              </label>
              <select
                className="input"
                id="assignee-select"
                data-test-id="assignee-select"
                value={issue.assigneeActorId ?? ""}
                disabled={!canMutate}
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
            <div className="prop">
              <label className="l" htmlFor="priority-select">
                Priority
              </label>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <PriorityIcon priority={issue.priority as Priority} />
                <select
                  className="input"
                  id="priority-select"
                  data-test-id="priority-select"
                  value={issue.priority}
                  disabled={!canMutate}
                  onChange={(event) => changePriority(event.target.value)}
                >
                  {priorities.map((priority) => (
                    <option key={priority} value={priority}>
                      {priority === "none" ? "None" : priority}
                    </option>
                  ))}
                </select>
              </span>
            </div>
            <div className="prop" style={{ alignItems: "start" }}>
              <span className="l">Labels</span>
              <div className="prop-value-labels" data-test-id="labels-control">
                {issue.projectLabels.length === 0 ? <span className="muted">None</span> : null}
                {issue.projectLabels.map((label) => (
                  <label key={label.id} className="label-chip" style={{ cursor: canMutate ? "pointer" : "default" }}>
                    <input
                      type="checkbox"
                      className="sr-only"
                      data-test-id={`label-toggle-${label.id}`}
                      checked={issue.labels.some((candidate) => candidate.id === label.id)}
                      disabled={!canMutate}
                      onChange={(event) => toggleLabel(label.id, event.target.checked)}
                    />
                    {issue.labels.some((candidate) => candidate.id === label.id) ? "✓ " : ""}
                    {label.name}
                  </label>
                ))}
              </div>
            </div>
            <div className="prop">
              <span className="l">Checklist</span>
              <span className="prog mono" data-test-id="checklist-progress">
                {issue.checklist.total > 0 ? (
                  <>
                    <ChecklistIcon />
                    {issue.checklist.checked}/{issue.checklist.total}
                  </>
                ) : (
                  <span className="muted">None</span>
                )}
              </span>
            </div>
            <div className="prop">
              <span className="l">Project</span>
              <Link to={`/projects/${issue.projectKey}`}>{issue.project.name}</Link>
            </div>
            <div className="prop">
              <span className="l">Created</span>
              <span className="mono">{formatDateTime(issue.createdAt)}</span>
            </div>
          </div>

          <div className="card" data-test-id="history-section">
            <h3>History</h3>
            <ol className="hist">
              {history.map((entry) => (
                <li key={entry.id} data-test-id={`history-${entry.command}-${entry.id}`}>
                  <span className="dotc" />
                  <div>
                    <b>{entry.actorName}</b> {historyLine(entry)}
                    <time dateTime={entry.at}>{formatDateTime(entry.at)}</time>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </div>

      {deleteOpen ? (
        <ConfirmDeleteDialog
          kind="issue"
          title={`Delete ${issue.key}?`}
          text={`“${issue.title}” and its ${issue.comments.length} comment${issue.comments.length === 1 ? "" : "s"} are deleted.`}
          buttonLabel="Delete issue"
          onConfirm={confirmDeleteIssue}
          onClose={() => setDeleteOpen(false)}
        />
      ) : null}
    </div>
  );
}
