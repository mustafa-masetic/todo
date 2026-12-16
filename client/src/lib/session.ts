import { useQuery } from "@tanstack/react-query";
import type { Actor, ActorContext } from "@veritygate/domain";
import { getMe, type ProjectActor, type SessionUser } from "../api";

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: getMe,
    staleTime: 30_000,
    retry: false
  });
}

export function actorContextFromUser(user: SessionUser): ActorContext {
  return { id: user.id, kind: user.kind, memberships: user.memberships };
}

export function actorFromUser(user: SessionUser): Actor {
  return { id: user.id, kind: user.kind, name: user.name, createdAt: user.createdAt };
}

export function uniqueActors(user: SessionUser, actors: ProjectActor[] = []): Actor[] {
  const byId = new Map<string, Actor>();
  byId.set(user.id, actorFromUser(user));
  for (const actor of actors) {
    byId.set(actor.id, { id: actor.id, kind: actor.kind, name: actor.name, createdAt: actor.createdAt });
  }
  return [...byId.values()];
}
