import { expect, test } from "@playwright/test";
import { AuthPage } from "./pom/auth.page";
import { ownerCredentials } from "./pom/utils";

test.describe("authentication", () => {
  test("signs in with the owner email and password", async ({ page }) => {
    const { email, password } = ownerCredentials();
    const auth = new AuthPage(page);
    await auth.goto();
    await auth.signInSuccessfully(email, password);
    await expect(page.getByTestId("projects-page")).toBeVisible();
  });

  test("rejects a wrong password", async ({ page }) => {
    const { email } = ownerCredentials();
    const auth = new AuthPage(page);
    await auth.goto();
    await auth.signIn(email, "definitely wrong");
    await auth.expectInvalidCredentials();
  });

  test("has no registration screen, link, or API route", async ({ page }) => {
    const auth = new AuthPage(page);
    await auth.goto();
    await expect(page.getByRole("link", { name: /register|sign up|create account/i })).toHaveCount(0);
    await expect(page.getByText("Accounts are created by the owner.")).toBeVisible();

    const response = await page.request.post("/api/auth/register", {
      data: { email: "nobody@example.com", password: "not accepted" }
    });
    expect(response.status()).toBe(404);
  });
});
