import { test, expect } from "@playwright/test";

/**
 * The previous version of this spec clicked a link labelled "Masuk dengan Neon
 * Auth". That button has not existed since authentication moved to local
 * username/password (commit "switch auth to username only without email"), so the
 * suite was asserting against a UI that no longer ships.
 */
test("unauthenticated visitor can reach the username/password sign-in screen", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Masuk ke ruang kerja" })).toBeVisible();
  await page.getByRole("link", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Akses ruang kerja Anda" })).toBeVisible();
  // Authentication is username-only: there must be no email credential field.
  await expect(page.getByLabel(/username/i)).toBeVisible();
  await expect(page.locator('input[type="email"]')).toHaveCount(0);
});

test("visitor can reach the sign-up screen", async ({ page }) => {
  await page.goto("/auth/sign-up");
  await expect(page.getByRole("heading", { name: "Akses ruang kerja Anda" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Buat akun" })).toBeVisible();
});

