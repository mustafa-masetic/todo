import { expect, test } from "@playwright/test";
import { AuthPage } from "./pom/auth.page";
import { IssueListPage } from "./pom/issue-list.page";
import { ProjectsPage } from "./pom/projects.page";
import { ownerCredentials, uniqueProjectKey } from "./pom/utils";

test.describe("projects", () => {
  test("creates a project and opens its empty issue list", async ({ page }) => {
    const credentials = ownerCredentials();
    const key = uniqueProjectKey("P");
    const name = `Project ${key}`;
    const auth = new AuthPage(page);
    const projects = new ProjectsPage(page);
    const issues = new IssueListPage(page);

    await auth.goto();
    await auth.signInSuccessfully(credentials.email, credentials.password);
    await projects.createProject(name, key, "A **small** project created in the browser.");
    await issues.expectEmptyProject(`${key}-1`);
  });

  test("validates the editable project key format", async ({ page }) => {
    const credentials = ownerCredentials();
    const auth = new AuthPage(page);
    const projects = new ProjectsPage(page);

    await auth.goto();
    await auth.signInSuccessfully(credentials.email, credentials.password);
    await projects.goto();
    await page.getByTestId("new-project-button").click();
    await page.getByTestId("project-name-input").fill("Invalid key project");
    await page.getByTestId("project-key-input").fill("B4D");
    await expect(page.getByTestId("project-key-input")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("create-project-submit")).toBeDisabled();
    await page.getByTestId("close-new-project").click();
  });
});
