// Drives the keys and the filing on the "Camps walk" sample
// (`camps-walk.ts`) in a headless browser, and says what held. The
// page's key handler, its current card and its filing queue live in
// effects, which the vitest suite (static markup) never runs: this is
// the check for them, run by hand: nothing runs it for you. It files
// and unfiles the first sample card, which must start under nothing,
// and leaves it there; if it stops partway, unfile that card by hand.
// Not covered here: a filing or a delete that fails, Delete itself (it
// would take a sample card away), and the backpack.
//
//   node scripts/camps-walk-keys.cjs /project-n03/<the sample's id>
//
// Needs the dev stack up (the app on :3001, Mailpit on :8025) and a
// Chromium: CHROMIUM=/path/to/chromium, or Playwright's own.
// Signs in as austin@seed.local with the code from Mailpit.
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL || "http://localhost:3001";
const MAIL = process.env.MAILPIT_URL || "http://localhost:8025";
const PATH = process.argv[2];
if (!PATH) {
  console.error("Give the sample's path: /project-n03/<id>");
  process.exit(2);
}

async function signIn(context) {
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.fill('input[name="email"]', "austin@seed.local");
  const since = Date.now();
  await page.press('input[name="email"]', "Enter");
  await page.waitForSelector('input[name="code"]', { timeout: 20000 });
  let code = null;
  for (let i = 0; i < 20 && !code; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const list = await (await fetch(`${MAIL}/api/v1/messages?limit=5`)).json();
    for (const m of list.messages) {
      if (new Date(m.Created).getTime() < since - 5000) continue;
      const full = await (await fetch(`${MAIL}/api/v1/message/${m.ID}`)).json();
      const found = /Login Code:\s*([A-Za-z0-9]{6})/.exec(full.Text || "");
      if (found) code = found[1];
      if (code) break;
    }
  }
  if (!code) throw new Error("no login code in Mailpit");
  await page.fill('input[name="code"]', code);
  await page.press('input[name="code"]', "Enter");
  await page.waitForURL((u) => !/verify|login/.test(u.pathname), { timeout: 20000 });
  return page;
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, headless: true });
  const page = await signIn(await browser.newContext({ viewport: { width: 1280, height: 1000 } }));
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const posts = [];
  page.on("request", (r) => r.method() === "POST" && /intent=file-card/.test(r.postData() || "") && posts.push(r.postData().replace(/card=[^&]*&/, "")));
  let failed = 0;
  const check = (what, ok, saw) => {
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: saw ${JSON.stringify(saw)}`}`);
  };
  const settle = (ms = 2500) => page.waitForTimeout(ms);
  const under = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[data-n03-filing] [role="button"][aria-pressed="true"]')].map((b) => b.textContent.replace(/\s*\d$/, "")).join(", "),
    );
  const currentCard = () => page.evaluate(() => document.querySelector('[data-n03-card][aria-current="true"]')?.getAttribute("data-n03-card") ?? null);

  await page.goto(`${BASE}${PATH}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-n03-checks]", { timeout: 30000 });
  await settle(1500);

  check("at rest no card is current and no filing keys are on the page", (await page.locator("[data-n03-filing]").count()) === 0 && (await currentCard()) === null);

  await page.keyboard.press("ArrowRight");
  const first = await currentCard();
  check("the right arrow makes the first card current", first === (await page.locator("[data-n03-card]").first().getAttribute("data-n03-card")), first);
  check("and the keyboard is in that card", (await page.evaluate(() => document.activeElement?.getAttribute("data-n03-card"))) === first);
  const start = await under();
  check("the first sample card starts under nothing (else unfile it by hand and run again)", start === "", start);

  let before = posts.length;
  await page.keyboard.press("1");
  await page.keyboard.press("1");
  await settle(3000);
  check("1 twice, fast, leaves the card as it was, in two posts", (await under()) === "" && posts.length - before === 2, [await under(), posts.slice(before)]);

  before = posts.length;
  await page.keyboard.press("1");
  await page.keyboard.press("2");
  await page.keyboard.press("3");
  await settle(4500);
  check("1, 2, 3, fast, files under all three, in order", (await under()) === "Information, Conditions, Client" && posts.length - before === 3, [await under(), posts.slice(before)]);
  check("0 is said on the card while there is something to clear", (await page.locator("[data-n03-clear]").count()) === 1);
  check("a screen reader is told what the last press did", /filed under Client decisions/.test(await page.locator('[data-n03-content] [role="status"]').textContent()));

  // Asks still waiting when another camp is looked at are still sent.
  before = posts.length;
  await page.keyboard.press("4");
  await page.keyboard.press("5");
  const place = () => page.locator("[data-n03-content]").getAttribute("data-n03-content");
  const was = await place();
  const here = new URL(page.url()).searchParams.get("camp");
  const other = await page.evaluate(
    ([was, here]) => [...document.querySelectorAll('a[href*="?camp="]')].map((a) => a.getAttribute("href")).find((href) => !href.includes(`camp=${was}`) && !(here && href.includes(`camp=${here}`)) && !href.includes("check=")),
    [was, here],
  );
  await page.locator(`a[href="${other}"]`).first().click();
  await page.waitForFunction((was) => document.querySelector("[data-n03-content]")?.getAttribute("data-n03-content") !== was, was, { timeout: 10000 });
  check("another camp is looked at", (await place()) !== was, await place());
  await settle(5000);
  await page.goBack();
  await page.waitForSelector("[data-n03-checks]");
  await settle(1500);
  await page.keyboard.press("ArrowRight");
  check("4, 5 then straight to another camp: both were sent", posts.length - before === 2 && (await under()) === "Information, Conditions, Client, Materials, Sequencing", [await under(), posts.slice(before)]);

  before = posts.length;
  await page.keyboard.press("0");
  await settle();
  check("0 takes it out from under all, in one post", (await under()) === "" && posts.length - before === 1, [await under(), posts.slice(before)]);
  await page.keyboard.press("0");
  await settle(800);
  check("0 again, under nothing, asks nothing", posts.length - before === 1);
  check("and Clear is gone", (await page.locator("[data-n03-clear]").count()) === 0);

  // A chip holding the keyboard: Space asks once and the page stays put.
  before = posts.length;
  const chip = page.locator('[data-n03-filing] [role="button"]').nth(3);
  await chip.focus();
  // Where the chip sits in the window: the page scrolls inside the app's
  // own frame, so the window's scroll says nothing.
  const top = async () => Math.round((await chip.boundingBox()).y);
  const y = await top();
  await page.keyboard.press("Space");
  await settle();
  check("Space on a chip files once and the page stays where it was", (await under()) === "Materials" && posts.length - before === 1 && (await top()) === y, [await under(), posts.slice(before), y, await top()]);
  before = posts.length;
  await page.locator("[data-n03-clear]").click();
  await settle();
  check("Clear, pressed, takes it out from under all", (await under()) === "" && posts.length - before === 1, [await under(), posts.slice(before)]);

  // Tab passes through cards without choosing them; Enter on one chooses it.
  await page.locator("[data-n03-card]").nth(2).focus();
  check("a card holding the keyboard is not thereby the current one", (await currentCard()) === first, await currentCard());
  await page.keyboard.press("Enter");
  check("Enter on it makes it current", (await currentCard()) === (await page.locator("[data-n03-card]").nth(2).getAttribute("data-n03-card")));
  await page.locator("[data-n03-card]").first().click();

  // The arrows take the keyboard along, and stop at the ends.
  await page.keyboard.press("ArrowRight");
  const second = await currentCard();
  check("the right arrow goes to the next card", second !== first && second !== null, second);
  check("and the keyboard goes with it", (await page.evaluate(() => document.activeElement?.getAttribute("data-n03-card"))) === second);
  await page.keyboard.press("ArrowLeft");
  check("the left arrow goes back", (await currentCard()) === first);
  await page.keyboard.press("ArrowLeft");
  check("and stays on the first card", (await currentCard()) === first);

  // With the keyboard on a sheet's Save, an arrow is not the cards'.
  before = posts.length;
  await page.locator('[data-n03-card][aria-current="true"] button:has-text("Edit")').click();
  await page.waitForSelector('[data-n03-writing]');
  await page.locator('[data-n03-writing] button:has-text("Save")').focus();
  await page.keyboard.press("2");
  await page.keyboard.press("ArrowRight");
  await settle(800);
  check("an arrow with the keyboard on Save moves to no other card (and a digit files nothing)", posts.length === before && (await currentCard()) === first, [posts.slice(before), await currentCard()]);
  await page.locator('[data-n03-writing] button:has-text("Cancel")').click();

  // Going to one check, or back to all the cards, leaves no card current,
  // wherever the keyboard was. The second sample card is under Client decisions.
  await page.locator("[data-n03-card]").nth(1).click();
  const filedOne = await currentCard();
  await page.locator('a[data-n03-check="client-decisions"]').click();
  await page.waitForSelector("[data-n03-check-line]");
  await settle(800);
  check("the card chosen is among the check's cards", (await page.locator(`[data-n03-card="${filedOne}"]`).count()) === 1);
  check("pressing a check leaves no card current", (await currentCard()) === null, await currentCard());
  await page.locator(`[data-n03-card="${filedOne}"]`).click();
  await page.locator("[data-n03-check-line] a").click();
  await page.waitForSelector("[data-n03-check-line]", { state: "detached" });
  await settle(800);
  check("back to all the cards leaves no card current", (await currentCard()) === null, await currentCard());

  check("no errors in the console", errors.length === 0, [...new Set(errors)].slice(0, 5));
  await browser.close();
  console.log(failed ? `\n${failed} did not hold.` : "\nAll held.");
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
