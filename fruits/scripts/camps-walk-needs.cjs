// Drives the "I need" row on the copy of the sample, "Camps walk
// (driven)" (`camps-walk.ts --copy`), in a headless browser, as its four
// people, and says what held. It is the check for what the vitest suite
// (static markup, one role at a time) can't see: a chip pressed, a card
// rising to the top, a row's mark coming and going, what one person
// sees after another person's write (on a page opened again: only line
// 25 works a page left open while someone else wrote), and what the
// page's action answers someone who asks it directly. Run by hand: nothing runs it for you.
//
// It SPENDS the copy: it writes cards, answers them, deletes one, moves
// the focus on and saves the route. Start each run from a fresh copy:
//
//   DATABASE_USERNAME=root DATABASE_PASSWORD=root npx vite-node scripts/camps-walk.ts --copy --remove
//   DATABASE_USERNAME=root DATABASE_PASSWORD=root npx vite-node scripts/camps-walk.ts --copy
//   node scripts/camps-walk-keys.cjs /project-n03/<the copy's id>     (the 26 steps of the row before, first)
//   node scripts/camps-walk-needs.cjs /project-n03/<the copy's id>
//
// The numbers are the proof lines of the guide (No.3 map, 2026-12-29),
// as changed by Austin's calls of 2026-12-30, said before each check so
// a line that fails can be found in the guide. They are not in order:
// the checks run in the order that leaves each one the state it needs,
// and a line checked in two places (at two widths, or by the pointer and
// by the keys) says its number twice. There is no 22 or 23 (the lines
// for *I found* and *Progress*, cut with them the same day); 24 is
// an ordinary card made a need by its writer. 25 is the sequences the cold reads
// of 2026-12-30 found. Line 21 is not here: it is the 26 steps of the
// row before, `camps-walk-keys.cjs`, which is a script of its own. It
// has to run BEFORE this one on a copy (it needs the focus on Rough-in
// and its first card under nothing, and this script moves the focus on),
// and it leaves every check and filing as it found them, so the counts
// this script reads are the seed's either way. What it can't say: whether a card
// LOOKS waiting, or calm (it reads attributes and words; a person
// judges), and anything about a phone beyond a 390px touch window (no
// on-screen keyboard comes up here). "Asked directly" is a post to the
// page's action with that person's session; a card file rewritten in
// the Vault by someone who writes the project is not refused and not
// driven.
//
// Needs the dev stack up (the app on :3001, Mailpit on :8025) and a
// Chromium: CHROMIUM=/path/to/chromium, or Playwright's own.
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL || "http://localhost:3001";
const MAIL = process.env.MAILPIT_URL || "http://localhost:8025";
const PATH = process.argv[2];
if (!PATH) {
  console.error("Give the copy's path: /project-n03/<id>");
  process.exit(2);
}
const PEOPLE = { guide: "austin@seed.local", crafter: "walk-crafter@example.com", client: "walk-client-a@example.com", observer: "walk-observer@example.com" };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1280, height: 1000 } };

