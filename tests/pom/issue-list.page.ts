import { expect, type Page } from "@playwright/test";

export class IssueListPage {
  constructor(private readonly page: Page) {}

  async goto(projectKey: string) {
    await this.page.goto(`/projects/${projectKey}`);
    await expect(this.page.getByTestId("issue-list-page")).toBeVisible();
  }

  async expectProjectHeader(name: string) {
    await expect(this.page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(this.page.getByTestId("list-tab")).toBeVisible();
    await expect(this.page.getByTestId("board-tab")).toBeVisible();
    await expect(this.page.getByTestId("members-tab")).toBeVisible();
  }

  async expectIssueVisible(title: string) {
    await expect(this.page.locator(".row").filter({ hasText: title }).first()).toBeVisible();
  }

  async expectIssueInCategory(title: string, category: string) {
    await expect(
      this.page.getByTestId(`group-${category}`).locator(".row").filter({ hasText: title }).first()
    ).toBeVisible();
  }

  async expectIssueHidden(title: string) {
    await expect(this.page.locator(".row").filter({ hasText: title })).toHaveCount(0);
  }

  async selectFilter(category: string) {
    await this.page.getByTestId(`filter-${category}`).click();
  }

  async expectOnlyCategory(category: string) {
    await expect(this.page.locator("[data-test-id^='group-']")).toHaveCount(1);
    await expect(this.page.getByTestId(`group-${category}`)).toBeVisible();
  }

  async quickAdd(title: string, stateLabel?: string) {
    await this.page.getByTestId("quick-add-title").fill(title);
    if (stateLabel) await this.page.getByTestId("quick-add-state").selectOption({ label: stateLabel });
    await this.page.getByTestId("quick-add-title").press("Enter");
    await expect(this.page.locator("[data-test-id^='issue-row-']").filter({ hasText: title }).first()).toBeVisible();
  }

  async quickAddWithButton(title: string) {
    await this.page.getByTestId("quick-add-title").fill(title);
    await this.page.getByTestId("quick-add-submit").click();
    await expect(this.page.locator("[data-test-id^='issue-row-']").filter({ hasText: title }).first()).toBeVisible();
  }

  async expectQuickAddStatesExcludeTerminal() {
    const options = this.page.getByTestId("quick-add-state").locator("option");
    await expect(options).toHaveCount(4);
    const labels = await options.allTextContents();
    expect(labels).toContain("Backlog");
    expect(labels).toContain("Review");
    expect(labels).not.toContain("Done");
    expect(labels).not.toContain("Canceled");
  }

  async keyForIssue(title: string): Promise<string> {
    const testId = await this.page
      .locator("[data-test-id^='issue-row-']")
      .filter({ hasText: title })
      .first()
      .getAttribute("data-test-id");
    if (!testId) throw new Error(`No issue link found for ${title}`);
    return testId.replace("issue-row-", "");
  }

  async openIssue(title: string) {
    await this.page.locator("[data-test-id^='issue-row-']").filter({ hasText: title }).first().click();
    await expect(this.page.getByTestId("issue-detail-page")).toBeVisible();
    return this.page.getByTestId("issue-key").innerText();
  }

  async search(query: string) {
    await this.page.getByTestId("list-search").fill(query);
    await this.page.getByTestId("list-search").press("Enter");
  }

  async setPriorityFilter(value: string) {
    await this.page.getByTestId("filter-priority").selectOption(value);
  }

  async setLabelFilterByName(name: string) {
    await this.page.getByTestId("filter-label").selectOption({ label: name });
  }

  async setAssigneeFilterByName(name: string) {
    await this.page.getByTestId("filter-assignee").selectOption({ label: name });
  }

  async createLabel(name: string, color = "purple") {
    await this.page.getByTestId("label-manager-toggle").click();
    await this.page.getByTestId("label-create-name").fill(name);
    await this.page.getByTestId("label-create-color").selectOption(color);
    await this.page.getByTestId("label-create-submit").click();
    await expect(this.page.getByTestId("label-manager")).toContainText(name);
  }
}
