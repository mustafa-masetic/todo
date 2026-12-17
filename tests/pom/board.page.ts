import { expect, type Page } from "@playwright/test";

export function columnTestId(columnName: string): string {
  return `board-column-${columnName.toLowerCase().replaceAll(" ", "-")}`;
}

export class BoardPage {
  constructor(private readonly page: Page) {}

  async goto(projectKey: string) {
    await this.page.goto(`/projects/${projectKey}/board`);
    await expect(this.page.getByTestId("board-page")).toBeVisible();
  }

  card(key: string) {
    return this.page.getByTestId(`board-card-${key}`);
  }

  dragHandle(key: string) {
    return this.page.getByTestId(`board-card-drag-${key}`);
  }

  column(name: string) {
    return this.page.getByTestId(columnTestId(name));
  }

  async expectCardInColumn(key: string, columnName: string) {
    await expect(this.column(columnName).getByTestId(`board-card-${key}`)).toBeVisible();
  }

  async dragCardToColumn(key: string, columnName: string) {
    const source = this.dragHandle(key);
    const target = this.column(columnName);
    await expect(this.card(key)).toBeVisible();
    await expect(source).toBeVisible();
    await expect(target).toBeVisible();
    const sourceBox = await source.boundingBox();
    if (!sourceBox) throw new Error("Could not measure board source geometry.");

    const startX = sourceBox.x + sourceBox.width / 2;
    const startY = sourceBox.y + sourceBox.height / 2;
    await this.page.mouse.move(startX, startY);
    await this.page.mouse.down();
    await this.page.mouse.move(startX + 12, startY, { steps: 3 });

    for (let step = 0; step < 8; step += 1) {
      const targetBox = await target.boundingBox();
      if (!targetBox) throw new Error("Could not measure board target geometry.");
      await this.page.mouse.move(
        targetBox.x + Math.min(targetBox.width / 2, 150),
        targetBox.y + Math.min(targetBox.height - 20, 150),
        { steps: 2 }
      );
    }
    await this.page.waitForTimeout(100);
    await this.page.mouse.up();
  }

  async moveCardWithKeyboard(key: string, columnName: string, direction: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown") {
    const handle = this.dragHandle(key);
    await expect(handle).toBeVisible();
    await handle.focus();
    await this.page.keyboard.press("Space");
    await expect(this.card(key)).toHaveClass(/dragging/);
    await this.page.keyboard.press(direction);
    await expect(this.column(columnName)).toHaveClass(/over/);
    await this.page.keyboard.press("Space");
  }

  async dragCardToCard(key: string, targetKey: string) {
    const target = this.card(targetKey);
    await expect(target).toBeVisible();
    const targetBox = await target.boundingBox();
    if (!targetBox) throw new Error("Could not measure board card target geometry.");
    await this.dragCardToPoint(key, targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2);
  }

  async cardKeysInColumn(columnName: string): Promise<string[]> {
    return this.column(columnName)
      .locator('article[data-test-id^="board-card-"]')
      .evaluateAll((elements) =>
        elements.map((element) => element.getAttribute("data-test-id")?.replace("board-card-", "") ?? "")
      );
  }

  private async dragCardToPoint(key: string, endX: number, endY: number) {
    const source = this.dragHandle(key);
    await expect(this.card(key)).toBeVisible();
    await expect(source).toBeVisible();
    const sourceBox = await source.boundingBox();
    if (!sourceBox) throw new Error("Could not measure board source geometry.");

    const startX = sourceBox.x + sourceBox.width / 2;
    const startY = sourceBox.y + sourceBox.height / 2;
    await this.page.mouse.move(startX, startY);
    await this.page.mouse.down();
    await this.page.mouse.move(startX + 12, startY, { steps: 3 });
    await this.page.mouse.move((startX + endX) / 2, (startY + endY) / 2, { steps: 8 });
    await this.page.mouse.move(endX, endY, { steps: 8 });
    await this.page.waitForTimeout(100);
    await this.page.mouse.up();
  }
}
