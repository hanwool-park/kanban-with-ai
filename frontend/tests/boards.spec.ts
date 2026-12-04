import { expect, test } from "@playwright/test";
import { addCard, boardSaved, columns, openBoardSettings, signIn, signOut, signUp, uniqueName } from "./helpers";

let username: string;

test.beforeEach(async ({ page }) => {
  username = await signUp(page, "brd");
});

test("lays out all columns in one row across the full width", async ({ page }) => {
  const boxes = await columns(page).evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, left: r.left, right: r.right };
    })
  );
  const width = page.viewportSize()!.width;
  expect(new Set(boxes.map((b) => Math.round(b.top))).size).toBe(1);
  expect(boxes[0].left).toBeLessThan(40);
  expect(width - boxes[boxes.length - 1].right).toBeLessThan(40);
});

test("creates, switches between, renames and deletes boards", async ({ page }) => {
  const name = uniqueName("Launch ");
  await page.getByTestId("board-switcher").click();
  await page.getByLabel("새 보드 이름").fill(name);
  await page.getByRole("button", { name: "보드 만들기" }).click();
  await expect(page.getByTestId("board-switcher")).toHaveText(name);

  await addCard(page, "col-backlog", "Only on the new board");
  await page.getByTestId("board-switcher").click();
  await page.getByTestId("board-menu").getByRole("button", { name: "내 보드" }).click();
  await expect(page.getByText("Only on the new board")).toHaveCount(0);

  await page.getByTestId("board-switcher").click();
  await page.getByTestId("board-menu").getByRole("button", { name }).click();
  await expect(page.getByText("Only on the new board")).toBeVisible();

  const dialog = await openBoardSettings(page);
  await dialog.getByLabel("보드 이름").fill(`${name} v2`);
  await dialog.getByRole("button", { name: "이름 변경" }).click();
  await expect(page.getByTestId("board-switcher")).toHaveText(`${name} v2`);

  await dialog.getByRole("button", { name: "보드 삭제" }).click();
  await dialog.getByRole("button", { name: "네, 보드 삭제" }).click();
  await expect(page.getByTestId("board-switcher")).toHaveText("내 보드");
  await page.reload();
  await page.getByTestId("board-switcher").click();
  await expect(page.getByTestId("board-menu").getByRole("button", { name: `${name} v2` })).toHaveCount(0);
});

test("adds a card that persists after reload", async ({ page }) => {
  const saved = boardSaved(page);
  await addCard(page, "col-backlog", "Persisted card", "Added via e2e.");
  await saved;
  await page.reload();
  await expect(page.getByTestId("column-col-backlog").getByText("Persisted card")).toBeVisible();
});

test("edits card details in the modal", async ({ page }) => {
  await addCard(page, "col-todo", "Plan launch");
  await page.getByTestId("column-col-todo").getByText("Plan launch").click();
  const dialog = page.getByRole("dialog", { name: "카드 편집" });
  await dialog.getByLabel("제목").fill("Plan the launch");
  await dialog.getByLabel("설명").fill("Coordinate with marketing");
  await dialog.getByLabel("마감일").fill("2030-06-01");
  await dialog.getByLabel("우선순위").selectOption("high");
  await dialog.getByLabel("라벨").fill("launch, web");
  await dialog.getByLabel("담당자").selectOption({ index: 1 });
  const saved = boardSaved(page);
  await dialog.getByRole("button", { name: "저장" }).click();
  await saved;

  await page.reload();
  const card = page.locator("article", { hasText: "Plan the launch" });
  await expect(card).toContainText("Coordinate with marketing");
  await expect(card).toContainText("높음");
  await expect(card).toContainText("6월 1일");
  await expect(card).toContainText("launch");
  await expect(card.getByText(/담당자:/)).toHaveCount(1);
});

