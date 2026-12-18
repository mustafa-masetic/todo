import { expect, type Page } from "@playwright/test";

export class IssueDetailPage {
  constructor(private readonly page: Page) {}

  async expectLoaded(issueKey: string) {
    await expect(this.page.getByTestId("issue-detail-page")).toBeVisible();
    await expect(this.page.getByTestId("issue-key")).toHaveText(issueKey);
  }

  async expectNoCardStatusControls() {
    await expect(this.page.getByTestId("issue-detail-page")).toBeVisible();
    await expect(this.page.locator(".detail .markdown-editor")).toHaveCount(0);
  }

  async editBody(body: string) {
    await this.page.getByTestId("edit-issue").click();
    await expect(this.page.getByTestId("edit-body")).toBeVisible();
    await this.page.getByTestId("edit-body").fill(body);
    await this.page.getByTestId("save-edit").click();
    await expect(this.page.getByTestId("save-edit")).toBeHidden();
  }

  async rename(title: string) {
    await this.page.getByTestId("edit-issue").click();
    await this.page.getByTestId("edit-title").fill(title);
    await this.page.getByTestId("save-edit").click();
    await expect(this.page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  }

  async expectBodyContains(text: string) {
    await expect(this.page.locator(".detail .markdown").first()).toContainText(text);
  }

  async toggleFirstChecklistItem() {
    const checkbox = this.page.locator(".detail .markdown input[type='checkbox']").first();
    await checkbox.click();
    await expect(checkbox).toBeChecked();
  }

  async addComment(body: string) {
    await this.page.getByTestId("comment-input").fill(body);
    await this.page.getByTestId("comment-submit").click();
    await expect(this.page.getByTestId("comments-list")).toContainText(body);
  }

  async selectStatus(label: string) {
    await this.page.getByTestId("detail-status").selectOption({ label });
    await expect(this.page.getByTestId("detail-status").locator("option:checked")).toHaveText(label);
  }

  async selectPriority(priority: string) {
    await this.page.getByTestId("detail-priority").selectOption(priority);
    await expect(this.page.getByTestId("detail-priority")).toHaveValue(priority);
  }

  async selectLabels(labels: string[]) {
    await this.page.getByTestId("detail-labels").selectOption(labels.map((label) => ({ label })));
    const selected = await this.page.getByTestId("detail-labels").locator("option:checked").allTextContents();
    for (const label of labels) expect(selected).toContain(label);
  }

  async selectAssignee(name: string) {
    await this.page.getByTestId("detail-assignee").selectOption({ label: name });
    await expect(this.page.getByTestId("detail-assignee").locator("option:checked")).toHaveText(name);
  }

  async expectHistoryContains(text: string) {
    await expect(this.page.getByTestId("history-list")).toContainText(text);
  }

  async uploadAttachment(name: string, content: string | Buffer, mimeType = "text/plain") {
    const before = await this.page.locator(".attachment-row").count();
    await this.page.getByTestId("attachment-file-input").setInputFiles({
      name,
      mimeType,
      buffer: typeof content === "string" ? Buffer.from(content) : content
    });
    await expect(this.page.locator(".attachment-row")).toHaveCount(before + 1);
    await expect(this.attachmentRow(name)).toBeVisible();
  }

  attachmentRow(name: string) {
    return this.page.locator(".attachment-row").filter({ hasText: name }).first();
  }

  async expectAttachmentDownloadUrlSafe(name: string) {
    const href = await this.attachmentRow(name).locator("a[download]").getAttribute("href");
    expect(href).toBeTruthy();
    expect(href).toContain("/api/attachments/");
    expect(href).toContain("signature=");
    expect(href).not.toContain("vg_session");
    expect(href).not.toContain("token=");
  }

  async copyAttachmentMarkdown(name: string) {
    await this.attachmentRow(name).locator("button").first().click();
    await expect(this.page.getByTestId("edit-body")).toBeVisible();
  }

  async deleteAttachment(name: string) {
    await this.attachmentRow(name).getByRole("button", { name: `Delete ${name}` }).click();
    await expect(this.attachmentRow(name)).toBeHidden();
  }

  async downloadAttachment(name: string) {
    const downloadPromise = this.page.waitForEvent("download");
    await this.attachmentRow(name).locator("a[download]").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(name);
  }

  async deleteIssue() {
    await this.page.getByTestId("delete-issue").click();
    await expect(this.page.getByTestId("delete-dialog")).toBeVisible();
    await this.page.getByTestId("delete-confirm-submit").click();
    await expect(this.page.getByTestId("issue-list-page")).toBeVisible();
  }
}
