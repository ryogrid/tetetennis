// Opens the built game (dist/) in Chrome as somebody who has never been there, on a computer
// and on a phone, and goes as far as the first serve. Nothing may be thrown on the way.
//   npm run build && node scripts/first-visit-check.mjs
// CHROME = path of a Chrome or Chromium; else the installed Chrome is used.
import { chromium, devices } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4179, strictPort: true } });
const browser = await chromium.launch({
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
let failed = 0;

async function visit(name, options, { key }) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(`thrown: ${e.message}`));
  const press = async (selector) => {
    const spot = page.locator(selector).first();
    if (options.hasTouch) await spot.tap({ timeout: 8000 }); else await spot.click({ timeout: 8000 });
  };
  const screen = () => page.evaluate(() => window.__host && window.__host.ui.screen());
  const expect = async (what) => {
    for (let i = 0; i < 80; i++) {
      if (await screen() === what) return;
      await page.waitForTimeout(100);
    }
    throw new Error(`expected the screen '${what}', got '${await screen()}'`);
  };
  try {
    await page.goto(server.resolvedUrls.local[0]);
    await expect('intro');
    if (key) await page.keyboard.press('Enter'); else await press('#intro-ok');
    await expect('title');
    await press('.startbtn');
    await expect('setup');
    await press('.startbtn');
    await expect('');
    await page.reload();
    await expect('title'); // the introduction is for the first visit only
  } catch (e) {
    problems.push(e.message.split('\n')[0]);
  }
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${name}`);
  for (const p of problems) console.log(`     ${p}`);
  if (problems.length) failed++;
  await context.close();
}

try {
  const small = { viewport: { width: 800, height: 450 } };
  await visit('computer, button', small, {});
  await visit('computer, key', small, { key: true });
  await visit('phone', { ...devices['Pixel 5 landscape'] }, {});
} finally {
  await browser.close();
  await new Promise((done) => { server.httpServer.close(done); server.httpServer.closeAllConnections?.(); });
}
process.exit(failed ? 1 : 0);
