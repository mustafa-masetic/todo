import { useQuery } from "@tanstack/react-query";
import { canManageProject, type Role } from "@veritygate/domain";
import { useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { getProject, listMemberCandidates, listProjectMembers } from "../api";
import { PlusIcon } from "../components/Icons";
import { ProjectHeader } from "../components/ProjectHeader";
import { makeCommand, useDomainCommand } from "../lib/commands";
import { initials, roleLabel } from "../lib/format";
import { actorContextFromUser, useMe } from "../lib/session";

const memberRoles: Role[] = ["owner", "member", "viewer"];

export function MembersPage() {
  const { projectKey = "" } = useParams();
  const me = useMe();
  const projectQuery = useQuery({ queryKey: ["project", projectKey], queryFn: () => getProject(projectKey) });
  const membersQuery = useQuery({ queryKey: ["members", projectKey], queryFn: () => listProjectMembers(projectKey) });
  const candidatesQuery = useQuery({
    queryKey: ["member-candidates", projectKey],
    queryFn: () => listMemberCandidates(projectKey),
    retry: false
  });
  const command = useDomainCommand();
  const [newUserId, setNewUserId] = useState("");
  const [newRole, setNewRole] = useState<Role>("member");

  if (!me.data) return null;
  if (projectQuery.isLoading) return <div className="muted">Loading members…</div>;
  if (!projectQuery.data) return <div className="card empty">Project not found.</div>;

  const project = projectQuery.data;
  const members = membersQuery.data ?? [];
  const canManage = canManageProject(actorContextFromUser(me.data), project.id);
  const candidates = (candidatesQuery.data ?? []).filter((user) => !members.some((member) => member.projectRole && member.id === user.id));
  const selectedCandidate = candidates.some((user) => user.id === newUserId) ? newUserId : (candidates[0]?.id ?? "");

  function setRole(actorId: string, role: Role) {
    command.mutate({ command: makeCommand("membership.set", { actorId, scope: project.id, role }) });
  }

  function removeMember(actorId: string) {
    command.mutate({ command: makeCommand("membership.remove", { actorId, scope: project.id }) });
  }

  function addMember(event: FormEvent) {
    event.preventDefault();
    if (!selectedCandidate) return;
    command.mutate({ command: makeCommand("membership.set", { actorId: selectedCandidate, scope: project.id, role: newRole }) });
  }

  return (
    <div data-test-id="members-page">
      <ProjectHeader project={project} active="members" />
      <div className="card" style={{ overflowX: "auto" }}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Member</th>
              <th>Role in this project</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id} data-test-id={`member-row-${member.id}`}>
                <td>
                  <div className="who2">
                    <span className="avatar">{initials(member.name)}</span>
                    <div>
                      <b>{member.name}</b>
                      <span>
                        {member.email}
                        {member.active ? "" : " · deactivated"}
                        {member.projectRole ? "" : ` · global ${roleLabel(member.globalRole)}`}
                      </span>
                    </div>
                  </div>
                </td>
                <td>
                  <select
                    className="input"
                    data-test-id={`member-role-${member.id}`}
                    value={member.role}
                    disabled={!canManage || command.isPending}
                    onChange={(event) => setRole(member.id, event.target.value as Role)}
                    aria-label={`Role for ${member.name}`}
                  >
                    {memberRoles.map((role) => (
                      <option key={role} value={role}>
                        {roleLabel(role)}
                      </option>
                    ))}
                  </select>
                </td>
                <td style={{ textAlign: "right" }}>
                  {canManage && member.projectRole ? (
                    <button className="btn ghost danger" type="button" data-test-id={`member-remove-${member.id}`} onClick={() => removeMember(member.id)}>
                      Remove
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {canManage ? (
          <form className="addrow" data-test-id="add-member-form" onSubmit={addMember}>
            {candidates.length ? (
              <>
                <label className="sr-only" htmlFor="add-member-user">
                  User
                </label>
                <select className="input" id="add-member-user" data-test-id="add-member-user" value={selectedCandidate} onChange={(event) => setNewUserId(event.target.value)}>
                  {candidates.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.name}
                    </option>
                  ))}
                </select>
                <label className="sr-only" htmlFor="add-member-role">
                  Role
                </label>
                <select className="input" id="add-member-role" data-test-id="add-member-role" value={newRole} onChange={(event) => setNewRole(event.target.value as Role)}>
                  {memberRoles.map((role) => (
                    <option key={role} value={role}>
                      {roleLabel(role)}
                    </option>
                  ))}
                </select>
                <button className="btn primary" type="submit" data-test-id="add-member-submit" disabled={command.isPending}>
                  <PlusIcon />
                  Add member
                </button>
              </>
            ) : (
              <span className="muted">Every active user already has a project role. Create users under Users.</span>
            )}
          </form>
        ) : null}
      </div>
      {command.error ? <p className="form-error">{command.error.message}</p> : null}
      <p className="hint">A project role overrides the global role inside this project. Owners manage members.</p>
    </div>
  );
}
