import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = (process.env.PAGES_URL || "https://feature-online-multiplayer.engine-arena.pages.dev").replace(/\/$/, "");
const browser = await chromium.launch({ headless: true });
const pageErrors = [];

async function openOnline(page) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
  const tab = page.locator(".nav-item").filter({ hasText: "Online" });
  await tab.waitFor({ state: "visible", timeout: 20000 });
  await tab.click();
  await page.getByRole("heading", { name: "Online Multiplayer" }).waitFor({ state: "visible" });
}

async function waitForMove(page, san) {
  await page.waitForFunction(value => {
    const list = document.querySelector(".online-move-list");
    return Boolean(list && list.textContent && list.textContent.includes(value));
  }, san, { timeout: 15000 });
}

async function playMove(page, from, to) {
  await page.locator('.online-board button[aria-label="' + from + '"]').click();
  await page.locator('.online-board button[aria-label="' + to + '"]').click();
}

try {
  const contextA = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  pageA.on("pageerror", error => pageErrors.push("A: " + error.message));
  pageB.on("pageerror", error => pageErrors.push("B: " + error.message));

  await Promise.all([openOnline(pageA), openOnline(pageB)]);
  await pageA.locator(".online-name-field input").fill("E2E White");
  await pageB.locator(".online-name-field input").fill("E2E Black");
  await Promise.all([
    pageA.getByRole("button", { name: "Find opponent" }).click(),
    pageB.getByRole("button", { name: "Find opponent" }).click()
  ]);
  await Promise.all([
    pageA.locator(".online-match").waitFor({ state: "visible", timeout: 45000 }),
    pageB.locator(".online-match").waitFor({ state: "visible", timeout: 45000 })
  ]);
  assert.equal(await pageA.locator(".online-board .square").count(), 64);
  assert.equal(await pageB.locator(".online-board .square").count(), 64);

  const labelA = (await pageA.locator(".online-player small").nth(1).textContent()) || "";
  const whitePage = labelA.includes("WHITE") ? pageA : pageB;
  const blackPage = labelA.includes("BLACK") ? pageA : pageB;
  await whitePage.waitForFunction(() => {
    const status = document.querySelector(".online-match-status span");
    return Boolean(status && status.textContent && status.textContent.includes("Your turn"));
  }, null, { timeout: 15000 });

  await playMove(whitePage, "e2", "e4");
  await Promise.all([waitForMove(pageA, "e4"), waitForMove(pageB, "e4")]);
  await blackPage.waitForFunction(() => {
    const status = document.querySelector(".online-match-status span");
    return Boolean(status && status.textContent && status.textContent.includes("Your turn"));
  }, null, { timeout: 15000 });
  await playMove(blackPage, "e7", "e5");
  await Promise.all([waitForMove(pageA, "e5"), waitForMove(pageB, "e5")]);

  await blackPage.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await blackPage.locator(".nav-item").filter({ hasText: "Online" }).click();
  await blackPage.locator(".online-match").waitFor({ state: "visible", timeout: 20000 });
  await waitForMove(blackPage, "e5");

  await whitePage.getByRole("button", { name: /Offer draw/ }).click();
  await blackPage.getByRole("button", { name: "Accept draw" }).waitFor({ state: "visible", timeout: 15000 });
  await blackPage.getByRole("button", { name: "Accept draw" }).click();
  await Promise.all([
    whitePage.locator(".online-result").waitFor({ state: "visible", timeout: 15000 }),
    blackPage.locator(".online-result").waitFor({ state: "visible", timeout: 15000 })
  ]);
  assert.match((await whitePage.locator(".online-result").textContent()) || "", /Draw agreed/);

  await whitePage.setViewportSize({ width: 390, height: 844 });
  await whitePage.locator(".online-board").waitFor({ state: "visible" });
  assert.equal(await whitePage.locator(".nav-item").filter({ hasText: "Online" }).isVisible(), true);
  assert.deepEqual(pageErrors, [], "the browser should not report uncaught JavaScript errors");

  process.stdout.write("Deployed Pages browser test passed: guest matchmaking, 64-square boards, synchronized e4/e5 moves, reload/reconnect, draw acceptance and mobile layout.\n");
} finally {
  await browser.close();
}
