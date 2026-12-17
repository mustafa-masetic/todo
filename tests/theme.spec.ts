import { expect, test } from "@playwright/test";
import { AuthPage } from "./pom/auth.page";
import { ownerCredentials } from "./pom/utils";

test.describe("theme", () => {
  test("switches light and dark and saves the choice", async ({ page }) => {
    const credentials = ownerCredentials();
    const auth = new AuthPage(page);
    await auth.goto();
    await auth.signInSuccessfully(credentials.email, credentials.password);

    await page.getByTestId("account-menu-button").click();
    await page.getByTestId("theme-select").selectOption("dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await page.getByTestId("account-menu-button").click();
    await expect(page.getByTestId("theme-select")).toHaveValue("dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await page.getByTestId("theme-select").selectOption("light");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByTestId("theme-select").selectOption("system");
  });
});
