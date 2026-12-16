import { z } from "zod";
export declare const ULID_PATTERN: RegExp;
export declare const projectCreatePayloadSchema: z.ZodObject<{
    projectId: z.ZodString;
    stateIds: z.ZodArray<z.ZodString>;
    key: z.ZodString;
    name: z.ZodString;
    descriptionMd: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    at: z.ZodString;
}, z.core.$strict>;
export declare const issueCreatePayloadSchema: z.ZodObject<{
    issueId: z.ZodString;
    projectId: z.ZodString;
    stateId: z.ZodString;
    title: z.ZodString;
    bodyMd: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    assigneeActorId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    at: z.ZodString;
}, z.core.$strict>;
export declare const issueRenamePayloadSchema: z.ZodObject<{
    issueId: z.ZodString;
    title: z.ZodString;
    at: z.ZodString;
}, z.core.$strict>;
export declare const issueEditBodyPayloadSchema: z.ZodObject<{
    issueId: z.ZodString;
    bodyMd: z.ZodString;
    at: z.ZodString;
}, z.core.$strict>;
export declare const issueToggleChecklistItemPayloadSchema: z.ZodObject<{
    issueId: z.ZodString;
    itemIndex: z.ZodNumber;
    at: z.ZodString;
}, z.core.$strict>;
export declare const issueMovePayloadSchema: z.ZodObject<{
    issueId: z.ZodString;
    stateId: z.ZodString;
    rank: z.ZodNumber;
    at: z.ZodString;
}, z.core.$strict>;
export declare const issueAssignPayloadSchema: z.ZodObject<{
    issueId: z.ZodString;
    assigneeActorId: z.ZodNullable<z.ZodString>;
    at: z.ZodString;
}, z.core.$strict>;
export declare const issueDeletePayloadSchema: z.ZodObject<{
    issueId: z.ZodString;
    at: z.ZodString;
}, z.core.$strict>;
export declare const commentAddPayloadSchema: z.ZodObject<{
    commentId: z.ZodString;
    issueId: z.ZodString;
    bodyMd: z.ZodString;
    at: z.ZodString;
}, z.core.$strict>;
export declare const workflowStateCreatePayloadSchema: z.ZodObject<{
    stateId: z.ZodString;
    projectId: z.ZodString;
    name: z.ZodString;
    category: z.ZodEnum<{
        backlog: "backlog";
        todo: "todo";
        in_progress: "in_progress";
        review: "review";
        done: "done";
        canceled: "canceled";
    }>;
    position: z.ZodNumber;
    at: z.ZodString;
}, z.core.$strict>;
export declare const membershipSetPayloadSchema: z.ZodObject<{
    actorId: z.ZodString;
    scope: z.ZodUnion<readonly [z.ZodLiteral<"global">, z.ZodString]>;
    role: z.ZodEnum<{
        agent: "agent";
        owner: "owner";
        member: "member";
        viewer: "viewer";
    }>;
    at: z.ZodString;
}, z.core.$strict>;
export declare const commandSchema: z.ZodDiscriminatedUnion<[z.ZodObject<{
    type: z.ZodLiteral<"project.create">;
    payload: z.ZodObject<{
        projectId: z.ZodString;
        stateIds: z.ZodArray<z.ZodString>;
        key: z.ZodString;
        name: z.ZodString;
        descriptionMd: z.ZodDefault<z.ZodOptional<z.ZodString>>;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"issue.create">;
    payload: z.ZodObject<{
        issueId: z.ZodString;
        projectId: z.ZodString;
        stateId: z.ZodString;
        title: z.ZodString;
        bodyMd: z.ZodDefault<z.ZodOptional<z.ZodString>>;
        assigneeActorId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"issue.rename">;
    payload: z.ZodObject<{
        issueId: z.ZodString;
        title: z.ZodString;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"issue.editBody">;
    payload: z.ZodObject<{
        issueId: z.ZodString;
        bodyMd: z.ZodString;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"issue.toggleChecklistItem">;
    payload: z.ZodObject<{
        issueId: z.ZodString;
        itemIndex: z.ZodNumber;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"issue.move">;
    payload: z.ZodObject<{
        issueId: z.ZodString;
        stateId: z.ZodString;
        rank: z.ZodNumber;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"issue.assign">;
    payload: z.ZodObject<{
        issueId: z.ZodString;
        assigneeActorId: z.ZodNullable<z.ZodString>;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"issue.delete">;
    payload: z.ZodObject<{
        issueId: z.ZodString;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"comment.add">;
    payload: z.ZodObject<{
        commentId: z.ZodString;
        issueId: z.ZodString;
        bodyMd: z.ZodString;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"workflowState.create">;
    payload: z.ZodObject<{
        stateId: z.ZodString;
        projectId: z.ZodString;
        name: z.ZodString;
        category: z.ZodEnum<{
            backlog: "backlog";
            todo: "todo";
            in_progress: "in_progress";
            review: "review";
            done: "done";
            canceled: "canceled";
        }>;
        position: z.ZodNumber;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"membership.set">;
    payload: z.ZodObject<{
        actorId: z.ZodString;
        scope: z.ZodUnion<readonly [z.ZodLiteral<"global">, z.ZodString]>;
        role: z.ZodEnum<{
            agent: "agent";
            owner: "owner";
            member: "member";
            viewer: "viewer";
        }>;
        at: z.ZodString;
    }, z.core.$strict>;
    id: z.ZodString;
    expectedVersion: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>], "type">;
export type Command = z.infer<typeof commandSchema>;
export type CommandType = Command["type"];
export type ProjectCreatePayload = z.infer<typeof projectCreatePayloadSchema>;
export type IssueCreatePayload = z.infer<typeof issueCreatePayloadSchema>;
export declare const actorKindSchema: z.ZodEnum<{
    human: "human";
    agent: "agent";
}>;
export declare const roleSchema: z.ZodEnum<{
    agent: "agent";
    owner: "owner";
    member: "member";
    viewer: "viewer";
}>;
export declare const workflowCategorySchema: z.ZodEnum<{
    backlog: "backlog";
    todo: "todo";
    in_progress: "in_progress";
    review: "review";
    done: "done";
    canceled: "canceled";
}>;
//# sourceMappingURL=commands.d.ts.map