import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { API_URL } from "../playwright.config";

export const PASSWORD = "password123";

/** Unique per call, so parallel tests never share accounts or boards. */
export const uniqueName = (prefix: string) =>
  `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const columns = (page: Page) => page.locator('[data-testid^="column-"]');

export async function signIn(page: Page, username: string, password = PASSWORD) {
  await page.goto("/");
  await page.getByLabel("아이디").fill(username);
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByRole("button", { name: /^로그인$/ }).click();
  await expect(page.getByTestId("board-switcher")).toBeVisible();
}

/** Register through the UI and wait for the new account's first board. */
export async function signUp(page: Page, prefix = "e2e") {
  const username = uniqueName(prefix);
  await page.goto("/");
  await page.getByRole("button", { name: /계정 만들기/ }).click();
  await page.getByLabel("아이디").fill(username);
  await page.getByLabel("비밀번호", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: /계정 만들기/ }).click();
  await expect(columns(page)).toHaveCount(4);
  return username;
}

/** Register through the API (faster) when a test needs a second account. */
export async function registerViaApi(request: APIRequestContext, prefix = "e2e") {
  const username = uniqueName(prefix);
  const response = await request.post(`${API_URL}/api/auth/register`, {
    data: { username, password: PASSWORD },
  });
  expect(response.status()).toBe(201);
  return username;
}

/** Resolves once the next debounced board save has reached the server. */
export const boardSaved = (page: Page) =>
  page.waitForResponse(
    (response) => response.url().endsWith("/data") && response.request().method() === "PUT"
  );

export async function addCard(page: Page, columnId: string, title: string, details = "") {
  const column = page.getByTestId(`column-${columnId}`);
  await column.getByRole("button", { name: /새 카드 추가/ }).click();
  await column.getByPlaceholder("카드 제목").fill(title);
  if (details) await column.getByRole("textbox", { name: "설명" }).fill(details);
  await column.getByRole("button", { name: "추가", exact: true }).click();
  await expect(column.getByText(title)).toBeVisible();
}

export async function openBoardSettings(page: Page) {
  await page.getByRole("button", { name: "보드 설정" }).click();
  return page.getByRole("dialog", { name: "보드 설정" });
}

/** The account and app settings, behind the avatar button in the header. */
export async function openAppSettings(page: Page) {
  await page.getByRole("button", { name: "설정", exact: true }).click();
  return page.getByRole("dialog", { name: "설정" });
}

export async function signOut(page: Page) {
  await (await openAppSettings(page)).getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByLabel("아이디")).toBeVisible();
}
