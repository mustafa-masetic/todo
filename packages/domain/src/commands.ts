import { z } from "zod";
import { actorKinds, labelColors, priorities, roles, themeChoices, workflowCategories } from "./types.js";

export const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;
export const MAX_ATTACHMENT_SIZE_BYTES = 20 * 1024 * 1024;

const ulid = z.string().regex(ULID_PATTERN, "Expected a canonical ULID");
const isoDateTime = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), "Expected an ISO date-time");
const projectKey = z.string().regex(/^[A-Z]{2,5}$/, "Project keys use 2-5 uppercase letters");
const scope = z.union([z.literal("global"), ulid]);
const secretHash = z.string().min(20).max(300);
const email = z.string().trim().email().max(320);
const labelIds = z.array(ulid).max(30).refine((ids) => new Set(ids).size === ids.length, "Label ids must be unique");

const atFields = { at: isoDateTime } as const;

export const projectCreatePayloadSchema = z.strictObject({
  ...atFields,
  projectId: ulid,
  stateIds: z.array(ulid).length(6).refine((ids) => new Set(ids).size === 6, "State ids must be unique"),
  key: projectKey,
  name: z.string().trim().min(1).max(160),
  descriptionMd: z.string().max(10_000).optional().default("")
});

export const projectDeletePayloadSchema = z.strictObject({
  ...atFields,
  projectId: ulid
});

export const userCreatePayloadSchema = z.strictObject({
  ...atFields,
  actorId: ulid,
  credentialId: ulid,
  name: z.string().trim().min(1).max(160),
  email,
  secretHash,
  role: z.enum(roles)
});

export const userSetGlobalRolePayloadSchema = z.strictObject({
  ...atFields,
  actorId: ulid,
  role: z.enum(roles)
});

export const userSetActivePayloadSchema = z.strictObject({
  ...atFields,
  actorId: ulid,
  active: z.boolean()
});

export const userChangePasswordPayloadSchema = z.strictObject({
  ...atFields,
  credentialId: ulid,
  secretHash
});

export const issueCreatePayloadSchema = z.strictObject({
  ...atFields,
  issueId: ulid,
  projectId: ulid,
  stateId: ulid,
  title: z.string().trim().min(1).max(240),
  bodyMd: z.string().max(100_000).optional().default(""),
  assigneeActorId: ulid.nullable().optional(),
  priority: z.enum(priorities).optional().default("none"),
  labelIds: labelIds.optional().default([])
});

export const issueRenamePayloadSchema = z.strictObject({
  ...atFields,
  issueId: ulid,
  title: z.string().trim().min(1).max(240)
});

export const issueEditBodyPayloadSchema = z.strictObject({
  ...atFields,
  issueId: ulid,
  bodyMd: z.string().max(100_000)
});

export const issueToggleChecklistItemPayloadSchema = z.strictObject({
  ...atFields,
  issueId: ulid,
  itemIndex: z.number().int().nonnegative()
});

export const issueMovePayloadSchema = z.strictObject({
  ...atFields,
  issueId: ulid,
  stateId: ulid,
  rank: z.number().finite()
});

export const issueAssignPayloadSchema = z.strictObject({
  ...atFields,
  issueId: ulid,
  assigneeActorId: ulid.nullable()
});

export const issueSetPriorityPayloadSchema = z.strictObject({
  ...atFields,
  issueId: ulid,
  priority: z.enum(priorities)
});

export const issueSetLabelsPayloadSchema = z.strictObject({
  ...atFields,
  issueId: ulid,
  labelIds
});

export const issueDeletePayloadSchema = z.strictObject({
  ...atFields,
  issueId: ulid
});

export const commentAddPayloadSchema = z.strictObject({
  ...atFields,
  commentId: ulid,
  issueId: ulid,
  bodyMd: z.string().trim().min(1).max(20_000)
});

export const workflowStateCreatePayloadSchema = z.strictObject({
  ...atFields,
  stateId: ulid,
  projectId: ulid,
  name: z.string().trim().min(1).max(80),
  category: z.enum(workflowCategories),
  position: z.number().int().nonnegative()
});

