import { expect, test } from "@playwright/test";
import { AuthPage } from "./pom/auth.page";
import { IssueDetailPage } from "./pom/issue-detail.page";
import { IssueListPage } from "./pom/issue-list.page";
import { ProjectsPage } from "./pom/projects.page";
import { deleteProjectIfPresent, ownerCredentials, uniqueProjectKey } from "./pom/utils";

test.beforeEach(async ({ page }) => {
  const auth = new AuthPage(page);
  await auth.goto();
  const { email, password } = ownerCredentials();
  await auth.signInSuccessfully(email, password);
});

test("searches titles and bodies across projects with bookmarkable combinable filters", async ({ page }) => {
  const projects = new ProjectsPage(page);
  const list = new IssueListPage(page);
  const detail = new IssueDetailPage(page);
  const needle = `needle${Date.now()}`;
  const keyA = uniqueProjectKey("S");
  const keyB = uniqueProjectKey("X");

  await projects.goto();
  await projects.createProject(`Search ${keyA}`, keyA);
  await list.quickAdd("Cross project alpha");
  const alphaKey = await list.keyForIssue("Cross project alpha");
  await list.openIssue("Cross project alpha");
  await detail.editBody(`Alpha body containing ${needle}`);

  await projects.goto();
  await projects.createProject(`Search ${keyB}`, keyB);
  await list.quickAdd(`Cross project beta ${needle}`);
  const betaKey = await list.keyForIssue(`Cross project beta ${needle}`);

  await page.goto(`/search?q=${encodeURIComponent(needle)}`);
  await expect(page.getByTestId("search-page")).toBeVisible();
  await expect(page.getByTestId(`search-result-${alphaKey}`)).toBeVisible();
  await expect(page.getByTestId(`search-result-${betaKey}`)).toBeVisible();

  await page.getByTestId("filter-project").selectOption(keyA);
  await expect(page.getByTestId(`search-result-${alphaKey}`)).toBeVisible();
  await expect(page.getByTestId(`search-result-${betaKey}`)).toBeHidden();
  expect(page.url()).toContain(`projectKey=${keyA}`);
  expect(page.url()).toContain(`q=${needle}`);

  await page.reload();
  await expect(page.getByTestId("filter-project")).toHaveValue(keyA);
  await expect(page.getByTestId(`search-result-${alphaKey}`)).toBeVisible();
  await expect(page.getByTestId(`search-result-${betaKey}`)).toBeHidden();

  await deleteProjectIfPresent(page, keyA);
  await deleteProjectIfPresent(page, keyB);
});

test("keyboard shortcuts navigate, focus creation and search, edit details, and ignore typing", async ({ page }) => {
  const projects = new ProjectsPage(page);
  const list = new IssueListPage(page);
  const projectKey = uniqueProjectKey("K");

  await projects.goto();
  await projects.createProject(`Keys ${projectKey}`, projectKey);
  await list.quickAdd("Keyboard edit target");

  await page.keyboard.press("?");
  await expect(page.getByTestId("shortcut-help")).toBeVisible();
  await expect(page.getByTestId("shortcut-help")).toContainText("New issue");
  await page.getByTestId("close-shortcut-help").click();

  await page.getByTestId("quick-add-title").click();
  await page.keyboard.press("c");
  await expect(page.getByTestId("quick-add-title")).toHaveValue("c");
  await page.getByTestId("quick-add-title").fill("");
  await page.getByRole("heading", { name: `Keys ${projectKey}` }).click();
  await page.keyboard.press("c");
  await expect(page.getByTestId("quick-add-title")).toBeFocused();

  await page.getByTestId("quick-add-title").fill("");
  await page.getByRole("heading", { name: `Keys ${projectKey}` }).click();
  await page.keyboard.press("/");
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByTestId("global-search-input")).toBeFocused();

  await page.keyboard.press("/");
  await expect(page.getByTestId("global-search-input")).toHaveValue("/");

  await list.goto(projectKey);
  await page.keyboard.press("g");
  await page.keyboard.press("b");
  await expect(page).toHaveURL(new RegExp(`/projects/${projectKey}/board$`));
  await page.keyboard.press("g");
  await page.keyboard.press("l");
  await expect(page).toHaveURL(new RegExp(`/projects/${projectKey}$`));

  await list.openIssue("Keyboard edit target");
  await page.keyboard.press("e");
  await expect(page.getByTestId("edit-body")).toBeVisible();

  await page.keyboard.press("g");
  await page.keyboard.press("p");
  await expect(page).toHaveURL(/\/$/);

  await deleteProjectIfPresent(page, projectKey);
});
