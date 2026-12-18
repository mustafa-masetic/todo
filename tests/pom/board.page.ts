import { expect, type Locator, type Page } from "@playwright/test";

export function columnTestId(columnName: string): string {
  return `board-column-${columnName.toLowerCase().replaceAll(" ", "-")}`;
}

function slug(columnName: string): string {
  return columnName.toLowerCase().replaceAll(" ", "-");
}

export class BoardPage {
  constructor(private readonly page: Page) {}

  async goto(projectKey: string) {
    await this.page.goto(`/projects/${projectKey}/board`);
    await expect(this.page.getByTestId("board")).toBeVisible();
    await this.page.evaluate(() => document.fonts.ready);
  }

  card(key: string) {
    return this.page.getByTestId(`board-card-${key}`);
  }

  column(name: string) {
    return this.page.getByTestId(columnTestId(name));
  }

  list(name: string) {
    return this.page.getByTestId(`board-list-${slug(name)}`);
  }

  canceledToggle() {
    return this.page.getByTestId("board-canceled-toggle");
  }

  async expectCardInColumn(key: string, columnName: string) {
    await expect(this.column(columnName).getByTestId(`board-card-${key}`)).toBeVisible();
  }

  async expectNoHandles() {
    await expect(this.page.locator("[data-test-id^='board-card-drag-']")).toHaveCount(0);
  }

  async cardKeysInColumn(columnName: string): Promise<string[]> {
    return this.column(columnName)
      .locator('article[data-test-id^="board-card-"]')
      .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-test-id")?.replace("board-card-", "") ?? ""));
  }

  private async centerOf(locator: Locator) {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) throw new Error("Could not measure board geometry.");
    const viewport = this.page.viewportSize();
    const left = Math.max(box.x, 0);
    const right = Math.min(box.x + box.width, viewport?.width ?? box.x + box.width);
    return { x: (left + right) / 2, y: box.y + box.height / 2, box };
  }

  async startDrag(key: string) {
    const source = await this.centerOf(this.card(key));
    await this.page.mouse.move(source.x, source.y);
    await this.page.mouse.down();
    await this.page.mouse.move(source.x + 12, source.y + 2, { steps: 3 });
    await expect(this.page.getByTestId("board-drag-overlay")).toBeVisible();
  }

  async moveDragTo(target: Locator, offsetY?: number) {
    const point = await this.centerOf(target);
    await this.page.mouse.move(point.x, offsetY === undefined ? point.y : point.box.y + offsetY, { steps: 12 });
  }

  async dropDrag() {
    await this.page.waitForTimeout(100);
    await this.page.mouse.up();
    await this.page.waitForTimeout(300);
  }

  async dragCardToColumn(key: string, columnName: string) {
    await this.startDrag(key);
    await this.moveDragTo(this.column(columnName), 120);
    await expect(this.column(columnName)).toHaveClass(/\bover\b/);
    await this.dropDrag();
  }

  async dragCardToCanceledToggle(key: string) {
    await this.startDrag(key);
    await this.moveDragTo(this.canceledToggle());
    await expect(this.canceledToggle()).toHaveClass(/\bover\b/);
    await this.dropDrag();
  }

  async dragCardToCard(key: string, targetKey: string) {
    await this.startDrag(key);
    await this.moveDragTo(this.card(targetKey), 8);
    await this.dropDrag();
  }

  async clickCard(key: string) {
    await this.page.getByTestId(`board-card-link-${key}`).click();
  }

  async moveCardWithKeyboard(key: string, columnName: string, direction: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown") {
    const card = this.card(key);
    await card.focus();
    await this.page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const board = document.querySelector("[data-test-id=board]");
          let last = -1;
          let stable = 0;
          const tick = () => {
            const left = board?.scrollLeft ?? 0;
            stable = left === last ? stable + 1 : 0;
            last = left;
            if (stable >= 5) resolve();
            else requestAnimationFrame(tick);
          };
          tick();
        })
    );
    await this.page.keyboard.press("Space");
    await expect(card).toHaveClass(/dragging/);
    await expect(this.page.getByTestId("board-drag-overlay")).toBeVisible();
    await this.page.waitForTimeout(150);
    await this.page.keyboard.press(direction);
    await expect(this.column(columnName)).toHaveClass(/\bover\b/);
    await this.page.keyboard.press("Space");
  }

  async openColumnMenu(columnName: string) {
    await this.page.getByTestId(`board-menu-${slug(columnName)}`).click();
    await expect(this.page.getByTestId("board-menu")).toBeVisible();
  }

  async hideColumn(columnName: string) {
    await this.openColumnMenu(columnName);
    await this.page.getByTestId("board-menu-hide").click();
    await expect(this.column(columnName)).toHaveCount(0);
  }

  async showColumn(columnName: string) {
    await this.page.getByTestId(`board-show-${slug(columnName)}`).click();
    await expect(this.column(columnName)).toBeVisible();
  }

  async toggleDoneRecency() {
    await this.openColumnMenu("Done");
    await this.page.getByTestId("board-menu-recency").click();
  }

  async expectDoneRecency(on: boolean) {
    await this.openColumnMenu("Done");
    await expect(this.page.getByTestId("board-menu-recency")).toHaveAttribute("aria-checked", on ? "true" : "false");
    await this.page.keyboard.press("Escape");
    await expect(this.page.getByTestId("board-menu")).toHaveCount(0);
  }

  async openNewIssue(columnName: string) {
    await this.page.getByTestId(`board-add-${slug(columnName)}`).click();
    await expect(this.page.getByTestId("new-issue-dialog")).toBeVisible();
    await expect(this.page.getByTestId("new-issue-title")).toBeFocused();
  }

  async chooseStatus(name: string) {
    await this.page.getByTestId("new-issue-status").click();
    await this.page.getByTestId(`new-issue-status-${slug(name)}`).click();
  }

  async choosePriority(priority: string) {
    await this.page.getByTestId("new-issue-priority").click();
    await this.page.getByTestId(`new-issue-priority-${priority}`).click();
  }

  async toggleLabel(labelId: string) {
    await this.page.getByTestId("new-issue-labels").click();
    await this.page.getByTestId(`new-issue-label-${labelId}`).click();
    await this.page.keyboard.press("Escape");
    await expect(this.page.getByTestId("new-issue-menu-labels")).toHaveCount(0);
  }
}
