import { useQuery } from "@tanstack/react-query";
import { canCreateProjects, projectCreatePayloadSchema } from "@veritygate/domain";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ulid } from "ulid";
import { listProjects } from "../api";
import { Markdown } from "../components/Markdown";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { actorContextFromUser, useMe } from "../lib/session";

function suggestKey(name: string): string {
  const words = name
    .split(/[^A-Za-z]+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() ?? "");
  let key = words.join("").slice(0, 5);
  if (key.length < 2) {
    key = name.replace(/[^A-Za-z]/g, "").slice(0, 5).toUpperCase();
  }
  return key.length >= 2 ? key : "";
}

export function ProjectsPage() {
  const me = useMe();
  const navigate = useNavigate();
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: listProjects });
  const createCommand = useDomainCommand();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyEdited, setKeyEdited] = useState(false);
  const [descriptionMd, setDescriptionMd] = useState("");

  if (!me.data) return null;
  const projects = projectsQuery.data ?? [];
  const keyValid = projectCreatePayloadSchema.shape.key.safeParse(key).success;

  function updateName(value: string) {
    setName(value);
    if (!keyEdited) setKey(suggestKey(value));
  }

  function closeDialog() {
    setDialogOpen(false);
    createCommand.reset();
  }

  function createProject() {
    if (!me.data || !keyValid || !name.trim()) return;
    const command = makeCommand("project.create", {
      projectId: ulid(),
      stateIds: [ulid(), ulid(), ulid(), ulid(), ulid()],
      key,
      name: name.trim(),
      descriptionMd
    });
    createCommand.mutate(
      {
        command,
        user: me.data,
        state: domainStateFrom({ user: me.data, projects })
      },
      {
        onSuccess: () => {
          closeDialog();
          navigate(`/projects/${key}`);
        }
      }
    );
  }

  return (
    <div className="content-narrow" data-test-id="projects-page">
      <div className="page-heading">
        <div>
          <span className="kicker">// projects</span>
          <h1>Projects</h1>
        </div>
        {canCreateProjects(actorContextFromUser(me.data)) ? (
          <button className="button button-primary" type="button" data-test-id="new-project-button" onClick={() => setDialogOpen(true)}>
            New project
          </button>
        ) : null}
      </div>

      {projectsQuery.isLoading ? <p className="muted">Loading projects…</p> : null}
      {projectsQuery.error ? <p className="form-error">{projectsQuery.error.message}</p> : null}
      {!projectsQuery.isLoading && projects.length === 0 ? (
        <section className="empty-state" data-test-id="projects-empty">
          <h2>No projects yet</h2>
          <p>Create the first project. It starts with an empty issue list and the five default states.</p>
        </section>
      ) : null}

      <div className="project-grid">
        {projects.map((project) => {
          const open = project.counts.backlog + project.counts.todo + project.counts.in_progress;
          return (
            <Link
              className="project-card clickable-card"
              data-test-id={`project-card-${project.key}`}
              key={project.id}
              to={`/projects/${project.key}`}
            >
              <div className="project-card-top">
                <span className="issue-key">{project.key}</span>
                <h2>{project.name}</h2>
              </div>
              <div className="project-description">
                {project.descriptionMd ? <Markdown body={project.descriptionMd} compact /> : <span className="muted">No description</span>}
              </div>
              <div className="count-row" aria-label="Project counts">
                <span>
                  <strong>{open}</strong> open
                </span>
                <span>
                  <strong>{project.counts.review}</strong> in review
                </span>
                <span>
                  <strong>{project.counts.done}</strong> done
                </span>
              </div>
            </Link>
          );
        })}
      </div>

      {dialogOpen ? (
        <div className="modal-backdrop" data-test-id="new-project-dialog">
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="new-project-title">
            <div className="modal-heading">
              <div>
                <span className="kicker">// new project</span>
                <h2 id="new-project-title">New project</h2>
              </div>
              <button className="icon-button" type="button" data-test-id="close-new-project" onClick={closeDialog} aria-label="Close">
                ×
              </button>
            </div>
            <div className="form-stack">
              <label className="field">
                <span>Name</span>
                <input data-test-id="project-name-input" value={name} onChange={(event) => updateName(event.target.value)} autoFocus />
              </label>
              <label className="field">
                <span>Key</span>
                <input
                  data-test-id="project-key-input"
                  value={key}
                  onChange={(event) => {
                    setKey(event.target.value.toUpperCase());
                    setKeyEdited(true);
                  }}
                  maxLength={5}
                  aria-invalid={!keyValid}
                />
                <small>2–5 uppercase letters. Issues become {key || "KEY"}-1, {key || "KEY"}-2, and so on.</small>
              </label>
              <label className="field">
                <span>Description</span>
                <textarea
                  data-test-id="project-description-input"
                  value={descriptionMd}
                  onChange={(event) => setDescriptionMd(event.target.value)}
                  rows={2}
                  placeholder="One line of markdown"
                />
              </label>
              {createCommand.error ? <p className="form-error">{createCommand.error.message}</p> : null}
              <div className="button-row">
                <button className="button button-secondary" type="button" onClick={closeDialog}>
                  Cancel
                </button>
                <button
                  className="button button-primary"
                  type="button"
                  data-test-id="create-project-submit"
                  disabled={!keyValid || !name.trim() || createCommand.isPending}
                  onClick={createProject}
                >
                  Create project
                </button>
              </div>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
