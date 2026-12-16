import { useMutation, useQueryClient } from "@tanstack/react-query";
import { decide, type DomainState } from "@veritygate/domain";
import { ulid } from "ulid";
import { ApiError, sendCommand, type CommandResponse, type ProjectActor, type SessionUser } from "../api";
import { actorContextFromUser, uniqueActors } from "./session";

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
  projects?: DomainState["projects"];
  workflowStates?: DomainState["workflowStates"];
  issues?: DomainState["issues"];
  comments?: DomainState["comments"];
}): DomainState {
  return {
    actors: uniqueActors(input.user, input.actors),
    users: input.users ?? [{ actorId: input.user.id, email: input.user.email, theme: input.user.theme }],
    projects: input.projects ?? [],
    workflowStates: input.workflowStates ?? [],
    issues: input.issues ?? [],
    comments: input.comments ?? []
  };
}

export function useDomainCommand() {
  const queryClient = useQueryClient();
  return useMutation<CommandResponse, Error, { command: unknown; state: DomainState; user: SessionUser }>({
    mutationFn: async ({ command, state, user }) => {
      const result = decide(state, command, actorContextFromUser(user));
      if ("error" in result) {
        throw new Error(result.error.message);
      }
      return sendCommand(command);
    },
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
