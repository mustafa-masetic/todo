import { expect, type Page } from "@playwright/test";

export class MembersPage {
  constructor(private readonly page: Page) {}

  async goto(projectKey: string) {
    await this.page.goto(`/projects/${projectKey}/members`);
    await expect(this.page.getByTestId("members-page")).toBeVisible();
  }

  row(name: string) {
    return this.page.locator("[data-test-id^='member-row-']").filter({ hasText: name });
  }

  async addMember(name: string, roleLabel = "Member") {
    await this.page.getByTestId("add-member-user").selectOption({ label: name });
    await this.page.getByTestId("add-member-role").selectOption({ label: roleLabel });
    await this.page.getByTestId("add-member-submit").click();
    await expect(this.row(name)).toBeVisible();
  }

  async setRole(name: string, roleLabel: string) {
    await this.row(name).locator("select").selectOption({ label: roleLabel });
    await expect(this.row(name).locator("select option:checked")).toHaveText(roleLabel);
  }

  async remove(name: string) {
    await this.row(name).getByRole("button", { name: "Remove" }).click();
    await expect(this.row(name)).toBeHidden();
  }
}
