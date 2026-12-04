import { expect, test } from "@playwright/test";
import { PASSWORD, registerViaApi, signIn } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signIn(page, "user", "password");
});

const openUsers = async (page: import("@playwright/test").Page) => {
  await page.getByRole("button", { name: /사용자 관리/ }).click();
  await expect(page.getByTestId("admin-users")).toBeVisible();
};

test("disabled users cannot sign in until re-enabled", async ({ page, browser, request }) => {
  const username = await registerViaApi(request, "dis");
  await openUsers(page);
  const row = page.getByTestId(`user-row-${username}`);
  await row.getByRole("button", { name: `${username} 비활성화` }).click();
  await expect(row.getByText("비활성", { exact: true })).toBeVisible();

  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto("/");
  await other.getByLabel("아이디").fill(username);
  await other.getByLabel("비밀번호", { exact: true }).fill(PASSWORD);
  await other.getByRole("button", { name: /^로그인$/ }).click();
  await expect(other.getByRole("alert").filter({ hasText: /비활성화된 계정/ })).toBeVisible();

  await row.getByRole("button", { name: `${username} 활성화` }).click();
  await expect(row.getByText("활성", { exact: true })).toBeVisible();
  await signIn(other, username);
  await context.close();
});

test("promotes a member to admin", async ({ page, browser, request }) => {
  const username = await registerViaApi(request, "promo");
  await openUsers(page);
  await page.getByLabel(`${username}의 역할`).selectOption("admin");
  await expect(page.getByLabel(`${username}의 역할`)).toHaveValue("admin");

  const context = await browser.newContext();
  const other = await context.newPage();
  await signIn(other, username);
  await expect(other.getByRole("button", { name: /사용자 관리/ })).toBeVisible();
  await context.close();
});

test("deletes a user", async ({ page, request }) => {
  const username = await registerViaApi(request, "del");
  await openUsers(page);
  await page.getByRole("button", { name: `${username} 사용자 삭제` }).click();
  await page.getByRole("button", { name: "네, 사용자 삭제" }).click();
  await expect(page.getByTestId(`user-row-${username}`)).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("admin-users")).toBeVisible(); // the address keeps the Users screen open
  await expect(page.getByTestId(`user-row-${username}`)).toHaveCount(0);
});

test("the signed-in admin cannot lock themselves out", async ({ page }) => {
  await openUsers(page);
  const row = page.getByTestId("user-row-user");
  await expect(row.getByLabel("user의 역할")).toBeDisabled();
  await expect(row.getByRole("button")).toHaveCount(0);
});

test("resets a forgotten password and signs the user out", async ({ page, browser, request }) => {
  const username = await registerViaApi(request, "forgot");
  const context = await browser.newContext();
  const other = await context.newPage();
  await signIn(other, username);

  await openUsers(page);
  await page.getByRole("button", { name: `${username} 비밀번호 초기화` }).click();
  const dialog = page.getByRole("dialog", { name: `${username} 비밀번호 초기화` });
  await dialog.getByLabel("새 비밀번호", { exact: true }).fill("temporary-pass");
  await dialog.getByLabel("새 비밀번호 확인").fill("temporary-pass");
  await dialog.getByRole("button", { name: "비밀번호 초기화", exact: true }).click();
  await expect(dialog.getByText(/다른 모든 기기에서 로그아웃/)).toBeVisible();

  // Their open session ends at the next request.
  await other.reload();
  await expect(other.getByLabel("아이디")).toBeVisible();
  await signIn(other, username, "temporary-pass");
  await context.close();
});

test("the Kanvas Studio logo takes an admin back from the Users screen", async ({ page }) => {
  await openUsers(page);
  await expect(page.getByTestId("admin-users")).toBeVisible();
  await page.getByTestId("home-link").click();
  await expect(page.getByTestId("admin-users")).toHaveCount(0);
  await expect(page.locator('[data-testid^="column-"]').first()).toBeVisible();
});
