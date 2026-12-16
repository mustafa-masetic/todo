import { ulid } from "ulid";

const baseUrl = (process.env.SEED_API_BASE_URL ?? "http://127.0.0.1:5173").replace(/\/$/, "");
const email = process.env.SEED_EMAIL ?? process.env.E2E_OWNER_EMAIL ?? process.env.E2E_EMAIL;
const password = process.env.SEED_PASSWORD ?? process.env.E2E_OWNER_PASSWORD ?? process.env.E2E_PASSWORD;
const projectKey = process.env.SEED_PROJECT_KEY ?? "DEMO";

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
      ...(options.body ? { "content-type": "application/json" } : {}),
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

const existing = await request("/api/projects", {}, cookie);
if (existing.body.projects.some((project) => project.key === projectKey)) {
  console.log(`Project ${projectKey} already exists at ${baseUrl}; seed left it unchanged.`);
  process.exit(0);
}

const projectId = ulid();
const stateIds = [ulid(), ulid(), ulid(), ulid(), ulid()];
const [backlog, todo, inProgress, review, done] = stateIds;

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

async function createIssue(title, stateId, bodyMd) {
  const result = await postCommand(
    makeCommand("issue.create", {
      issueId: ulid(),
      projectId,
      stateId,
      title,
      bodyMd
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

const backlogIssue = await createIssue(
  "Shape the first workflow",
  backlog,
  "## Context\n\nDecide what belongs in the first public workflow.\n\n- [ ] Name the states\n- [ ] Write the entry criteria"
);

await createIssue(
  "Write the operator guide",
  todo,
  "Document the daily routine.\n\n- [ ] Morning review\n- [ ] End-of-day cleanup"
);

await createIssue(
  "Build the review habit",
  inProgress,
  "## Notes\n\nKeep Review small enough that it is answered every day.\n\n```ts\nfunction reviewFirst() {\n  return 'start where work waits';\n}\n```"
);

const reviewIssue = await createIssue(
  "Polish board drag and drop",
  review,
  "Check the interaction in both themes.\n\n- [x] Drag between columns\n- [ ] Check mouse-free movement"
);

const doneIssue = await createIssue("Close the first task", review, "A small completed piece of work.");
await moveIssue(doneIssue, done, 1024);

await postCommand(
  makeCommand("comment.add", {
    commentId: ulid(),
    issueId: reviewIssue.id,
    bodyMd: "This is ready for a final look. The mouse-free path matters as much as the pointer path."
  }),
  cookie
);

const toggled = await postCommand(
  makeCommand("issue.toggleChecklistItem", { issueId: reviewIssue.id, itemIndex: 1 }, reviewIssue.version),
  cookie
);
reviewIssue.version = toggled.payload.version;

await postCommand(
  makeCommand("comment.add", {
    commentId: ulid(),
    issueId: backlogIssue.id,
    bodyMd: "Keep this lightweight; the first version should stay easy to change."
  }),
  cookie
);

console.log(`Seeded ${projectKey} at ${baseUrl} with issues in Backlog, Todo, In progress, Review, and Done.`);
