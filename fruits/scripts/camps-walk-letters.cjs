// Drives the letters row's proof lines (the No.3 map of 2026-12-31, "How
// it's proved", lines 1 to 13) at the running local app, as the six
// people of the camps samples, and says which held.
//
// It spends what it is given (a sent letter stays sent), so each run
// starts from samples just made. From fruits/, with the dev stack up:
//
//   S="DATABASE_USERNAME=root DATABASE_PASSWORD=root npx vite-node scripts/camps-walk.ts"
//   for a in "--copy" "--bare=1" "--older"; do eval "$S $a --remove"; eval "$S $a"; done
//   node scripts/camps-walk-letters.cjs /project-n03/<driven> /project-n03/<no tools 1> /newspaper/<compare>
//
// The Guide is Gwen, who is not staff. Austin's local account (staff, and
// a Guide with a Budget warning standing) is here for line 4's one flag
// for two reasons, and for the Organization's page. Ben is the second
// Client. Everyone opens the letter the seed left waiting first, so line
// 4 starts from nobody waiting.
//
// A refusal is only counted beside the same ask, taken, from someone it
// should be taken from. One of today's rules is not a refusal and is said
// as what it is: a Guide with its address can open another Guide's unsent
// letter (Austin, 2027-01-01: hidden, not locked).
//
// What a page "is told" is read from its own loader data, the whole of
// what the browser is handed.
//
// The app allows 600 requests in five minutes from one address
// (`server.js`): an ask answered 429 waits and is asked again. Leave five
// minutes between this and the other three drivers.
//
// CHROMIUM, BASE_URL and MAILPIT_URL as the other drivers take them.
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL || "http://localhost:3001";
const MAIL = process.env.MAILPIT_URL || "http://localhost:8025";
const [DRIVEN, BARE, OLDER] = process.argv.slice(2);
if (!DRIVEN || !BARE || !OLDER) {
  console.error("Give three paths: the driven copy, no tools 1 (each /project-n03/<id>) and the compare project (/newspaper/<id>).");
  process.exit(2);
}
const idOf = (path) => path.split("/").pop();
const PEOPLE = {
  staff: "austin@seed.local",
  guide: "walk-guide@example.com",
  crafter: "walk-crafter@example.com",
  observer: "walk-observer@example.com",
  client: "walk-client-a@example.com",
  client2: "walk-client-b@example.com",
};
const FOUR = ["guide", "crafter", "observer", "client"];
const EVERYONE = Object.keys(PEOPLE);
const TEAM = ["staff", "guide", "crafter", "observer"];
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1280, height: 1000 } };
const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function signIn(context, email) {
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "load" });
  await page.fill('input[name="email"]', email);
  const since = Date.now();
  await page.press('input[name="email"]', "Enter");
  await page.waitForSelector('input[name="code"]', { timeout: 20000 });
  let code = null;
  for (let i = 0; i < 30 && !code; i++) {
    await sleep(500);
    const list = await (await fetch(`${MAIL}/api/v1/messages?limit=20`)).json();
    for (const m of list.messages) {
      if (new Date(m.Created).getTime() < since - 5000 || !JSON.stringify(m.To).includes(email)) continue;
      const full = await (await fetch(`${MAIL}/api/v1/message/${m.ID}`)).json();
      code = /Login Code:\s*([A-Za-z0-9]{6})/.exec(full.Text || "")?.[1] ?? null;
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
  const older = [];
  const watch = (page) => {
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && !/status of (403|404|400|409)/.test(m.text()) && errors.push(m.text()));
    page.on("dialog", (d) => d.accept());
    return page;
  };
  const at = {};
  const phone = {};
  await Promise.all(
    Object.entries(PEOPLE).map(async ([who, email]) => {
      const context = await browser.newContext(DESK);
      at[who] = watch(await signIn(context, email));
      if (["guide", "client"].includes(who)) phone[who] = watch(await (await browser.newContext({ ...PHONE, storageState: await context.storageState() })).newPage());
    }),
  );

  let failed = 0;
  let passed = 0;
  const check = (line, what, ok, saw) => {
    if (ok) passed++;
    else failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${String(line).padStart(2)}  ${what}${ok ? "" : `: saw ${JSON.stringify(saw)}`}`);
  };
  const patient = async (ask) => {
    for (let i = 0; ; i++) {
      const res = await ask();
      if (!res || res.status() !== 429 || i >= 8) return res;
      console.log("     (the app's rate limit; waiting a minute)");
      await sleep(60000);
    }
  };
  const go = async (page, path) => {
    const load = () => patient(() => page.goto(`${BASE}${path}`, { waitUntil: "load" }));
    // What is pressed next can't ask again when the app says too many, as
    // `patient` does: with few asks left, wait for the count to start over.
    const { "ratelimit-remaining": left, "ratelimit-reset": reset } = (await load())?.headers() ?? {};
    if (Number(left ?? 600) < 120) {
      console.log(`     (the app's rate limit is near; waiting ${reset} s)`);
      await sleep((Number(reset) + 1) * 1000);
      await load();
    }
    await page.waitForTimeout(500);
  };
  const open = async (page, path) => {
    await go(page, path);
    await page.waitForSelector(".n03-backpack, [data-n03-tool-out]", { timeout: 20000 });
  };
  const openPack = async (page) => {
    const head = page.locator(".n03-backpack__head");
    if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
    await page.waitForSelector('.n03-backpack[data-n03-backpack="open"]', { timeout: 10000 });
  };
  /** The backpack as drawn: the flag on the closed one, then the tools and which carry it. */
  const pack = async (page) => {
    const closed = await page.evaluate(() => [...document.querySelectorAll(".n03-backpack__head [data-n03-backpack-pennant]")].filter((n) => n.getClientRects().length > 0).length);
    await openPack(page);
    return page.evaluate((closed) => {
      const tools = [...document.querySelectorAll(".n03-backpack [data-n03-backpack-tool]")];
      return {
        closed: closed === 1,
        tools: tools.map((n) => `${n.getAttribute("data-n03-backpack-tool")}:${n.getAttribute("data-n03-backpack-way")}`).join(),
        marked: tools.filter((n) => n.querySelector("[data-n03-backpack-pennant]")).map((n) => n.getAttribute("data-n03-backpack-tool")).join(),
      };
    }, closed);
  };
  const takeOut = async (page) => {
    await openPack(page);
    await page.locator('.n03-backpack [data-n03-backpack-tool="letters"] a').click();
    await page.waitForSelector('[data-n03-tool-out="letters"]', { timeout: 15000 });
    await page.waitForTimeout(300);
  };

  // ── what a page is told, and the server asked directly with a person's session
  const raw = async (page, path) => {
    const [bare, query] = path.split("?");
    const res = await patient(() => page.request.get(`${BASE}${bare}.data${query ? `?${query}` : ""}`));
    return { status: res.status(), text: await res.text() };
  };
  const told = async (page, path, key) => {
    const { text } = await raw(page, path);
    return Object.values(decode(text)).map((r) => r && r.data).find((d) => d && key in d) ?? null;
  };
  /** The letters one person is told of on a project: the whole desk, whether one waits, the camps with an icon. */
  const lettersOf = async (who, project = DRIVEN) => {
    const { letters } = await told(at[who], `${project}?tool=letters`, "letters");
    const all = letters.desk.stacks.flatMap((s) => s.letters);
    return { ...letters, all, titles: all.map((l) => l.title), stacks: letters.desk.stacks.map((s) => s.letters.map((l) => l.title)), drafts: letters.desk.drafts.map((d) => d.title) };
  };
  const post = async (page, path, options) => {
    const res = await patient(() => page.request.fetch(`${BASE}${path}`, { method: "POST", ...options }));
    return { status: res.status(), body: await res.json().catch(() => ({})) };
  };
  const start = (who, project, fields) => post(at[who], `/api/projects/${idOf(project)}/letters`, { multipart: { date: TODAY, ...fields } });
  const send = (who, id, to) => post(at[who], `/api/letter/${id}/send`, { data: { date: TODAY, ...(to ? { to } : {}) } });
  const write = (who, id, content) => post(at[who], `/api/letter/${id}`, { method: "PATCH", data: { content } });
  const setCamp = (who, id, camp) => post(at[who], `/api/letter/${id}/camp`, { method: "PUT", data: { camp } });
  const everyoneOn = (project) => `project:${idOf(project)}`;
  /** A letter started and sent by the same asks the pages make. */
  const letter = async (who, project, title, { to = "everyone", camp, from } = {}) => {
    const address = to === "team" ? "guides" : everyoneOn(project);
    const begun = await start(who, project, { name: title, to: address, ...(camp ? { camp } : {}), ...(from ? { from } : {}) });
    if (!begun.body.fileId) return { id: null, status: begun.status, begun };
    return { id: begun.body.fileId, status: (await send(who, begun.body.fileId)).status };
  };
  const readIt = (who, id) => raw(at[who], `/public/letter/${id}`);

  // ── what a person does on the pages
  const onPath = (page) => page.evaluate(() => location.pathname + location.search);
  const notOlder = (page) => page.on("framenavigated", (f) => f === page.mainFrame() && /\/newspaper\//.test(f.url()) && older.push(f.url()));
  const newLetter = async (page, title) => {
    await page.locator("[data-org-new-letter] textarea").click();
    await page.keyboard.type(title);
    await page.keyboard.press("Enter");
    await page.waitForSelector("[data-letter-desk]", { timeout: 20000 });
    await page.waitForTimeout(700);
  };
  const pickChip = async (page, scope, label) => {
    await page.locator(`${scope} [data-chip-picker] button, ${scope} [data-chip-picker] [role="button"]`).first().click();
    await page.locator("[data-chip-picker-panel]").getByRole("option", { name: label, exact: true }).click();
    await page.waitForTimeout(500);
  };
  const words = (page, selector) => page.locator(selector).first().innerText().then((t) => t.replace(/\s+/g, " ").trim());
  const sendIt = async (page) => {
    await page.locator("[data-letter-desk] [data-send-button]").first().click();
    await page.waitForSelector('[data-letter-send][data-sent="sent"]', { timeout: 20000 });
  };
  const body = async (page, text) => {
    // A phone opens on the preview.
    const markdown = page.getByRole("button", { name: "Show markdown" });
    if (await markdown.isVisible().catch(() => false)) await markdown.click();
    await page.locator("[data-letter-desk] textarea").first().click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(text);
  };
  const back = async (page, selector, lands) => {
    await page.locator(selector).first().click();
    await page.waitForSelector(lands, { timeout: 20000 });
    await page.waitForTimeout(500);
  };
  const ON_DESK = '[data-n03-tool-out="letters"]';
  const ON_CAMP = "[data-n03-place]";

  // The route: each camp by its name, and the one side-quest.
  const routeOf = async (who, query = "") => (await told(at[who], `${DRIVEN}${query}`, "map")).map;
  const map = await routeOf("guide");
  const camp = (title) => map.camps.find((c) => c.title === title).id;
  const ROUGH = camp("Rough-in");
  const TILE = camp("Tile and cabinets");
  const INSUL = camp("Insulation and drywall");
  const CLOSEOUT = camp("Closeout");
  const EXISTING = camp("Existing conditions");
  const PERMIT = camp("Permit");
  const QUEST = map.camps.flatMap((c) => c.sideQuests).find((q) => q.title === "Crawlspace moisture").id;
  /** The rail as drawn, but for the letter icons, and where everything on it sits; and which camps have an icon. */
  const rail = (page) =>
    page.evaluate(() => {
      const nav = document.querySelector(".n03-rail");
      const icons = [...nav.querySelectorAll("[data-n03-letters]")].map((n) => n.getAttribute("data-n03-letters"));
      const spots = [...nav.querySelectorAll("[data-camp], [data-side-quest], [data-n03-phase]")].map((n) => { const r = n.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); });
      const copy = nav.cloneNode(true);
      copy.querySelectorAll("[data-n03-letters]").forEach((n) => n.remove());
      return { icons, spots: spots.join(" "), html: copy.outerHTML };
    });
  const journalBut = (page) => page.evaluate(() => { const copy = document.querySelector(".n03-journal").cloneNode(true); copy.querySelectorAll("[data-n03-letters]").forEach((n) => n.remove()); return copy.outerHTML; });

  // ── 1: everyone finds the desk in the backpack, last, with nothing to add.
  let seen = [];
  for (const who of FOUR) {
    await open(at[who], BARE);
    seen.push([who, (await pack(at[who])).tools]);
  }
  check(1, "where neither other tool is added: all four find Letters, there to take out; only the Guide is also offered the other two", seen.every(([who, tools]) => tools === (who === "guide" ? "letters:link,garden:add,budget:add" : "letters:link")), seen);
  await takeOut(at.observer);
  check(1, "taken out there, the desk is empty and says so", await at.observer.locator("[data-n03-desk-empty]").isVisible(), null);
  seen = [];
  for (const [who, page] of [...FOUR.map((who) => [who, at[who]]), ["guide at phone width", phone.guide], ["client at phone width", phone.client]]) {
    await open(page, DRIVEN);
    seen.push([who, (await pack(page)).tools]);
  }
  check(1, "with all three: the Kanban Garden, the Budget, then Letters, for all four, and at phone width", seen.every(([, tools]) => tools === "garden:link,budget:link,letters:link"), seen);

  // Nobody waiting: everyone opens what the seed left for them, as a person does.
  const waiting = (await lettersOf("guide")).all.find((l) => l.unread);
  await Promise.all(EVERYONE.map((who) => go(at[who], `/public/letter/${waiting.fileId}?desk=${idOf(DRIVEN)}`)));
  seen = {};
  for (const who of EVERYONE) seen[who] = (await lettersOf(who)).mark;
  check(4, "everyone opens the letter the seed left waiting: nobody has one waiting", !Object.values(seen).some(Boolean), seen);

  // ── 8, first half: the route as drawn before this run sends anything.
  const before = {};
  for (const who of ["guide", "client"]) {
    await open(at[who], `${DRIVEN}?camp=${TILE}`);
    before[who] = { ...(await rail(at[who])), journal: await journalBut(at[who]) };
  }
  check(6, "before anything is sent: the Guide sees an icon at Design and selections, Rough-in and Tile and cabinets; the Client none at Rough-in, whose letter went to the team", before.guide.icons.join() === [camp("Design and selections"), ROUGH, TILE].join() && before.client.icons.join() === [camp("Design and selections"), TILE].join(), [before.guide.icons, before.client.icons]);

  // ── 2: this project's letters, by today's rules; and the server asked directly.
  const TEAMS = ["Three days of watching rough-in", "Getting ready for tile"];
  const desks = {};
  for (const who of EVERYONE) desks[who] = await lettersOf(who);
  check(2, "the team is shown all eight letters, the two sent to the team among them; the two Clients are shown the other six", TEAM.every((w) => desks[w].titles.length === 8 && TEAMS.every((t) => desks[w].titles.includes(t))) && ["client", "client2"].every((w) => desks[w].titles.length === 6 && !desks[w].titles.some((t) => TEAMS.includes(t))), Object.fromEntries(EVERYONE.map((w) => [w, desks[w].titles])));
  check(2, "the one the Organization sent is among them, and the stack of three lies in one", FOUR.every((w) => desks[w].titles.includes("How we close out a house") && desks[w].stacks.some((s) => s.join() === "What we settled on,What the kitchen is for,Sunday mornings")), desks.client.stacks);
  const teamLetter = desks.guide.all.find((l) => l.title === TEAMS[0]).fileId;
  seen = { client: (await readIt("client", teamLetter)).status, crafter: (await readIt("crafter", teamLetter)).status };
  check(2, "asked for directly, a letter to the team is refused the Client and given the Crafter", seen.client === 404 && seen.crafter === 200, seen);
  const other = await letter("guide", BARE, "Only on the other project");
  seen = [];
  for (const who of FOUR) seen.push((await lettersOf(who)).titles.includes("Only on the other project"), (await lettersOf(who, BARE)).titles.join());
  check(2, "a letter sent on another project is on that one's desk and not on this one's", other.status === 202 && seen.join() === Array(4).fill("false,Only on the other project").join(), seen);
  const own = {};
  for (const who of ["staff", ...FOUR]) own[who] = (await start(who, DRIVEN, { name: `Half written by ${who}` })).body.fileId;
  seen = {};
  for (const who of ["staff", ...FOUR]) seen[who] = (await lettersOf(who)).drafts.join();
  check(2, "each person's desk lists their own unsent letter and nobody else's", Object.entries(seen).every(([who, drafts]) => drafts === `Half written by ${who}`), seen);
  seen = {};
  for (const who of FOUR) {
    for (const whose of FOUR) {
      const page = (await raw(at[who], `${DRIVEN}/letter/${own[whose]}`)).status;
      const preview = (await readIt(who, own[whose])).status;
      const save = (await write(who, own[whose], `# Half written by ${whose}\n\nSaved.\n`)).status;
      seen[`${who} > ${whose}`] = [page, preview, save].join();
    }
  }
  check(2, "asked for directly (its page, its preview, a save), each is refused everyone else's unsent letter and given their own", Object.entries(seen).every(([k, v]) => { const [a, b] = k.split(" > "); return a === b ? v === "200,200,200" : /^404,404,(403|404)$/.test(v); }), seen);
  const peek = (await raw(at.guide, `${DRIVEN}/letter/${own.staff}`)).status;
  check(2, "known, and kept: another Guide's unsent letter is not on a Guide's desk, and opens for them by its address, as today", peek === 200 && !(await lettersOf("guide")).drafts.includes("Half written by staff"), peek);

  // ── 3: each of the four writes and sends; who finds it.
  const finds = async (title, project) => {
    const out = [];
    for (const who of EVERYONE) {
      const titles = project === OLDER ? (await told(at[who], `${OLDER}?tab=letters`, "letterDesk")).letters.map((l) => l.title) : (await lettersOf(who, project)).titles;
      if (titles.includes(title)) out.push(who);
    }
    return out.join();
  };
  const ALL = EVERYONE.join();
  for (const who of ["guide", "crafter", "observer"]) {
    const a = await letter(who, DRIVEN, `To everyone, by the ${who}`);
    const b = await letter(who, DRIVEN, `To the team, by the ${who}`, { to: "team" });
    seen = [a.status, b.status, await finds(`To everyone, by the ${who}`, DRIVEN), await finds(`To the team, by the ${who}`, DRIVEN)];
    check(3, `the ${who} sends one to everyone and one to the team: everyone finds the first, and the two Clients don't find the second`, seen.join("|") === ["202", "202", ALL, TEAM.join()].join("|"), seen);
  }
  // By hand, on the page: the Observer picks the team, and the Client has nothing to pick.
  await open(at.observer, DRIVEN);
  await takeOut(at.observer);
  await newLetter(at.observer, "By hand, to the team");
  check(3, "on the writing page nothing is asked or offered that leans on what this project lacks: no brief, no purpose line, no photos, no outline", !/brief|purpose|what it is for|outline/i.test(await at.observer.locator("[data-letter-desk]").innerText()) && (await at.observer.locator("[data-add-photos], [data-letter-purpose], [data-letter-talk]").count()) === 0, (await at.observer.locator("[data-letter-desk]").innerText()).slice(0, 400));
  await body(at.observer, "I stood in the hall for a while.");
  await pickChip(at.observer, "[data-letter-send]", "the team");
  await at.observer.waitForTimeout(2600);
  await sendIt(at.observer);
  check(3, "the Observer writes one on the page and picks the team: the team finds it and the Clients don't", (await finds("By hand, to the team", DRIVEN)) === TEAM.join(), await finds("By hand, to the team", DRIVEN));
  await open(at.client, DRIVEN);
  await takeOut(at.client);
  await newLetter(at.client, "From the Client, by hand");
  const sentence = await words(at.client, "[data-letter-send]");
  const picks = await at.client.locator("[data-letter-send] [data-chip-picker]").count();
  await body(at.client, "We drove by on Sunday.");
  await at.client.waitForTimeout(2600);
  await sendIt(at.client);
  const clients = (await lettersOf("client2")).all.find((l) => l.title === "From the Client, by hand");
  check(3, "the Client has nothing to pick, is told it goes to everyone, and the second Client finds it and reads it", picks === 0 && /to everyone/.test(sentence) && (await finds("From the Client, by hand", DRIVEN)) === ALL && /We drove by on Sunday/.test((await readIt("client2", clients.fileId)).text), { picks, sentence });
  // Theirs alone to change and to remove.
  seen = {};
  for (const [whose, id] of [["crafter", own.crafter], ["observer", own.observer]]) {
    seen[whose] = [(await write("guide", id, "# No\n")).status, (await post(at.guide, `/api/letter/${id}/remove`)).status, (await write(whose, id, `# Half written by ${whose}\n\nAgain.\n`)).status, (await post(at[whose], `/api/letter/${id}/remove`)).status].join();
  }
  check(3, "a Crafter's and an Observer's letter is refused a Guide's change and a Guide's removal, and taken from its writer", Object.values(seen).every((v) => /^(403|404),(403|404),200,200$/.test(v)), seen);

  // The same on a project of the older type.
  for (const who of ["crafter", "observer"]) {
    const a = await letter(who, OLDER, `Older, to everyone, by the ${who}`);
    const b = await letter(who, OLDER, `Older, to the team, by the ${who}`, { to: "team" });
    seen = [a.status, b.status, await finds(`Older, to everyone, by the ${who}`, OLDER), await finds(`Older, to the team, by the ${who}`, OLDER)];
    check(3, `on a project of the older type the ${who} does the same, and the people each was for find it`, seen.join("|") === ["202", "202", ALL, TEAM.join()].join("|"), seen);
  }
  seen = [(await start("crafter", OLDER, { name: "x" })).status, (await start("crafter", OLDER, { name: "x", to: "clients" })).status];
  check(3, "there, a Crafter who says nobody, or the clients alone, is refused", seen.join() === "400,400", seen);
  // Asked for the team, as an old page would: a Client's goes to everyone.
  const olderClient = await letter("client", OLDER, "Older, from the Client", { to: "team" });
  check(3, "there, the Client's letter goes to everyone whatever was asked, and the second Client finds it", olderClient.status === 202 && (await finds("Older, from the Client", OLDER)) === ALL, await finds("Older, from the Client", OLDER));
  await go(at.crafter, `${OLDER}?tab=letters`);
  await at.crafter.getByRole("button", { name: "New letter" }).first().click();
  await at.crafter.waitForSelector("[data-letter-for]", { timeout: 10000 });
  seen = { options: await at.crafter.locator("[data-letter-for] option").allInnerTexts(), purpose: await at.crafter.locator('[name="purpose"]').count(), camp: /\bcamp\b/i.test(await at.crafter.locator('[role="dialog"]').first().innerText()) };
  check(3, "the older page's form asks the Crafter for a title and who it is for, everyone or the team, and no more", seen.options.length === 2 && !seen.options.some((o) => /client/i.test(o)) && seen.purpose === 0, seen);
  check(13, "and asks for no camp", !seen.camp, seen);

  // A letter opens no file its writer can't: the Client names somebody
  // else's unsent letter by its id, and then names nothing.
  const naming = (await start("client", DRIVEN, { name: "With a file in it" })).body.fileId;
  await write("client", naming, `# With a file in it\n\n![a picture](/api/vault/view/${own.guide})\n`);
  const named = await send("client", naming);
  await write("client", naming, "# With a file in it\n\nNothing named.\n");
  const plainly = await send("client", naming);
  check(3, "a letter that names a file its writer can't open is refused the send, and is sent once the file is out of it", named.status === 403 && /can't open/.test(named.body.error ?? "") && plainly.status === 202, { named, plainly });

  // ── 4: a letter arrives. First, nobody waiting: everyone opens what line 3 sent them.
  const openAll = async () => {
    for (const who of EVERYONE) for (const l of (await lettersOf(who)).all.filter((l) => l.unread)) await readIt(who, l.fileId);
  };
  await openAll();
  const marks = {};
  const look = async (when) => {
    for (const [who, page] of [["guide", at.guide], ["crafter", at.crafter], ["client", at.client], ["observer", at.observer], ["staff", at.staff], ["phone", phone.client]]) {
      await open(page, `${DRIVEN}?camp=${PERMIT}`);
      const p = await pack(page);
      (marks[who] ??= {})[when] = `${p.closed ? "up" : "down"} ${p.marked}`.trim();
    }
  };
  await look("before");
  const arrived = await letter("guide", DRIVEN, "For the team to read", { to: "team" });
  await look("after");
  check(4, "nobody waiting: no flag for anyone but the Guide whose Budget has a warning, whose flag is the Budget's", ["guide", "crafter", "client", "observer", "phone"].every((w) => marks[w].before === "down" || (w === "guide" && marks[w].before === "up budget")) && marks.staff.before === "up budget", marks);
  check(4, "a Guide sends one to the team: the flag goes up, on the closed backpack and on Letters inside it, for the Crafter and the Observer; not for the Client, closed or opened, at either width; and the writer's is as it was", marks.crafter.after === "up letters" && marks.observer.after === "up letters" && marks.client.after === "down" && marks.phone.after === "down" && marks.guide.after === marks.guide.before, marks);
  check(4, "for the Guide with a Budget warning standing it is the one flag on the closed backpack, and both places inside carry it", marks.staff.after === "up budget,letters", marks.staff);
  const openFrom = async (page) => {
    await open(page, `${DRIVEN}?camp=${PERMIT}`);
    await takeOut(page);
    const news = await page.locator("[data-org-letters-unread]").innerText().catch(() => "");
    await page.locator(`[data-letter="${arrived.id}"] a, a[data-letter="${arrived.id}"]`).first().click();
    await page.waitForSelector("[data-letter-from]", { timeout: 20000 });
    await back(page, "[data-desk-back]", ON_DESK);
    const after = await page.locator("[data-org-letters-unread]").count();
    await back(page, "[data-n03-tool-back]", ON_CAMP);
    return { news, after, place: await page.locator(ON_CAMP).getAttribute("data-n03-place"), ...(await pack(page)) };
  };
  seen = await openFrom(at.crafter);
  check(4, "the Crafter opens it from the desk, which said 1 new, and comes back to the camp they left: the flag is gone", /^1 new$/i.test(seen.news) && seen.after === 0 && seen.place === PERMIT && !seen.closed && seen.marked === "", seen);
  seen = await openFrom(at.staff);
  check(4, "the Guide with the Budget warning opens it: the closed backpack's flag stays and Letters no longer carries one", seen.place === PERMIT && seen.closed && seen.marked === "budget", seen);
  check(4, "the Observer, who hasn't opened it, still has theirs", (await lettersOf("observer")).mark === true, null);
  // At phone width, for someone it was sent to.
  const toAll = await letter("observer", DRIVEN, "For everyone to read");
  await open(phone.client, `${DRIVEN}?camp=${PERMIT}`);
  const rose = await pack(phone.client);
  await takeOut(phone.client);
  await phone.client.locator(`[data-letter="${toAll.id}"] a, a[data-letter="${toAll.id}"]`).first().click();
  await phone.client.waitForSelector("[data-letter-from]", { timeout: 20000 });
  const wide = await phone.client.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await back(phone.client, "[data-desk-back]", ON_DESK);
  const deskWide = await phone.client.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await back(phone.client, "[data-n03-tool-back]", ".n03-backpack");
  const fell = await pack(phone.client);
  check(4, "at phone width the Client's flag goes up and, once the letter is opened, down; neither page is wider than the phone", rose.closed && rose.marked === "letters" && !fell.closed && fell.marked === "" && wide && deskWide, { rose, fell, wide, deskWide });

  // ── 5: thoughts, then a letter back.
  const first = await letter("guide", DRIVEN, "What should the porch be?", { camp: PERMIT });
  const writeBack = async (page, { id, thoughts, title, line }) => {
    await open(page, `${DRIVEN}?camp=${INSUL}`);
    await takeOut(page);
    await page.locator(`[data-letter="${id}"] a, a[data-letter="${id}"]`).first().click();
    await page.waitForSelector("[data-letter-thoughts]", { timeout: 20000 });
    await page.waitForTimeout(500);
    const offered = await page.locator("[data-letter-write-back]").count();
    const jump = page.locator("[data-letter-thoughts-jump]");
    const jumps = await jump.isVisible().catch(() => false);
    if (jumps) await jump.click();
    await page.waitForTimeout(jumps ? 900 : 0);
    const box = page.locator('[data-letter-thoughts] textarea[name="thoughts"]');
    const inView = await box.evaluate((n) => { const r = n.getBoundingClientRect(); return r.top >= 0 && r.top < window.innerHeight; });
    await box.fill(thoughts);
    await page.waitForSelector("[data-letter-write-back]", { timeout: 5000 });
    await page.locator("[data-letter-write-back] textarea").click();
    await page.keyboard.type(title);
    await page.keyboard.press("Enter");
    await page.waitForSelector("[data-letter-desk]", { timeout: 20000 });
    await page.waitForTimeout(700);
    const started = { offered, jumps, inView, camp: await page.locator("[data-letter-camp]").getAttribute("data-letter-camp"), url: await onPath(page) };
    if (line) await body(page, line);
    return started;
  };
  seen = await writeBack(at.client, { id: first.id, thoughts: "A place to take boots off.", title: "A porch for boots", line: "A bench, and a roof over it." });
  check(5, "the Client reads a letter; the box for thoughts is there and no way to write back until something is in it; then the letter back starts on the camp they were in, not the one it answers", seen.offered === 0 && seen.inView && !seen.jumps && seen.camp === INSUL, seen);
  const beside = at.client.locator("[data-letter-thoughts-beside]");
  if (!(await beside.first().isVisible().catch(() => false))) await at.client.getByRole("button", { name: "Your thoughts" }).first().click().catch(() => {});
  await at.client.waitForTimeout(600);
  seen = { beside: await beside.first().innerText().catch(() => ""), editable: await at.client.locator("[data-letter-thoughts-beside] textarea").count() };
  check(5, "while they write it, their thoughts are beside them to read, with the letter they are about named", /A place to take boots off\./.test(seen.beside) && /What should the porch be\?/.test(seen.beside) && seen.editable === 0, seen);
  await at.client.waitForTimeout(2600);
  await sendIt(at.client);
  seen = {};
  for (const who of EVERYONE) seen[who] = (await lettersOf(who)).stacks.find((s) => s.includes("A porch for boots"));
  check(5, "sent, the two lie in one stack for everyone shown both", Object.values(seen).every((s) => s?.join() === "What should the porch be?,A porch for boots"), seen);
  const porchBack = (await lettersOf("client")).all.find((l) => l.title === "A porch for boots").fileId;
  seen = [];
  for (const who of EVERYONE.filter((w) => w !== "client")) seen.push(/boots off/.test((await readIt(who, first.id)).text + (await readIt(who, porchBack)).text + (await raw(at[who], `${DRIVEN}?tool=letters`)).text));
  await go(at.client, `/public/letter/${first.id}?desk=${idOf(DRIVEN)}`);
  const noThoughts = await start("observer", DRIVEN, { name: "From nothing", from: first.id });
  check(5, "a letter back is refused someone who has written no thoughts on it", noThoughts.status === 400, noThoughts);
  // Saves that fail: one the app couldn't take is tried again and lands;
  // one it refuses says so and stops.
  await go(at.observer, `/public/letter/${first.id}`);
  const failing = { asks: 0, answer: 503 };
  const reflectionAsk = `**/api/letter/${first.id}/reflection`;
  await at.observer.route(reflectionAsk, (route) => (failing.asks++ === 0 || failing.answer === 404 ? route.fulfill({ status: failing.answer, body: "{}" }) : route.continue()));
  const stateIs = (state) => at.observer.waitForSelector(`[data-thoughts-state="${state}"]`, { timeout: 15000 }).then(() => true, () => false);
  await at.observer.locator('textarea[name="thoughts"]').fill("Kept after all.");
  const retried = [await stateIs("failed"), await stateIs("saved"), failing.asks];
  failing.answer = 404;
  await at.observer.locator('textarea[name="thoughts"]').fill("Kept after all. And more.");
  const stopped = [await stateIs("stopped"), failing.asks];
  await at.observer.waitForTimeout(11000);
  stopped.push(failing.asks);
  await at.observer.unroute(reflectionAsk);
  // The browser logs the one made to fail; any other is still counted.
  const made = errors.findIndex((e) => /status of 503/.test(e));
  if (made >= 0) errors.splice(made, 1);
  check(5, "thoughts that fail to save are tried again by themselves and saved; refused, the page says so and stops asking", retried.join() === "true,true,2" && stopped.join() === "true,3,3", { retried, stopped });
  check(5, "nobody else is handed the Client's thoughts, on either letter or the desk; the Client finds them another day", !seen.some(Boolean) && (await at.client.locator('textarea[name="thoughts"]').inputValue()) === "A place to take boots off.", seen);
  // Shown one of the two only: the Crafter writes back to the team.
  await post(at.crafter, `/api/letter/${first.id}/reflection`, { method: "PUT", data: { draft: "Cheaper as a slab." } });
  const toTeam = await letter("crafter", DRIVEN, "What the porch costs", { to: "team", from: first.id });
  seen = { crafter: (await lettersOf("crafter")).stacks.find((s) => s.includes("What the porch costs")), client: (await lettersOf("client")).stacks.find((s) => s.includes("What should the porch be?")) };
  check(5, "the Crafter writes back to the team: it is in the stack for the team, and the Clients' stack is as it was", toTeam.status === 202 && seen.crafter.length === 3 && seen.client.join() === "What should the porch be?,A porch for boots", seen);
  // The Organization's letter, which lives with the Organization: at phone width.
  const fromOrg = desks.client.all.find((l) => l.title === "How we close out a house").fileId;
  seen = await writeBack(phone.client, { id: fromOrg, thoughts: "We would like to walk it twice.", title: "Could we walk it twice?" });
  check(5, "at phone width, on the letter the Organization sent: the sheet is under the letter, a button at the top goes to it, and a letter back starts", seen.jumps && seen.inView && seen.camp === INSUL, seen);
  const twice = (await lettersOf("client")).drafts.includes("Could we walk it twice?") && /letter\/([a-z0-9]+)/.exec(seen.url)?.[1];
  const twiceSent = twice ? (await send("client", twice)).status : null;
  check(5, "sent, it lies in one stack with the Organization's", twiceSent === 202 && (await lettersOf("crafter")).stacks.some((s) => s.join() === "How we close out a house,Could we walk it twice?"), (await lettersOf("crafter")).stacks);

  // ── 6: a letter's camp, and who sees the icon.
  const icons = async (who) => (await told(at[who], DRIVEN, "letters")).letters.campIds;
  await open(at.crafter, `${DRIVEN}?camp=${CLOSEOUT}`);
  await takeOut(at.crafter);
  await newLetter(at.crafter, "Closing out, for the team");
  const startsOn = await at.crafter.locator("[data-letter-camp]").getAttribute("data-letter-camp");
  const draftIcon = (await icons("crafter")).includes(CLOSEOUT);
  await pickChip(at.crafter, "[data-letter-send]", "the team");
  await sendIt(at.crafter);
  const closing = (await lettersOf("crafter")).all.find((l) => l.title === "Closing out, for the team").fileId;
  seen = { startsOn: startsOn === CLOSEOUT, draftIcon, who: [] };
  for (const who of EVERYONE) if ((await icons(who)).includes(CLOSEOUT)) seen.who.push(who);
  check(6, "the Crafter, in a camp ahead of the focus, writes to the team: it starts on that camp; no icon while it is a draft; sent, the team sees one there and the Clients don't", seen.startsOn && !seen.draftIcon && seen.who.join() === TEAM.join(), seen);
  const clientsPage = (await raw(at.client, `${DRIVEN}?camp=${CLOSEOUT}`)).text + (await raw(at.client, `${DRIVEN}?tool=letters&of=${CLOSEOUT}`)).text;
  check(6, "nothing of it reaches the Client's page: not its title, not its id, even asked for that camp's letters", !clientsPage.includes("Closing out, for the team") && !clientsPage.includes(closing), null);
  await open(at.crafter, `${DRIVEN}/letter/${closing}`).catch(() => {});
  await at.crafter.waitForSelector("[data-letter-camp]", { timeout: 15000 });
  seen = { said: await words(at.crafter, "[data-letter-camp]"), picker: await at.crafter.locator("[data-letter-camp] [data-chip-picker]").count(), asked: (await setCamp("crafter", closing, TILE)).status };
  check(6, "once sent, its camp is said and not offered, and a change asked directly is refused", /Closeout/.test(seen.said) && seen.picker === 0 && seen.asked === 400, seen);
  // From the side-quest: the camp it branches off.
  await open(at.guide, `${DRIVEN}?quest=${QUEST}`);
  await takeOut(at.guide);
  await newLetter(at.guide, "Under the house");
  seen = { startsOn: await at.guide.locator("[data-letter-camp]").getAttribute("data-letter-camp") };
  await sendIt(at.guide);
  check(6, "from a side-quest, the camp it branches off: that one has the icon", seen.startsOn === EXISTING && (await icons("client")).includes(EXISTING), seen);
  // Standing in one camp, the writer picks another; then none. At phone width.
  const g = phone.guide;
  await open(g, `${DRIVEN}?camp=${camp("Demo")}`);
  await takeOut(g);
  await newLetter(g, "Picked somewhere else");
  const stood = await g.locator("[data-letter-camp]").getAttribute("data-letter-camp");
  const quests = await (async () => { await g.locator("[data-letter-camp] [data-chip-picker] [role=button]").first().click(); const all = await g.locator("[data-chip-picker-panel] [role=option]").allInnerTexts(); await g.keyboard.press("Escape"); return all; })();
  await pickChip(g, "[data-letter-camp]", "Insulation and drywall");
  await sendIt(g);
  seen = { stood: stood === camp("Demo"), options: quests.length, quest: quests.some((q) => /Crawlspace moisture/.test(q)), icons: await icons("observer") };
  check(6, "at phone width, a writer standing in Demo picks Insulation and drywall: every camp and the whole project are offered and no side-quest, and the icon is on the one picked and not on Demo", seen.stood && seen.options === map.camps.length + 1 && !seen.quest && seen.icons.includes(INSUL) && !seen.icons.includes(camp("Demo")), seen);
  const iconsWere = (await icons("observer")).join();
  await open(at.observer, `${DRIVEN}?camp=${camp("Demo")}`);
  await takeOut(at.observer);
  await newLetter(at.observer, "About all of it");
  await pickChip(at.observer, "[data-letter-camp]", "The whole project");
  await sendIt(at.observer);
  check(6, "a writer picks the whole project: it is on the desk and no icon goes up", (await lettersOf("client")).titles.includes("About all of it") && (await icons("observer")).join() === iconsWere, await icons("observer"));
  await go(at.observer, `${DRIVEN}/letter/${(await start("observer", DRIVEN, { name: "By its address" })).body.fileId}`);
  check(6, "a letter started with no camp starts on the whole project, with the pick offered", (await at.observer.locator("[data-letter-camp]").getAttribute("data-letter-camp")) === "" && (await at.observer.locator("[data-letter-camp] [data-chip-picker]").count()) === 1, null);

  // ── 7: one icon however many; pressed, that camp's letters; and back to where they were.
  await open(at.guide, `${DRIVEN}?camp=${TILE}`);
  await takeOut(at.guide);
  await newLetter(at.guide, "A second from tile");
  await sendIt(at.guide);
  for (const [who, from] of [["client", TILE], ["client", PERMIT]]) {
    const page = at[who];
    await open(page, `${DRIVEN}?camp=${from}`);
    const one = await page.locator(`[data-n03-letters="${TILE}"]`).count();
    await page.locator(`[data-n03-letters="${TILE}"]`).click();
    await page.waitForSelector(ON_DESK, { timeout: 15000 });
    const titles = await page.locator("[data-n03-desk] [data-letter] a, [data-n03-desk] a[data-letter]").allInnerTexts();
    const shown = (await page.locator("[data-n03-desk]").innerText()).replace(/\s+/g, " ");
    const only = /What the next month looks like/.test(shown) && /A second from tile/.test(shown) && !/Under the house|Before we go away/.test(shown);
    await page.getByRole("button", { name: "All letters" }).click();
    await page.waitForTimeout(300);
    const all = /Under the house/.test(await page.locator("[data-n03-desk]").innerText());
    await back(page, "[data-n03-tool-back]", ON_CAMP);
    const byLink = await page.locator(ON_CAMP).getAttribute("data-n03-place");
    await page.locator(`[data-n03-letters="${TILE}"]`).click();
    await page.waitForSelector(ON_DESK, { timeout: 15000 });
    await page.goBack();
    await page.waitForSelector(ON_CAMP, { timeout: 15000 });
    const byBrowser = await page.locator(ON_CAMP).getAttribute("data-n03-place");
    check(7, `pressed from ${from === TILE ? "that camp" : "another camp"}: one icon, the desk shows that camp's letters, all of them one press away, and both ways back land where they were`, one === 1 && only && all && byLink === from && byBrowser === from, { one, only, all, byLink, byBrowser, from, titles: titles.length });
  }
  const design = camp("Design and selections");
  await go(at.client, `${DRIVEN}?tool=letters&of=${design}`);
  check(7, "a stack with one letter from the camp is shown whole", (await at.client.locator("[data-desk-stack='3']").count()) === 1 && (await at.client.locator("[data-n03-desk] [data-desk-stack]").count()) === 1, null);

  // ── 8: the route as it was, but for the icons.
  for (const who of ["guide", "client"]) {
    await open(at[who], `${DRIVEN}?camp=${TILE}`);
    const after = { ...(await rail(at[who])), journal: await journalBut(at[who]) };
    check(8, `after all of that, the ${who}'s rail, every dot, the camp, its checks and its cards are drawn as they were and where they were; the icons are the one difference`, after.html === before[who].html && after.spots === before[who].spots && after.journal === before[who].journal && after.icons.length > before[who].icons.length, { html: after.html === before[who].html, spots: after.spots === before[who].spots, journal: after.journal === before[who].journal, icons: after.icons.length });
  }

  // ── 9: out and back again, with a check pressed, by the ways on screen and by the browser's own.
  for (const [width, page] of [["", at.guide], [" at phone width", phone.guide]]) {
    notOlder(page);
    await open(page, `${DRIVEN}?camp=${TILE}`);
    await page.locator('a[data-n03-check="materials"]').click();
    await page.waitForSelector('[data-n03-check-line="materials"]', { timeout: 10000 });
    const here = async () => `${await page.locator(ON_CAMP).getAttribute("data-n03-place")} ${await page.locator("[data-n03-check-line]").getAttribute("data-n03-check-line").catch(() => "none")}`;
    const was = await here();
    await takeOut(page);
    await page.locator(`[data-letter="${first.id}"] a, a[data-letter="${first.id}"]`).first().click();
    await page.waitForSelector("[data-letter-from]", { timeout: 20000 });
    await page.waitForTimeout(400);
    await back(page, "[data-desk-back]", ON_DESK);
    const title = `Started in line 9${width}`;
    await newLetter(page, title);
    await body(page, "Half a thought.");
    // At once, sooner than the page saves by itself.
    await back(page, "[data-desk-back]", ON_DESK);
    const drafts = (await lettersOf("guide")).desk.drafts.find((d) => d.title === title);
    const keptWords = drafts && /Half a thought\./.test((await raw(at.guide, `${DRIVEN}/letter/${drafts.fileId}`)).text);
    await back(page, "[data-n03-tool-back]", ON_CAMP);
    const byScreen = await here();
    check(9, `in a camp with a check pressed${width}: desk, letter, desk, a new letter, desk, camp, by the ways on screen: the same camp, the check still pressed, and the letter is among their drafts with what was typed a moment before`, was === `${TILE} materials` && byScreen === was && !!keptWords, { was, byScreen, keptWords });
    await takeOut(page);
    await page.locator(`[data-letter="${first.id}"] a, a[data-letter="${first.id}"]`).first().click();
    await page.waitForSelector("[data-letter-from]", { timeout: 20000 });
    await page.goBack();
    await page.waitForSelector(ON_DESK, { timeout: 20000 });
    await page.waitForTimeout(600);
    await newLetter(page, `By the browser${width}`);
    await page.goBack();
    await page.waitForSelector(ON_DESK, { timeout: 20000 });
    await page.waitForTimeout(600);
    await page.goBack();
    await page.waitForSelector(ON_CAMP, { timeout: 20000 });
    await page.waitForTimeout(400);
    check(9, `the same by the browser's own back${width}`, (await here()) === was, await here());
  }
  check(9, "at no step on an older project page", older.length === 0, older);

  // ── 10: the keys that act on cards do nothing anywhere in letters.
  const KEYS = ["1", "2", "0", "ArrowRight", "ArrowLeft", "j", "k", "n"];
  await open(at.guide, `${DRIVEN}?camp=${INSUL}`);
  await at.guide.keyboard.press("j");
  await at.guide.waitForTimeout(300);
  const acted = await at.guide.evaluate(() => !!document.querySelector('[data-n03-card][data-n03-current], [data-n03-card][aria-current="true"], [data-n03-card][data-current]') || !!document.activeElement?.closest?.("[data-n03-card]"));
  const contentBefore = await routeOf("guide", `?camp=${INSUL}`);
  await takeOut(at.guide);
  await at.guide.locator("[data-n03-tool-out] h1").click();
  for (const key of KEYS) await at.guide.keyboard.press(key);
  await at.guide.waitForTimeout(400);
  const onDesk = { writing: await at.guide.locator("[data-n03-writing]").count(), out: await at.guide.locator(ON_DESK).count() };
  await newLetter(at.guide, "Typed 1 2 j k n");
  await body(at.guide, "1 2 0 j k n");
  const typed = await at.guide.locator("[data-letter-desk] textarea").first().inputValue();
  await at.guide.waitForTimeout(2600);
  await go(at.guide, `/public/letter/${first.id}?desk=${idOf(DRIVEN)}&camp=${INSUL}`);
  for (const key of KEYS) await at.guide.keyboard.press(key);
  await at.guide.locator('textarea[name="thoughts"]').fill("");
  await at.guide.locator('textarea[name="thoughts"]').pressSequentially("1 2 0 jkn");
  const thought = await at.guide.locator('textarea[name="thoughts"]').inputValue();
  const contentAfter = await routeOf("guide", `?camp=${INSUL}`);
  check(10, "with the desk out, a letter being typed, a letter being read and thoughts being typed, the digits, the arrows, j, k and n touch no card (j moved to one before), and go into the boxes as text", acted && onDesk.writing === 0 && onDesk.out === 1 && /1 2 0 j k n/.test(typed) && thought === "1 2 0 jkn" && JSON.stringify(contentAfter) === JSON.stringify(contentBefore), { acted, onDesk, typed: typed.slice(-20), thought });

  // ── 11: Plan route left open with changes not yet saved, while a letter is written and sent.
  const planned = async (edit, meanwhile) => {
    await open(at.guide, DRIVEN);
    await at.guide.locator("[data-n03-plan]").click();
    await at.guide.waitForSelector("[data-n03-planner]");
    const railIcons = await at.guide.locator("[data-n03-planner] [data-n03-letters]").count();
    await edit(at.guide.locator("[data-n03-planner]"));
    const during = await meanwhile?.();
    await at.guide.locator('[data-n03-planner] button:has-text("Save route")').click();
    const saved = await at.guide.waitForSelector("[data-n03-planner]", { state: "detached", timeout: 20000 }).then(() => true, () => false);
    await at.guide.waitForTimeout(500);
    return { saved, during, railIcons };
  };
  const pickCamp = async (planner, id) => { await planner.locator(`.n03-rail [data-camp="${id}"]`).click(); await at.guide.waitForTimeout(200); };
  seen = await planned(
    async (p) => { await pickCamp(p, INSUL); await p.locator('input[name="title"]').first().fill("Insulation, then drywall"); },
    async () => { const l = await letter("observer", DRIVEN, "While the route was open", { camp: INSUL }); await readIt("crafter", l.id); return l.status; },
  );
  let route = await routeOf("guide");
  check(11, "a Guide has a camp renamed and not saved; the Observer sends a letter from that camp and the Crafter opens it; the Guide's save goes through", seen.saved && seen.during === 202 && route.camps.some((c) => c.id === INSUL && c.title === "Insulation, then drywall"), seen);
  check(8, "Plan route's own rail has no icons", seen.railIcons === 0, seen.railIcons);

  // ── 12: a camp with letters renamed, moved, and one removed.
  seen = await planned(async (p) => {
    await pickCamp(p, TILE);
    await p.locator('input[name="title"]').first().fill("Tile first");
    await p.getByRole("button", { name: "↑ Earlier" }).click();
  });
  await open(at.client, DRIVEN);
  route = await routeOf("client");
  const order = route.camps.map((c) => c.id);
  const label = await at.client.locator(`[data-n03-letters="${TILE}"]`).getAttribute("aria-label").catch(() => null);
  check(12, "a camp with letters, still ahead, is renamed and moved up, and saved: its icon is on it, by its new name", seen.saved && order.indexOf(TILE) < order.indexOf(INSUL) && /Tile first/.test(label ?? ""), { ...seen, label });
  seen = await planned(async (p) => { await pickCamp(p, CLOSEOUT); await p.getByRole("button", { name: "Delete", exact: true }).click(); });
  const desk = await lettersOf("crafter");
  const loose = desk.all.find((l) => l.fileId === closing);
  await open(at.crafter, DRIVEN);
  check(12, "a camp ahead with a letter and nothing else is removed, and saved: the letter is on the desk with no camp, and no icon is left", seen.saved && loose?.campId === null && !desk.campIds.includes(CLOSEOUT) && (await at.crafter.locator(`[data-n03-letters="${CLOSEOUT}"]`).count()) === 0 && (await at.crafter.locator("[data-n03-letters]").count()) === desk.campIds.length, { ...seen, loose });

  // ── 13: the older pages and the Organization's page.
  await go(at.guide, `${OLDER}?tab=letters`);
  const olderDesk = await told(at.guide, `${OLDER}?tab=letters`, "letterDesk");
  const olderLetter = olderDesk.letters.find((l) => l.title === "Older, from the Client").fileId;
  const olderText = await at.guide.locator("body").innerText();
  await go(at.guide, `/public/letter/${olderLetter}`);
  seen = { deskCamp: /\bcamp\b/i.test(olderText.replace(/Camps? walk[^\n]*/gi, "")), sheet: await at.guide.locator("[data-letter-thoughts]").count(), twirl: /What's on your mind/.test(await at.guide.locator("body").innerText()), backTo: await at.guide.locator("[data-desk-back]").getAttribute("href") };
  check(13, "on a project of the older type the desk says nothing of camps, a letter has its own talk-through and not the sheet, and its way back is that project's", !seen.deskCamp && seen.sheet === 0 && seen.twirl && seen.backTo.startsWith(OLDER), seen);
  const olderDraft = (await start("crafter", OLDER, { name: "An older draft", to: "guides" })).body.fileId;
  seen = { camp: (await setCamp("crafter", olderDraft, TILE)).status, page: (await raw(at.crafter, `${OLDER}/letter/${olderDraft}`)).status };
  await go(at.crafter, `${OLDER}/letter/${olderDraft}`);
  check(13, "a letter being written there has no camp, and is refused one", seen.camp === 400 && seen.page === 200 && (await at.crafter.locator("[data-letter-desk]").count()) === 1 && (await at.crafter.locator("[data-letter-camp]").count()) === 0, seen);
  await go(at.staff, "/org");
  const orgText = await at.staff.locator("body").innerText();
  const orgTitle = "An Organization draft, made and removed";
  const asked = {};
  for (const who of ["staff", "crafter", "observer", "client"]) asked[who] = await post(at[who], "/api/org/letters", { multipart: { name: orgTitle, to: everyoneOn(DRIVEN) } });
  if (asked.staff.body.fileId) await post(at.staff, `/api/letter/${asked.staff.body.fileId}/remove`);
  seen = { heading: /Letters/.test(orgText), lists: /How we close out a house/.test(orgText), camp: (await at.staff.locator("[data-n03-letters], [data-letter-camp]").count()), asked: Object.values(asked).map((a) => a.status).join() };
  check(13, "the Organization's page lists its letters as before with nothing of camps, and a letter is started there by its Guide and refused the Crafter, the Observer and the Client", seen.heading && seen.lists && seen.camp === 0 && seen.asked === "201,403,403,403", seen);
  // A No.3 letter reached from the Organization's page goes back there.
  await go(at.staff, `/public/letter/${fromOrg}`);
  const orgBack = await at.staff.locator("[data-desk-back]").getAttribute("href");
  await go(at.crafter, `/public/letter/${fromOrg}`);
  const campsBack = await at.crafter.locator("[data-desk-back]").getAttribute("href");
  check(9, "opened from the Organization's page a letter goes back there; by its address, for someone that page isn't for, to this project's desk", orgBack.startsWith("/org") && campsBack === `${DRIVEN}?tool=letters`, { orgBack, campsBack });

  check(0, "no page threw or logged an error along the way", errors.length === 0, [...new Set(errors)].slice(0, 6));
  console.log(`\n${passed} held, ${failed} did not.`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
