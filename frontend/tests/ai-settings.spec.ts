import { expect, test } from "@playwright/test";
import { API_URL } from "../playwright.config";
import { registerViaApi, signIn, signUp } from "./helpers";

const KEY = "sk-or-e2e-secret-4321";

const openSettings = async (page: import("@playwright/test").Page) => {
  await page.getByRole("button", { name: /AI 채팅 열기/ }).click();
  await page.getByRole("button", { name: "AI 설정" }).click();
  return page.getByRole("dialog", { name: "AI 설정" });
};

test("an admin saves the AI settings to the JSON file and the key never comes back to the browser", async ({ page }) => {
  const responses: string[] = [];
  page.on("response", async (response) => {
    if (response.url().includes("/api/ai/settings")) responses.push(await response.text().catch(() => ""));
  });

  await signIn(page, "user", "password");
  const dialog = await openSettings(page);
  await expect(dialog.getByText(/AI가 아직 설정되지 않았습니다/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "연결 테스트" })).toBeDisabled();

  await dialog.getByLabel("모델").fill("openai/gpt-4o-mini");
  await dialog.getByLabel("API 키").fill(KEY);
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog.getByRole("status")).toHaveText(/저장했습니다/);
  await expect(dialog.getByLabel("API 키")).toHaveValue("");
  await expect(dialog.getByLabel("API 키")).toHaveAttribute("placeholder", /…4321/);
  await dialog.getByRole("button", { name: "닫기" }).click();
  await expect(page.getByTestId("ai-model")).toHaveText("모델: openai/gpt-4o-mini");

  // After a reload the saved settings are still there, still without the key.
  await page.reload();
  const again = await openSettings(page);
  await expect(again.getByLabel("모델")).toHaveValue("openai/gpt-4o-mini");
  await expect(again.getByLabel("API 키")).toHaveAttribute("placeholder", /…4321/);
  expect(responses.length).toBeGreaterThan(1);
  for (const body of responses) expect(body).not.toContain(KEY);
});

test("the connection test and reset to default work from the dialog", async ({ page }) => {
  await signIn(page, "user", "password");
  await page.route("**/api/ai/settings/test", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, model: "mocked/model", reply: "ok" }) })
  );
  const dialog = await openSettings(page);
  await dialog.getByLabel("API 키").fill("sk-or-another-key-0000");
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog.getByRole("status")).toHaveText(/저장했습니다/);

  await dialog.getByRole("button", { name: "연결 테스트" }).click();
  await expect(dialog.getByRole("status")).toHaveText("연결되었습니다. (모델: mocked/model)");

  await dialog.getByRole("button", { name: "기본값으로 되돌리기" }).click();
  await dialog.getByRole("button", { name: "네, 기본값으로" }).click();
  await expect(dialog.getByText(/AI가 아직 설정되지 않았습니다/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "기본값으로 되돌리기" })).toHaveCount(0);
});

test("a bad value is explained instead of saved", async ({ page }) => {
  await signIn(page, "user", "password");
  const dialog = await openSettings(page);
  await dialog.getByLabel("제공자").selectOption("custom");
  await dialog.getByLabel("모델").fill("my-model");
  await dialog.getByLabel("서버 주소").fill("ftp://not-http");
  await dialog.getByRole("button", { name: "저장" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(/http:\/\/ 또는 https:\/\//);
});

test("members can see the model but not change it", async ({ page, request }) => {
  const admin = await request.post(`${API_URL}/api/auth/login`, { data: { username: "user", password: "password" } });
  const token = (await admin.json()).token;
  await request.put(`${API_URL}/api/ai/settings`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { provider: "openrouter", model: "team/shared-model", api_key: KEY },
  });

  await signUp(page, "mem");
  const dialog = await openSettings(page);
  await expect(dialog.getByText("현재 모델: team/shared-model")).toBeVisible();
  await expect(dialog.getByText(/관리자만 바꿀 수 있습니다/)).toBeVisible();
  await expect(dialog.getByLabel("API 키")).toHaveCount(0);
  await expect(page.getByTestId("ai-model")).toHaveText("모델: team/shared-model");

  // And the API refuses them too.
  const login = await request.post(`${API_URL}/api/auth/login`, { data: { username: await registerViaApi(request, "m2"), password: "password123" } });
  expect(login.status()).toBe(200);
  const memberToken = (await login.json()).token;
  const put = await request.put(`${API_URL}/api/ai/settings`, {
    headers: { Authorization: `Bearer ${memberToken}` },
    data: { provider: "openrouter", model: "x", api_key: "y" },
  });
  expect(put.status()).toBe(403);
  const view = await request.get(`${API_URL}/api/ai/settings`, { headers: { Authorization: `Bearer ${memberToken}` } });
  expect(await view.text()).not.toContain(KEY);

  // Clean up so other tests start without a saved file.
  await request.delete(`${API_URL}/api/ai/settings`, { headers: { Authorization: `Bearer ${token}` } });
});
