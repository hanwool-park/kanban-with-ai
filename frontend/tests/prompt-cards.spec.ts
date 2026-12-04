import { expect, test } from "@playwright/test";
import { boardSaved, signUp } from "./helpers";

test("cards from a free AI: copy the prompt, paste the AI's answer in the chat, and the cards are made and kept", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signUp(page, "pc");
  await page.getByTestId("ai-chat-toggle").click();
  const chat = page.getByTestId("ai-chat");

  // Open when no AI is set up; other tests may have saved AI settings on this shared server, so open it if needed.
  const guide = chat.getByTestId("prompt-cards");
  if ((await guide.getAttribute("open")) === null) await guide.locator("summary").click();
  const prompt = guide.getByRole("textbox", { name: "무료 AI에 붙여 넣을 프롬프트" });
  await expect(prompt).toHaveValue(/Backlog, To-do, In progress, Done/);
  await guide.getByRole("button", { name: "프롬프트 복사" }).click();
  await expect(guide.getByText("복사했어요")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await prompt.inputValue());

  // What a free AI answers, pasted back into the chat.
  const answer = [
    "```",
    "[카드] 리빙 블로그 ID 넣기",
    "컬럼: To-do",
    "우선순위: 높음",
    "라벨: 블로그",
    "내용:",
    "- [ ] BLOG_ID 넣기",
    "",
    "[카드] 리빙 계정 로그인",
    "컬럼: In progress",
    "",
    "[카드] 볼트 열기",
    "```",
  ].join("\n");
  const saved = boardSaved(page);
  await chat.getByPlaceholder(/어시스턴트에게 물어보세요/).fill(answer);
  await chat.getByRole("button", { name: "보내기" }).click();
  await expect(chat.getByTestId("ai-notice")).toHaveText("카드 3장을 만들었어요: Backlog 1장, To-do 1장, In progress 1장.");
  await saved;

  await page.reload();
  await expect(page.getByTestId("column-col-todo").getByText("리빙 블로그 ID 넣기")).toBeVisible();
  await expect(page.getByTestId("column-col-progress").getByText("리빙 계정 로그인")).toBeVisible();
  await expect(page.getByTestId("column-col-backlog").getByText("볼트 열기")).toBeVisible();
});
