import { expect, test, type Page } from "@playwright/test";
import { ulid } from "ulid";
import { AuthPage } from "./pom/auth.page";
import { BoardPage } from "./pom/board.page";
import { ProjectsPage } from "./pom/projects.page";
import { deleteProjectIfPresent, ownerCredentials, sendCommand, uniqueProjectKey } from "./pom/utils";

interface Setup {
  key: string;
  projectId: string;
  stateIds: Record<string, string>;
}

test.beforeEach(async ({ page }) => {
  const auth = new AuthPage(page);
  await auth.goto();
  const { email, password } = ownerCredentials();
  await auth.signInSuccessfully(email, password);
});

async function createProject(page: Page, prefix: string): Promise<Setup> {
  const key = uniqueProjectKey(prefix);
  const projects = new ProjectsPage(page);
  await projects.goto();
  await projects.createProject(`Board ${key}`, key);
  const response = await page.request.get(`/api/projects/${key}`);
  const body = (await response.json()) as { project: { id: string; workflowStates: Array<{ id: string; name: string }> } };
  return {
    key,
    projectId: body.project.id,
    stateIds: Object.fromEntries(body.project.workflowStates.map((state) => [state.name, state.id]))
  };
}

async function createIssue(page: Page, setup: Setup, title: string, stateName = "Backlog"): Promise<string> {
  const created = await sendCommand(page, "issue.create", {
    issueId: ulid(),
    projectId: setup.projectId,
    stateId: setup.stateIds[stateName],
    title,
    bodyMd: ""
  });
  const response = await page.request.get(`/api/projects/${setup.key}/issues`);
  const body = (await response.json()) as { issues: Array<{ id: string; key: string }> };
  const issue = body.issues.find((candidate) => candidate.id === created.entityId);
  if (!issue) throw new Error(`Issue ${title} was not found after creation.`);
  return issue.key;
}

async function moveIssue(page: Page, setup: Setup, key: string, stateName: string, rank = 1024) {
  const response = await page.request.get(`/api/projects/${setup.key}/issues`);
  const body = (await response.json()) as { issues: Array<{ id: string; key: string }> };
  const issue = body.issues.find((candidate) => candidate.key === key);
  if (!issue) throw new Error(`Issue ${key} not found.`);
  await sendCommand(page, "issue.move", { issueId: issue.id, stateId: setup.stateIds[stateName], rank });
}

async function expectHistory(page: Page, issueKey: string, text: string) {
  await page.goto(`/issues/${issueKey}`);
  await expect(page.getByTestId("history-section")).toContainText(text);
}

test("drags a card by its body to a column and onto the collapsed Canceled toggle", async ({ page }) => {
  const board = new BoardPage(page);
  const setup = await createProject(page, "D");
  const first = await createIssue(page, setup, "Drag me to Todo");
  const second = await createIssue(page, setup, "Drag me to Canceled", "Review");

  await board.goto(setup.key);
  await board.expectNoHandles();
  await board.expectCardInColumn(first, "Backlog");
  await board.dragCardToColumn(first, "Todo");
  await board.expectCardInColumn(first, "Todo");
  await expect(board.column("Todo")).not.toHaveClass(/\bover\b/);

  await board.dragCardToCanceledToggle(second);
  await expect(board.card(second)).toHaveCount(0);
  await board.canceledToggle().click();
  await board.expectCardInColumn(second, "Canceled");

  await expectHistory(page, first, "moved it from Backlog to Todo");
  await expectHistory(page, second, "moved it from Review to Canceled");
  await deleteProjectIfPresent(page, setup.key);
});

