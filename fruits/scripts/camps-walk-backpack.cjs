// Drives the Budget and Backpack row's proof lines (the No.3 map of
// 2026-12-30, "How it's proved", lines 1 to 12) at the running local
// app, as the four people of the camps samples, and says which held.
// Line 13 is the Budget's own tests and its own walk
// (`budget-walk.ts --check`), run beside this.
//
// It spends what it is given, so each run starts from samples just made
// (a Budget once started is never un-started). From fruits/, with the
// dev stack up:
//
//   S="DATABASE_USERNAME=root DATABASE_PASSWORD=root npx vite-node scripts/camps-walk.ts"
//   for a in "--copy" "--bare=1" "--bare=2" "--older"; do eval "$S $a --remove"; eval "$S $a"; done
//   node scripts/camps-walk-backpack.cjs /project-n03/<driven> /project-n03/<no tools 1> /project-n03/<no tools 2> /newspaper/<compare>
//
// then `camps-walk-keys.cjs` and `camps-walk-needs.cjs` on the driven
// copy, in that order (line 8's measure: the 26 and the 66 still hold).
//
// What each sample is for:
//   driven       both tools, the Budget on the copied figures (hidden
//                lines, a warning already standing): lines 5, 6, 8, 10, 11
//   no tools 1   lines 1, 2, 3, 4 and 12: adding, and a Budget from empty
//   no tools 2   lines 7 and 9: a warning raised and gone, Plan route open
//   compare      an older project, for line 4: the same steps, the same sums
//
// Letters are in every backpack since 2027-01-01, with nothing to add, so
// the lines here that held it at two tools, or at none, count a third
// (lines 1 and 2). Letters have their own driver, `camps-walk-letters.cjs`.
//
// A refusal of one of the Budget's writes is only counted when the same
// ask, from someone it should be taken from, is taken (2026-12-30: a
// refusal check with no ask that succeeds proves nothing): lines 1 and 5
// against line 4. Two refusals here have no such pair and are said as
// what they are. A document's link (line 6) can't be made to succeed on
// any sample: no sample of either kind has a cost file to link, so that
// check holds the server's answer and not the rule behind it
// (`api.budget.tsx` refuses by the kind of project). And the Kanban
// Garden's add (line 1) is refused as a bare post and taken as the
// Guide's press of the button.
//
// The app allows 600 requests in five minutes from one address
// (`server.js`), and a run is most of that: an ask answered 429 waits
// and is asked again, so a run started right after another is slow, not
// wrong. Leave five minutes before the other two drivers.
//
// CHROMIUM, BASE_URL and MAILPIT_URL as the other two drivers take them.
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL || "http://localhost:3001";
const MAIL = process.env.MAILPIT_URL || "http://localhost:8025";
const [DRIVEN, BARE1, BARE2, OLDER] = process.argv.slice(2);
if (!DRIVEN || !BARE1 || !BARE2 || !OLDER) {
  console.error("Give four paths: the driven copy, no tools 1, no tools 2 (each /project-n03/<id>) and the compare project (/newspaper/<id>).");
  process.exit(2);
}
const idOf = (path) => path.split("/").pop();
const PEOPLE = { guide: "austin@seed.local", crafter: "walk-crafter@example.com", client: "walk-client-a@example.com", observer: "walk-observer@example.com" };
const READERS = ["crafter", "client", "observer"];
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1280, height: 1000 } };
const TODAY = new Date().toISOString().slice(0, 10);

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

