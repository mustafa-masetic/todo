import { expect, type Page } from "@playwright/test";

export class AuthPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto("/signin");
    await expect(this.page.getByTestId("signin-page")).toBeVisible();
  }

  async signIn(email: string, password: string) {
    await this.page.getByTestId("signin-email").fill(email);
    await this.page.getByTestId("signin-password").fill(password);
    await this.page.getByTestId("signin-submit").click();
  }

  async signInSuccessfully(email: string, password: string) {
    await this.signIn(email, password);
    await expect(this.page.getByRole("heading", { name: "Projects" })).toBeVisible();
    await expect(this.page.getByTestId("projects-page")).toBeVisible();
  }

  async expectInvalidCredentials() {
    await expect(this.page.getByTestId("signin-error")).toHaveText("Invalid credentials.");
    await expect(this.page.getByTestId("signin-page")).toBeVisible();
  }

  async openAccountMenu() {
    await this.page.getByTestId("account-menu-button").click();
    await expect(this.page.getByTestId("account-menu")).toBeVisible();
  }

  async signOut() {
    await this.openAccountMenu();
    await this.page.getByTestId("sign-out").click();
    await expect(this.page.getByTestId("signin-page")).toBeVisible();
  }

  async changePassword(currentPassword: string, newPassword: string, repeatPassword = newPassword) {
    await this.openAccountMenu();
    await this.page.getByTestId("open-change-password").click();
    await expect(this.page.getByTestId("change-password-dialog")).toBeVisible();
    await this.page.getByTestId("current-password-input").fill(currentPassword);
    await this.page.getByTestId("new-password-input").fill(newPassword);
    await this.page.getByTestId("repeat-password-input").fill(repeatPassword);
    await this.page.getByTestId("change-password-submit").click();
  }
}
