import { useQuery } from "@tanstack/react-query";
import { canCreateProjects, projectCreatePayloadSchema } from "@veritygate/domain";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ulid } from "ulid";
import { listProjects } from "../api";
import { Markdown } from "../components/Markdown";
import { PlusIcon } from "../components/Icons";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { actorContextFromUser, useMe } from "../lib/session";

function suggestKey(name: string): string {
  const words = name
    .split(/[^A-Za-z]+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() ?? "");
  let key = words.join("").slice(0, 5);
  if (key.length < 2) key = name.replace(/[^A-Za-z]/g, "").slice(0, 5).toUpperCase();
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

  function submitProject(event: FormEvent) {
    event.preventDefault();
    if (!me.data || !keyValid || !name.trim()) return;
    createCommand.mutate(
      {
        command: makeCommand("project.create", {
          projectId: ulid(),
          stateIds: [ulid(), ulid(), ulid(), ulid(), ulid(), ulid()],
          key,
          name: name.trim(),
          descriptionMd
        }),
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
    <div data-test-id="projects-page">
      <div className="head">
        <div>
          <div className="kicker">// projects</div>
          <h1>Projects</h1>
        </div>
        {canCreateProjects(actorContextFromUser(me.data)) ? (
          <button className="btn primary" type="button" data-test-id="new-project-button" onClick={() => setDialogOpen(true)}>
            <PlusIcon />
            New project
          </button>
        ) : null}
      </div>

      {projectsQuery.isLoading ? <p className="muted">Loading projects…</p> : null}
      {projectsQuery.error ? <p className="form-error">{projectsQuery.error.message}</p> : null}
      {!projectsQuery.isLoading && projects.length === 0 ? (
        <section className="card empty" data-test-id="projects-empty">
          <div className="kicker">// empty</div>
          <h2>No projects yet</h2>
          <p>Create the first project. It starts with an empty issue list and the six default states.</p>
        </section>
      ) : null}

      <div className="grid">
        {projects.map((project) => {
          const open = project.counts.backlog + project.counts.todo + project.counts.in_progress + project.counts.review;
          return (
            <Link className="card proj" data-test-id={`project-card-${project.key}`} key={project.id} to={`/projects/${project.key}`}>
              <div className="mono muted">{project.key}</div>
              <h2>{project.name}</h2>
              <div className="project-description">
                {project.descriptionMd ? <Markdown body={project.descriptionMd} compact /> : <p>No description yet.</p>}
              </div>
              <div className="stats" aria-label="Project counts">
                <span>
                  <b>{open}</b> open
                </span>
                <span className="rv">
                  <b>{project.counts.review}</b> in review
                </span>
                <span className="muted">
                  <b>{project.counts.done}</b> done
                </span>
              </div>
            </Link>
          );
        })}
      </div>

      {dialogOpen ? (
        <div className="modal-backdrop" data-test-id="new-project-dialog">
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="new-project-title">
            <form className="modal-form" onSubmit={submitProject}>
              <div>
                <div className="kicker">// new project</div>
                <h2 id="new-project-title">Create a project</h2>
              </div>
              <label className="field">
                <span>Name</span>
                <input
                  className="input"
                  data-test-id="project-name-input"
                  value={name}
                  onChange={(event) => updateName(event.target.value)}
                  placeholder="VerityGate Blog"
                  autoComplete="off"
                  autoFocus
                  required
                />
              </label>
              <div className="keyrow">
                <label className="field">
                  <span>Key</span>
                  <input
                    className="input mono"
                    data-test-id="project-key-input"
                    value={key}
                    onChange={(event) => {
                      setKey(event.target.value.toUpperCase());
                      setKeyEdited(true);
                    }}
                    maxLength={5}
                    placeholder="VB"
                    autoComplete="off"
                    style={{ textTransform: "uppercase" }}
                    aria-invalid={!keyValid}
                    required
                  />
                </label>
                <label className="field">
                  <span>
                    Description <span className="muted">(markdown)</span>
                  </span>
                  <input
                    className="input"
                    data-test-id="project-description-input"
                    value={descriptionMd}
                    onChange={(event) => setDescriptionMd(event.target.value)}
                    placeholder="One line on what this project is for"
                    autoComplete="off"
                  />
                </label>
              </div>
              <p className="hint" style={{ margin: 0 }}>
                Issue keys start with the project key, for example <span className="mono">{key || "VB"}-1</span>. Six default statuses
                are added: Backlog, Todo, In progress, Review, Done, Canceled.
              </p>
              {createCommand.error ? <p className="form-error">{createCommand.error.message}</p> : null}
              <div className="bar">
                <button className="btn" type="button" data-test-id="close-new-project" onClick={closeDialog}>
                  Cancel
                </button>
                <button className="btn primary" data-test-id="create-project-submit" type="submit" disabled={!name.trim() || !keyValid || createCommand.isPending}>
                  Create project
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </div>
  );
}