async function signIn(context, email) {
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.fill('input[name="email"]', email);
  const since = Date.now();
  await page.press('input[name="email"]', "Enter");
  await page.waitForSelector('input[name="code"]', { timeout: 20000 });
  let code = null;
  for (let i = 0; i < 30 && !code; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const list = await (await fetch(`${MAIL}/api/v1/messages?limit=8`)).json();
    for (const m of list.messages) {
      if (new Date(m.Created).getTime() < since - 5000 || !JSON.stringify(m.To).includes(email)) continue;
      const full = await (await fetch(`${MAIL}/api/v1/message/${m.ID}`)).json();
      const found = /Login Code:\s*([A-Za-z0-9]{6})/.exec(full.Text || "");
      if (found) code = found[1];
      if (code) break;
    }
  }
  if (!code) throw new Error(`no login code in Mailpit for ${email}`);
  await page.fill('input[name="code"]', code);
  await page.press('input[name="code"]', "Enter");
  await page.waitForURL((u) => !/verify|login/.test(u.pathname), { timeout: 20000 });
  return page;
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, headless: true });
  const errors = [];
  const watch = (page) => {
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && !/status of 403/.test(m.text()) && errors.push(m.text()));
    page.on("dialog", (d) => d.accept());
    return page;
  };
  const at = {};
  const phone = {};
  for (const [who, email] of Object.entries(PEOPLE)) {
    const context = await browser.newContext(DESK);
    at[who] = watch(await signIn(context, email));
    if (who === "crafter" || who === "client") phone[who] = watch(await (await browser.newContext({ ...PHONE, storageState: await context.storageState() })).newPage());
  }

  let failed = 0;
  const check = (line, what, ok, saw) => {
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${String(line).padStart(2)}  ${what}${ok ? "" : `: saw ${JSON.stringify(saw)}`}`);
  };

  // ── Reading the page.
  const open = async (page, query = "") => {
    // The dev server now and then answers a load late: ask once more.
    for (let tries = 0; ; tries++) {
      await page.goto(`${BASE}${PATH}${query}`, { waitUntil: "domcontentloaded" });
      const there = await page.waitForSelector("[data-n03-content]", { timeout: 20000 }).catch(() => null);
      if (there) break;
      if (tries) throw new Error(`the page didn't open: ${query}`);
    }
    await page.waitForTimeout(1200);
  };
  const cards = (page) =>
    page.evaluate(() =>
      [...document.querySelectorAll("[data-n03-card]")].map((card) => ({
        id: card.getAttribute("data-n03-card"),
        kind: card.getAttribute("data-n03-kind"),
        need: card.getAttribute("data-n03-need"),
        label: card.querySelector(".n03-sheet__head span")?.textContent ?? "",
        number: Number(/Card (\d+)/.exec(card.querySelector(".n03-sheet__head span")?.textContent ?? "")?.[1]),
        // The tag at rest. On its writer's pressed card the chips stand in its place: `pressed`.
        tag: card.querySelector("[data-n03-kinds]") ? "" : (card.querySelector("[data-n03-saying]")?.textContent.replace(/Answer$/, "").trim() ?? ""),
        pressed: card.querySelector('[data-n03-kinds] [aria-pressed="true"]')?.textContent ?? "",
        words: card.querySelector(".ox-content")?.textContent.trim() ?? "",
        reply: card.querySelector("[data-n03-reply]")?.textContent.trim() ?? "",
        filed: !!card.querySelector("[data-n03-filed]"),
        error: card.querySelector('[role="alert"]')?.textContent ?? "",
        buttons: [...card.querySelectorAll("button, [role=button]")].map((b) => b.textContent.trim()),
      })),
    );
  const card = async (page, id) => (await cards(page)).find((c) => c.id === id);
  const rows = (page) =>
    page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll(".n03-rail [data-camp], .n03-rail [data-side-quest]")].map((row) => [
          row.getAttribute("data-camp") ?? row.getAttribute("data-side-quest"),
          { label: row.getAttribute("aria-label"), mark: !!row.querySelector("[data-n03-need-waiting]"), state: row.closest("[data-state]").getAttribute("data-state"), html: row.innerHTML },
        ]),
      ),
    );
  // A card as drawn, with what differs card to card taken out: its ids,
  // its number and its words. Read from the page as it stands, element
  // by element, not from its markup as text: the server and the browser
  // write the same style differently. The renderer's own generated class
  // (a different one each time it is drawn) is taken out too.
  const shape = (page, id) =>
    page.evaluate((id) => {
      const skip = new Set(["id", "for", "aria-labelledby", "style"]);
      const read = (el) => {
        const attrs = [...el.attributes].filter((a) => !skip.has(a.name)).map((a) => `${a.name}=${a.value.replaceAll(id, "ID").replace(/Card \d+/g, "Card N").replace(/ox-swatch-scope-\S+/, "ox-swatch-scope")}`).sort();
        const style = [...el.style].sort().map((name) => `${name}:${el.style.getPropertyValue(name)}`);
        const inside = el.classList.contains("ox-content") ? ["WORDS"] : [...el.childNodes].map((node) => (node.nodeType === 3 ? node.textContent.replace(/Card \d+/g, "Card N") : node.nodeType === 1 ? read(node) : ""));
        return `<${el.tagName} ${attrs.join(" ")} {${style.join(";")}}>${inside.join("")}</>`;
      };
      return read(document.querySelector(`[data-n03-card="${id}"]`));
    }, id);
  // Where two strings first differ, to say when a shape doesn't match.
  const differ = (a, b) => {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return i === a.length && i === b.length ? null : [a.slice(Math.max(0, i - 60), i + 120), b.slice(Math.max(0, i - 60), i + 120)];
  };
  // The needs waiting first, in number order, then the rest in number order.
  const needsFirst = (list) => {
    const needs = list.filter((c) => c.need === "waiting").map((c) => c.number);
    return list.slice(0, needs.length).every((c) => c.need === "waiting") && needs.every((n, i) => i === 0 || needs[i - 1] < n) && numberOrder(list);
  };
  const numberOrder = (list) => {
    const rest = list.filter((c) => c.need !== "waiting").map((c) => c.number);
    return rest.every((n, i) => i === 0 || rest[i - 1] < n);
  };

  // ── Doing things on the page.
  const write = async (page, words, kind) => {
    const before = (await cards(page)).map((c) => c.id);
    // A press before the page has woken up does nothing: ask again.
    for (let i = 0; i < 5 && !(await page.locator("[data-n03-new-card] [contenteditable=true]").count()); i++) {
      await page.locator('[data-n03-action="new"]').click();
      await page.waitForSelector("[data-n03-new-card] [contenteditable=true]", { timeout: 4000 }).catch(() => {});
    }
    await page.keyboard.type(words);
    if (kind === "keys") await page.keyboard.press("Control+Shift+Enter");
    else {
      if (kind) await page.locator(`[data-n03-new-card] [data-n03-kinds] [role=button]:has-text("${kind}")`).click();
      await page.locator('[data-n03-new-card] button:has-text("Save")').click();
    }
    await page.waitForSelector("[data-n03-new-card]", { state: "detached", timeout: 15000 });
    await page.waitForFunction((n) => document.querySelectorAll("[data-n03-card]").length > n, before.length, { timeout: 15000 });
    await page.waitForTimeout(600);
    return (await cards(page)).find((c) => !before.includes(c.id));
  };
  const press = async (page, id) => {
    await page.locator(`[data-n03-card="${id}"] .n03-sheet__head span`).first().click();
    await page.waitForSelector(`[data-n03-card="${id}"][aria-current="true"]`);
  };
  const chip = async (page, id, name) => {
    await press(page, id);
    const was = await card(page, id);
    await page.locator(`[data-n03-card="${id}"] [data-n03-kinds] [role=button]:has-text("${name}")`).click();
    await page.waitForFunction(([id, kind, need]) => { const c = document.querySelector(`[data-n03-card="${id}"]`); return c && (c.getAttribute("data-n03-kind") !== kind || c.getAttribute("data-n03-need") !== need); }, [id, was.kind, was.need], { timeout: 15000 });
    await page.waitForTimeout(500);
  };
  const answer = async (page, id, words) => {
    await page.locator(`[data-n03-card="${id}"] [data-n03-answer]`).click();
    await page.locator(`[data-n03-card="${id}"] textarea`).fill(words);
    await page.locator(`[data-n03-card="${id}"] button:has-text("Save answer")`).click();
    await page.waitForSelector(`[data-n03-card="${id}"][data-n03-need="answered"]`, { timeout: 15000 });
    await page.waitForTimeout(500);
  };
  // Asked of the page's action directly, with this person's session.
  const ask = async (page, fields) => {
    const response = await page.request.post(`${BASE}${PATH}.data`, { form: fields });
    const text = await response.text();
    // Refused: thrown out with a 403, or answered that it wasn't done.
    // `done` is the other answer, so a post that went wrong for a reason
    // of its own (a bad path, a 500) reads as neither.
    return { status: response.status(), refused: response.status() === 403 || (response.status() === 200 && /"ok",false/.test(text)), done: response.status() === 200 && /"ok",true/.test(text), text: text.slice(0, 160) };
  };

  // ── Where things are.
  await open(at.guide);
  const route = await rows(at.guide);
  const idOf = (title) => Object.entries(route).find(([, row]) => row.label.includes(`: ${title}`))?.[0];
  const [CLOSEOUT, ROUGH, INSUL, TILE, QUEST, EXISTING, DEMO] = ["Closeout", "Rough-in", "Insulation and drywall", "Tile and cabinets", "Crawlspace moisture", "Existing conditions", "Demo"].map(idOf);
  const camp = (id) => `?camp=${id}`;
  check(0, "the copy is as seeded: the focus on Rough-in, needs waiting on Insulation and drywall, Demo and the side-quest only", route[ROUGH].state === "focus" && Object.entries(route).filter(([, r]) => r.mark).map(([id]) => id).sort().join() === [INSUL, DEMO, QUEST].sort().join(), Object.values(route).map((r) => r.label));

  // ── 1, 2: an ordinary card and a need, written by the Crafter, at both widths.
  for (const [width, page] of [["1280", at.crafter], ["390", phone.crafter]]) {
    // An ordinary card from before this row's cards: the sample's own, on Rough-in.
    await open(page, camp(ROUGH));
    const who = (html) => html.replace(/Cal Crafter|Austin T[a-z]*/g, "WHO");
    const sample = who(await shape(page, (await cards(page)).find((c) => !c.kind && !c.need && !c.buttons.length && !c.filed).id));
    await open(page, camp(CLOSEOUT));
    const railBefore = await rows(page);
    const plain = await write(page, `An ordinary card at ${width}.`);
    const list = await cards(page);
    const unlike = differ(who(await shape(page, plain.id)), sample);
    check(1, `${width}: a card written with only words and Save is last, says nothing, and is drawn as a sample card of Rough-in's is`, list.at(-1).id === plain.id && plain.kind === "" && plain.need === "" && plain.tag === "" && !unlike, [plain, unlike]);
    check(1, `${width}: and no row of the route changed`, JSON.stringify(await rows(page)) === JSON.stringify(railBefore));
    const need = await write(page, `Is the punch list walk at ${width} on Friday?`, "I need");
    const after = await cards(page);
    // At 390 the need written at 1280 is still waiting, and is older: it comes before this one.
    check(2, `${width}: a card said to be I need is at the top of the camp's cards, the needs waiting in number order, and carries the waiting tag`, needsFirst(after) && after.findIndex((c) => c.id === need.id) === (width === "390" ? 1 : 0) && need.need === "waiting" && need.tag === "I need", after.map((c) => [c.number, c.need]));
    if (width === "390") {
      await chip(page, need.id, "I need");
      check(17, "390: its writer un-presses the chip and it is an ordinary card again", (await card(page, need.id)).need === "");
    } else at.need = need;
  }
  const NEED = at.need.id;

  // ── 3: words say nothing.
  await open(at.crafter, camp(CLOSEOUT));
  const worded = await write(at.crafter, "I need the faucet model, still waiting.");
  check(3, 'a card whose words say "I need" and "waiting" is an ordinary card', worded.need === "" && worded.tag === "");
  const everywhere = [];
  for (const id of [ROUGH, INSUL, TILE, DEMO]) {
    await open(at.guide, camp(id));
    everywhere.push(...(await cards(at.guide)));
  }
  // By their words alone, the two the seed did say are needs left out by theirs.
  const sampleWords = everywhere.filter((c) => /\bneed|waiting/i.test(c.words) && !/^(Need the tile layout|Where does the old range)/.test(c.words));
  check(3, "the sample cards whose words say need or waiting are ordinary cards and carry no tag", sampleWords.length >= 2 && sampleWords.every((c) => c.tag === "" && c.kind === "" && c.need === ""), sampleWords.map((c) => [c.words.slice(0, 40), c.kind, c.need, c.tag]));

  // ── 4: the row, from another camp's page.
  await open(at.guide, camp(ROUGH));
  let rail = await rows(at.guide);
  check(4, "with the camp closed its row shows the mark and says so; a row with no need waiting has neither", rail[CLOSEOUT].mark && /a need waiting$/.test(rail[CLOSEOUT].label) && !rail[TILE].mark && !/need/.test(rail[TILE].label) && !rail[ROUGH].mark, [rail[CLOSEOUT].label, rail[TILE].label]);
  check(4, "a row with no need waiting is drawn as it was before the need was written", rail[TILE].html === route[TILE].html && rail[ROUGH].html === route[ROUGH].html);

  // ── 9, first half: who is offered what on the Crafter's waiting need.
  await open(at.guide, camp(CLOSEOUT));
  await press(at.guide, NEED);
  let seen = await card(at.guide, NEED);
  check(9, "the Guide is offered Answer on the Crafter's need, and no chip: no way to take it off", seen.buttons.includes("Answer") && (await at.guide.locator(`[data-n03-card="${NEED}"] [data-n03-kinds]`).count()) === 0, seen.buttons);
  const takeOff = await ask(at.guide, { intent: "set-kind", card: NEED, kind: "" });
  check(9, "the Guide asking directly to take it off is refused", takeOff.refused, takeOff);
  // The same ask from its writer is taken: asking directly does reach the action.
  const control = await ask(at.crafter, { intent: "set-kind", card: NEED, kind: "need" });
  check(9, "the same asked directly by the Crafter, whose card it is, is taken (so a refusal above is the action's)", control.done && !control.refused, control);
  await open(at.crafter, camp(CLOSEOUT));
  check(9, "and after both it is still a waiting I need", (await card(at.crafter, NEED)).need === "waiting");
  await press(at.crafter, NEED);
  seen = await card(at.crafter, NEED);
  check(9, "the Crafter is offered the chip on their own need, pressed in, and Answer (a writer can answer their own)", (await at.crafter.locator(`[data-n03-card="${NEED}"] [data-n03-kinds] [aria-pressed="true"]`).textContent()) === "I need" && seen.buttons.includes("Answer"), seen.buttons);

  // ── 8: nothing written is no answer.
  await open(at.guide, camp(CLOSEOUT));
  await at.guide.locator(`[data-n03-card="${NEED}"] [data-n03-answer]`).click();
  const save = at.guide.locator(`[data-n03-card="${NEED}"] button:has-text("Save answer")`);
  const empty = await save.isDisabled();
  await at.guide.locator(`[data-n03-card="${NEED}"] textarea`).fill("   ");
  check(8, "Save answer does nothing with nothing written, or with spaces", empty && (await save.isDisabled()));
  for (const nothing of ["", "   "]) {
    const asked = await ask(at.guide, { intent: "answer-card", card: NEED, answer: nothing });
    check(8, `an answer of ${JSON.stringify(nothing)} asked directly is refused`, asked.refused, asked);
  }
  await open(at.guide, camp(CLOSEOUT));
  check(8, "and the need is still waiting", (await card(at.guide, NEED)).need === "waiting");

  // ── 5: the Guide answers.
  await answer(at.guide, NEED, "Yes, Friday at nine.");
  let list = await cards(at.guide);
  seen = list.find((c) => c.id === NEED);
  rail = await rows(at.guide);
  check(5, "answered, the card has the answer on it and no tag, stands where its number puts it, and the row's mark is gone", seen.need === "answered" && seen.tag === "" && /Yes, Friday at nine\.$/.test(seen.reply) && /answered/.test(seen.reply) && numberOrder(list) && list[0].id !== NEED && !rail[CLOSEOUT].mark, [seen, rail[CLOSEOUT].label]);
  // The Guide's name as the page writes it on a card of theirs.
  await open(at.guide, camp(ROUGH));
  const guideName = (await cards(at.guide)).map((c) => /· (.+)$/.exec(c.label)?.[1]).find((name) => name && !/Cal Crafter|Ana Client/.test(name));
  await open(at.guide, camp(CLOSEOUT));
  check(5, `nothing on it says who answered (${guideName})`, !!guideName && !(await at.guide.locator(`[data-n03-card="${NEED}"]`).textContent()).includes(guideName) && !(await at.guide.locator(`[data-n03-card="${NEED}"]`).innerHTML()).includes(guideName));
  const afterFirst = await shape(at.guide, NEED);

  // ── 6: the Crafter reads it and raises it again.
  await open(at.crafter, camp(CLOSEOUT));
  check(6, "the Crafter, opening the page again, reads the answer", /Yes, Friday at nine\./.test((await card(at.crafter, NEED)).reply));
  await chip(at.crafter, NEED, "I need");
  await open(at.guide, camp(CLOSEOUT));
  list = await cards(at.guide);
  check(6, "one press on I need and it is waiting again for the Guide too, first, with the first answer still readable", list[0].id === NEED && list[0].need === "waiting" && /Last answer/.test(list[0].reply) && /Yes, Friday at nine\./.test(list[0].reply) && (await rows(at.guide))[CLOSEOUT].mark, list[0]);

  // ── 25: what the cold read found, each driven once.
  await open(at.crafter, camp(CLOSEOUT));
  await chip(at.crafter, NEED, "I need");
  seen = await card(at.crafter, NEED);
  check(25, "raised again and then the chip pressed once more: it is answered again and the Guide's answer is still on it", seen.need === "answered" && /Yes, Friday at nine\./.test(seen.reply), seen);
  await chip(at.crafter, NEED, "I need");
  // The Guide's page is from before; the Crafter answers their own; the Guide then saves an answer.
  await open(at.guide, camp(CLOSEOUT));
  await at.guide.locator(`[data-n03-card="${NEED}"] [data-n03-answer]`).click();
  await at.guide.locator(`[data-n03-card="${NEED}"] textarea`).fill("Half typed.");
  await at.guide.waitForTimeout(400);
  check(25, "an answer being written holds Plan route, as a card being edited does", await at.guide.locator("[data-n03-plan]").isDisabled(), [await at.guide.locator("[data-n03-answering]").count(), (await card(at.guide, NEED)).need]);
  await open(at.crafter, camp(CLOSEOUT));
  await press(at.crafter, NEED);
  await at.crafter.locator(`[data-n03-card="${NEED}"] [data-n03-answer]`).click();
  check(25, "while its writer writes the answer, the chips are a tag again and Edit is away: one thing is written at a time", (await at.crafter.locator(`[data-n03-card="${NEED}"] [data-n03-kinds]`).count()) === 0 && !(await card(at.crafter, NEED)).buttons.includes("Edit"));
  await at.crafter.locator(`[data-n03-card="${NEED}"] textarea`).fill("Sorted it myself.");
  await at.crafter.locator(`[data-n03-card="${NEED}"] button:has-text("Save answer")`).click();
  await at.crafter.waitForSelector(`[data-n03-card="${NEED}"][data-n03-need="answered"]`, { timeout: 15000 });
  await at.guide.locator(`[data-n03-card="${NEED}"] button:has-text("Save answer")`).click();
  await at.guide.waitForSelector(`[data-n03-card="${NEED}"][data-n03-need="answered"]`, { timeout: 15000 });
  await at.guide.waitForTimeout(600);
  seen = await card(at.guide, NEED);
  check(25, "an answer saved from a page opened before someone else answered is refused, says so on the card, and the other answer stands", /isn't waiting on an answer/.test(seen.error) && /Sorted it myself\./.test(seen.reply) && (await at.guide.locator("[data-n03-answering]").count()) === 0, seen);
  await chip(at.crafter, NEED, "I need");
  // The Guide's page is still the one the answer was refused on. A write
  // of its own (a card filed and unfiled) makes it read the project again.
  await at.guide.locator(`[data-n03-card="${NEED}"]`).focus();
  await at.guide.keyboard.press("1");
  await at.guide.keyboard.press("1");
  await at.guide.waitForSelector(`[data-n03-card="${NEED}"][data-n03-need="waiting"]`, { timeout: 15000 });
  await at.guide.waitForTimeout(1500);
  seen = await card(at.guide, NEED);
  check(25, "raised again afterwards, on the page the answer was refused on: no answer box comes back by itself, and the refusal is no longer said", (await at.guide.locator("[data-n03-answering]").count()) === 0 && seen.need === "waiting" && seen.error === "", seen);
  await at.guide.locator(`[data-n03-card="${NEED}"] [data-n03-answer]`).click();
  check(25, "and a box opened on it now starts clean", (await at.guide.locator('[data-n03-answering] [role="alert"]').count()) === 0 && (await at.guide.locator("[data-n03-answering] textarea").inputValue()) === "");
  check(25, "while an answer is being written its card has no filing keys: it can't be filed out from under the words", (await at.guide.locator(`[data-n03-card="${NEED}"] [data-n03-filing]`).count()) === 0);
  await open(at.guide, camp(CLOSEOUT));

  // ── 7: answered a second time.
  await answer(at.guide, NEED, "Moved to Monday at nine.");
  seen = await card(at.guide, NEED);
  // As it was read after the first answer: on a page just opened, no card pressed.
  await open(at.guide, camp(CLOSEOUT));
  seen = await card(at.guide, NEED);
  const unlike7 = differ(await shape(at.guide, NEED), afterFirst);
  check(7, "answered again, it is drawn as after the first answer, with the second answer in place of the first", !unlike7 && /Moved to Monday/.test(seen.reply) && !/Friday at nine|Sorted it myself/.test(seen.reply), [seen.reply, unlike7]);

  // ── 10: the other way round.
  const guides = await write(at.guide, "Which cabinet pulls did we order, the brass or the black?", "I need");
  await open(at.crafter, camp(CLOSEOUT));
  await answer(at.crafter, guides.id, "Brass, 5 inch.");
  check(10, "the Guide writes an I need and the Crafter answers it", (await card(at.crafter, guides.id)).need === "answered");

  // ── 11: a side-quest's need is its own row's.
  await open(at.guide, `?quest=${QUEST}`);
  const seeded = (await cards(at.guide)).find((c) => c.need === "waiting");
  await answer(at.guide, seeded.id, "The crawlspace crew, it is in their scope.");
  check(11, "the side-quest's seeded need answered (by its own writer, the Guide): its row's mark goes", !(await rows(at.guide))[QUEST].mark);
  await open(at.crafter, `?quest=${QUEST}`);
  const quests = await write(at.crafter, "Is the sump discharge staying where it is?", "I need");
  list = await cards(at.crafter);
  rail = await rows(at.crafter);
  check(11, "the Crafter's I need in the side-quest is first among its cards; the side-quest's row shows the mark and its camp's row does not", list[0].id === quests.id && rail[QUEST].mark && !rail[EXISTING].mark, [rail[QUEST].label, rail[EXISTING].label]);

  // ── 12: the Client, at both widths.
  for (const [width, page] of [["1280", at.client], ["390", phone.client]]) {
    await open(page, camp(TILE));
    const plain = await write(page, `The sample tile looks right to us (${width}).`);
    const need = await write(page, `Can we see the grout colour before it goes in (${width})?`, "I need");
    check(12, `${width}: the Client writes an ordinary card and then an I need, and both carry their name`, /Ana Client/.test(plain.label) && /Ana Client/.test(need.label) && need.need === "waiting" && plain.need === "" && needsFirst(await cards(page)), [plain.label, need.label, (await cards(page)).map((c) => [c.number, c.need])]);
    await open(at.guide, camp(TILE));
    await answer(at.guide, need.id, "Yes, a sample board is coming Thursday.");
    await open(page, camp(TILE));
    const read = /sample board is coming Thursday/.test((await card(page, need.id)).reply);
    await chip(page, need.id, "I need");
    const raised = (await card(page, need.id)).need === "waiting";
    await press(page, plain.id);
    await page.locator(`[data-n03-card="${plain.id}"] button:has-text("Edit")`).click();
    await page.locator(`[data-n03-card="${plain.id}"] [contenteditable=true]`).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Thank you.");
    await page.locator(`[data-n03-card="${plain.id}"] button:has-text("Save")`).click();
    await page.waitForSelector(`[data-n03-card="${plain.id}"] [data-n03-writing]`, { state: "detached", timeout: 15000 });
    await page.waitForTimeout(600);
    check(12, `${width}: the Guide answers; the Client reads the answer, raises it again, and edits the words of their own card`, read && raised && /Thank you\.$/.test((await card(page, plain.id)).words), [read, raised, (await card(page, plain.id)).words]);
    at[`clients${width}`] = { plain: plain.id, need: need.id };
  }

  // ── 13: what a Client is not offered, and is refused.
  await open(at.client, camp(TILE));
  list = await cards(at.client);
  const crafters = list.find((c) => /Cal Crafter/.test(c.label) && c.need !== "waiting");
  await open(at.client, camp(INSUL));
  const waiting = (await cards(at.client)).find((c) => c.need === "waiting");
  await press(at.client, waiting.id);
  seen = await card(at.client, waiting.id);
  check(13, "the Client, on someone else's waiting need pressed: no Answer, no chip, no filing keys, no Edit, no Delete", seen.buttons.length === 0 && seen.tag === "I need", seen.buttons);
  await open(at.client, `${camp(INSUL)}&check=materials`);
  check(13, "and no way to call a check", (await at.client.locator("[data-n03-check-line] [role=button]").count()) === 0 && (await at.client.locator("[data-n03-plan], [data-n03-focus]").count()) === 0);
  await open(at.client, camp(TILE));
  await press(at.client, at.clients1280.need);
  seen = await card(at.client, at.clients1280.need);
  check(13, "on their own waiting need pressed: the chip, Answer and Edit, and no Delete or filing keys", ["I need", "Answer", "Edit"].every((b) => seen.buttons.includes(b)) && seen.buttons.length === 3, seen.buttons);
  const before13 = JSON.stringify([await card(at.client, crafters.id)]);
  for (const [what, fields] of [
    ["answer someone else's need", { intent: "answer-card", card: waiting.id, answer: "Mine to give?" }],
    ["file a card", { intent: "file-card", card: crafters.id, check: "materials", filed: "1" }],
    ["call a check", { intent: "set-check", camp: TILE, check: "drawings-and-specs", position: "clear" }],
    ["delete a card", { intent: "delete-card", card: crafters.id }],
    ["edit someone else's card", { intent: "save-card", card: crafters.id, body: "Mine now.\n" }],
    ["say what someone else's card is", { intent: "set-kind", card: crafters.id, kind: "need" }],
  ]) {
    const asked = await ask(at.client, fields);
    check(13, `the Client asking directly to ${what} is refused`, asked.refused, asked);
  }
  await open(at.guide, camp(TILE));
  const tileRail = await rows(at.guide);
  check(13, "and nothing they asked for happened", JSON.stringify([await card(at.guide, crafters.id)]).replace(/"buttons":\[[^\]]*\]/, "") === before13.replace(/"buttons":\[[^\]]*\]/, "") && /2 of 5 checks clear/.test(tileRail[TILE].label), tileRail[TILE].label);
  await open(at.guide, camp(INSUL));
  check(13, "the need they tried to answer is still waiting", (await card(at.guide, waiting.id)).need === "waiting");

  // ── 14: the Observer.
  await open(at.observer, camp(TILE));
  const first14 = (await cards(at.observer))[0];
  await press(at.observer, first14.id);
  const offered = await at.observer.evaluate(() => [...document.querySelectorAll("[data-n03-content] button, [data-n03-content] [role=button], [data-n03-actions], [data-n03-plan], [data-n03-focus], textarea, [contenteditable=true]")].map((e) => e.textContent.trim()));
  check(14, "the Observer is offered nothing to press on a place: no New, no Answer, no chip, no Edit, even on a card pressed", offered.length === 0 && (await cards(at.observer)).some((c) => c.tag === "I need"), offered);
  let refusals = 0;
  const intents = [
    { intent: "add-card", place: TILE, body: "Mine.\n" },
    { intent: "add-card", place: TILE, body: "Mine.\n", kind: "need" },
    { intent: "save-card", card: first14.id, body: "Mine.\n" },
    { intent: "set-kind", card: first14.id, kind: "" },
    { intent: "answer-card", card: first14.id, answer: "Mine." },
    { intent: "delete-card", card: first14.id },
    { intent: "file-card", card: first14.id, check: "materials", filed: "1" },
    { intent: "set-check", camp: TILE, check: "drawings-and-specs", position: "clear" },
    { intent: "save-summary", place: TILE, body: "Mine.\n" },
    { intent: "move-focus", camp: INSUL },
    { intent: "add-camp", title: "Mine" },
    { intent: "save-route", revision: "x", route: "[]" },
    { intent: "add-side-quest", camp: TILE, title: "Mine" },
    { intent: "delete-place", place: QUEST },
  ];
  for (const fields of intents) if ((await ask(at.observer, fields)).status === 403) refusals++;
  const count14 = (await cards(at.observer)).length;
  await open(at.observer, camp(TILE));
  check(14, `every write the Observer asks directly is refused (${intents.length} asked)`, refusals === intents.length && (await cards(at.observer)).length === count14 && (await card(at.observer, first14.id)).need === first14.need, refusals);

  // ── 15: filing and calling leave a need alone.
  await open(at.guide, camp(INSUL));
  await press(at.guide, waiting.id);
  await at.guide.keyboard.press("4");
  await at.guide.waitForTimeout(2500);
  await open(at.guide, `${camp(INSUL)}&check=materials`);
  const afterFiling = (await rows(at.guide))[INSUL].label;
  const filedThere = (await cards(at.guide)).some((c) => c.id === waiting.id) && !/checks clear/.test(afterFiling);
  await at.guide.locator('[data-n03-check-line] [role=button]:has-text("Clear")').click();
  await at.guide.waitForTimeout(2500);
  await open(at.guide, camp(INSUL));
  rail = await rows(at.guide);
  seen = await card(at.guide, waiting.id);
  check(15, "the Guide files a waiting need under Materials and calls Materials clear: it is still waiting and marked, and the dot moved by the call and not by the filing", filedThere && seen.need === "waiting" && rail[INSUL].mark && /1 of 5 checks clear, a need waiting$/.test(rail[INSUL].label), [filedThere, afterFiling, seen.need, rail[INSUL].label]);

  // ── 24: an ordinary card made a need by its writer, and nobody else.
  await open(at.crafter, camp(INSUL));
  const older = await write(at.crafter, "The attic hatch is painted shut.");
  await open(at.guide, camp(INSUL));
  await press(at.guide, older.id);
  const offeredGuide = await at.guide.locator(`[data-n03-card="${older.id}"] [data-n03-kinds]`).count();
  const askedGuide = await ask(at.guide, { intent: "set-kind", card: older.id, kind: "need" });
  check(24, "someone else is offered no chip on an ordinary card, and is refused if they ask directly", offeredGuide === 0 && askedGuide.refused, [offeredGuide, askedGuide]);
  await open(at.crafter, camp(INSUL));
  await press(at.crafter, older.id);
  const unpressed = await at.crafter.locator(`[data-n03-card="${older.id}"] [data-n03-kinds] [aria-pressed="false"]`).textContent();
  await chip(at.crafter, older.id, "I need");
  list = await cards(at.crafter);
  check(24, "its writer presses I need on their own older card: it is waiting, and at the top with the other need", unpressed === "I need" && needsFirst(list) && list.find((c) => c.id === older.id).need === "waiting" && list.findIndex((c) => c.id === older.id) === 1, list.map((c) => [c.number, c.need]));
  await chip(at.crafter, older.id, "I need");
  check(24, "and the same chip takes it off again", (await card(at.crafter, older.id)).need === "" && (await cards(at.crafter))[0].id === waiting.id);
  await open(at.crafter, camp(INSUL));
  const keyed = await write(at.crafter, "Do we fire-block the chase before insulation?", "keys");
  check(2, "Control+Shift+Enter in the sheet says I need and saves, without the pointer", keyed.need === "waiting" && (await cards(at.crafter))[0].id === waiting.id);

  // ── 17: taking a need off (at 1280; the phone did it above).
  await chip(at.crafter, keyed.id, "I need");
  list = await cards(at.crafter);
  seen = list.find((c) => c.id === keyed.id);
  check(17, "the Crafter takes the need off their own waiting card: it stays with its words, has no tag, and stands where its number puts it", seen.need === "" && seen.tag === "" && seen.pressed === "" && /fire-block/.test(seen.words) && numberOrder(list) && list.at(-1).id === keyed.id, seen);
  await chip(at.crafter, waiting.id, "I need");
  check(17, "and with the last one waiting there taken off, the row's mark goes", !(await rows(at.crafter))[INSUL].mark && (await card(at.crafter, waiting.id)).need === "");

  // ── 16: a waiting need deleted.
  await open(at.guide, camp(DEMO));
  const demos = (await cards(at.guide)).find((c) => c.need === "waiting");
  const marked = (await rows(at.guide))[DEMO].mark;
  await press(at.guide, demos.id);
  await at.guide.locator(`[data-n03-card="${demos.id}"] button:has-text("Delete")`).click();
  await at.guide.waitForSelector(`[data-n03-card="${demos.id}"]`, { state: "detached", timeout: 15000 });
  await at.guide.waitForTimeout(600);
  check(16, "a Guide deletes a waiting I need and its row stops showing the mark", marked && !(await rows(at.guide))[DEMO].mark);

  // ── 19: words saved from a page opened before the answer.
  await open(at.crafter, camp(ROUGH));
  const stale = await write(at.crafter, "Does the inspector need the panel cover off?", "I need");
  await press(at.crafter, stale.id);
  await at.crafter.locator(`[data-n03-card="${stale.id}"] button:has-text("Edit")`).click();
  await at.crafter.locator(`[data-n03-card="${stale.id}"] [contenteditable=true]`).click();
  await at.crafter.keyboard.press("Control+End");
  await at.crafter.keyboard.type(" He comes Tuesday.");
  await open(at.guide, camp(ROUGH));
  await answer(at.guide, stale.id, "Yes, leave it off.");
  await at.crafter.locator(`[data-n03-card="${stale.id}"] button:has-text("Save")`).click();
  await at.crafter.waitForSelector(`[data-n03-card="${stale.id}"] [data-n03-writing]`, { state: "detached", timeout: 15000 });
  await open(at.crafter, camp(ROUGH));
  seen = await card(at.crafter, stale.id);
  check(19, "the Guide answers; the Crafter then saves words from a page opened before it: the answer and the new words are both there", seen.need === "answered" && /leave it off/.test(seen.reply) && /He comes Tuesday\.$/.test(seen.words), seen);

  // ── 20: a Plan route draft open while a need is answered.
  await open(at.guide, camp(CLOSEOUT));
  const drafts = await write(at.guide, "Who has the appliance manuals?", "I need");
  await at.guide.locator("[data-n03-plan]").click();
  await at.guide.waitForSelector("[data-n03-planner]");
  const title = at.guide.locator('[data-n03-planner] input[name="title"]').first();
  const was = await title.inputValue();
  await title.fill(`${was} and handover`);
  await open(at.crafter, camp(CLOSEOUT));
  await answer(at.crafter, drafts.id, "In the kitchen drawer by the range.");
  await at.guide.locator('[data-n03-planner] button:has-text("Save route")').click();
  await at.guide.waitForSelector("[data-n03-planner]", { state: "detached", timeout: 20000 }).catch(() => {});
  await open(at.guide, camp(CLOSEOUT));
  rail = await rows(at.guide);
  check(20, "the Guide has Plan route open with a camp renamed, unsaved; the Crafter answers a need; the Guide's save goes through and the answer is still there", Object.values(rail).some((r) => r.label.includes(`${was} and handover`)) && /kitchen drawer/.test((await card(at.guide, drafts.id)).reply), Object.values(rail).map((r) => r.label));

  // ── 18: the focus moves on from a camp with a need still waiting.
  await open(at.crafter, camp(ROUGH));
  const left = await write(at.crafter, "Is the gas line pressure test booked?", "I need");
  await open(at.guide, camp(INSUL));
  await at.guide.locator("[data-n03-focus]").click();
  await at.guide.locator('[data-n03-focus-ask] button:has-text("Move focus to")').click();
  await at.guide.waitForSelector("[data-n03-focus-ask]", { state: "detached", timeout: 20000 });
  await at.guide.waitForTimeout(800);
  await open(at.guide, camp(INSUL));
  rail = await rows(at.guide);
  check(18, "the focus moves on from Rough-in with a need still waiting: its row shows its tick and still the mark", rail[ROUGH].state === "reached" && rail[ROUGH].mark && /reached.*a need waiting$/.test(rail[ROUGH].label) && rail[INSUL].state === "focus", rail[ROUGH].label);
  await open(at.guide, camp(ROUGH));
  check(18, "and it is still first among Rough-in's cards", (await cards(at.guide))[0].id === left.id);

  check("", "no errors in any console", errors.length === 0, [...new Set(errors)].slice(0, 5));
  await browser.close();
  console.log(failed ? `\n${failed} did not hold.` : "\nAll held.");
  process.exit(failed ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
