import puppeteer from 'puppeteer';
const URL = process.argv[2] || 'http://localhost:4176/';
const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
const wait = (ms) => new Promise(r => setTimeout(r, ms));

await page.goto(URL, { waitUntil: 'networkidle0' });
await page.click('#btn-play');
await wait(1200);
await page.screenshot({ path: 'test/shot-hall.png' });

// aim mode in the hall
await page.evaluate(() => { window.__re2.input.rmb = true; });
await wait(600);
await page.screenshot({ path: 'test/shot-aim.png' });
await page.evaluate(() => { window.__re2.input.rmb = false; });

// corridor
await page.evaluate(() => {
  const g = window.__re2;
  g.player.pos.set(0, 0, 8); g.player.yaw = 0;
});
await wait(800);
await page.screenshot({ path: 'test/shot-corridor.png' });

// save room
await page.evaluate(() => {
  const g = window.__re2;
  g.player.pos.set(0, 0, 22.5); g.player.yaw = 0;
  g.zombies.list.forEach(z => { z.pos.copy(z.home); z.state = 'wander'; z.walkWait = 8; });
});
await wait(800);
await page.screenshot({ path: 'test/shot-saverom.png' });

// office B with shotgun + zombie fight framing
await page.evaluate(() => {
  const g = window.__re2;
  g.player.pos.set(3, 0, 10); g.player.yaw = Math.atan2(6 - 3, 11 - 10);
});
await wait(1200);
await page.screenshot({ path: 'test/shot-office.png' });

await browser.close();
console.log('shots done');