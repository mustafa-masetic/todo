import { Link } from "react-router-dom";
import type { ProjectDetail } from "../api";
import { BoardIcon, ListIcon, MembersIcon } from "./Icons";

export function ProjectHeader({ project, active }: { project: ProjectDetail; active: "list" | "board" | "members" }) {
  return (
    <>
      <div className="head">
        <div>
          <div className="kicker">
            // {project.key.toLowerCase()} · {active === "board" ? "board" : active === "members" ? "members" : "issues"}
          </div>
          <h1>{project.name}</h1>
        </div>
      </div>
      <nav className="tabs" aria-label="Views">
        <Link to={`/projects/${project.key}`} data-test-id="list-tab" aria-current={active === "list" ? "page" : undefined}>
          <ListIcon />
          List
        </Link>
        <Link to={`/projects/${project.key}/board`} data-test-id="board-tab" aria-current={active === "board" ? "page" : undefined}>
          <BoardIcon />
          Board
        </Link>
        <Link
          to={`/projects/${project.key}/members`}
          data-test-id="members-tab"
          aria-current={active === "members" ? "page" : undefined}
        >
          <MembersIcon />
          Members
        </Link>
      </nav>
    </>
  );
}