export const membershipSetPayloadSchema = z.strictObject({
  ...atFields,
  actorId: ulid,
  scope,
  role: z.enum(roles)
});

export const membershipRemovePayloadSchema = z.strictObject({
  ...atFields,
  actorId: ulid,
  scope
});

export const userSetThemePayloadSchema = z.strictObject({
  ...atFields,
  theme: z.enum(themeChoices)
});

export const labelCreatePayloadSchema = z.strictObject({
  ...atFields,
  labelId: ulid,
  projectId: ulid,
  name: z.string().trim().min(1).max(60),
  color: z.enum(labelColors)
});

export const labelUpdatePayloadSchema = z
  .strictObject({
    ...atFields,
    labelId: ulid,
    name: z.string().trim().min(1).max(60).optional(),
    color: z.enum(labelColors).optional()
  })
  .refine((payload) => payload.name !== undefined || payload.color !== undefined, "A label update needs a name or colour");

export const labelDeletePayloadSchema = z.strictObject({
  ...atFields,
  labelId: ulid
});

export const attachmentCreatePayloadSchema = z.strictObject({
  ...atFields,
  attachmentId: ulid,
  issueId: ulid,
  fileName: z.string().trim().min(1).max(240),
  contentType: z.string().trim().min(1).max(160),
  sizeBytes: z.number().int().positive().max(MAX_ATTACHMENT_SIZE_BYTES),
  storageKey: ulid
});

export const attachmentDeletePayloadSchema = z.strictObject({
  ...atFields,
  attachmentId: ulid
});

const commandEnvelope = {
  id: ulid,
  expectedVersion: z.number().int().positive().optional()
} as const;

export const commandSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...commandEnvelope, type: z.literal("project.create"), payload: projectCreatePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("project.delete"), payload: projectDeletePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("user.create"), payload: userCreatePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("user.setGlobalRole"), payload: userSetGlobalRolePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("user.setActive"), payload: userSetActivePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("user.changePassword"), payload: userChangePasswordPayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("issue.create"), payload: issueCreatePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("issue.rename"), payload: issueRenamePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("issue.editBody"), payload: issueEditBodyPayloadSchema }),
  z.strictObject({
    ...commandEnvelope,
    type: z.literal("issue.toggleChecklistItem"),
    payload: issueToggleChecklistItemPayloadSchema
  }),
  z.strictObject({ ...commandEnvelope, type: z.literal("issue.move"), payload: issueMovePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("issue.assign"), payload: issueAssignPayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("issue.setPriority"), payload: issueSetPriorityPayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("issue.setLabels"), payload: issueSetLabelsPayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("issue.delete"), payload: issueDeletePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("comment.add"), payload: commentAddPayloadSchema }),
  z.strictObject({
    ...commandEnvelope,
    type: z.literal("workflowState.create"),
    payload: workflowStateCreatePayloadSchema
  }),
  z.strictObject({ ...commandEnvelope, type: z.literal("membership.set"), payload: membershipSetPayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("membership.remove"), payload: membershipRemovePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("user.setTheme"), payload: userSetThemePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("label.create"), payload: labelCreatePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("label.update"), payload: labelUpdatePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("label.delete"), payload: labelDeletePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("attachment.create"), payload: attachmentCreatePayloadSchema }),
  z.strictObject({ ...commandEnvelope, type: z.literal("attachment.delete"), payload: attachmentDeletePayloadSchema })
]);

export type Command = z.infer<typeof commandSchema>;
export type CommandType = Command["type"];
export type ProjectCreatePayload = z.infer<typeof projectCreatePayloadSchema>;
export type IssueCreatePayload = z.infer<typeof issueCreatePayloadSchema>;

export const actorKindSchema = z.enum(actorKinds);
export const roleSchema = z.enum(roles);
export const workflowCategorySchema = z.enum(workflowCategories);
export const prioritySchema = z.enum(priorities);
export const labelColorSchema = z.enum(labelColors);
