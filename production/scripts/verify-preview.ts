/** Integrated offline browser verification. Run from repository root; see VERIFICATION.md.
 * Browser tooling is explicitly supplied, never downloaded by this script. */
import type { ChildProcess } from "node:child_process";
import type { Browser, BrowserContext, BrowserContextOptions, Page } from "playwright-core";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const out = resolve(
  process.env.PREVIEW_EVIDENCE_DIR ?? ".codex/ralph/logs/us027",
);
await mkdir(out, { recursive: true });
if (!process.env.PLAYWRIGHT_MODULE)
  throw new Error(
    "Set PLAYWRIGHT_MODULE to an installed Playwright index.mjs; this verifier does not install tooling.",
  );
const { chromium } = await import(
  pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href
) as typeof import("playwright-core");
const receipts: Record<string, unknown>[] = [];

type ExtensionRuntime = typeof globalThis & { chrome: { tabs: { query(filter: object): Promise<{ id: number; url?: string }[]>; setZoom(id: number, zoom: number): Promise<void> } } };
const children = new Set<ChildProcess>();
let browser: Browser | null = null;
let zoomContext: BrowserContext | null = null;
let activePage: Page | null = null;
function currentPage(): Page {
  assert.ok(activePage, "No preview page is open");
  return activePage;
}
let fixture: ChildProcess | null = null;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function start(command: string, args: string[], port: number, label: string) {
  try {
    await fetch(`http://127.0.0.1:${port}`);
    throw new Error(
      `Port ${port} already occupied; preserving unrelated server`,
    );
  } catch (e) {
    if (!(e instanceof Error) || !e.cause) throw e;
  }
  const child = spawn(command, args, {
    cwd: resolve("."),
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  children.add(child);
  let log = "";
  child.stdout.on("data", (b) => (log += b));
  child.stderr.on("data", (b) => (log += b));
  child.on("exit", () => writeFile(`${out}/${label}-server.log`, log));
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error(`${label} exited: ${log}`);
    try {
      await fetch(`http://127.0.0.1:${port}`);
      return child;
    } catch {
      await wait(250);
    }
  }
  throw new Error(`${label} startup timeout: ${log}`);
}
async function stop(child: ChildProcess | null) {
  if (!child?.pid || !children.has(child)) return;
  const exited = once(child, "exit");
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    /* Process already exited. */
  }
  await Promise.race([exited, wait(5000)]);
  if (child.exitCode === null) {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      /* Process already exited. */
    }
  }
  children.delete(child);
}
async function fresh(options: BrowserContextOptions = {}) {
  if (activePage) await currentPage().context().close();
  assert.ok(browser);
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    ...options,
  });
  await context.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(u.hostname)
      ? route.continue()
      : route.abort("blockedbyclient");
  });
  activePage = await context.newPage();
  currentPage().setDefaultTimeout(10000);
  return currentPage();
}
async function capture(label: string) {
  if (label.startsWith("native-200")) {
    await currentPage().bringToFront();
    await currentPage().evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    const cdp = await currentPage().context().newCDPSession(currentPage());
    const png = await cdp.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: false,
    });
    await writeFile(
      `${out}/${label}-compositor.png`,
      Buffer.from(png.data, "base64"),
    );
    const jpg = await cdp.send("Page.captureScreenshot", {
      format: "jpeg",
      quality: 65,
      fromSurface: true,
      captureBeyondViewport: false,
    });
    await writeFile(
      `${out}/${label}-viewport.jpg`,
      Buffer.from(jpg.data, "base64"),
    );
    await cdp.detach();
  } else {
    await currentPage().screenshot({
      path: `${out}/${label}-viewport.jpg`,
      type: "jpeg",
      quality: 65,
    });
    await currentPage().screenshot({ path: `${out}/${label}.png`, fullPage: true });
  }
  const metrics = await currentPage().evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    outerWidth,
    dpr: devicePixelRatio,
    scrollWidth: document.documentElement.scrollWidth,
    zoom: visualViewport?.scale,
  }));
  assert(
    metrics.scrollWidth <= metrics.width + 1,
    `${label}: page overflow ${JSON.stringify(metrics)}`,
  );
  receipts.push({ label, url: currentPage().url().replace(/#.*$/, ""), ...metrics });
  await writeFile(
    `${out}/browser-receipts.json`,
    JSON.stringify(receipts, null, 2) + "\n",
  );
  console.log("PASS", label, JSON.stringify(metrics));
}
async function responsive(label: string) {
  for (const width of [320, 768, 1440]) {
    await currentPage().setViewportSize({ width, height: 1000 });
    await capture(`${label}-${width}`);
  }
}
async function go(path: string, origin = "http://localhost:8788") {
  const r = await currentPage().goto(origin + path);
  assert.ok(r, path);
  assert(r.status() < 500, `Unexpected ${r.status()} ${path}`);
  return r;
}
async function text(pattern: RegExp) {
  assert.match(await currentPage().locator("body").innerText(), pattern);
}
async function openPrivate(name: string) {
  const link = currentPage().getByRole("link", { name, exact: true });
  const target = await link.getAttribute("href");
  assert.ok(target);
  const href = new URL(target, currentPage().url()).href;
  await link.click();
  const field = currentPage().locator("[name=capability]");
  if (await field.count()) {
    await field.fill(href);
    await currentPage()
      .getByRole("button", { name: "Open private trip", exact: true })
      .click();
  }
}
async function login(role = "Tyson") {
  await go("/guide/login");
  await currentPage()
    .getByRole("button", {
      name: `Sign in as ${role} (offline RSA)`,
      exact: true,
    })
    .click();
  assert.match(currentPage().url(), /\/guide/);
}
async function use(name: string, fn: () => Promise<void>, options: BrowserContextOptions = {}) {
  if (
    process.env.PREVIEW_ONLY &&
    !process.env.PREVIEW_ONLY.split(",").includes(name)
  )
    return;
  await stop(fixture);
  fixture = await start(
    process.execPath,
    [`production/test/${name}-browser-fixture.ts`],
    8788,
    name,
  );
  await fresh(options);
  await fn();
  await stop(fixture);
  fixture = null;
}
try {
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  if (!process.env.PREVIEW_ONLY && !process.env.PREVIEW_SKIP_PUBLIC) {
    const worker = await start(
      "npm",
      ["--prefix", "production", "run", "dev"],
      8787,
      "wrangler",
    );
    await fresh();
    const routes = [
      "/",
      "/lakes",
      "/lakes/lake-athens",
      "/lakes/purtis-creek",
      "/lakes/cedar-creek",
      "/lakes/other-texas",
      "/about",
      "/about/bass-fishing",
      "/about/seasonal-trips",
      "/about/guide-origin",
      "/testimonials",
      "/book-a-trip",
      "/book-a-trip/half-day",
      "/book-a-trip/full-day",
      "/book-a-trip/electronics-setup",
      "/merch",
      "/faq",
    ];
    for (const width of [320, 768, 1440]) {
      await currentPage().setViewportSize({ width, height: 1000 });
      for (const path of routes) {
        const r = await go(path, "http://127.0.0.1:8787");
        assert.equal(r.status(), 200, path);
        assert(await currentPage().locator("h1").count(), path);
        await currentPage().locator("img").evaluateAll(async (elements) => {
          const images = elements.filter((element): element is HTMLImageElement => element instanceof HTMLImageElement);
          images.forEach((i) => {
            i.loading = "eager";
          });
          await Promise.all(images.map((i) => i.decode().catch(() => {})));
        });
        assert(
          await currentPage()
            .locator("img")
            .evaluateAll((images) => images.every(image => image instanceof HTMLImageElement && image.naturalWidth > 0)),
          `Broken image ${path}`,
        );
        await capture(
          `worker-${width}-${path === "/" ? "home" : path.slice(1).replaceAll("/", "-")}`,
        );
      }
    }
    await go("/", "http://127.0.0.1:8787");
    const nav = await currentPage().locator(".site-nav a").allTextContents();
    assert.deepEqual(
      nav.map((s) => s.trim()),
      [
        "Home",
        "Lakes",
        "About",
        "Client Testimonials",
        "Book a Trip",
        "Merch",
        "FAQ",
      ],
    );
    await currentPage().locator("footer summary").click();
    await text(/Brent Eckley|Quickpics/);
    await capture("worker-photo-credits");
    const sources = await (
      await currentPage().request.get("http://127.0.0.1:8787/photo-sources.json")
    ).json();
    await writeFile(
      `${out}/photo-sources-served.json`,
      JSON.stringify(sources, null, 2),
    );
    await fresh({ javaScriptEnabled: false });
    await go("/faq", "http://127.0.0.1:8787");
    await currentPage().locator("main summary").first().focus();
    const before = await currentPage()
      .locator("main details")
      .first()
      .getAttribute("open");
    await currentPage().keyboard.press("Enter");
    await currentPage().waitForFunction(
      (wasOpen) => document.querySelector<HTMLDetailsElement>("main details")?.open !== wasOpen,
      before !== null,
    );
    await currentPage().keyboard.press("Space");
    await currentPage().waitForFunction(
      (wasOpen) => document.querySelector<HTMLDetailsElement>("main details")?.open === wasOpen,
      before !== null,
    );
    await capture("worker-faq-keyboard-nojs");
    await stop(worker);
  }
  await use(
    "booking",
    async () => {
      await go("/book-a-trip/half-day");
      await writeFile(`${out}/booking-form.html`, await currentPage().content());
      await currentPage().locator("[name=name]").fill("Synthetic UI Guest");
      await currentPage().locator("[name=email]").fill("synthetic@example.invalid");
      await currentPage().locator("[name=phone]").fill("9035550100");
      await currentPage().locator("[name=date]").fill("2026-12-01");
      await currentPage().locator("[name=partySize]").selectOption("3");
      await currentPage().getByRole("button", { name: /Update estimate/i }).click();
      await text(/375/);
      await responsive("booking-three-anglers");
      await currentPage().locator("[name=phone]").fill("");
      await currentPage()
        .getByRole("button", { name: /Send|Submit|Request/i })
        .last()
        .click();
      assert.match(currentPage().url(), /book-a-trip\/half-day/);
      await currentPage().locator('[name=phone][aria-invalid="true"]').waitFor();
      await text(/Check your request/);
      await capture("booking-missing-phone");
      await currentPage().locator("[name=phone]").fill("9035550100");
      await currentPage()
        .getByRole("button", { name: /Send|Submit|Request/i })
        .last()
        .click();
      await text(/Request received/);
      assert.match(currentPage().url(), /received/);
      await capture("booking-received-nojs");
      await go("/__fixture/status");
      await text(/"inquiries": 1/);
      await text(/"holds": 0/);
      await text(/tyson/);
      await currentPage()
        .getByRole("button", { name: "Replay last accepted request" })
        .click();
      await text(/Request received/);
      await go("/__fixture/status");
      await text(/"inquiries": 1/);
      await capture("booking-replay-one-record");
      await go("/book-a-trip/electronics-setup");
      for (const [name, value] of Object.entries({
        name: "Synthetic Electronics Guest",
        email: "electronics@example.invalid",
        phone: "9035550101",
        date: "2026-12-02",
      }))
        await currentPage().locator(`[name=${name}]`).fill(value);
      await text(/200/);
      await currentPage()
        .getByRole("button", { name: "Send request", exact: true })
        .press("Enter");
      await text(/Request received/);
      await capture("electronics-received-nojs-keyboard");
      await go("/lakes/other-texas");
      assert.equal(await currentPage().locator("[name=water] option").count(), 43);
      await currentPage().locator("[name=water]").selectOption("other");
      await currentPage()
        .locator("[name=otherWater]")
        .fill("Synthetic water near Athens");
      await currentPage().locator("[name=name]").fill("Synthetic Recommendation Guest");
      await currentPage().locator("[name=email]").fill("recommendation@example.invalid");
      await currentPage().getByRole("button", { name: "Send recommendation" }).click();
      await text(/Online recommendations are temporarily unavailable/);
      await go("/__fixture/status");
      await text(/"inquiries": 2/);
      await text(/"holds": 0/);
      await capture("intake-third-work-refused-capacity");
      await go("/__fixture/reset");
      await go("/lakes/other-texas");
      await currentPage().locator("[name=water]").selectOption("other");
      await currentPage()
        .locator("[name=otherWater]")
        .fill("Synthetic water near Athens");
      await currentPage().locator("[name=name]").fill("Synthetic Recommendation Guest");
      await currentPage().locator("[name=email]").fill("recommendation@example.invalid");
      await currentPage().getByRole("button", { name: "Send recommendation" }).click();
      await text(/Recommendation received/);
      await text(/Synthetic water near Athens/);
      await capture("recommendation-received-no-package-nojs");
    },
    { javaScriptEnabled: false },
  );
  await use(
    "staff",
    async () => {
      const anonymous = await go("/guide/requests");
      assert.equal(anonymous.status(), 401);
      await text(/sign in/i);
      await login("Cooper");
      let r = await go("/fixture-tyson");
      assert.equal(r.status(), 403);
      await capture("permission-cooper-denied");
      r = await go("/guide/requests/REQUEST-A/approve");
      assert.equal(r.status(), 403);
      await capture("permission-cooper-approval-denied");
      await fresh({ javaScriptEnabled: false });
      await login();
      r = await go("/fixture-tyson");
      assert.equal(r.status(), 200);
      await capture("permission-tyson-accepted");
      await go("/__fixture/expire");
      const expired = await go("/guide");
      assert.equal(expired.status(), 401);
      await text(/sign in/i);
      await capture("permission-idle-expired");
    },
    { javaScriptEnabled: false },
  );
  await use(
    "approval",
    async () => {
      await login();
      await go("/guide/requests/REQUEST-A/approve");
      await writeFile(`${out}/approval-form.html`, await currentPage().content());
      await capture("approval-draft");
      const now = Date.now();
      const chicago = (d: Date | number) =>
        new Intl.DateTimeFormat("sv-SE", {
          timeZone: "America/Chicago",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        })
          .format(d)
          .replace(" ", "T");
      for (const [name, value] of Object.entries({
        start: chicago(new Date(now + 10 * 86400000)),
        end: chicago(new Date(now + 10 * 86400000 + 4 * 3600000)),
        deadline: chicago(new Date(now + 72 * 3600000 - 60000)),
        meeting: "Synthetic marina, confirm privately",
        gear: "Provided rods and tackle",
      }))
        await currentPage().locator(`[name=${name}]`).fill(value);
      await currentPage().locator("[name=personalGear]").selectOption("no");
      await currentPage()
        .getByRole("button", { name: "Review exact approval details" })
        .click();
      await responsive("approval-review");
      await currentPage()
        .getByRole("button", {
          name: "Approve exact details and provision $75 deposit",
        })
        .click();
      await text(/Approved|awaiting deposit/);
      await capture("approval-approved");
      await go("/guide/calendar");
      await text(/REQUEST-A|Approved|hold/i);
      await capture("calendar-approved-hold");
      await go("/guide/requests/REQUEST-B/approve");
      for (const [name, value] of Object.entries({
        start: chicago(new Date(now + 10 * 86400000)),
        end: chicago(new Date(now + 10 * 86400000 + 4 * 3600000)),
        deadline: chicago(new Date(now + 72 * 3600000 - 60000)),
        meeting: "Synthetic overlap attempt",
        gear: "Provided rods and tackle",
      }))
        await currentPage().locator(`[name=${name}]`).fill(value);
      await currentPage().locator("[name=personalGear]").selectOption("no");
      await currentPage()
        .getByRole("button", { name: "Review exact approval details" })
        .click();
      const confirm = currentPage().getByRole("button", {
        name: "Approve exact details and provision $75 deposit",
      });
      if (await confirm.count()) await confirm.click();
      await text(/overlap|conflict|occupied|unavailable/i);
      await capture("calendar-overlap-rejected");
      await go("/guide/requests/REQUEST-A");
      const original = await currentPage().locator(".workspace-quote").allTextContents();
      await go("/guide/prices");
      const price = currentPage().locator("[name=halfDayBass]");
      await writeFile(`${out}/prices-form.html`, await currentPage().content());
      if (await price.count()) await price.fill("399");
      else
        await currentPage()
          .locator('form[action="/guide/prices"] input[type=text]')
          .first()
          .fill("399");
      await currentPage().getByRole("button", { name: "Save trip prices" }).click();
      await go("/guide/requests/REQUEST-A");
      assert.deepEqual(
        await currentPage().locator(".workspace-quote").allTextContents(),
        original,
      );
      await capture("quote-retained-after-rate-edit");
      await go("/book-a-trip/half-day");
      await text(/399/);
      await capture("quote-new-public-rate");
    },
    { javaScriptEnabled: false },
  );
  await use(
    "checkout",
    async () => {
      await go("/__fixture/status");
      await openPrivate("Stable private deposit link");
      await capture("checkout-original-summary");
      await go("/__fixture/day2");
      await openPrivate("Stable private deposit link");
      await currentPage().getByRole("button", { name: /Stripe|Pay/i }).click();
      await text(/Offline Stripe handoff verified/);
      await capture("checkout-day2-renewed");
      await go("/__fixture/final");
      await go("/__fixture/last30");
      await openPrivate("Stable private deposit link");
      await currentPage().getByRole("button", { name: /Stripe|Pay/i }).click();
      await text(/Offline Stripe handoff verified/);
      await capture("checkout-final29-payable");
      await go("/__fixture/expire");
      await openPrivate("Stable private deposit link");
      await text(/expired|unavailable/i);
      await capture("checkout-expired");
    },
    { javaScriptEnabled: false },
  );
  await use(
    "deposit",
    async () => {
      await go("/__fixture/status");
      await openPrivate("Private full trip record");
      await capture("deposit-approved-unpaid");
      await go("/__fixture/pending");
      await go("/__fixture/status");
      await openPrivate("Private full trip record");
      await text(/Approved/);
      await capture("deposit-pending-not-confirmed");
      await go("/__fixture/paid");
      await openPrivate("Private full trip record");
      await text(/Reservation confirmed/);
      await text(/225/);
      await responsive("deposit-paid-confirmed");
      await go("/__fixture/paid");
      await openPrivate("Private full trip record");
      await text(/225/);
      await capture("deposit-replayed-still225");
    },
    { javaScriptEnabled: false },
  );
  await use(
    "privacy",
    async () => {
      await login();
      await go("/guide/requests/PAGE-07");
      await text(/Immutable quote snapshots/);
      await capture("workspace-original-quote");
      await currentPage()
        .getByRole("button", { name: "Archive request", exact: true })
        .click();
      await text(/archived/i);
      await capture("workspace-archived-preserves-quote");
      await currentPage()
        .getByRole("button", { name: "Unarchive request", exact: true })
        .click();
      await capture("workspace-restored");
      await go("/guide/exports");
      await writeFile(`${out}/export-form.html`, await currentPage().content());
      await capture("workspace-export-scope");
      await currentPage().locator("[name=ids]").fill("PAGE-07");
      await currentPage().locator("[name=count]").fill("1");
      await currentPage().getByRole("button", { name: "Review export scope" }).click();
      await responsive("workspace-export-review");
      const downloaded = currentPage().waitForEvent("download");
      await currentPage()
        .getByRole("button", { name: "Download 1 selected records as CSV" })
        .click();
      const download = await downloaded;
      await download.saveAs(`${out}/synthetic-selected-record.csv`);
      const csv = await readFile(
        `${out}/synthetic-selected-record.csv`,
        "utf8",
      );
      assert.match(csv, /PAGE-07/);
      assert.match(csv, /'=Synthetic CSV formula/);
      assert(!/PAGE-08|csrf|token_hash|access_digest|session_id/.test(csv));
      receipts.push({
        label: "export-downloaded-selected-only-formula-escaped",
        bytes: Buffer.byteLength(csv),
      });
    },
    { javaScriptEnabled: false },
  );
  await use("testimonial", async () => {
    await go("/testimonials");
    await text(/Synthetic story/);
    await capture("photos-gallery");
    const originalIndex = await currentPage().locator(".sample-count").innerText();
    await currentPage().getByRole("button", { name: /Next/ }).click();
    await currentPage().waitForFunction(
      (value) => document.querySelector(".sample-count")?.textContent !== value,
      originalIndex,
    );
    await capture("photos-gallery-next");
    await fresh({ reducedMotion: "reduce" });
    await go("/testimonials");
    await text(/Play/);
    const paused = await currentPage().locator(".sample-count").innerText();
    await currentPage().waitForTimeout(5500);
    assert.equal(await currentPage().locator(".sample-count").innerText(), paused);
    await capture("photos-reduced-motion");
    await fresh({ javaScriptEnabled: false });
    await go("/testimonials?noscript=1");
    assert((await currentPage().locator("img").count()) >= 2);
    await capture("photos-nojs");
    await go("/testimonials?case=zero");
    await text(/Real stories. Coming soon/);
    assert.equal(await currentPage().locator(".sample-track figure").count(), 0);
    await capture("photos-empty");
    await go("/testimonials?case=one");
    assert.equal(await currentPage().locator(".sample-track figure").count(), 1);
    assert.equal(
      await currentPage().getByRole("button", { name: /Next story/ }).count(),
      0,
    );
    await capture("photos-one");
    await login();
    await go("/guide/testimonials");
    await responsive("photos-private-editor");
    await go("/guide/testimonials/00000000-0000-4000-8000-000000000003");
    const privatePhoto = await currentPage()
      .locator(".testimonial-preview img")
      .getAttribute("src");
    await currentPage()
      .locator("[name=title]")
      .fill("Synthetic draft edited in browser");
    await currentPage().getByRole("button", { name: "Save story", exact: true }).click();
    await currentPage()
      .locator('input[name=version][value="2"]')
      .waitFor({ state: "attached" });
    assert.equal(
      await currentPage().locator("[name=title]").inputValue(),
      "Synthetic draft edited in browser",
    );
    assert.equal(
      await currentPage().locator(".testimonial-preview img").getAttribute("src"),
      privatePhoto,
    );
    await capture("photos-draft-retains-photo");
    assert.ok(privatePhoto);
    const publicPhoto = privatePhoto.replace(
      "/guide/testimonials/",
      "/media/testimonials/",
    );
    const denied = await currentPage().request.get(
      "http://localhost:8788" + publicPhoto,
    );
    assert.equal(denied.status(), 404);
    await fresh({ javaScriptEnabled: false });
    const privateDenied = await currentPage().request.get(
      "http://localhost:8788" + privatePhoto,
    );
    assert([401, 403, 404].includes(privateDenied.status()));
    await go("/testimonials");
    assert(
      !(await currentPage().locator("body").innerText()).includes(
        "Synthetic draft edited in browser",
      ),
    );
    await capture("photos-draft-excluded");
  });
  await use(
    "merchandise",
    async () => {
      await go("/merch");
      await Promise.all([
        currentPage().waitForURL("**/faq"),
        currentPage().getByRole("link", { name: "FAQ", exact: true }).tap(),
      ]);
      assert.match(currentPage().url(), /faq/);
      await capture("merch-touch-navigation");
      for (const width of [320, 768, 1440]) {
        await currentPage().setViewportSize({ width, height: 1000 });
        for (const state of ["ready", "stale", "expired", "empty"]) {
          await go("/merch?case=" + state);
          if (state === "ready") {
            assert(
              (await currentPage()
                .getByRole("link", {
                  name: "Choose options in Square ↗",
                  exact: true,
                })
                .count()) > 0,
            );
            assert((await currentPage().locator(".merch-card img").count()) > 0);
          } else if (state === "stale") {
            await text(/Purchasing is paused/);
            assert.equal(
              await currentPage()
                .getByRole("link", {
                  name: "Choose options in Square ↗",
                  exact: true,
                })
                .count(),
              0,
            );
          } else {
            await text(/No items are available to purchase yet/);
            assert.equal(await currentPage().locator(".merch-card").count(), 0);
          }
          await capture(`merch-${width}-${state}`);
        }
      }
    },
    { javaScriptEnabled: false, hasTouch: true },
  );
  await use(
    "mail",
    async () => {
      await login();
      await go("/guide/status");
      await text(/delivered/);
      await text(/bounced/);
      await text(/failed/);
      await capture("mail-independent-delivery-states");
    },
    { javaScriptEnabled: false },
  );
  await use(
    "change",
    async () => {
      await go("/__fixture/status");
      const link = await currentPage().locator("code").innerText();
      const privateUrl = new URL(link, "http://localhost:8788");
      await go(privateUrl.pathname);
      await currentPage().locator("[name=capability]").fill(privateUrl.href);
      await currentPage()
        .getByRole("button", { name: "Open private trip", exact: true })
        .click();
      await currentPage()
        .locator("[name=reason]")
        .fill("Synthetic browser cancellation request");
      await currentPage()
        .getByRole("button", { name: "Submit request for review" })
        .click();
      await text(/Synthetic browser cancellation request/);
      await text(/received|pending|review/i);
      await capture("change-customer-request-recorded");
    },
    { javaScriptEnabled: false },
  );
  await use(
    "status",
    async () => {
      await login();
      await go("/guide/status");
      await capture("status-owner-gates");
      await go("/fixture/lower");
      await go("/guide/status");
      await text(/paused|pause/i);
      await capture("status-paused");
      await go("/fixture/unknown");
      await go("/guide/status");
      await text(/unknown/i);
      await capture("status-unknown");
    },
    { javaScriptEnabled: false },
  );
  await browser.close();
  browser = null;
  // An unpacked local extension uses Chrome's native tabs.setZoom API.
  // No CSS zoom, device-metrics override or pinch scaling is involved.
  if (!process.env.PREVIEW_ONLY || process.env.PREVIEW_ONLY === "zoom") {
    const profile = `${out}/native-zoom-profile`;
    const extension = `${out}/native-zoom-extension`;
    await mkdir(extension, { recursive: true });
    await writeFile(
      `${extension}/manifest.json`,
      JSON.stringify({
        manifest_version: 3,
        name: "Offline native zoom verifier",
        version: "1.0",
        permissions: ["tabs"],
        background: { service_worker: "background.js" },
      }),
    );
    await writeFile(
      `${extension}/background.js`,
      "chrome.runtime.onInstalled.addListener(()=>{});",
    );
    const zoomWorker = await start(
      "npm",
      ["--prefix", "production", "run", "dev"],
      8787,
      "zoom-wrangler",
    );
    const z = (zoomContext = await chromium.launchPersistentContext(profile, {
      headless: false,
      viewport: null,
      ignoreDefaultArgs: ["--disable-extensions"],
      args: [
        "--no-sandbox",
        "--window-size=1440,1000",
        "--force-device-scale-factor=1",
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    }));
    await z.route("**/*", (route) =>
      ["127.0.0.1", "localhost"].includes(
        new URL(route.request().url()).hostname,
      )
        ? route.continue()
        : route.abort("blockedbyclient"),
    );
    activePage = z.pages()[0] ?? null;
    await go("/book-a-trip/half-day", "http://127.0.0.1:8787");
    const service =
      z.serviceWorkers()[0] ?? (await z.waitForEvent("serviceworker"));
    await service.evaluate(async () => {
      const tabs = await (globalThis as ExtensionRuntime).chrome.tabs.query({});
      for (const tab of tabs)
        if (tab.url?.startsWith("http://127.0.0.1:8787"))
          await (globalThis as ExtensionRuntime).chrome.tabs.setZoom(tab.id, 2);
    });
    await currentPage().waitForFunction(() => devicePixelRatio === 2);
    const m = await currentPage().evaluate(() => ({
      width: innerWidth,
      dpr: devicePixelRatio,
      outer: outerWidth,
    }));
    assert.equal(m.dpr, 2, "Native zoom must be 200%");
    assert(m.width <= m.outer / 2 + 2, "Native zoom must halve CSS viewport");
    await capture("native-200-worker-booking");
    fixture = await start(
      process.execPath,
      ["production/test/booking-browser-fixture.ts"],
      8788,
      "native-zoom-booking",
    );
    await go("/book-a-trip/half-day");
    await service.evaluate(async () => {
      for (const tab of await (globalThis as ExtensionRuntime).chrome.tabs.query({}))
        if (tab.url?.startsWith("http://localhost:8788"))
          await (globalThis as ExtensionRuntime).chrome.tabs.setZoom(tab.id, 2);
    });
    await currentPage().waitForFunction(() => devicePixelRatio === 2);
    await currentPage().locator("[name=name]").fill("Synthetic 200% form guest");
    await capture("native-200-booking");
    await stop(fixture);
    fixture = null;
    fixture = await start(
      process.execPath,
      ["production/test/privacy-browser-fixture.ts"],
      8788,
      "native-zoom-privacy",
    );
    await login();
    await go("/guide/exports");
    await capture("native-200-export");
    await stop(fixture);
    fixture = null;
    await z.close();
    zoomContext = null;
    activePage = null;
    await stop(zoomWorker);
  }
  console.log(
    "Integrated preview verification complete:",
    receipts.length,
    "captures",
  );
} catch (error) {
  if (activePage) {
    await currentPage()
      .content()
      .then((html) => writeFile(`${out}/failure.html`, html))
      .catch(() => {});
    await currentPage()
      .screenshot({ path: `${out}/failure.png`, fullPage: true })
      .catch(() => {});
  }
  throw error;
} finally {
  if (zoomContext) await zoomContext.close();
  if (browser) await browser.close();
  for (const child of [...children]) await stop(child);
}
