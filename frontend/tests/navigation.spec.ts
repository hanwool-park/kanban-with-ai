import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signUp(page, "nav");
});

test("back and forward move between cards followed by [[links]], without reloading, and survive a reload", async ({ page }) => {
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await page.getByTestId("card-card-guide-format").click();
  const dialog = page.getByRole("dialog", { name: "카드 편집" });
  await dialog.getByTestId("card-editor").getByRole("button", { name: "Kanvas Studio 시작하기" }).click();
  await expect(dialog.getByLabel("제목")).toHaveValue("Kanvas Studio 시작하기");

  await dialog.getByRole("button", { name: "뒤로" }).click();
  await expect(dialog.getByLabel("제목")).toHaveValue("옵시디언 문법으로 설명 쓰기");
  await dialog.getByRole("button", { name: "앞으로" }).click();
  await expect(dialog.getByLabel("제목")).toHaveValue("Kanvas Studio 시작하기");
  expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);

  await page.reload();
  await expect(page.getByRole("dialog", { name: "카드 편집" }).getByLabel("제목")).toHaveValue("Kanvas Studio 시작하기");
  await page.goBack(); // the browser's own back button does the same
  await expect(page.getByRole("dialog", { name: "카드 편집" }).getByLabel("제목")).toHaveValue("옵시디언 문법으로 설명 쓰기");
});

test("closing a card and going back opens it again; the header buttons walk the same history", async ({ page }) => {
  await page.getByTestId("card-card-guide-ai").click();
  await page.getByRole("dialog", { name: "카드 편집" }).getByRole("button", { name: "취소" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByRole("dialog", { name: "카드 편집" }).getByLabel("제목")).toHaveValue(/AI 채팅/);
});

test("Ctrl+S and the save button save the board at once", async ({ page }) => {
  const save = page.getByRole("button", { name: "저장", exact: true });
  await page.getByTestId("column-col-done").getByLabel("컬럼 이름").fill("Shipped");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(save).toContainText("저장됨");
  await page.reload();
  await expect(page.getByTestId("column-col-done").getByLabel("컬럼 이름")).toHaveValue("Shipped");

  await page.getByTestId("column-col-done").getByLabel("컬럼 이름").fill("Finished");
  await save.click();
  await expect(save).toContainText("저장됨");
});