test("a click opens the issue, hovering does not recolour the card, and Escape cancels a drag", async ({ page }) => {
  const board = new BoardPage(page);
  const setup = await createProject(page, "C");
  const key = await createIssue(page, setup, "Click and cancel");

  await board.goto(setup.key);
  const before = await board.card(key).evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.borderTopColor, style.backgroundColor];
  });
  await board.card(key).hover({ position: { x: 4, y: 4 } });
  const after = await board.card(key).evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.borderTopColor, style.backgroundColor];
  });
  expect(after).toEqual(before);

  await board.startDrag(key);
  await board.moveDragTo(board.column("Todo"), 120);
  await expect(board.column("Todo")).toHaveClass(/\bover\b/);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("board-drag-overlay")).toHaveCount(0);
  await expect(board.column("Todo")).not.toHaveClass(/\bover\b/);
  await page.mouse.up();
  await board.expectCardInColumn(key, "Backlog");
  await page.reload();
  await board.expectCardInColumn(key, "Backlog");
  await expect(page).toHaveURL(new RegExp(`/projects/${setup.key}/board$`));

  await board.clickCard(key);
  await expect(page).toHaveURL(new RegExp(`/issues/${key}$`));
  await expect(page.getByTestId("issue-detail-page")).toBeVisible();
  await deleteProjectIfPresent(page, setup.key);
});

test("changes status with the keyboard", async ({ page }) => {
  const board = new BoardPage(page);
  const setup = await createProject(page, "K");
  const key = await createIssue(page, setup, "Keyboard move");

  await board.goto(setup.key);
  await board.moveCardWithKeyboard(key, "Todo", "ArrowRight");
  await board.expectCardInColumn(key, "Todo");
  await expectHistory(page, key, "moved it from Backlog to Todo");
  await deleteProjectIfPresent(page, setup.key);
});

test("reorders cards inside a column and persists the rank after reload", async ({ page }) => {
  const board = new BoardPage(page);
  const setup = await createProject(page, "R");
  const one = await createIssue(page, setup, "Rank one");
  const two = await createIssue(page, setup, "Rank two");

  await board.goto(setup.key);
  await expect.poll(() => board.cardKeysInColumn("Backlog")).toEqual([one, two]);
  await board.dragCardToCard(two, one);
  await expect.poll(() => board.cardKeysInColumn("Backlog")).toEqual([two, one]);
  await page.reload();
  await expect.poll(() => board.cardKeysInColumn("Backlog")).toEqual([two, one]);
  await deleteProjectIfPresent(page, setup.key);
});

