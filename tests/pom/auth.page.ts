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
    await expect(this.page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  }

  async expectInvalidCredentials() {
    await expect(this.page.getByTestId("signin-error")).toHaveText("Invalid credentials.");
    await expect(this.page.getByTestId("signin-page")).toBeVisible();
  }
}
