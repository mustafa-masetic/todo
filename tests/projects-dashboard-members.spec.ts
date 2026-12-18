import { expect, test } from "@playwright/test";
import { AuthPage } from "./pom/auth.page";
import { DashboardPage } from "./pom/dashboard.page";
import { IssueListPage } from "./pom/issue-list.page";
import { MembersPage } from "./pom/members.page";
import { ProjectsPage } from "./pom/projects.page";
import { createUserThroughApi, deleteProjectIfPresent, ownerCredentials, uniqueEmail, uniqueProjectKey } from "./pom/utils";

test.beforeEach(async ({ page }) => {
  const auth = new AuthPage(page);
  await auth.goto();
  const { email, password } = ownerCredentials();
  await auth.signInSuccessfully(email, password);
});

test("creates a project with six states and deletes it only after typing its key", async ({ page }) => {
  const projects = new ProjectsPage(page);
  const list = new IssueListPage(page);
  const dashboard = new DashboardPage(page);
  const key = uniqueProjectKey("P");
  const name = `Project ${key}`;

  await projects.goto();
  await projects.createProject(name, key, "A project created by the rebuilt end-to-end suite");
  await list.expectProjectHeader(name);
  await list.expectQuickAddStatesExcludeTerminal();
  await expect(page.getByTestId("filter-canceled")).toBeVisible();
  await expect(page.getByTestId("filter-canceled")).toContainText("Canceled");

  await list.quickAdd("A cascade deletion issue", "Review");
  await list.expectIssueInCategory("A cascade deletion issue", "review");

  await dashboard.deleteProject(key);
  await projects.goto();
  await expect(page.getByTestId(`project-card-${key}`)).toBeHidden();
});

test("adds, changes, and removes an explicit project member", async ({ page }) => {
  const projects = new ProjectsPage(page);
  const members = new MembersPage(page);
  const { password } = ownerCredentials();
  const key = uniqueProjectKey("M");
  const memberName = `Member ${key}`;
  const email = uniqueEmail("member");

  await createUserThroughApi(page, { name: memberName, email, password, role: "viewer" });
  await projects.goto();
  await projects.createProject(`Members ${key}`, key);

  await members.goto(key);
  await expect(members.row(memberName)).toHaveCount(0);
  await members.addMember(memberName, "Member");
  await members.setRole(memberName, "Viewer");
  await members.remove(memberName);

  await deleteProjectIfPresent(page, key);
});

test("dashboard overview, user administration, and bulk issue deletion work through commands", async ({ page }) => {
  const projects = new ProjectsPage(page);
  const list = new IssueListPage(page);
  const dashboard = new DashboardPage(page);
  const key = uniqueProjectKey("D");
  const userEmail = uniqueEmail("dashboard-user");
  const userName = `Dashboard ${key}`;
  const { password } = ownerCredentials();

  await projects.goto();
  await projects.createProject(`Dashboard ${key}`, key);
  await list.quickAdd("Bulk delete one");
  await list.quickAdd("Bulk delete two");
  const firstKey = await list.keyForIssue("Bulk delete one");
  const secondKey = await list.keyForIssue("Bulk delete two");

  await dashboard.goto();
  await dashboard.expectOverview();
  await expect(page.getByTestId("recent-changes")).toContainText(`created ${key}-1`);
  await expect(page.getByTestId("recent-changes")).toContainText(`created project ${key}`);

  await dashboard.createUser(userName, userEmail, password, "Viewer");
  await dashboard.setGlobalRole(userEmail, "Member");
  await dashboard.setActive(userEmail, false);
  await dashboard.setActive(userEmail, true);

  await dashboard.deleteIssues([firstKey, secondKey]);
  await list.goto(key);
  await list.expectIssueHidden("Bulk delete one");
  await list.expectIssueHidden("Bulk delete two");

  await deleteProjectIfPresent(page, key);
});

test("owners see the dashboard link while non-owners are refused dashboard access", async ({ page }) => {
  const auth = new AuthPage(page);
  const { password } = ownerCredentials();
  const email = uniqueEmail("viewer-access");
  await createUserThroughApi(page, { name: "Viewer Access", email, password, role: "viewer" });

  await page.context().clearCookies();
  await auth.goto();
  await auth.signInSuccessfully(email, password);
  await expect(page.getByTestId("dashboard-link")).toBeHidden();
  await page.goto("/dashboard");
  await expect(page.getByTestId("dashboard-forbidden")).toContainText("The dashboard is available to global owners.");
  const response = await page.request.get("/api/dashboard/overview");
  expect(response.status()).toBe(403);
});
