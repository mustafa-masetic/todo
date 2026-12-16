import { expect, type Page } from "@playwright/test";

export class ProjectsPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto("/");
    await expect(this.page.getByRole("heading", { name: "Projects" })).toBeVisible();
  }

  async createProject(name: string, key: string, description = "End-to-end test project") {
    await this.page.getByTestId("new-project-button").click();
    await this.page.getByTestId("project-name-input").fill(name);
    await this.page.getByTestId("project-key-input").fill(key);
    await this.page.getByTestId("project-description-input").fill(description);
    await this.page.getByTestId("create-project-submit").click();
    await expect(this.page).toHaveURL(new RegExp(`/projects/${key}$`));
    await expect(this.page.getByRole("heading", { name })).toBeVisible();
  }

  async openProject(key: string) {
    await this.page.getByTestId(`project-card-${key}`).click();
    await expect(this.page).toHaveURL(new RegExp(`/projects/${key}$`));
  }

  async expectProjectCard(key: string, name: string) {
    const card = this.page.getByTestId(`project-card-${key}`);
    await expect(card).toBeVisible();
    await expect(card).toContainText(name);
  }
}
