import { expect, test } from "@playwright/test";
import { boardSaved, openBoardSettings, signUp } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signUp(page, "obs");
});

test("guide cards show Obsidian syntax rendered on the board", async ({ page }) => {
  const card = page.getByTestId("card-card-guide-format");
  await expect(card.locator("mark", { hasText: "옵시디언 문법" })).toBeVisible();
  await expect(page.getByTestId("card-card-guide-ai")).toContainText("AI 채팅");
});

test("the format guide renders in the editor, ticks tasks and follows card links", async ({ page }) => {
  await page.getByTestId("card-card-guide-format").click();
  const dialog = page.getByRole("dialog", { name: "카드 편집" });
  const editor = dialog.getByTestId("card-editor");
  await expect(editor.locator(".callout[data-callout='note'] .callout-title")).toHaveText("콜아웃");
  await expect(editor.locator(".md-tag", { hasText: "#가이드" })).toBeVisible();
  await expect(editor.getByRole("link", { name: "마크다운 기본 문법" })).toHaveAttribute("target", "_blank");

  const task = editor.getByRole("checkbox").nth(1);
  await expect(task).not.toBeChecked();
  await task.click();
  await expect(task).toBeChecked();

  const saved = boardSaved(page);
  await editor.getByRole("button", { name: "Kanvas Studio 시작하기" }).click();
  await saved;
  await expect(page.getByRole("dialog", { name: "카드 편집" }).getByLabel("제목")).toHaveValue("Kanvas Studio 시작하기");

  await page.keyboard.press("Escape");
  await page.reload();
  await page.getByTestId("card-card-guide-format").click();
  await expect(page.getByTestId("card-editor").getByRole("checkbox").nth(1)).toBeChecked();
});

test("typing Obsidian syntax formats it in place, Korean input included", async ({ page }) => {
  await page.getByTestId("card-card-guide-share").click();
  const dialog = page.getByRole("dialog", { name: "카드 편집" });
  const box = dialog.getByRole("textbox", { name: "설명" });
  await box.fill("");
  await box.pressSequentially("- [ ] ");
  await expect(box.getByRole("checkbox")).toBeVisible();

  // A Hangul syllable is composed in steps; the editor must not break it up while redrawing.
  const ime = await page.context().newCDPSession(page);
  for (const word of ["우", "유"]) {
    for (const step of ["ㅇ", word]) {
      await ime.send("Input.imeSetComposition", { text: step, selectionStart: 1, selectionEnd: 1 });
    }
    await ime.send("Input.insertText", { text: word });
  }
  await expect(box).toHaveText(/^\s*우유$/);
  await box.press("Enter"); // continues the task list
  await expect(box.getByRole("checkbox")).toHaveCount(2);
  await box.press("Enter"); // an empty item ends it
  await box.press("Enter");
  await box.pressSequentially("**바나나** 끝");
  await expect(box.locator("strong")).toHaveText("바나나");

  const saved = boardSaved(page);
  await box.getByRole("checkbox").first().click();
  await dialog.getByRole("button", { name: "저장" }).click();
  await saved;
  await page.getByTestId("card-card-guide-share").click();
  await expect(page.getByTestId("card-editor").getByRole("checkbox").first()).toBeChecked();
  await expect(page.getByTestId("card-editor").locator("strong")).toHaveText("바나나");
});

test("raw HTML in a card is shown as text, never run", async ({ page }) => {
  let dialogs = 0;
  page.on("dialog", (d) => {
    dialogs += 1;
    d.dismiss();
  });
  await page.getByTestId("card-card-guide-share").click();
  const dialog = page.getByRole("dialog", { name: "카드 편집" });
  await dialog.getByRole("textbox", { name: "설명" }).fill('<img src=x onerror="alert(1)"> [나쁜 링크](javascript:alert(1))');
  await dialog.getByLabel("제목").click(); // leave the editor, so everything is drawn formatted
  const editor = dialog.getByTestId("card-editor");
  await expect(editor).toContainText("<img src=x");
  await expect(editor.locator("img[src]")).toHaveCount(0);
  await editor.getByText("나쁜 링크").click();
  expect(dialogs).toBe(0);
});

test("the owner can bring the guide cards back from board settings", async ({ page }) => {
  await page.getByTestId("card-card-guide-start").getByRole("button", { name: /삭제/ }).click({ force: true });
  await expect(page.getByTestId("card-card-guide-start")).toHaveCount(0);
  const dialog = await openBoardSettings(page);
  await dialog.getByRole("button", { name: "샘플 데이터로 초기화" }).click();
  await dialog.getByRole("button", { name: "네, 보드 초기화" }).click();
  await expect(page.getByTestId("card-card-guide-start")).toBeVisible();
  await expect(page.locator('article[data-testid^="card-"]')).toHaveCount(6);
});

test("board columns carry the cobalt shadow", async ({ page }) => {
  const shadow = await page.getByTestId("column-col-backlog").evaluate((el) => getComputedStyle(el).boxShadow);
  expect(shadow).toContain("rgba(47, 50, 129");
});
