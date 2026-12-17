import puppeteer from 'puppeteer';
const URL = process.argv[2] || 'http://localhost:4175/';
const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror:', e.message));
const wait = (ms) => new Promise(r => setTimeout(r, ms));

const snap = () => page.evaluate(() => {
  const g = window.__re2;
  return {
    locked: document.pointerLockElement !== null,
    over: g.state.over, won: g.state.won, running: g.state.running,
    hp: g.player.hp, spray: g.inv.spray,
    owned: g.weapons.defs.shotgun.owned, current: g.weapons.current,
    mag: g.weapons.defs.pistol.mag, reserve: g.weapons.defs.pistol.reserve,
    reloadT: +g.weapons.reloadT.toFixed(2), switchT: +g.weapons.switchT.toFixed(2),
    pos: g.player.pos.toArray().map(v => +v.toFixed(2)),
  };
});

async function faceTo(x, z, tx, tz) {
  await page.evaluate(({ x, z, tx, tz }) => {
    const g = window.__re2;
    g.player.pos.set(x, 0, z);
    g.player.yaw = Math.atan2(tx - x, tz - z);
    g.player.pitch = 0;
    g.player.hp = 100;
    for (const zb of g.zombies.list) { zb.pos.copy(zb.home); zb.state = 'wander'; zb.walkTarget = null; zb.walkWait = 6; zb.hasLOS = false; }
  }, { x, z, tx, tz });
  await wait(250);
}

await page.goto(URL, { waitUntil: 'networkidle0' });
await page.click('#btn-play');
await wait(500);
console.log('start   ', JSON.stringify(await snap()));

await faceTo(-0.4, 10.5, -1.5, 10.5);
await page.keyboard.press('KeyE'); await wait(300);
console.log('door    ', JSON.stringify(await snap()));
await page.evaluate(() => window.__re2.world.toggleDoor(window.__re2.world.doors[0], true));

await faceTo(-5, 10.5, -6, 10.5);
await page.keyboard.press('KeyE'); await wait(250);
console.log('key     ', JSON.stringify(await snap()));

await faceTo(6, 10, 6, 11);
await page.keyboard.press('KeyE'); await wait(700);
console.log('shotgun ', JSON.stringify(await snap()));

await page.evaluate(() => { window.__re2.player.hp = 40; });
await page.keyboard.press('KeyH'); await wait(250);
console.log('spray   ', JSON.stringify(await snap()));

await page.keyboard.press('Digit1'); await wait(600);
await page.evaluate(() => { window.__re2.weapons.defs.pistol.mag = 4; });
await page.keyboard.press('KeyR'); await wait(200);
console.log('reload+ ', JSON.stringify(await snap()));
await wait(1500);
console.log('reload- ', JSON.stringify(await snap()));

await browser.close();