import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { URL } from 'node:url';
import { publicPaths } from '../src/public-pages.ts';

const origin = new URL(process.env.PREVIEW_ORIGIN ?? 'http://127.0.0.1:8787');
if (origin.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(origin.hostname)) {
  throw new Error('Use an HTTP loopback Worker preview.');
}
const executablePath = process.env.PREVIEW_CHROMIUM;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
try {
  const context = await browser.newContext({ javaScriptEnabled: false });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const path of publicPaths) {
      const label = width + 'px ' + path;
      assert.equal((await page.goto(new URL(path, origin).href))?.status(), 200, label);
      assert.equal(await page.locator('main h1').count(), 1, label);
      const broken = await page.locator('img').evaluateAll(async elements => {
        const images = elements.filter((element): element is HTMLImageElement => element instanceof HTMLImageElement);
        for (const image of images) image.loading = 'eager';
        await Promise.allSettled(images.map(image => image.decode()));
        return images.filter(image => !image.naturalWidth).map(image => image.getAttribute('src'));
      });
      assert.deepEqual(broken, [], label);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ' overflows');
    }
  }

  await page.goto(new URL('/faq', origin).href);
  const firstAnswer = page.locator('main details').first();
  await firstAnswer.locator('summary').focus();
  const initiallyOpen = await firstAnswer.getAttribute('open') !== null;
  for (const [key, expected] of [['Enter', !initiallyOpen], ['Space', initiallyOpen]] as const) {
    await page.keyboard.press(key);
    await page.waitForFunction(open => document.querySelector<HTMLDetailsElement>('main details')?.open === open, expected);
  }
  console.log(publicPaths.length + ' public pages verified at 320, 768, and 1440 px with JavaScript disabled.');
} finally {
  await browser.close();
}
