import { expect, type Page } from "@playwright/test";

export function groupTestId(statusName: string): string {
  return `group-${statusName.toLowerCase().replaceAll(" ", "-")}`;
}

export class IssueListPage {
  constructor(private readonly page: Page) {}

  async goto(projectKey: string) {
    await this.page.goto(`/projects/${projectKey}`);
    await expect(this.page.getByTestId("issue-list-page")).toBeVisible();
  }

  async quickAdd(title: string, status = "Backlog") {
    await this.page.getByTestId("quick-add-title").fill(title);
    await this.page.getByTestId("quick-add-status").selectOption({ label: status });
    await this.page.getByTestId("quick-add-title").press("Enter");
  }

  async expectIssue(key: string, title: string) {
    const row = this.page.getByTestId(`issue-row-${key}`);
    await expect(row).toBeVisible();
    await expect(row).toContainText(title);
  }

  async expectIssueInGroup(key: string, statusName: string) {
    await expect(this.page.getByTestId(groupTestId(statusName)).getByTestId(`issue-row-${key}`)).toBeVisible();
  }

  async openIssue(key: string) {
    await this.page.getByTestId(`issue-row-${key}`).click();
    await expect(this.page).toHaveURL(new RegExp(`/issues/${key}$`));
  }

  async filter(statusTestId: string) {
    await this.page.getByTestId(statusTestId).click();
  }

  async expectEmptyProject(firstKey: string) {
    await expect(this.page.getByTestId("empty-project")).toContainText("No issues yet");
    await expect(this.page.getByTestId("empty-project")).toContainText(firstKey);
  }
}
