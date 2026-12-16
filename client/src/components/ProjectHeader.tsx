import { Link } from "react-router-dom";
import type { ProjectDetail } from "../api";

export function ProjectHeader({ project, active }: { project: ProjectDetail; active: "list" | "board" }) {
  return (
    <div className="project-header">
      <div className="project-title-block">
        <span className="kicker">// {project.key}</span>
        <h1>{project.name}</h1>
      </div>
      <nav className="view-tabs" aria-label="Project views">
        <Link
          to={`/projects/${project.key}`}
          className={active === "list" ? "view-tab active" : "view-tab"}
          data-test-id="list-tab"
          aria-current={active === "list" ? "page" : undefined}
        >
          List
        </Link>
        <Link
          to={`/projects/${project.key}/board`}
          className={active === "board" ? "view-tab active" : "view-tab"}
          data-test-id="board-tab"
          aria-current={active === "board" ? "page" : undefined}
        >
          Board
        </Link>
      </nav>
    </div>
  );
}
