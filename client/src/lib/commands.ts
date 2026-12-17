import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { DomainState } from "@veritygate/domain";
import { ulid } from "ulid";
import { ApiError, sendCommand, type CommandResponse, type ProjectActor, type SessionUser } from "../api";
import { uniqueActors } from "./session";

export function makeCommand(type: string, payload: Record<string, unknown>, expectedVersion?: number) {
  return {
    id: ulid(),
    type,
    payload: { at: new Date().toISOString(), ...payload },
    ...(expectedVersion === undefined ? {} : { expectedVersion })
  };
}

export function domainStateFrom(input: {
  user: SessionUser;
  actors?: ProjectActor[];
  users?: DomainState["users"];
  credentials?: DomainState["credentials"];
  memberships?: DomainState["memberships"];
  projects?: DomainState["projects"];
  workflowStates?: DomainState["workflowStates"];
  issues?: DomainState["issues"];
  comments?: DomainState["comments"];
  labels?: DomainState["labels"];
  issueLabels?: DomainState["issueLabels"];
  attachments?: DomainState["attachments"];
}): DomainState {
  return {
    actors: uniqueActors(input.user, input.actors),
    users: input.users ?? [{ actorId: input.user.id, email: input.user.email, theme: input.user.theme, active: true }],
    credentials: input.credentials ?? [],
    memberships: input.memberships ?? [
      ...input.user.memberships.map((membership) => ({ actorId: input.user.id, scope: membership.scope, role: membership.role })),
      ...(input.actors ?? []).flatMap((actor) =>
        actor.memberships.map((membership) => ({ actorId: actor.id, scope: membership.scope, role: membership.role }))
      )
    ],
    projects: input.projects ?? [],
    workflowStates: input.workflowStates ?? [],
    issues: input.issues ?? [],
    comments: input.comments ?? [],
    labels: input.labels ?? [],
    issueLabels: input.issueLabels ?? [],
    attachments: input.attachments ?? []
  };
}

export function useDomainCommand() {
  const queryClient = useQueryClient();
  return useMutation<CommandResponse, Error, { command: unknown; state?: DomainState; user?: SessionUser }>({
    mutationFn: async ({ command }) => sendCommand(command),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries();
      }
    }
  });
}
