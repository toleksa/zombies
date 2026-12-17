import puppeteer from 'puppeteer';
const URL = process.argv[2] || 'http://localhost:4174/';
const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
const wait = (ms) => new Promise(r => setTimeout(r, ms));

await page.goto(URL, { waitUntil: 'networkidle0' });
await page.click('#btn-play');
await wait(500);

await page.evaluate(() => {
  const g = window.__re2;
  g.player.pos.set(6, 0, 10);
  g.player.yaw = 0; g.player.pitch = 0;
});
await wait(300);
console.log('target before E:', await page.evaluate(() => {
  const t = window.__re2;
  return JSON.stringify({
    locked: document.pointerLockElement !== null,
    pickupsNear: t.world.pickups.filter(p => !p.taken).map(p => p.type + '@' + p.pos.toArray().map(v => v.toFixed(1))).join(','),
  });
}));
// what does updateInteraction see?
await page.evaluate(() => { window.__dbgTarget = null; });
await page.keyboard.press('KeyE');
await wait(300);
console.log('after E:', await page.evaluate(() => {
  const g = window.__re2;
  return JSON.stringify({
    owned: g.weapons.defs.shotgun.owned, current: g.weapons.current,
    switchT: g.weapons.switchT, pending: g.weapons.pendingSwitch,
    takenShotgun: g.world.pickups.find(p => p.type === 'shotgun')?.taken,
  });
}));
await wait(800);
console.log('after 800ms:', await page.evaluate(() => {
  const g = window.__re2;
  return JSON.stringify({ owned: g.weapons.defs.shotgun.owned, current: g.weapons.current });
}));

// reload probe
await page.keyboard.press('Digit1');
await wait(600);
await page.evaluate(() => { window.__re2.weapons.defs.pistol.mag = 4; });
await page.keyboard.press('KeyR');
await wait(200);
console.log('reload started?', await page.evaluate(() => window.__re2.weapons.reloadT));
await wait(1500);
console.log('mag after reload:', await page.evaluate(() => window.__re2.weapons.defs.pistol.mag));

await browser.close();