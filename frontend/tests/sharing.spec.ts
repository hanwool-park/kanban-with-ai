import { expect, test } from "@playwright/test";
import { addCard, boardSaved, openBoardSettings, registerViaApi, signIn, signUp } from "./helpers";

test("shares a board with another user who can edit it", async ({ page, browser, request }) => {
  const member = await registerViaApi(request, "mem");
  const owner = await signUp(page, "own");
  const saved = boardSaved(page);
  await addCard(page, "col-backlog", "Shared task");
  await saved;

  const dialog = await openBoardSettings(page);
  await dialog.getByLabel("추가할 아이디").fill(member);
  await dialog.getByRole("button", { name: "추가", exact: true }).click();
  await expect(dialog.getByText(member)).toBeVisible();
  await dialog.getByRole("button", { name: "닫기" }).click();

  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();
  await signIn(memberPage, member);
  await memberPage.getByTestId("board-switcher").click();
  const menu = memberPage.getByTestId("board-menu");
  await expect(menu.getByText("공유받은 보드")).toBeVisible();
  await menu.getByRole("button", { name: new RegExp(`내 보드.*${owner}`) }).click();
  await expect(memberPage.getByText("Shared task")).toBeVisible();

  // The member's edit reaches the owner (picked up when the owner's window regains focus).
  const memberSaved = boardSaved(memberPage);
  await addCard(memberPage, "col-done", "Added by member");
  await memberSaved;
  await page.reload();
  await expect(page.getByTestId("column-col-done").getByText("Added by member")).toBeVisible();

  // Members cannot rename or delete the owner's board.
  const memberDialog = await openBoardSettings(memberPage);
  await expect(memberDialog.getByText(`소유자: ${owner}`)).toBeVisible();
  await expect(memberDialog.getByRole("button", { name: "보드 삭제" })).toHaveCount(0);
  await memberContext.close();
});

test("owner removes a member and the member loses access", async ({ page, browser, request }) => {
  const member = await registerViaApi(request, "gone");
  await signUp(page, "own");
  const dialog = await openBoardSettings(page);
  await dialog.getByLabel("추가할 아이디").fill(member);
  await dialog.getByRole("button", { name: "추가", exact: true }).click();
  await dialog.getByRole("button", { name: `${member} 제거` }).click();
  await expect(dialog.getByText(member)).toHaveCount(0);

  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();
  await signIn(memberPage, member);
  await memberPage.getByTestId("board-switcher").click();
  await expect(memberPage.getByTestId("board-menu").getByText("공유받은 보드")).toHaveCount(0);
  await memberContext.close();
});

test("a member can leave a shared board", async ({ page, browser, request }) => {
  const member = await registerViaApi(request, "leave");
  await signUp(page, "own");
  const dialog = await openBoardSettings(page);
  await dialog.getByLabel("추가할 아이디").fill(member);
  await dialog.getByRole("button", { name: "추가", exact: true }).click();
  await expect(dialog.getByText(member)).toBeVisible();

  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();
  await signIn(memberPage, member);
  await memberPage.getByTestId("board-switcher").click();
  await memberPage.getByTestId("board-menu").getByRole("button", { name: /내 보드.*own/ }).click();
  const memberDialog = await openBoardSettings(memberPage);
  await memberDialog.getByRole("button", { name: "보드 나가기" }).click();
  await memberDialog.getByRole("button", { name: "네, 보드 나가기" }).click();
  await expect(memberDialog).toHaveCount(0);
  await memberPage.getByTestId("board-switcher").click();
  await expect(memberPage.getByTestId("board-menu").getByText("공유받은 보드")).toHaveCount(0);
  await memberContext.close();
});

test("rejects sharing with an unknown user", async ({ page }) => {
  await signUp(page, "own");
  const dialog = await openBoardSettings(page);
  await dialog.getByLabel("추가할 아이디").fill("no-such-user-xyz");
  await dialog.getByRole("button", { name: "추가", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText(/활성 사용자가 없습니다/);
});

test("a member is told when the owner deletes a shared board", async ({ page, browser, request }) => {
  const member = await registerViaApi(request, "lost");
  const owner = await signUp(page, "own");
  const dialog = await openBoardSettings(page);
  await dialog.getByLabel("추가할 아이디").fill(member);
  await dialog.getByRole("button", { name: "추가", exact: true }).click();
  await expect(dialog.getByText(member)).toBeVisible();

  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();
  await signIn(memberPage, member);
  await memberPage.getByTestId("board-switcher").click();
  await memberPage.getByTestId("board-menu").getByRole("button", { name: new RegExp(`내 보드.*${owner}`) }).click();

  await dialog.getByRole("button", { name: "보드 삭제" }).click();
  await dialog.getByRole("button", { name: "네, 보드 삭제" }).click();
  await expect(page.getByTestId("board-switcher")).toHaveText("보드 선택");

  // The member's window regains focus and finds out.
  await memberPage.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(memberPage.getByText(/삭제되었거나 더 이상 접근할 수 없습니다/)).toBeVisible();
  await expect(memberPage.getByTestId("board-switcher")).toHaveText("내 보드");
  await memberContext.close();
});
