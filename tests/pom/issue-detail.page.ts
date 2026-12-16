import { expect, type Page } from "@playwright/test";

export class IssueDetailPage {
  constructor(private readonly page: Page) {}

  async editBody(body: string, title?: string) {
    await this.page.getByTestId("edit-issue").click();
    if (title) await this.page.getByTestId("issue-title-input").fill(title);
    await this.page.getByTestId("issue-body-input").fill(body);
    await this.page.getByTestId("save-edit").click();
    await expect(this.page.getByTestId("issue-edit-form")).toBeHidden();
  }

  async expectMarkdownRendered(heading: string) {
    await expect(this.page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(this.page.locator(".markdown .code-keyword").first()).toBeVisible();
  }

  async toggleChecklistItem(index: number) {
    await this.page.getByTestId(`markdown-checkbox-${index}`).click();
  }

  async expectChecklistProgress(progress: string) {
    await expect(this.page.getByTestId("checklist-progress")).toHaveText(progress);
  }

  async addComment(markdown: string) {
    await this.page.getByTestId("comment-input").fill(markdown);
    await this.page.getByTestId("comment-submit").click();
  }

  async expectComment(text: string) {
    await expect(this.page.getByTestId("comments-section")).toContainText(text);
  }

  async changeStatus(label: string) {
    await this.page.getByTestId("status-select").selectOption({ label });
  }

  async expectStatus(label: string) {
    const select = this.page.getByTestId("status-select");
    await expect
      .poll(async () => select.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0]?.textContent ?? ""))
      .toBe(label);
  }

  async expectHistory(text: string) {
    await expect(this.page.getByTestId("history-section")).toContainText(text);
  }
}