test("plus on a column creates an issue with status, priority and a label, and Create more keeps the dialog open", async ({ page }) => {
  const board = new BoardPage(page);
  const setup = await createProject(page, "N");
  const labelId = ulid();
  await sendCommand(page, "label.create", { labelId, projectId: setup.projectId, name: "urgent-fix", color: "green" });

  await board.goto(setup.key);
  await board.openNewIssue("Todo");
  await expect(page.getByTestId("new-issue-status")).toContainText("Todo");
  await expect(page.getByTestId("new-issue-submit")).toBeDisabled();
  await page.getByTestId("new-issue-title").fill("Created from the Todo column");
  await page.getByTestId("new-issue-description").fill("Some **markdown**");
  await board.choosePriority("high");
  await board.toggleLabel(labelId);
  await expect(page.getByTestId("new-issue-labels")).toContainText("urgent-fix");
  await page.getByTestId("new-issue-title").press("Enter");
  await expect(page.getByTestId("new-issue-dialog")).toHaveCount(0);
  const created = board.column("Todo").locator("article", { hasText: "Created from the Todo column" });
  await expect(created).toBeVisible();
  await expect(created).toContainText("urgent-fix");
  await expect(created.getByLabel("Priority high")).toBeVisible();
  const createdKey = (await created.getAttribute("data-test-id"))?.replace("board-card-", "") ?? "";
  await expectHistory(page, createdKey, "created");

  await board.goto(setup.key);
  await board.openNewIssue("Backlog");
  await board.chooseStatus("Review");
  await page.getByTestId("new-issue-more").check();
  await page.getByTestId("new-issue-title").fill("First of many");
  await page.keyboard.press("Control+Enter");
  await expect(board.column("Review").locator("article", { hasText: "First of many" })).toBeVisible();
  await expect(page.getByTestId("new-issue-dialog")).toBeVisible();
  await expect(page.getByTestId("new-issue-title")).toHaveValue("");
  await expect(page.getByTestId("new-issue-title")).toBeFocused();
  await expect(page.getByTestId("new-issue-status")).toContainText("Review");
  await page.getByTestId("new-issue-title").fill("Second of many");
  await page.getByTestId("new-issue-submit").click();
  await expect(board.column("Review").locator("article", { hasText: "Second of many" })).toBeVisible();

  await page.getByTestId("new-issue-priority").click();
  await expect(page.getByTestId("new-issue-menu-priority")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("new-issue-menu-priority")).toHaveCount(0);
  await expect(page.getByTestId("new-issue-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("new-issue-dialog")).toHaveCount(0);
  await deleteProjectIfPresent(page, setup.key);
});

test("hides a column and orders Done by recency, both surviving a reload", async ({ page }) => {
  const board = new BoardPage(page);
  const setup = await createProject(page, "H");
  const older = await createIssue(page, setup, "Completed first", "Review");
  const newer = await createIssue(page, setup, "Completed second", "Review");
  await moveIssue(page, setup, older, "Done", 1024);
  await page.waitForTimeout(50);
  await moveIssue(page, setup, newer, "Done", 2048);

  await board.goto(setup.key);
  await expect.poll(() => board.cardKeysInColumn("Done")).toEqual([older, newer]);
  await board.toggleDoneRecency();
  await expect.poll(() => board.cardKeysInColumn("Done")).toEqual([newer, older]);
  await board.expectDoneRecency(true);
  await page.reload();
  await expect.poll(() => board.cardKeysInColumn("Done")).toEqual([newer, older]);
  await board.expectDoneRecency(true);
  await board.toggleDoneRecency();
  await expect.poll(() => board.cardKeysInColumn("Done")).toEqual([older, newer]);

  await board.hideColumn("In progress");
  await expect(page.getByTestId("board-hidden-columns")).toContainText("Hidden columns:");
  await page.reload();
  await expect(board.column("In progress")).toHaveCount(0);
  await expect(board.column("Todo")).toBeVisible();
  await board.showColumn("In progress");
  await page.reload();
  await expect(board.column("In progress")).toBeVisible();
  await expect(page.getByTestId("board-hidden-columns")).toHaveCount(0);
  await deleteProjectIfPresent(page, setup.key);
});

test("a column with many cards scrolls on its own while the headers stay in place", async ({ page }) => {
  test.setTimeout(120_000);
  const board = new BoardPage(page);
  const setup = await createProject(page, "S");
  for (let index = 1; index <= 14; index += 1) await createIssue(page, setup, `Scroll card ${index}`);
  await createIssue(page, setup, "Lonely todo card", "Todo");

  await board.goto(setup.key);
  const list = board.list("Backlog");
  await expect(board.card(`${setup.key}-14`)).toBeAttached();
  const metrics = await list.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  await expect(list).toHaveCSS("scrollbar-width", "thin");
  await expect(list).not.toHaveClass(/\bactive\b/);
  await expect(board.column("Todo")).toBeVisible();
  const columnBox = await board.column("Backlog").boundingBox();
  expect(columnBox?.height).toBeLessThanOrEqual(page.viewportSize()!.height - 250 + 1);

  const heading = page.getByRole("heading", { level: 1 });
  const columnHeader = board.column("Backlog").locator(".chead");
  const headingBefore = await heading.boundingBox();
  const headerBefore = await columnHeader.boundingBox();
  await list.evaluate((element) => {
    element.scrollTop = 300;
  });
  await expect(list).toHaveClass(/\bactive\b/);
  expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await heading.boundingBox()).toEqual(headingBefore);
  expect(await columnHeader.boundingBox()).toEqual(headerBefore);
  await expect(list).not.toHaveClass(/\bactive\b/, { timeout: 3000 });
  await deleteProjectIfPresent(page, setup.key);
});
