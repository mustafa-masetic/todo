import { expect, type Page } from "@playwright/test";

export class DashboardPage {
  constructor(private readonly page: Page) {}

  async goto(section: "overview" | "users" | "projects" | "issues" = "overview") {
    await this.page.goto(section === "overview" ? "/dashboard" : `/dashboard/${section}`);
    await expect(this.page.getByTestId("dashboard-page")).toBeVisible();
  }

  async expectOverview() {
    await expect(this.page.getByTestId("dashboard-overview")).toBeVisible();
    await expect(this.page.getByTestId("recent-changes")).toBeVisible();
    await expect(this.page.locator(".kpi")).toHaveCount(5);
  }

  async createUser(name: string, email: string, password: string, role = "Viewer") {
    await this.goto("users");
    await this.page.getByTestId("new-user-button").click();
    await this.page.getByTestId("new-user-name").fill(name);
    await this.page.getByTestId("new-user-email").fill(email);
    await this.page.getByTestId("new-user-role").selectOption({ label: role });
    await this.page.getByTestId("new-user-password").fill(password);
    await this.page.getByTestId("create-user-submit").click();
    await expect(this.page.getByTestId("new-user-dialog")).toBeHidden();
    await expect(this.userRow(email)).toBeVisible();
  }

  userRow(email: string) {
    return this.page.locator("tr", { hasText: email });
  }

  async setGlobalRole(email: string, role: string) {
    await this.userRow(email).locator("select").selectOption({ label: role });
    await expect(this.userRow(email).locator("select")).toHaveValue(role.toLowerCase());
  }

  async setActive(email: string, active: boolean) {
    const row = this.userRow(email);
    await row.getByRole("button", { name: active ? "Reactivate" : "Deactivate" }).click();
    await expect(row.getByRole("button", { name: active ? "Deactivate" : "Reactivate" })).toBeVisible();
  }

  async deleteProject(projectKey: string) {
    await this.goto("projects");
    await expect(this.page.getByTestId(`dashboard-project-${projectKey}`)).toBeVisible();
    await this.page.getByTestId(`project-delete-${projectKey}`).click();
    await expect(this.page.getByTestId("delete-dialog")).toBeVisible();
    await this.page.getByTestId("delete-confirm-input").fill("wrong-key");
    await expect(this.page.getByTestId("delete-confirm-submit")).toBeDisabled();
    await this.page.getByTestId("delete-confirm-input").fill(projectKey);
    await this.page.getByTestId("delete-confirm-submit").click();
    await expect(this.page.getByTestId("delete-dialog")).toBeHidden();
    await expect(this.page.getByTestId(`dashboard-project-${projectKey}`)).toBeHidden();
  }

  async deleteIssues(keys: string[]) {
    await this.goto("issues");
    for (const key of keys) {
      await this.page.getByTestId(`select-issue-${key}`).check();
    }
    await this.page.getByTestId("bulk-delete").click();
    await expect(this.page.getByTestId("delete-dialog")).toBeVisible();
    await this.page.getByTestId("delete-confirm-submit").click();
    await expect(this.page.getByTestId("delete-dialog")).toBeHidden();
    for (const key of keys) {
      await expect(this.page.getByTestId(`dashboard-issue-${key}`)).toBeHidden();
    }
  }
}
