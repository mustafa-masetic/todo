import { randomBytes } from "node:crypto";
import { ulid } from "ulid";

const baseUrl = (process.env.SEED_API_BASE_URL ?? "http://127.0.0.1:5173").replace(/\/$/, "");
const email = process.env.SEED_EMAIL ?? process.env.E2E_OWNER_EMAIL ?? process.env.E2E_EMAIL;
const password = process.env.SEED_PASSWORD ?? process.env.E2E_OWNER_PASSWORD ?? process.env.E2E_PASSWORD;
const projectKey = process.env.SEED_PROJECT_KEY ?? "DEMO";
const memberEmail = process.env.SEED_MEMBER_EMAIL ?? "demo.member@example.com";

if (!email || !password) {
  console.error("Set SEED_EMAIL and SEED_PASSWORD (or E2E_EMAIL and E2E_PASSWORD) before seeding.");
  process.exit(1);
}

function makeCommand(type, payload, expectedVersion) {
  return {
    id: ulid(),
    type,
    payload: { at: new Date().toISOString(), ...payload },
    ...(expectedVersion === undefined ? {} : { expectedVersion })
  };
}

async function request(path, options = {}, cookie) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body && typeof options.body === "string" ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      ...options.headers
    }
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${options.method ?? "GET"} ${path} failed with HTTP ${response.status}: ${text}`);
  }
  return { response, body: text ? JSON.parse(text) : null };
}

async function postCommand(command, cookie) {
  const { body } = await request(
    "/api/commands",
    { method: "POST", body: JSON.stringify(command) },
    cookie
  );
  return body;
}

const login = await request("/api/auth/login", {
  method: "POST",
  body: JSON.stringify({ email, password })
});
const setCookie = login.response.headers.get("set-cookie");
if (!setCookie) throw new Error("Sign-in did not return a session cookie.");
const cookie = setCookie.split(";")[0];

async function ensureDemoMember() {
  const users = (await request("/api/dashboard/users", {}, cookie)).body.users;
  const existing = users.find((user) => user.email.toLowerCase() === memberEmail.toLowerCase());
  if (existing) return existing;

  const initialPassword = randomBytes(24).toString("base64url");
  const created = await request(
    "/api/users",
    {
      method: "POST",
      body: JSON.stringify({
        name: "Demo Member",
        email: memberEmail,
        password: initialPassword,
        role: "viewer"
      })
    },
    cookie
  );
  return created.body.user;
}

async function ensureProject() {
  const existingProjects = (await request("/api/projects", {}, cookie)).body.projects;
  const existing = existingProjects.find((project) => project.key === projectKey);
  if (existing) {
    const detail = (await request(`/api/projects/${projectKey}`, {}, cookie)).body.project;
    const states = Object.fromEntries(detail.workflowStates.map((state) => [state.name.toLowerCase(), state.id]));
    for (const name of ["backlog", "todo", "in progress", "review", "done", "canceled"]) {
      if (!states[name]) throw new Error(`Project ${projectKey} is missing the ${name} workflow state.`);
    }
    return {
      projectId: detail.id,
      states,
      workflowStates: detail.workflowStates,
      labels: detail.labels,
      created: false
    };
  }

  const projectId = ulid();
  const stateIds = [ulid(), ulid(), ulid(), ulid(), ulid(), ulid()];
  const [backlog, todo, inProgress, review, done, canceled] = stateIds;
  await postCommand(
    makeCommand("project.create", {
      projectId,
      stateIds,
      key: projectKey,
      name: "Demo project",
      descriptionMd: "A small **VerityGate** project with work in every state."
    }),
    cookie
  );
  return {
    projectId,
    states: { backlog, todo, "in progress": inProgress, review, done, canceled },
    workflowStates: [],
    labels: [],
    created: true
  };
}

const demoMember = await ensureDemoMember();
const project = await ensureProject();

await postCommand(
  makeCommand("membership.set", { actorId: demoMember.id, scope: project.projectId, role: "member" }),
  cookie
);

async function ensureLabel(name, color) {
  const labels = (await request(`/api/projects/${projectKey}/labels`, {}, cookie)).body.labels;
  const existing = labels.find((label) => label.name.toLowerCase() === name.toLowerCase());
  if (existing) return existing.id;
  const labelId = ulid();
  await postCommand(makeCommand("label.create", { labelId, projectId: project.projectId, name, color }), cookie);
  return labelId;
}

const labelIds = {
  Design: await ensureLabel("Design", "purple"),
  Operations: await ensureLabel("Operations", "teal")
};

async function listIssues() {
  return (await request(`/api/projects/${projectKey}/issues`, {}, cookie)).body.issues;
}

async function createIssue(title, stateId, bodyMd, options = {}) {
  const result = await postCommand(
    makeCommand("issue.create", {
      issueId: ulid(),
      projectId: project.projectId,
      stateId,
      title,
      bodyMd,
      priority: options.priority ?? "none",
      labelIds: options.labelIds ?? [],
      assigneeActorId: options.assigneeActorId ?? null
    }),
    cookie
  );
  return {
    id: result.entityId,
    key: result.payload.key,
    version: result.payload.version
  };
}

async function moveIssue(issue, stateId, rank) {
  const result = await postCommand(
    makeCommand("issue.move", { issueId: issue.id, stateId, rank }, issue.version),
    cookie
  );
  issue.version = result.payload.version;
  return issue;
}

const issueSpecs = [
  {
    title: "Shape the first workflow",
    state: "backlog",
    priority: "medium",
    labels: ["Operations"],
    bodyMd:
      "## Context\n\nDecide what belongs in the first public workflow.\n\n- [ ] Name the states\n- [ ] Write the entry criteria"
  },
  {
    title: "Write the operator guide",
    state: "todo",
    priority: "low",
    labels: ["Operations"],
    assignee: "member",
    bodyMd: "Document the daily routine.\n\n- [ ] Morning review\n- [ ] End-of-day cleanup"
  },
  {
    title: "Build the review habit",
    state: "in progress",
    priority: "high",
    labels: ["Design", "Operations"],
    bodyMd:
      "## Notes\n\nKeep Review small enough that it is answered every day.\n\n```ts\nfunction reviewFirst() {\n  return 'start where work waits';\n}\n```"
  },
  {
    title: "Polish board drag and drop",
    state: "review",
    priority: "urgent",
    labels: ["Design"],
    assignee: "member",
    bodyMd: "Check the interaction in both themes.\n\n- [x] Drag between columns\n- [ ] Check mouse-free movement"
  },
  {
    title: "Close the first task",
    state: "done",
    priority: "medium",
    labels: ["Operations"],
    bodyMd: "A small completed piece of work."
  },
  {
    title: "Retire the duplicate experiment",
    state: "canceled",
    priority: "none",
    labels: [],
    bodyMd: "This experiment is no longer needed, but it stays visible as canceled work."
  }
];

async function syncIssue(issue, spec) {
  let version = issue.version;
  const wantedLabels = spec.labels.map((name) => labelIds[name]).sort();
  const currentLabels = (issue.labels ?? []).map((label) => label.id).sort();
  if (issue.priority !== spec.priority) {
    const result = await postCommand(
      makeCommand("issue.setPriority", { issueId: issue.id, priority: spec.priority }, version),
      cookie
    );
    version = result.payload.version;
  }
  if (JSON.stringify(currentLabels) !== JSON.stringify(wantedLabels)) {
    const result = await postCommand(
      makeCommand("issue.setLabels", { issueId: issue.id, labelIds: wantedLabels }, version),
      cookie
    );
    version = result.payload.version;
  }
  const wantedAssignee = spec.assignee === "member" ? demoMember.id : null;
  if ((issue.assignee?.id ?? null) !== wantedAssignee) {
    const result = await postCommand(
      makeCommand("issue.assign", { issueId: issue.id, assigneeActorId: wantedAssignee }, version),
      cookie
    );
    version = result.payload.version;
  }
  issue.version = version;
  return issue;
}

const seededIssues = new Map();
for (const spec of issueSpecs) {
  let issue = (await listIssues()).find((candidate) => candidate.title === spec.title);
  if (!issue) {
    const initialState = spec.state === "done" || spec.state === "canceled" ? "review" : spec.state;
    issue = await createIssue(spec.title, project.states[initialState], spec.bodyMd, {
      priority: spec.priority,
      labelIds: spec.labels.map((name) => labelIds[name]),
      assigneeActorId: spec.assignee === "member" ? demoMember.id : null
    });
    if (spec.state === "done" || spec.state === "canceled") {
      await moveIssue(issue, project.states[spec.state], 1024);
    }
  } else {
    await syncIssue(issue, spec);
  }
  seededIssues.set(spec.title, issue);
}

async function issueDetail(issue) {
  return (await request(`/api/issues/${issue.key}`, {}, cookie)).body.issue;
}

async function ensureComment(issue, markdown) {
  const detail = await issueDetail(issue);
  if ((detail.comments ?? []).some((comment) => comment.bodyMd.includes(markdown.slice(0, 40)))) return;
  await postCommand(makeCommand("comment.add", { commentId: ulid(), issueId: issue.id, bodyMd: markdown }), cookie);
}

async function ensureAttachmentEmbed(issue) {
  let detail = await issueDetail(issue);
  let attachment = (detail.attachments ?? []).find((candidate) => candidate.fileName === "seed-workflow.svg");
  if (!attachment) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="180" viewBox="0 0 480 180">
  <rect width="480" height="180" rx="18" fill="#f4f1ea"/>
  <circle cx="86" cy="90" r="34" fill="#6d55d9"/>
  <path d="M148 90h180" stroke="#24211d" stroke-width="10" stroke-linecap="round"/>
  <path d="M306 68l34 22-34 22" fill="none" stroke="#24211d" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="44" y="150" font-family="monospace" font-size="18" fill="#686257">review → done</text>
</svg>`;
    const form = new FormData();
    form.set("file", new Blob([svg], { type: "image/svg+xml" }), "seed-workflow.svg");
    const response = await fetch(`${baseUrl}/api/issues/${issue.key}/attachments`, {
      method: "POST",
      headers: { cookie },
      body: form
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`POST /api/issues/${issue.key}/attachments failed with HTTP ${response.status}: ${text}`);
    }
    attachment = JSON.parse(text).attachment;
    detail = await issueDetail(issue);
  }

  const reference = `![Seeded workflow diagram](attachment://${attachment.id})`;
  if (!detail.bodyMd.includes(reference)) {
    const bodyMd = `${detail.bodyMd.trim()}\n\n${reference}\n`;
    await postCommand(makeCommand("issue.editBody", { issueId: issue.id, bodyMd }, detail.version), cookie);
  }
}

const reviewIssue = seededIssues.get("Polish board drag and drop");
const backlogIssue = seededIssues.get("Shape the first workflow");
await ensureAttachmentEmbed(reviewIssue);
await ensureComment(
  reviewIssue,
  "This is ready for a final look. The mouse-free path matters as much as the pointer path."
);
await ensureComment(backlogIssue, "Keep this lightweight; the first version should stay easy to change.");

console.log(
  `Seeded ${projectKey} at ${baseUrl} with labels, priorities, an attachment, canceled work, and a second project member.`
);