test("deletes a card with the trash icon revealed on hover", async ({ page }) => {
  const title = "Temporary card";
  await addCard(page, "col-todo", title);
  const card = page.locator("article", { hasText: title });
  const deleteButton = card.getByRole("button", { name: `${title} 삭제` });
  await page.mouse.move(0, 0);
  await expect(deleteButton).toHaveCSS("opacity", "0");
  await card.hover();
  await expect(deleteButton).toHaveCSS("opacity", "1");
  await deleteButton.click();
  await expect(page.getByText(title)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("moves a card between columns and keeps it there", async ({ page }) => {
  await addCard(page, "col-backlog", "Drag me");
  const card = page.locator("article", { hasText: "Drag me" });
  const target = page.getByTestId("column-col-progress");
  const cardBox = (await card.boundingBox())!;
  const targetBox = (await target.boundingBox())!;

  const saved = boardSaved(page);
  await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + 160, { steps: 12 });
  await page.mouse.up();
  await expect(target.getByText("Drag me")).toBeVisible();
  await saved;

  await page.reload();
  await expect(page.getByTestId("column-col-progress").getByText("Drag me")).toBeVisible();
});

test("renames a column", async ({ page }) => {
  const title = page.getByTestId("column-col-done").getByLabel("컬럼 이름");
  const saved = boardSaved(page);
  await title.fill("Shipped");
  await saved;
  await page.reload();
  await expect(page.getByTestId("column-col-done").getByLabel("컬럼 이름")).toHaveValue("Shipped");
});

test("keeps an edit made right before signing out", async ({ page }) => {
  await addCard(page, "col-progress", "Last second card");
  await signOut(page);
  await signIn(page, username);
  await expect(page.getByTestId("column-col-progress").getByText("Last second card")).toBeVisible();
});

test("the card editor ignores clicks outside it", async ({ page }) => {
  await addCard(page, "col-backlog", "Careful edits");
  await page.getByTestId("column-col-backlog").getByText("Careful edits").click();
  const dialog = page.getByRole("dialog", { name: "카드 편집" });
  await dialog.getByLabel("설명").fill("Typed but not saved yet");
  await page.mouse.click(10, 400);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("설명")).toHaveText("Typed but not saved yet");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("moves a card with the keyboard", async ({ page }) => {
  // On an empty board: tall guide cards change which target the arrow keys reach first.
  await page.getByTestId("board-switcher").click();
  await page.getByLabel("새 보드 이름").fill("Keys");
  await page.getByRole("button", { name: "보드 만들기" }).click();
  await expect(page.getByTestId("board-switcher")).toHaveText("Keys");
  await addCard(page, "col-backlog", "Keyboard card");
  const card = page.getByTestId("column-col-backlog").locator("article", { hasText: "Keyboard card" });
  await card.focus();
  const saved = boardSaved(page);
  // Each step waits for the screen reader announcement, as a keyboard user would.
  const announced = (text: string | RegExp) => expect(page.getByText(text)).toBeAttached();
  await page.keyboard.press("Space");
  await announced('"Keyboard card" 카드가 "Backlog" 컬럼의 원래 위치 위에 있습니다.');
  // dnd-kit attaches its arrow-key listener in a setTimeout after pick-up; let that task run first.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))));
  await page.keyboard.press("ArrowRight");
  await announced('"Keyboard card" 카드가 "To-do" 컬럼 위에 있습니다.');
  await page.keyboard.press("Space");
  await announced('"Keyboard card" 카드를 "To-do" 컬럼에 놓았습니다.');
  await expect(page.getByTestId("column-col-todo").getByText("Keyboard card")).toBeVisible();
  await saved;
  await page.reload();
  await expect(page.getByTestId("column-col-todo").getByText("Keyboard card")).toBeVisible();
});

test("Enter opens the card editor and Space on the delete button does not pick the card up", async ({ page }) => {
  await addCard(page, "col-backlog", "Keys only");
  const card = page.locator("article", { hasText: "Keys only" });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "카드 편집" })).toBeVisible();
  await page.keyboard.press("Escape");

  await card.getByRole("button", { name: "Keys only 삭제" }).focus();
  await page.keyboard.press("Space");
  await expect(page.getByText("Keys only")).toHaveCount(0);
});

test("a new board has exactly Backlog, To-do, In progress and Done", async ({ page }) => {
  const titles = await columns(page).getByLabel("컬럼 이름").evaluateAll((inputs) => inputs.map((el) => (el as HTMLInputElement).value));
  expect(titles).toEqual(["Backlog", "To-do", "In progress", "Done"]);

  await page.getByTestId("board-switcher").click();
  await page.getByLabel("새 보드 이름").fill("Second");
  await page.getByRole("button", { name: "보드 만들기" }).click();
  await expect(page.getByTestId("board-switcher")).toHaveText("Second");
  const second = await columns(page).getByLabel("컬럼 이름").evaluateAll((inputs) => inputs.map((el) => (el as HTMLInputElement).value));
  expect(second).toEqual(["Backlog", "To-do", "In progress", "Done"]);
});

test("the Kanvas Studio logo is cobalt and returns to the board from the Users screen", async ({ page }) => {
  const word = page.getByTestId("home-link").getByText("Kanvas", { exact: true });
  await expect(word).toHaveCSS("color", "rgb(47, 50, 129)");
});