// A page's loader data, as the page itself is sent it (React Router's
// single fetch: one array, objects as `_key: value` index pairs).
function decode(text) {
  const arr = JSON.parse(text.split("\n")[0]);
  const seen = new Map();
  const at = (i) => {
    if (i === -5) return null;
    if (i < 0) return undefined;
    if (seen.has(i)) return seen.get(i);
    const v = arr[i];
    if (v === null || typeof v !== "object") return seen.set(i, v), v;
    if (Array.isArray(v)) {
      if (typeof v[0] === "string" && /^[A-Z]$/.test(v[0])) return seen.set(i, v[0] === "D" ? new Date(v[1]).toISOString() : null), seen.get(i);
      const out = [];
      seen.set(i, out);
      for (const j of v) out.push(at(j));
      return out;
    }
    const out = {};
    seen.set(i, out);
    for (const k of Object.keys(v)) out[at(Number(k.slice(1)))] = at(v[k]);
    return out;
  };
  return at(0);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, headless: true });
  const errors = [];
  const watch = (page) => {
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && !/status of (403|404|400|409)/.test(m.text()) && errors.push(m.text()));
    page.on("dialog", (d) => d.accept());
    return page;
  };
  const at = {};
  const phone = {};
  for (const [who, email] of Object.entries(PEOPLE)) {
    const context = await browser.newContext(DESK);
    at[who] = watch(await signIn(context, email));
    if (who !== "observer") phone[who] = watch(await (await browser.newContext({ ...PHONE, storageState: await context.storageState() })).newPage());
  }

  let failed = 0;
  const check = (line, what, ok, saw) => {
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${String(line).padStart(2)}  ${what}${ok ? "" : `: saw ${JSON.stringify(saw)}`}`);
  };

  // An ask the app's rate limit turned away is asked again once the
  // limit has had time to clear: a 429 is never an answer about the Budget.
  const patient = async (ask) => {
    for (let i = 0; ; i++) {
      const res = await ask();
      if (!res || res.status() !== 429 || i >= 8) return res;
      console.log("     (the app's rate limit; waiting a minute)");
      await new Promise((r) => setTimeout(r, 60000));
    }
  };
  const open = async (page, path) => {
    await patient(() => page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" }));
    await page.waitForSelector(".n03-backpack, [data-n03-tool-out]", { timeout: 20000 });
    await page.waitForTimeout(700);
  };
  // The backpack opened: read whether it is, press once if it isn't.
  const openPack = async (page) => {
    const head = page.locator(".n03-backpack__head");
    if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
    await page.waitForSelector('.n03-backpack[data-n03-backpack="open"]', { timeout: 10000 });
  };
  // What the opened backpack holds, in order: each tool's key and whether it is a link or an offer.
  const pack = async (page) => {
    await openPack(page);
    return page.evaluate(() => ({
      // The pennant on the backpack's own head.
      headMark: [...document.querySelectorAll(".n03-backpack__head [data-n03-backpack-pennant]")].filter((n) => n.getClientRects().length > 0).length,
      tools: [...document.querySelectorAll(".n03-backpack [data-n03-backpack-tool]")].map((n) => `${n.getAttribute("data-n03-backpack-tool")}:${n.getAttribute("data-n03-backpack-way")}`),
      mark: document.querySelector(".n03-backpack").getAttribute("data-n03-backpack-mark"),
      pennants: document.querySelectorAll(".n03-backpack [data-n03-backpack-pennant]").length,
      marked: [...document.querySelectorAll(".n03-backpack [data-n03-backpack-tool]")].filter((n) => n.querySelector("[data-n03-backpack-pennant]")).map((n) => n.getAttribute("data-n03-backpack-tool")),
    }));
  };
  // The closed backpack, on a page just read.
  const closedPack = (page) =>
    page.evaluate(() => ({
      shape: document.querySelector(".n03-backpack").getAttribute("data-n03-backpack"),
      mark: document.querySelector(".n03-backpack").getAttribute("data-n03-backpack-mark"),
      pennants: document.querySelectorAll(".n03-backpack [data-n03-backpack-pennant]").length,
      // Drawn, on the head: what a person sees with the backpack closed, at any width.
      headMark: [...document.querySelectorAll(".n03-backpack__head [data-n03-backpack-pennant]")].filter((n) => n.getClientRects().length > 0).length,
    }));
  // A write to the Budget, asked of the server directly with this person's session, as the screen asks it.
  const budget = async (page, projectPath, body) => (await patient(() => page.request.post(`${BASE}/api/budget`, { data: { projectFolderId: idOf(projectPath), today: TODAY, ...body } }))).status();
  // A page's own loader data: the part of it that carries `key`.
  const data = async (page, path, key) => {
    const [bare, query] = path.split("?");
    const res = await patient(() => page.request.get(`${BASE}${bare}.data${query ? `?${query}` : ""}`));
    const text = await res.text();
    const root = decode(text);
    const found = Object.values(root).map((r) => r && r.data).find((d) => d && key in d);
    return { status: res.status(), text, d: found || null };
  };
  // A sheet with everything a second project would have differently taken out: ids, who and when.
  const plain = (sheet) =>
    JSON.parse(
      JSON.stringify(sheet, (k, v) => (["id", "createdAt", "authorHumanId", "split"].includes(k) ? undefined : v)).replace(/\.x-[a-z0-9]+/g, ".x-added"),
    );
  const sheetOf = async (page, projectPath) => {
    const older = projectPath.startsWith("/newspaper/");
    const got = await data(page, older ? `${projectPath}?tab=budget` : `${projectPath}?tool=budget`, older ? "budgetNames" : "budgetOut");
    const b = older ? got.d?.budget : got.d?.budgetOut?.budget;
    return { page: b ?? null, text: got.text, state: older ? null : got.d?.budget };
  };
  const totalOf = (sheet) => sheet.groups.reduce((n, g) => n + g.lines.reduce((m, l) => m + (l.hidden || !l.current ? 0 : l.current.amount), 0), 0);
  const paidOf = (sheet) => sheet.groups.reduce((n, g) => n + g.lines.reduce((m, l) => m + l.payments.reduce((p, x) => p + x.amount, 0), 0), 0);

  // ── 1: with no Budget, a Guide is offered the way to add one; nobody else is, and each is refused.
  await open(at.guide, BARE1);
  let seen = await closedPack(at.guide);
  check(1, "closed, the backpack is its icon alone, for the Guide", seen.shape === "closed" && !seen.mark, seen);
  seen = await pack(at.guide);
  check(1, "opened, the Guide is offered both tools to add, the Kanban Garden first, under Letters", seen.tools.join() === "letters:link,garden:add,budget:add", seen.tools);
  for (const who of READERS) {
    await open(at[who], BARE1);
    seen = await pack(at[who]);
    check(1, `the ${who} is offered nothing to add and shown no tool but Letters`, seen.tools.join() === "letters:link", seen.tools);
  }
  for (const page of [phone.crafter, phone.client]) {
    await open(page, BARE1);
    seen = await pack(page);
    check(1, "the same at phone width: nothing to add, no tool but Letters", seen.tools.join() === "letters:link", seen.tools);
  }
  const refusedStart = [];
  for (const who of READERS) refusedStart.push(await budget(at[who], BARE1, { act: "start" }));
  const refusedGarden = [];
  for (const who of READERS) refusedGarden.push((await patient(() => at[who].request.post(`${BASE}${BARE1}.data`, { form: { intent: "add-kanban-garden" } }))).status());
  let none = await sheetOf(at.guide, BARE1);
  check(1, "asked of the server directly, the Crafter, the Client and the Observer are each refused the Budget's start, and no Budget was started", refusedStart.join() === "403,403,403" && none.state?.there === false, { refusedStart, state: none.state });

  // ── 2: the Guide adds the Budget first, then the Kanban Garden: the Kanban Garden shows first, to all four.
  await open(at.guide, BARE1);
  await openPack(at.guide);
  await at.guide.locator('[data-n03-backpack-tool="budget"] button').click();
  await at.guide.waitForSelector('.n03-backpack [data-n03-backpack-tool="budget"][data-n03-backpack-way="link"]', { timeout: 20000 });
  seen = await pack(at.guide);
  check(2, "the Guide adds the Budget from the backpack: it is there to take out, and the Kanban Garden is still on offer under it", seen.tools.join() === "budget:link,letters:link,garden:add", seen.tools);
  check(1, "the same start that was refused the three is taken from the Guide", (await sheetOf(at.guide, BARE1)).state?.there === true, null);
  await at.guide.locator('[data-n03-backpack-tool="garden"] button').click();
  await at.guide.waitForSelector('.n03-backpack [data-n03-backpack-tool="garden"][data-n03-backpack-way="link"]', { timeout: 20000 });
  check(1, "the Kanban Garden's add was refused the three (403 each) and is taken from the Guide", refusedGarden.join() === "403,403,403", refusedGarden);
  for (const [who, page] of [...Object.entries(at), ["crafter at phone width", phone.crafter], ["client at phone width", phone.client], ["guide at phone width", phone.guide]]) {
    await open(page, BARE1);
    seen = await pack(page);
    check(2, `the opened backpack shows the Kanban Garden and then the Budget, though the Budget was added first: ${who}`, seen.tools.join() === "garden:link,budget:link,letters:link" && !seen.mark, seen);
  }
  await open(at.client, BARE1);
  seen = await closedPack(at.client);
  const closedAs = await at.client.evaluate(() => { const n = document.querySelector(".n03-backpack"); return { links: n.querySelectorAll("a").length, words: n.textContent.trim(), wide: n.getBoundingClientRect().width }; });
  check(2, "closed, on a wide screen, the backpack holding three tools shows none of them: its icon alone", seen.shape === "closed" && closedAs.links === 0 && closedAs.words === "" && closedAs.wide < 60, closedAs);

  // ── 3: a Budget just added is the standard list with no costs and no payments.
  const fresh = await sheetOf(at.guide, BARE1);
  const lines = fresh.page.sheet.groups.flatMap((g) => g.lines);
  check(3, "a Budget just added is the standard list, 13 groups and 48 lines, none added, with no cost and no payment on any", fresh.page.sheet.groups.length === 13 && lines.length === 48 && lines.every((l) => !l.added && l.current === null && l.history.length === 0 && l.payments.length === 0), { groups: fresh.page.sheet.groups.length, lines: lines.length });
  for (const [who, page] of [["guide", at.guide], ["client at phone width", phone.client], ["guide at phone width", phone.guide]]) {
    await open(page, `${BARE1}?tool=budget`);
    const text = await page.locator("[data-n03-tool-out]").innerText();
    check(3, `taken out it shows the list with no figure on it: ${who}`, /Nopal guide/.test(text) && !/\$\s?[1-9]/.test(text), text.match(/\$\s?[1-9][\d,]*/g));
  }

  // ── 4: each thing the Budget does, once, on the No.3 Budget and on an older project's: the same sums and the same refusals.
  const steps = [
    ["a cost on a line", { act: "entry", target: "site.demolition", amount: 45000, confidence: 0.9, basis: "estimate", note: "Demo, one bid.", date: TODAY }],
    ["a second cost on it, replacing the first", { act: "entry", target: "site.demolition", amount: 47500, confidence: 0.8, basis: "estimate", date: TODAY }],
    ["a cost on another line", { act: "entry", target: "structure.framing", amount: 48000, confidence: 0.9, basis: "guess", date: TODAY }],
    ["a payment with its route", { act: "payment", lineId: "site.demolition", amount: 10000, route: "gc", note: "First draw.", date: TODAY }],
    ["a line beyond the build", { act: "mark", lineId: "structure.framing", beyondBuild: true }],
    ["and back", { act: "mark", lineId: "structure.framing", beyondBuild: false }],
    ["a line not through the GC", { act: "gc", lineId: "site.demolition", gc: false }],
    ["and through it again", { act: "gc", lineId: "site.demolition", gc: true }],
    ["the tax rate", { act: "tax-rate", rate: 5.915 }],
    ["a line hidden", { act: "hide", lineId: "site.prep" }],
    ["and brought back", { act: "unhide", lineId: "site.prep" }],
    ["a line added", { act: "add-line", groupId: "interiors", name: "Mud room bench" }],
    ["a line closed out", { act: "close", lineId: "structure.framing" }],
    ["and opened again", { act: "reopen", lineId: "structure.framing" }],
    ["a line closed out under its cost, with what was paid", { act: "close", lineId: "site.demolition", under: true }],
    // What the Budget refuses.
    ["refused: a cost on a group", { act: "entry", target: "site", amount: 1000, confidence: 0.8, basis: "guess", date: TODAY }],
    ["refused: a payment of nothing", { act: "payment", lineId: "site.prep", amount: 0, route: "gc", date: TODAY }],
    ["refused: a payment on a line that isn't there", { act: "payment", lineId: "site.nothing", amount: 50, route: "gc", date: TODAY }],
    ["refused: a cost dated tomorrow", { act: "entry", target: "site.prep", amount: 1000, confidence: 0.8, basis: "guess", date: "2099-01-01" }],
    ["refused: a group spread that isn't carrying a number", { act: "split", groupId: "site", lines: [{ lineId: "site.prep", amount: 10, confidence: 0.8, basis: "guess" }] }],
    ["refused: a payment taken back that isn't there", { act: "void-payment", paymentId: "budget_changes:nothing" }],
    ["refused: a second start", { act: "start" }],
    ["refused: a document linked", { act: "link", lineId: "site.prep", fileId: "file_refs:nothing" }],
  ];
  const startedOlder = await budget(at.guide, OLDER, { act: "start" });
  const answers = { n03: [], older: [] };
  for (const [, body] of steps) {
    answers.n03.push(await budget(at.guide, BARE1, body));
    answers.older.push(await budget(at.guide, OLDER, body));
  }
  // One payment recorded and taken back, by its own id on each.
  for (const [which, path] of [["n03", BARE1], ["older", OLDER]]) {
    answers[which].push(await budget(at.guide, path, { act: "payment", lineId: "site.prep", amount: 900, route: "client", date: TODAY }));
    const paid = (await sheetOf(at.guide, path)).page.sheet.groups.flatMap((g) => g.lines).find((l) => l.id === "site.prep").payments[0];
    answers[which].push(await budget(at.guide, path, { act: "void-payment", paymentId: paid.id }));
  }
  const wrote = steps.map(([what], i) => `${what} ${answers.n03[i]}`);
  check(4, `each of the ${steps.length} asks, and a payment taken back, is answered the same on a No.3 project as on an older one`, startedOlder === 201 && answers.n03.join() === answers.older.join(), { n03: answers.n03.join(), older: answers.older.join() });
  check(4, "what comes over is taken (2xx) and what the Budget refuses is refused (4xx), on the No.3 project", steps.every(([what], i) => (what.startsWith("refused") ? answers.n03[i] >= 400 && answers.n03[i] < 500 : answers.n03[i] < 300)) && answers.n03.slice(-2).join() === "201,200", wrote);
  const [mine, theirs] = [await sheetOf(at.guide, BARE1), await sheetOf(at.guide, OLDER)];
  check(4, "after them the two sheets are the same: every line's cost, low, high, history, payments, marks, and the tax worked out", JSON.stringify(plain(mine.page.sheet)) === JSON.stringify(plain(theirs.page.sheet)) && totalOf(mine.page.sheet) > 0, { n03: totalOf(mine.page.sheet), older: totalOf(theirs.page.sheet) });
  check(4, "the sums: the same total cost and the same paid to date, and neither is nothing", totalOf(mine.page.sheet) === totalOf(theirs.page.sheet) && paidOf(mine.page.sheet) === paidOf(theirs.page.sheet) && paidOf(mine.page.sheet) === 10000, { cost: totalOf(mine.page.sheet), paid: paidOf(mine.page.sheet) });
  // On the screen: the Guide opens a line and changes its cost in place.
  await open(at.guide, `${BARE1}?tool=budget`);
  let onScreen = "";
  try {
    await at.guide.locator('[data-n03-tool-out] summary:has-text("enclosure")').first().click();
    await at.guide.locator('[data-n03-tool-out] summary:has-text("roofing")').first().click();
    await at.guide.locator('button[aria-label="Edit roofing"]').click();
    await at.guide.locator('input[name="amount-envelope.roofing"]').fill("31250");
    await at.guide.locator('input[name="confidence-envelope.roofing"]').fill("80");
    await at.guide.locator('input[name="confidence-envelope.roofing"]').press("Enter");
    await at.guide.waitForFunction(() => /\$31,250/.test(document.querySelector("[data-n03-tool-out]")?.textContent ?? ""), null, { timeout: 15000 });
    onScreen = await at.guide.locator("[data-n03-tool-out]").innerText();
  } catch (err) {
    onScreen = `did not get there: ${String(err).slice(0, 160)}`;
  }
  const typed = (await sheetOf(at.guide, BARE1)).page.sheet.groups.flatMap((g) => g.lines).find((l) => l.id === "envelope.roofing");
  check(4, "on the screen, out of the backpack, the Guide opens a line, types a cost and saves: the sheet shows it without a reload and the server has it", /\$31,250/.test(onScreen) && typed.current?.amount === 31250, { onScreen: onScreen.slice(0, 120), saved: typed.current });

  // ── 5: the three who read, read what their group reads; a hidden line is not sent to them; each write is refused.
  const guideSheet = await sheetOf(at.guide, DRIVEN);
  const hiddenNames = guideSheet.page.sheet.groups.flatMap((g) => g.lines).filter((l) => l.hidden).map((l) => l.name);
  // The sample's Budget must have a line a Guide hid, or this line proves nothing.
  if (hiddenNames.length === 0) throw new Error("The driven copy's Budget has no hidden line: seed it from figures that have one.");
  const guideAgain = await sheetOf(at.guide, DRIVEN);
  check(5, `the Guide is sent the lines a Guide hid (${hiddenNames.length} on this sample) and may write`, hiddenNames.every((n) => guideAgain.text.includes(n)) && guideAgain.page.canWrite === true, hiddenNames);
  for (const who of READERS) {
    const got = await sheetOf(at[who], DRIVEN);
    const sent = hiddenNames.filter((n) => got.text.includes(n));
    const shown = got.page.sheet.groups.flatMap((g) => g.lines);
    check(5, `the ${who} reads the sheet (every line that is on it, its costs and payments), is sent no hidden line by name anywhere in the page, and may not write`, sent.length === 0 && shown.length > 30 && shown.every((l) => !l.hidden) && totalOf(got.page.sheet) > 0 && got.page.canWrite === false && got.page.keepsBudget === false, { sent, lines: shown.length });
    await open(at[who], `${DRIVEN}?tool=budget`);
    const text = await at[who].locator("[data-n03-tool-out]").innerText();
    check(5, `on the screen the ${who} has the sheet and nothing to edit with`, /Nopal guide/.test(text) && /\$\d/.test(text) && (await at[who].locator('[data-n03-tool-out] button:has-text("Edit")').count()) === 0 && !hiddenNames.some((n) => text.includes(n)), null);
  }
  const WRITES = [
    { act: "entry", target: "site.prep", amount: 1, confidence: 0.8, basis: "guess", date: TODAY },
    { act: "split", groupId: "site", lines: [] },
    { act: "mark", lineId: "site.prep", beyondBuild: true },
    { act: "hide", lineId: "site.prep" },
    { act: "unhide", lineId: "site.prep" },
    { act: "add-line", groupId: "site", name: "Not mine to add" },
    { act: "payment", lineId: "site.prep", amount: 1, route: "gc", date: TODAY },
    { act: "void-payment", paymentId: "x" },
    { act: "close", lineId: "site.prep" },
    { act: "reopen", lineId: "site.prep" },
    { act: "link", lineId: "site.prep", fileId: "x" },
    { act: "unlink", fileId: "x" },
    { act: "tax-rate", rate: 1 },
    { act: "gc", lineId: "site.prep", gc: false },
    { act: "start" },
  ];
  const before5 = JSON.stringify(plain((await sheetOf(at.guide, DRIVEN)).page.sheet));
  for (const who of READERS) {
    const got = [];
    for (const body of WRITES) got.push(await budget(at[who], DRIVEN, body));
    check(5, `each of the Budget's ${WRITES.length} writes, asked of the server directly by the ${who}, is refused (403)`, got.every((s) => s === 403), got.join());
  }
  check(5, "and the sheet is as it was: nothing was written on the strength of any of them (the same asks were taken from the Guide in line 4)", JSON.stringify(plain((await sheetOf(at.guide, DRIVEN)).page.sheet)) === before5, null);
  const outsider = await budget(at.guide, "/project-n03/vault_folders:nothing", { act: "start" });
  check(5, "a project that isn't there answers 404, so an id can't be probed", outsider === 404, outsider);

  // ── 6: nothing about linking a document, to anyone; a link asked directly does not succeed.
  for (const who of Object.keys(PEOPLE)) {
    const got = await sheetOf(at[who], DRIVEN);
    await open(at[who], `${DRIVEN}?tool=budget`);
    // Every group and every line opened, so what an opened line offers is on the page.
    await at[who].evaluate(() => document.querySelectorAll("[data-n03-tool-out] details").forEach((d) => (d.open = true)));
    await at[who].waitForTimeout(400);
    await at[who].evaluate(() => document.querySelectorAll("[data-n03-tool-out] details").forEach((d) => (d.open = true)));
    const text = await at[who].locator("[data-n03-tool-out]").innerText();
    check(6, `the ${who} is sent no document and nothing to link, and with every line opened the screen says nothing of documents or linking`, Object.keys(got.page.documents).length === 0 && got.page.linkable.length === 0 && !/document|Link a|unlink/i.test(text) && /history|payments|note/i.test(text), { documents: Object.keys(got.page.documents).length, linkable: got.page.linkable.length, says: text.match(/[^\n]*(document|Link a)[^\n]*/i)?.[0] });
  }
  await open(at.guide, `${DRIVEN}?tool=budget`);
  await at.guide.locator('[data-n03-tool-out] button:has-text("Edit")').first().click();
  await at.guide.waitForSelector('[aria-modal="true"] input[name^="amount-"]', { timeout: 15000 });
  // Each row's "More on …" caret pressed, one at a time: what a line can have done to it is behind it.
  const carets = at.guide.locator('[aria-modal="true"] button[aria-label^="More on "][aria-expanded="false"]');
  const rowsOpened = Math.min(await carets.count(), 6);
  for (let i = 0; i < rowsOpened; i++) await carets.first().click();
  await at.guide.waitForTimeout(400);
  const panel = await at.guide.evaluate(() => [...document.querySelectorAll('[aria-modal="true"]')].map((n) => n.innerText).join("\n"));
  check(6, `the Guide's edit panel, with ${rowsOpened} rows opened to what can be done to a line (a payment, closed out, hide), offers no document to link`, rowsOpened >= 3 && /Edit the budget/.test(panel) && /Add a payment/.test(panel) && !/Link a document|documents?\b/i.test(panel), { rowsOpened, payment: /Add a payment/.test(panel), says: panel.match(/[^\n]*document[^\n]*/i)?.[0] });
  await at.guide.keyboard.press("Escape");
  const linked = await budget(at.guide, DRIVEN, { act: "link", lineId: "site.demo", fileId: "file_refs:nothing" });
  check(6, "a link asked of the server directly by the Guide is refused (as it is on an older project for a file that isn't one of its costs: no sample has a cost file to try it with)", linked >= 400 && linked < 500, linked);

  // ── 8, first half: the route as it is drawn before a Budget exists, to set beside it after.
  const journal = (page) => page.evaluate(() => document.querySelector(".n03-journal").outerHTML);
  await open(at.guide, BARE2);
  const routeBefore = await journal(at.guide);

  // ── 9: Plan route left open with changes not yet saved, while a Budget is added and then changed.
  const planWhile = async (label, change) => {
    await open(at.guide, BARE2);
    await at.guide.locator("[data-n03-plan]").click();
    await at.guide.waitForSelector("[data-n03-planner]");
    const title = at.guide.locator('[data-n03-planner] input[name="title"]').first();
    const was = await title.inputValue();
    await title.fill(`${was} ${label}`);
    const answer = await change();
    await at.guide.locator('[data-n03-planner] button:has-text("Save route")').click();
    // A save that went through closes Plan route; one refused leaves it open, saying why.
    const closed = await at.guide.waitForSelector("[data-n03-planner]", { state: "detached", timeout: 20000 }).then(() => true, () => false);
    const said = await at.guide.locator("body").innerText();
    await open(at.guide, BARE2);
    const rail = await at.guide.locator(".n03-journal").innerText();
    return { saved: rail.includes(`${was} ${label}`), answer, refused: !closed || /route has changed/i.test(said) };
  };
  seen = await planWhile("(one)", () => budget(phone.guide, BARE2, { act: "start" }));
  check(9, "the Guide has Plan route open with a camp renamed, unsaved; in another window a Budget is added to the project; the save goes through and the Budget is there", seen.saved && seen.answer === 201 && !seen.refused && (await sheetOf(at.guide, BARE2)).state?.there === true, seen);
  seen = await planWhile("(two)", () => budget(phone.guide, BARE2, { act: "entry", target: "site.demolition", amount: 10000, confidence: 0.8, basis: "estimate", date: TODAY }));
  const kept = (await sheetOf(at.guide, BARE2)).page.sheet.groups.flatMap((g) => g.lines).find((l) => l.id === "site.demolition");
  check(9, "again with a Budget there: a cost is saved on it in the other window; the route's save goes through and the cost is as it was left", seen.saved && seen.answer === 201 && !seen.refused && kept.current?.amount === 10000, { ...seen, cost: kept.current?.amount });

  // ── 7: a warning raised and gone. The Budget here has one cost ($10,000 at 80%: low $8,000) and nothing paid.
  const marksOf = async (who, page) => {
    await open(page, BARE2);
    const closed = await closedPack(page);
    const opened = await pack(page);
    return { who, closed: closed.mark === "up" && closed.headMark === 1, openedHead: opened.headMark, opened: opened.marked.join(), state: (await sheetOf(at[who.split(" ")[0]], BARE2)).state?.mark };
  };
  seen = await marksOf("guide", at.guide);
  check(7, "with no warning standing, the Guide's backpack carries no mark, closed or opened", !seen.closed && seen.opened === "" && seen.state === false, seen);
  const paid7 = await budget(at.guide, BARE2, { act: "payment", lineId: "site.demolition", amount: 9000, route: "gc", date: TODAY, note: "Past the low figure." });
  seen = await marksOf("guide", at.guide);
  check(7, "the Guide records a payment that passes a line's low figure: the closed backpack and the Budget's place in the opened one carry the mark, and the Kanban Garden's place does not", paid7 === 201 && seen.closed && seen.opened === "budget" && seen.state === true, seen);
  seen = await marksOf("guide at phone width", phone.guide);
  check(7, "at phone width too: drawn on the closed backpack's head, and opened, on the head and on the Budget's place", seen.closed && seen.openedHead === 1 && seen.opened === "budget", seen);
  for (const who of READERS) {
    seen = await marksOf(who, at[who]);
    check(7, `the ${who} carries no mark, closed or opened, and their page is told there is none`, !seen.closed && seen.openedHead === 0 && seen.opened === "" && seen.state === false, seen);
  }
  // The Guide, with the Budget out, takes the payment back, then goes back to the camp.
  await open(at.guide, `${BARE2}?tool=budget`);
  const payment = (await sheetOf(at.guide, BARE2)).page.sheet.groups.flatMap((g) => g.lines).find((l) => l.id === "site.demolition").payments[0];
  const voided = await budget(at.guide, BARE2, { act: "void-payment", paymentId: payment.id });
  await at.guide.locator("[data-n03-tool-back]").click();
  await at.guide.waitForSelector(".n03-backpack", { timeout: 15000 });
  await at.guide.waitForTimeout(800);
  const back7 = await closedPack(at.guide);
  check(7, "the Guide takes the payment back and goes back to the camp: the mark is gone by the time they are there", voided === 200 && !back7.mark && back7.pennants === 0, back7);

  // ── 8: with a Budget added, and again after it changed, the route is drawn as it was.
  await open(at.guide, BARE2);
  const routeAfter = (await journal(at.guide)).replace(/ \((one|two)\)/g, "");
  check(8, "the route, the rail, every dot, the camp and its cards are drawn as they were before the project had a Budget (but for the camp renamed in line 9); the backpack's corner is what changed", routeAfter === routeBefore && routeBefore.length > 2000, { before: routeBefore.length, after: routeAfter.length });
  for (const who of ["crafter", "client"]) {
    await open(at[who], DRIVEN);
    const withIt = await journal(at[who]);
    // By words only the Budget carries: a card of the walk may itself name a price.
    const words = withIt.replace(/<[^>]*>/g, " ");
    check(8, `on the sample with both tools the ${who}'s route says nothing of the Budget: not its name, its columns or a line of it`, !/budget|yay!|oops|beyond the build|Nopal guide|paid to date/i.test(words) && words.length > 500, words.match(/[^.]*(budget|yay!|oops)[^.]*/i)?.[0]);
  }

  // ── 10: taking a tool out and putting it away lands on the place that was left.
  const places = await at.crafter.evaluate(async (path) => {
    const res = await fetch(path);
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    const links = [...doc.querySelectorAll('.n03-journal a[href*="?camp="], .n03-journal a[href*="?quest="]')].map((a) => ({ href: a.getAttribute("href"), text: a.textContent.trim() }));
    return links;
  }, DRIVEN);
  const ahead = places.find((p) => /Tile and cabinets/.test(p.text));
  const quest = places.find((p) => /\?quest=/.test(p.href));
  const placeOf = (page) => page.evaluate(() => ({ place: document.querySelector("[data-n03-place]")?.getAttribute("data-n03-place"), out: !!document.querySelector("[data-n03-tool-out]"), url: location.search }));
  const idIn = (href) => href.split("=").pop();
  for (const [who, page] of [["the Crafter", at.crafter], ["the Client at phone width", phone.client], ["the Crafter at phone width", phone.crafter]]) {
    for (const [what, spot] of [["a camp ahead of the focus", ahead], ["a side-quest", quest]]) {
      await open(page, spot.href);
      await openPack(page);
      await page.locator('.n03-backpack [data-n03-backpack-tool="budget"] a').click();
      await page.waitForSelector("[data-n03-tool-out]", { timeout: 15000 });
      const outAt = await placeOf(page);
      const backSays = (await page.locator("[data-n03-tool-back]").innerText()).trim();
      await page.locator("[data-n03-tool-back]").click();
      await page.waitForSelector("[data-n03-tool-out]", { state: "detached", timeout: 15000 });
      await page.waitForTimeout(500);
      const then = await placeOf(page);
      check(10, `${who}, in ${what}, takes the Budget out (it has the window) and puts it away: they are in that place, and the way back named it`, outAt.out && !then.out && then.place === idIn(spot.href) && /tool=budget/.test(outAt.url) && !/tool=/.test(then.url) && backSays.length > 3 && !/in focus/.test(backSays), { outAt, then, backSays });
    }
    // The browser's own Back.
    await open(page, ahead.href);
    await openPack(page);
    await page.locator('.n03-backpack [data-n03-backpack-tool="budget"] a').click();
    await page.waitForSelector("[data-n03-tool-out]", { timeout: 15000 });
    await page.goBack({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-n03-tool-out]", { state: "detached", timeout: 15000 });
    await page.waitForTimeout(500);
    const byBack = await placeOf(page);
    check(10, `${who}: the browser's own Back from the Budget is that camp too`, !byBack.out && byBack.place === idIn(ahead.href), byBack);
    // The Kanban Garden, a page of its own.
    for (const [what, spot] of [["a camp ahead of the focus", ahead], ["a side-quest", quest]]) {
      await open(page, spot.href);
      await openPack(page);
      await page.locator('.n03-backpack [data-n03-backpack-tool="garden"] a').click();
      await page.waitForSelector("[data-n03-garden-back]", { timeout: 15000 });
      const says = (await page.locator("[data-n03-garden-back]").innerText()).trim();
      await page.locator("[data-n03-garden-back]").click();
      await page.waitForSelector("[data-n03-place]", { timeout: 15000 });
      await page.waitForTimeout(500);
      const then = await placeOf(page);
      check(10, `${who}, in ${what}, opens the Kanban Garden and comes back by its own way back: they are in that place, not the camp in focus`, then.place === idIn(spot.href) && says.startsWith("←") && !/Camps walk/.test(says), { then, says });
    }
  }
  // The backpack is not left open over the place come back to, and the page is where it was.
  // On the camp in focus, which has cards enough to scroll.
  await open(at.crafter, DRIVEN);
  const scroller = () => at.crafter.evaluate(() => document.querySelector("main").scrollTop);
  await at.crafter.evaluate(() => { const m = document.querySelector("main"); m.scrollTop = Math.min(420, m.scrollHeight - m.clientHeight); });
  await at.crafter.waitForTimeout(300);
  const wasAt = await scroller();
  await openPack(at.crafter);
  await at.crafter.locator('.n03-backpack [data-n03-backpack-tool="budget"] a').click();
  await at.crafter.waitForSelector("[data-n03-tool-out]", { timeout: 15000 });
  await at.crafter.waitForTimeout(300);
  const outTop = await scroller();
  const headInView = await at.crafter.evaluate(() => document.querySelector("[data-n03-tool-back]").getBoundingClientRect().top >= 0);
  await at.crafter.evaluate(() => (document.querySelector("main").scrollTop = 300));
  await at.crafter.locator("[data-n03-tool-back]").click();
  await at.crafter.waitForSelector("[data-n03-tool-out]", { state: "detached", timeout: 15000 });
  await at.crafter.waitForTimeout(400);
  const cameBack = { at: await scroller(), pack: (await closedPack(at.crafter)).shape };
  check(10, "scrolled down a camp, the Crafter takes the Budget out: it starts at its top with the way back in sight; back in the camp the page is where it was and the backpack is closed", wasAt > 100 && outTop === 0 && headInView && Math.abs(cameBack.at - wasAt) <= 2 && cameBack.pack === "closed", { wasAt, outTop, headInView, cameBack });
  // A pressed check comes back too, from either tool.
  const checkLink = await at.crafter.evaluate(() => [...document.querySelectorAll('a[href*="check="]')].map((a) => a.getAttribute("href"))[0] ?? null);
  for (const tool of ["budget", "garden"]) {
    await open(at.crafter, checkLink);
    await openPack(at.crafter);
    await at.crafter.locator(`.n03-backpack [data-n03-backpack-tool="${tool}"] a`).click();
    await at.crafter.waitForSelector("[data-n03-tool-back], [data-n03-garden-back]", { timeout: 15000 });
    await at.crafter.locator("[data-n03-tool-back], [data-n03-garden-back]").first().click();
    await at.crafter.waitForSelector("[data-n03-place]", { timeout: 15000 });
    await at.crafter.waitForTimeout(400);
    const search = await at.crafter.evaluate(() => location.search);
    check(10, `with one of a camp's checks pressed, the Crafter takes out the ${tool === "budget" ? "Budget" : "Kanban Garden"} and comes back: the same check is pressed`, !!checkLink && search.includes(checkLink.split("check=")[1].split("&")[0]) && /check=/.test(search), { checkLink, search });
  }

  // A card half written.
  await open(at.crafter, ahead.href);
  await at.crafter.keyboard.press("n");
  await at.crafter.waitForSelector("[data-n03-writing] textarea, [data-n03-writing] [contenteditable]", { timeout: 15000 });
  const HALF = `Half written ${Date.now()}`;
  await at.crafter.keyboard.type(HALF);
  await openPack(at.crafter);
  await at.crafter.locator('.n03-backpack [data-n03-backpack-tool="budget"] a').click();
  await at.crafter.waitForSelector("[data-n03-tool-out]", { timeout: 15000 });
  const hiddenUnder = await at.crafter.evaluate((words) => { const w = document.querySelector("[data-n03-writing]"); return { there: !!w, drawn: !!w && w.getClientRects().length > 0, words: (w?.querySelector("textarea")?.value ?? w?.textContent ?? "").includes(words) }; }, HALF);
  await at.crafter.locator("[data-n03-tool-back]").click();
  await at.crafter.waitForSelector("[data-n03-tool-out]", { state: "detached", timeout: 15000 });
  const still = await at.crafter.evaluate((words) => { const w = document.querySelector("[data-n03-writing]"); return { there: !!w, drawn: !!w && w.getClientRects().length > 0, words: (w?.querySelector("textarea")?.value ?? w?.textContent ?? "").includes(words) }; }, HALF);
  check(10, "with a card half written, the Crafter takes the Budget out and puts it away: the words are still there, in the card being written", hiddenUnder.there && !hiddenUnder.drawn && still.there && still.drawn && still.words, { hiddenUnder, still });
  // Left as found: the half-written card is cancelled, not saved.
  await at.crafter.keyboard.press("Escape").catch(() => {});

  // ── 11: with the Budget out, the keys that act on cards do nothing.
  await open(at.guide, ahead.href);
  // The keys do act here: one press moves to a card, so a press that changes nothing later means something.
  await at.guide.keyboard.press("j");
  await at.guide.waitForTimeout(300);
  const acted = await at.guide.evaluate(() => !!document.querySelector('[data-n03-card][data-n03-current], [data-n03-card][aria-current="true"], [data-n03-card].n03-card--current, [data-n03-card][data-current]') || document.activeElement?.hasAttribute?.("data-n03-card"));
  const beforeKeys = await at.guide.evaluate(() => document.querySelector(".n03-journal").outerHTML);
  await openPack(at.guide);
  await at.guide.locator('.n03-backpack [data-n03-backpack-tool="budget"] a').click();
  await at.guide.waitForSelector("[data-n03-tool-out]", { timeout: 15000 });
  await at.guide.locator("[data-n03-tool-out] h1").click();
  for (const key of ["1", "2", "0", "j", "k", "ArrowRight", "ArrowLeft", "n"]) await at.guide.keyboard.press(key);
  await at.guide.waitForTimeout(600);
  const during = await at.guide.evaluate(() => ({ writing: document.querySelectorAll("[data-n03-writing]").length, journal: document.querySelector(".n03-journal").outerHTML }));
  check(11, "with the Budget out, the digits, the arrows, j, k and n do nothing to any card: none filed, none moved to, no new card (j moved to a card before it was out)", acted && during.writing === 0 && during.journal === beforeKeys, { acted, writing: during.writing, same: during.journal === beforeKeys });
  // And with a cost being typed.
  let typing = "";
  try {
    await at.guide.locator('[data-n03-tool-out] summary:has-text("site")').first().click();
    await at.guide.locator('[data-n03-tool-out] details[open] details summary').first().click();
    await at.guide.locator('[data-n03-tool-out] details[open] details[open] button[aria-label^="Edit "]').first().click();
    const box = at.guide.locator('[data-n03-tool-out] input[name^="amount-"]').first();
    await box.fill("");
    await box.type("12n3jk0");
    typing = await box.inputValue();
    await at.guide.keyboard.press("Escape");
  } catch (err) {
    typing = `did not get there: ${String(err).slice(0, 140)}`;
  }
  const afterTyping = await at.guide.evaluate(() => ({ writing: document.querySelectorAll("[data-n03-writing]").length, journal: document.querySelector(".n03-journal").outerHTML }));
  // A box takes keys as text on any page: this shows the Budget's boxes are no exception, not that the mark is what stops them.
  check(11, "with a cost being typed, the same keys go into the box as text, and no card is touched", typing === "12n3jk0" && afterTyping.writing === 0 && afterTyping.journal === beforeKeys, { typing, writing: afterTyping.writing });

  // ── 12: the Kanban Garden is added and opened by the same people as before, and the board is as it was.
  for (const who of Object.keys(PEOPLE)) {
    const res = await patient(() => at[who].request.get(`${BASE}${BARE1}/garden`));
    const html = await res.text();
    check(12, `the ${who} opens the Kanban Garden the Guide added (only the Guide could add it: line 1)`, res.status() === 200 && /Kanban Garden/.test(html), res.status());
  }
  const gardenless = await patient(() => at.observer.request.get(`${BASE}${BARE2}/garden`));
  check(12, "a project with no board has no such page, as before", gardenless.status() === 404, gardenless.status());
  await at.guide.goto(`${BASE}${BARE1}/garden`, { waitUntil: "domcontentloaded" });
  await at.guide.waitForSelector("[data-n03-garden-back]");
  const board = await at.guide.evaluate(() => ({ back: document.querySelector("[data-n03-garden-back]").textContent.trim(), href: document.querySelector("[data-n03-garden-back]").getAttribute("href"), title: document.querySelector("h1, h2")?.textContent.trim() }));
  check(12, "reached with no place in the address (a link, a bookmark), its way back is the project, which opens where it opens today", /^← Camps walk \(no tools 1\)$/.test(board.back) && board.href === BARE1, board);

  check("—", "no page raised an error while this ran", errors.length === 0, errors.slice(0, 5));
  await browser.close();
  console.log(failed ? `\n${failed} did not hold.` : "\nAll held.");
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
