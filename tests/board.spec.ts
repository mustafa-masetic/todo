import { expect, test } from "@playwright/test";
import { BoardPage } from "./pom/board.page";
import { signInAndCreateProject } from "./pom/flows";

test.describe("kanban board", () => {
  test("drags a card between columns", async ({ page }) => {
    const setup = await signInAndCreateProject(page, "B");
    const issueKey = `${setup.key}-1`;
    await setup.issues.quickAdd(`Board move ${issueKey}`, "Backlog");
    await setup.issues.expectIssue(issueKey, `Board move ${issueKey}`);

    const board = new BoardPage(page);
    await board.goto(setup.key);
    await board.expectCardInColumn(issueKey, "Backlog");
    await board.dragCardToColumn(issueKey, "Todo");
    await board.expectCardInColumn(issueKey, "Todo");
    await expect(page.getByTestId("board-column-backlog").getByTestId(`board-card-${issueKey}`)).toHaveCount(0);
  });

  test("moves a card between columns with the card status control", async ({ page }) => {
    const setup = await signInAndCreateProject(page, "K");
    const issueKey = `${setup.key}-1`;
    await setup.issues.quickAdd(`Keyboard move ${issueKey}`, "Backlog");
    await setup.issues.expectIssue(issueKey, `Keyboard move ${issueKey}`);

    const board = new BoardPage(page);
    await board.goto(setup.key);
    await page.getByTestId(`board-card-status-${issueKey}`).selectOption({ label: "Todo" });
    await board.expectCardInColumn(issueKey, "Todo");
  });

  test("drags a card within a column to reorder it", async ({ page }) => {
    const setup = await signInAndCreateProject(page, "R");
    const firstKey = `${setup.key}-1`;
    const secondKey = `${setup.key}-2`;
    await setup.issues.quickAdd(`First ${firstKey}`, "Backlog");
    await setup.issues.expectIssue(firstKey, `First ${firstKey}`);
    await setup.issues.quickAdd(`Second ${secondKey}`, "Backlog");
    await setup.issues.expectIssue(secondKey, `Second ${secondKey}`);

    const board = new BoardPage(page);
    await board.goto(setup.key);
    await expect.poll(() => board.cardKeysInColumn("Backlog")).toEqual([firstKey, secondKey]);
    await board.dragCardToCard(firstKey, secondKey);
    await expect.poll(() => board.cardKeysInColumn("Backlog")).toEqual([secondKey, firstKey]);
  });
});
