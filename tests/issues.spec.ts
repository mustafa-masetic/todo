import { expect, test, type Page } from "@playwright/test";
import { AuthPage } from "./pom/auth.page";
import { IssueDetailPage } from "./pom/issue-detail.page";
import { IssueListPage } from "./pom/issue-list.page";
import { ProjectsPage } from "./pom/projects.page";
import { deleteProjectIfPresent, ownerCredentials, uniqueProjectKey } from "./pom/utils";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

test.beforeEach(async ({ page }) => {
  const auth = new AuthPage(page);
  await auth.goto();
  const { email, password } = ownerCredentials();
  await auth.signInSuccessfully(email, password);
});

async function createProjectWithIssue(page: Page, prefix: string, title: string) {
  const projects = new ProjectsPage(page);
  const list = new IssueListPage(page);
  const key = uniqueProjectKey(prefix);
  await projects.goto();
  await projects.createProject(`Issues ${key}`, key);
  await list.quickAdd(title);
  return { key, list };
}

test("edits markdown, toggles checklist items, comments, moves status, records history, and deletes an issue", async ({ page }) => {
  const title = "Detail workflow issue";
  const { key, list } = await createProjectWithIssue(page, "I", title);
  const detail = new IssueDetailPage(page);

  const issueKey = await list.openIssue(title);
  await detail.expectLoaded(issueKey);
  await detail.editBody("## Acceptance\n\n- [ ] write the test\n- [x] ship the fix\n\nA `code` sample.");
  await detail.expectBodyContains("write the test");
  await expect(page.locator(".detail .markdown code").first()).toContainText("code");
  await detail.toggleFirstChecklistItem();
  await expect(page.getByTestId("issue-detail-page")).toContainText("1/2");
  await detail.addComment("A threaded **markdown** comment");
  await detail.selectStatus("In progress");

  await detail.expectHistoryContains("created");
  await detail.expectHistoryContains("edited the body");
  await detail.expectHistoryContains("checked write the test");
  await detail.expectHistoryContains("moved it from Backlog to In progress");
  await detail.expectHistoryContains("commented");

  await detail.deleteIssue();
  await list.expectIssueHidden(title);
  await deleteProjectIfPresent(page, key);
});

test("labels and priority appear in detail and rows and compose into bookmarkable filters", async ({ page }) => {
  const { key, list } = await createProjectWithIssue(page, "L", "Filtered alpha issue");
  await list.createLabel(`Alpha ${key}`, "purple");
  await list.createLabel(`Beta ${key}`, "teal");
  await list.quickAdd("Filtered beta issue");

  const detail = new IssueDetailPage(page);
  await list.openIssue("Filtered alpha issue");
  await detail.selectPriority("urgent");
  await detail.selectLabels([`Alpha ${key}`]);
  await detail.expectHistoryContains("set priority to urgent");
  await detail.expectHistoryContains(`set labels to Alpha ${key}`);

  await list.goto(key);
  const alphaRow = page.locator(".row").filter({ hasText: "Filtered alpha issue" });
  await expect(alphaRow).toContainText(`Alpha ${key}`);
  await expect(alphaRow.locator('[title="priority urgent"]')).toBeVisible();

  await list.setPriorityFilter("urgent");
  await list.setLabelFilterByName(`Alpha ${key}`);
  await list.expectIssueVisible("Filtered alpha issue");
  await list.expectIssueHidden("Filtered beta issue");
  expect(page.url()).toContain("priority=urgent");
  expect(page.url()).toContain("labelId=");

  await page.reload();
  await expect(page.getByTestId("filter-priority")).toHaveValue("urgent");
  await list.expectIssueVisible("Filtered alpha issue");
  await list.expectIssueHidden("Filtered beta issue");

  await deleteProjectIfPresent(page, key);
});

test("uploads, lists, downloads, embeds, and deletes an attachment without credentials in the URL", async ({ page }) => {
  const title = "Attachment issue";
  const { key, list } = await createProjectWithIssue(page, "A", title);
  const detail = new IssueDetailPage(page);

  await list.openIssue(title);
  await detail.uploadAttachment("pixel.png", png, "image/png");
  await expect(detail.attachmentRow("pixel.png")).toContainText(/\d+ B · \S+ ·/);
  await detail.expectAttachmentDownloadUrlSafe("pixel.png");
  await detail.downloadAttachment("pixel.png");

  await detail.copyAttachmentMarkdown("pixel.png");
  await expect(page.getByTestId("edit-body")).toHaveValue(/!\[pixel\.png\]\(attachment:\/\/[A-Z0-9]+\)/);
  await page.getByTestId("save-edit").click();
  await expect(page.locator(".detail .markdown img").first()).toBeVisible();
  const imageSrc = await page.locator(".detail .markdown img").first().getAttribute("src");
  expect(imageSrc).toContain("signature=");
  expect(imageSrc).not.toContain("vg_session");

  await detail.deleteAttachment("pixel.png");
  await detail.expectHistoryContains("attached pixel.png");
  await detail.expectHistoryContains("deleted attachment pixel.png");

  await deleteProjectIfPresent(page, key);
});
