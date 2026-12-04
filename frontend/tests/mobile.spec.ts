import { expect, test, type Page } from "@playwright/test";
import { addCard, boardSaved, signIn, signUp } from "./helpers";

// Runs as an iPhone and an iPad (Safari's engine) and an Android phone (Chrome's): see playwright.config.ts.

const fitsWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("an admin reaches user management from settings, and the page stays within the screen", async ({ page }) => {
  await signIn(page, "user", "password");
  await page.getByRole("button", { name: "설정", exact: true }).tap();
  await page.getByRole("dialog", { name: "설정" }).getByRole("button", { name: "사용자 관리" }).tap();
  await expect(page.getByTestId("admin-users")).toBeVisible();
  expect(await fitsWidth(page)).toBe(true); // the table scrolls inside its own box
  await page.getByRole("button", { name: "뒤로" }).tap();
  await expect(page.getByTestId("board-switcher")).toBeVisible();
  await expect(page.getByTestId("admin-users")).toHaveCount(0);
});

test.describe("a member", () => {
  test.beforeEach(async ({ page }) => {
    await signUp(page, "mob");
  });

  test("the header fits the screen with back, forward, save, AI chat and settings", async ({ page }) => {
    const header = page.locator("header").first();
    expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const name of ["뒤로", "앞으로", "저장", "설정"]) {
      await expect(page.getByRole("button", { name, exact: true })).toBeInViewport();
    }
    await expect(page.getByTestId("ai-chat-toggle")).toBeInViewport();
    await expect(page.getByTestId("board-switcher")).toBeInViewport();
    expect(await fitsWidth(page)).toBe(true); // only the board scrolls sideways, never the page
    await page.screenshot({ path: test.info().outputPath("board.png") });
  });

  test("on a phone one column fills the screen", async ({ page }) => {
    const width = page.viewportSize()!.width;
    test.skip(width >= 640, "tablets and computers show the columns side by side");
    const column = await page.getByTestId("column-col-backlog").boundingBox();
    expect(column!.width).toBeGreaterThan(width * 0.8);
    expect(column!.width).toBeLessThan(width * 0.9);
  });

  test("fields use 16px text, so Safari does not zoom in when one is tapped", async ({ page }) => {
    await page.getByTestId("column-col-backlog").getByRole("button", { name: /새 카드 추가/ }).tap();
    const fontSize = (selector: string) =>
      page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontSize);
    expect(await fontSize('input[placeholder="카드 제목"]')).toBe("16px");
    expect(await fontSize(".cm-content")).toBe("16px");
  });

  test("the card editor and settings fit the screen", async ({ page }) => {
    await page.getByTestId("card-card-guide-format").tap(); // a quick tap opens the card; only a long press drags
    const editor = page.getByRole("dialog", { name: "카드 편집" });
    await expect(editor.getByRole("button", { name: "뒤로" })).toBeInViewport();
    await expect(editor.getByRole("button", { name: "저장" })).toBeVisible();
    expect(await fitsWidth(page)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("card.png") });
    await editor.getByRole("button", { name: "취소" }).tap();

    await page.getByRole("button", { name: "설정", exact: true }).tap();
    const settings = page.getByRole("dialog", { name: "설정" });
    await expect(settings.getByRole("link", { name: "커피 한 잔 보내기" })).toBeVisible();
    await expect(settings.getByText(/공유 버튼 → 홈 화면에 추가/)).toBeVisible();
    expect(await fitsWidth(page)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("settings.png"), fullPage: true });
  });

  test("the AI chat opens full screen and the board menu stays on screen", async ({ page }) => {
    await page.getByTestId("ai-chat-toggle").tap();
    const chat = page.getByTestId("ai-chat");
    await expect(chat.getByRole("button", { name: "AI 채팅 닫기" })).toBeInViewport();
    await expect(chat.getByPlaceholder(/어시스턴트에게 물어보세요/)).toBeInViewport();
    expect(await fitsWidth(page)).toBe(true);
    await chat.getByRole("button", { name: "AI 채팅 닫기" }).tap();
    await expect(chat).toHaveCount(0);

    await page.getByTestId("board-switcher").tap();
    const menu = await page.getByTestId("board-menu").boundingBox();
    expect(menu!.x).toBeGreaterThanOrEqual(0);
    expect(menu!.x + menu!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });

  test("the app can be added to the home screen: manifest and icons are served", async ({ page, request }) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest).toMatchObject({ id: "/", name: "Kanvas Studio", short_name: "Kanvas", display: "standalone", start_url: "/" });
    for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);
    const appleIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
    expect((await request.get(appleIcon!)).status()).toBe(200);
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute("content", "Kanvas Studio");
    // iOS before 16.4 reads only this tag, not the manifest, to open a home-screen app full screen.
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute("content", "yes");
  });

  test("a long press picks a card up and moves it; a quick swipe scrolls instead", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "only Chrome's engine lets a test send real touches");
    await addCard(page, "col-backlog", "Second card");
    const column = page.getByTestId("column-col-backlog");
    // The order of the first two cards (the sample board already has cards in this column).
    const titles = async () => (await column.locator('article[data-testid^="card-"] h4').allTextContents()).slice(0, 2);
    const [first, second] = await titles();
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });

    // Holding the card first picks it up; dropping it below the second card reorders them, and that is saved.
    const start = (await column.getByRole("heading", { name: first, exact: true }).boundingBox())!;
    const end = (await column.getByRole("heading", { name: second, exact: true }).boundingBox())!;
    const saved = boardSaved(page);
    await touch("touchStart", start.x + 10, start.y + 5);
    // Wait until the card is really picked up (it fades), not for a fixed time: a busy page fires its timer late.
    await expect(column.locator("article", { hasText: first })).toHaveClass(/opacity-40/);
    for (let step = 1; step <= 10; step++) {
      await touch("touchMove", start.x + 10, start.y + 5 + ((end.y + 30 - start.y) * step) / 10);
    }
    await touch("touchEnd");
    await expect.poll(titles).toEqual([second, first]);
    await saved;

    // A quick swipe sideways scrolls the board (and snaps to the next column) but moves no card. It starts once the
    // dropped card's floating copy has settled: a touch on that copy is outside the board and scrolls nothing.
    await expect(page.locator("article.cursor-grabbing")).toHaveCount(0);
    const scroller = page.getByTestId("board-scroll");
    const from = (await column.getByRole("heading", { name: second, exact: true }).boundingBox())!;
    await touch("touchStart", from.x + 20, from.y + 5);
    for (let step = 1; step <= 8; step++) await touch("touchMove", from.x + 20 - step * 25, from.y + 5);
    await touch("touchEnd");
    await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    expect(await titles()).toEqual([second, first]);
  });
});
