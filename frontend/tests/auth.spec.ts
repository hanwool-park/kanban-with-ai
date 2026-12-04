import { expect, test } from "@playwright/test";
import { PASSWORD, columns, openAppSettings, signIn, signOut, signUp } from "./helpers";

test("shows the sign in page on first visit", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Kanvas Studio" })).toBeVisible();
  await expect(page.getByLabel("아이디")).toBeVisible();
  await expect(page.getByLabel("비밀번호", { exact: true })).toBeVisible();
});

test("rejects wrong credentials", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("아이디").fill("user");
  await page.getByLabel("비밀번호", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: /^로그인$/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: /아이디 또는 비밀번호가 올바르지 않습니다/ })).toBeVisible();
});

test("signs in with the demo admin account", async ({ page }) => {
  await signIn(page, "user", "password");
  await expect(columns(page)).toHaveCount(4);
  await expect(page.getByRole("button", { name: /사용자 관리/ })).toBeVisible();
});

test("registers a new account whose first board holds the guide cards", async ({ page }) => {
  const username = await signUp(page, "reg");
  await expect(page.getByTestId("board-switcher")).toHaveText("내 보드");
  await expect(page.locator('article[data-testid^="card-"]')).toHaveCount(6);
  await expect(page.getByTestId("column-col-backlog")).toContainText("Kanvas Studio 시작하기");
  await expect(page.getByRole("button", { name: "설정", exact: true })).toHaveAttribute("title", `${username}님으로 로그인됨 - 설정`);
  // Regular members do not get the admin screen.
  await expect(page.getByRole("button", { name: /사용자 관리/ })).toHaveCount(0);
});

test("rejects a duplicate username", async ({ page }) => {
  const username = await signUp(page, "dup");
  await signOut(page);
  await page.getByRole("button", { name: /계정 만들기/ }).click();
  await page.getByLabel("아이디").fill(username.toUpperCase());
  await page.getByLabel("비밀번호", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: /계정 만들기/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: /이미 사용 중/ })).toBeVisible();
});

test("keeps the session across reloads and signs out", async ({ page }) => {
  const username = await signUp(page, "sess");
  await page.reload();
  await expect(columns(page)).toHaveCount(4);

  await signOut(page);
  await expect(page.getByLabel("아이디")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("아이디")).toBeVisible();

  await signIn(page, username);
  await expect(columns(page)).toHaveCount(4);
});

test("changes the password", async ({ page }) => {
  const username = await signUp(page, "pw");
  await (await openAppSettings(page)).getByRole("button", { name: "비밀번호 변경" }).click();
  const dialog = page.getByRole("dialog", { name: "비밀번호 변경" });
  await dialog.getByLabel("현재 비밀번호").fill(PASSWORD);
  await dialog.getByLabel("새 비밀번호", { exact: true }).fill("brand-new-pass");
  await dialog.getByLabel("새 비밀번호 확인").fill("brand-new-pass");
  await dialog.getByRole("button", { name: "비밀번호 변경", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText(/변경되었습니다/);
  await dialog.getByRole("button", { name: "확인" }).click();

  await signOut(page);
  await signIn(page, username, "brand-new-pass");
});

test("the sign in page shows Kanvas in the accent color", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Kanvas Studio" }).getByText("Kanvas", { exact: true })).toHaveCSS("color", "rgb(47, 50, 129)");
});
