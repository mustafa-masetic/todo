import { type Page } from "@playwright/test";
import { ulid } from "ulid";

export function ownerCredentials(): { email: string; password: string } {
  const email = process.env.E2E_OWNER_EMAIL;
  const password = process.env.E2E_OWNER_PASSWORD;
  if (!email || !password) {
    throw new Error("E2E_OWNER_EMAIL and E2E_OWNER_PASSWORD are required for Playwright tests.");
  }
  return { email, password };
}

export function uniqueProjectKey(prefix = "T"): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const suffix = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  return `${prefix}${suffix}`.slice(0, 5).toUpperCase();
}

export function uniqueEmail(prefix = "e2e"): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100_000)}@example.com`;
}

export function makeTestCommand(type: string, payload: Record<string, unknown>, expectedVersion?: number) {
  return {
    id: ulid(),
    type,
    payload: { at: new Date().toISOString(), ...payload },
    ...(expectedVersion === undefined ? {} : { expectedVersion })
  };
}

export async function sendCommand(
  page: Page,
  type: string,
  payload: Record<string, unknown>,
  expectedVersion?: number
) {
  const response = await page.request.post("/api/commands", {
    data: makeTestCommand(type, payload, expectedVersion)
  });
  if (response.status() !== 201) {
    throw new Error(`Command ${type} failed with HTTP ${response.status()}: ${await response.text()}`);
  }
  return response.json() as Promise<{ entityId: string; payload: Record<string, unknown> }>;
}

export async function createUserThroughApi(
  page: Page,
  input: { name: string; email: string; password: string; role?: "owner" | "member" | "viewer" }
) {
  const response = await page.request.post("/api/users", {
    data: { name: input.name, email: input.email, password: input.password, role: input.role ?? "viewer" }
  });
  if (response.status() !== 201) {
    throw new Error(`Create user failed with HTTP ${response.status()}: ${await response.text()}`);
  }
  const body = (await response.json()) as { user: { id: string; name: string; email: string } };
  return body.user;
}

export async function projectIdFor(page: Page, projectKey: string): Promise<string> {
  const response = await page.request.get(`/api/projects/${projectKey}`);
  if (response.status() !== 200) {
    throw new Error(`Project lookup failed with HTTP ${response.status()}: ${await response.text()}`);
  }
  const body = (await response.json()) as { project: { id: string } };
  return body.project.id;
}

export async function deleteProjectIfPresent(page: Page, projectKey: string) {
  const response = await page.request.get(`/api/projects/${projectKey}`);
  if (response.status() === 404) return;
  if (response.status() !== 200) {
    throw new Error(`Project lookup failed with HTTP ${response.status()}: ${await response.text()}`);
  }
  const body = (await response.json()) as { project: { id: string } };
  await sendCommand(page, "project.delete", { projectId: body.project.id });
}
