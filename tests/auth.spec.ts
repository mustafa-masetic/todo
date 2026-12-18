import { expect, test } from "@playwright/test";
import { AuthPage } from "./pom/auth.page";
import { createUserThroughApi, ownerCredentials, uniqueEmail } from "./pom/utils";

test.beforeEach(async ({ page }) => {
  const auth = new AuthPage(page);
  await auth.goto();
  const { email, password } = ownerCredentials();
  await auth.signInSuccessfully(email, password);
});

test("signs in, exposes account actions only in the avatar menu, and signs out", async ({ page }) => {
  const auth = new AuthPage(page);
  const { email } = ownerCredentials();

  await expect(page.getByTestId("dashboard-link")).toBeVisible();
  await expect(page.getByTestId("account-menu-button")).toBeVisible();
  await expect(page.getByTestId("sign-out")).toBeHidden();
  await expect(page.locator(".nav > select")).toHaveCount(0);

  await auth.openAccountMenu();
  await expect(page.getByTestId("signed-in-user")).toContainText(email);
  await expect(page.getByTestId("signed-in-user")).toContainText("owner");
  await expect(page.getByTestId("theme-select")).toBeVisible();
  await expect(page.getByTestId("open-change-password")).toBeVisible();

  await page.getByTestId("sign-out").click();
  await expect(page.getByTestId("signin-page")).toBeVisible();
  await page.goto("/");
  await expect(page).toHaveURL(/\/signin$/);
});

test("rejects invalid credentials and exposes no registration API", async ({ page }) => {
  await page.context().clearCookies();
  const auth = new AuthPage(page);
  await auth.goto();
  await auth.signIn(ownerCredentials().email, "wrong-password");
  await auth.expectInvalidCredentials();

  const response = await page.request.post("/api/auth/register", {
    data: { email: "intruder@example.com", password: "password-123", name: "Intruder" }
  });
  expect([404, 410]).toContain(response.status());
});

test("persists a user's light and dark theme choices", async ({ page }) => {
  const auth = new AuthPage(page);
  const { password } = ownerCredentials();
  const email = uniqueEmail("theme");
  await createUserThroughApi(page, { name: "Theme Tester", email, password, role: "viewer" });

  await page.context().clearCookies();
  await auth.goto();
  await auth.signInSuccessfully(email, password);

  await auth.openAccountMenu();
  await page.getByTestId("theme-select").selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await auth.openAccountMenu();
  await expect(page.getByTestId("theme-select")).toHaveValue("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.getByTestId("theme-select").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("changes a password with history and keeps the current session signed in", async ({ page }) => {
  const auth = new AuthPage(page);
  const { password } = ownerCredentials();
  const email = uniqueEmail("password");
  const nextPassword = `changed-${Date.now()}-password`;
  await createUserThroughApi(page, { name: "Password Tester", email, password, role: "viewer" });

  await page.context().clearCookies();
  await auth.goto();
  await auth.signInSuccessfully(email, password);
  await auth.changePassword(password, nextPassword, "mismatched-password");
  await expect(page.getByTestId("change-password-dialog")).toContainText("do not match");

  await page.getByTestId("repeat-password-input").fill(nextPassword);
  await page.getByTestId("change-password-submit").click();
  await expect(page.getByTestId("change-password-dialog")).toContainText("Password changed");
  await page.getByRole("button", { name: "Close" }).click();

  await auth.signOut();
  await auth.signIn(email, password);
  await auth.expectInvalidCredentials();
  await auth.signInSuccessfully(email, nextPassword);
});
