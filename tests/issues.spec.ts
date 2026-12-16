import { expect, test } from "@playwright/test";
import { IssueDetailPage } from "./pom/issue-detail.page";
import { IssueListPage } from "./pom/issue-list.page";
import { signInAndCreateProject } from "./pom/flows";

const markdownBody = `## Acceptance

Write the body in **markdown** and keep the checklist live.

- [ ] First checklist item
- [ ] Second checklist item

\`\`\`ts
const answer: string = "yes";
\`\`\`
`;

test.describe("issues", () => {
  let projectKey = "";
  let issueKey = "";

  test.beforeEach(async ({ page }) => {
    const setup = await signInAndCreateProject(page, "I");
    projectKey = setup.key;
    issueKey = `${projectKey}-1`;
    await setup.issues.quickAdd(`Issue ${issueKey}`, "Backlog");
    await setup.issues.expectIssue(issueKey, `Issue ${issueKey}`);
  });

  test("quick-adds an issue with Enter into the selected status", async ({ page }) => {
    const setupIssues = new IssueListPage(page);
    await setupIssues.expectIssueInGroup(issueKey, "Backlog");
  });

  test("edits markdown and renders headings, code, and checklists", async ({ page }) => {
    const detail = new IssueDetailPage(page);
    const setupIssues = new IssueListPage(page);
    await setupIssues.openIssue(issueKey);
    await detail.editBody(markdownBody, `Renamed ${issueKey}`);
    await expect(page.getByTestId("issue-title")).toHaveText(`Renamed ${issueKey}`);
    await detail.expectMarkdownRendered("Acceptance");
    await detail.expectChecklistProgress("0/2");
  });

  test("ticks a checklist item and records it in history", async ({ page }) => {
    const detail = new IssueDetailPage(page);
    const setupIssues = new IssueListPage(page);
    await setupIssues.openIssue(issueKey);
    await detail.editBody(markdownBody);
    await detail.toggleChecklistItem(0);
    await detail.expectChecklistProgress("1/2");
    await detail.expectHistory("checked First checklist item");
  });

  test("adds a markdown comment", async ({ page }) => {
    const detail = new IssueDetailPage(page);
    const setupIssues = new IssueListPage(page);
    await setupIssues.openIssue(issueKey);
    await detail.addComment("This is **ready** for another look.");
    await detail.expectComment("This is ready for another look.");
    await detail.expectHistory("commented");
  });

  test("changes status from the detail side panel and records the move", async ({ page }) => {
    const detail = new IssueDetailPage(page);
    const setupIssues = new IssueListPage(page);
    await setupIssues.openIssue(issueKey);
    await detail.changeStatus("Review");
    await detail.expectStatus("Review");
    await detail.expectHistory("moved it from Backlog to Review");
  });
});
