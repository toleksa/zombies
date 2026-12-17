import puppeteer from 'puppeteer';
// Focused regression test for issue #8: big key-locked doors lead to a boss
// chamber with a bigger, stronger zombie. Run against a static server:
//   node test/_boss.mjs http://localhost:4191/
// Set CHROME_TIGHT_PIDS=1 / CHROME_EXECUTABLE for constrained containers
// (same convention as test/functional.mjs).
const URL = process.argv[2] || 'http://localhost:4191/';
const tightPids = process.env.CHROME_TIGHT_PIDS === '1';
const browser = await puppeteer.launch({
  headless: 'new',
  protocolTimeout: 300000,
  executablePath: process.env.CHROME_EXECUTABLE || undefined,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--disable-background-networking', '--disable-sync', '--no-first-run',
    '--disable-component-update', '--metrics-recording-only', '--renderer-process-limit=1',
    ...(tightPids ? ['--single-process', '--no-zygote', '--disable-dev-shm-usage'] : [])],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error' && !/AudioContext/.test(m.text())) errors.push('console: ' + m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('response', (r) => { if (r.status() === 404) errors.push('404: ' + r.url()); });

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let failures = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'} — ${name}${extra ? ' ' + extra : ''}`);
  if (!cond) failures++;
}
async function waitFor(fn, ms = 10000, step = 150) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn)) return true;
    await wait(step);
  }
  return false;
}
async function pressEFor(fn, ms = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn)) return true;
    await page.keyboard.press('KeyE');
    await wait(250);
  }
  return page.evaluate(fn);
}

for (let i = 0; i < 5; i++) {
  try { await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 }); break; }
  catch { await wait(1000); }
}
await wait(1500);
await page.click('#btn-play');
await wait(500);
for (let i = 0; i < 50 && !(await page.evaluate(() => !!document.pointerLockElement)); i++) await wait(100);

// 1. Boss exists: bigger, stronger, waiting in the chamber behind the doors.
const bossInfo = await page.evaluate(() => {
  const b = window.__re2.zombies.boss;
  return b ? {
    isBoss: !!b.boss, hp: b.hp, maxHp: b.maxHp, alive: b.alive,
    scale: b.group.scale.x, z: b.pos.z, headY: b.headPos.y,
  } : null;
});
check('boss spawned in chamber', !!bossInfo && bossInfo.isBoss && bossInfo.alive
  && Math.abs(bossInfo.z - 30) < 1.5, JSON.stringify(bossInfo));
check('boss is bigger (scale 1.7)', !!bossInfo && Math.abs(bossInfo.scale - 1.7) < 0.01);
check('boss is stronger (520 HP, high head)', !!bossInfo && bossInfo.maxHp === 520 && bossInfo.hp === 520
  && bossInfo.headY > 2.4);

// 2. Big key-locked doors exist and block the way.
const doorsInfo = await page.evaluate(() => {
  const ds = window.__re2.world.bossDoors;
  return ds.map(d => ({
    locked: d.locked, isBoss: d.isBoss, big: d.panel.geometry.parameters.height === 3.0,
    angle: d.angle,
  }));
});
check('two big locked boss doors', doorsInfo.length === 2
  && doorsInfo.every(d => d.locked && d.isBoss && d.big), JSON.stringify(doorsInfo));

// 3. Without the key, E does not unlock them.
await page.evaluate(() => {
  const g = window.__re2;
  g.player.pos.set(-0.85, 0, 24.4);
  g.player.yaw = Math.atan2(-0.85 - -0.85, 27 - 24.4); // face north
  g.player.pitch = 0;
  g.player.hp = 100;
});
await wait(300);
await pressEFor(() => window.__re2.flags.key === true, 100); // no-op: key not set yet
check('boss doors locked without key', await page.evaluate(() =>
  window.__re2.world.bossDoors.every(d => d.locked)));

// 4. With the R.P.D. Key, E unlocks and opens them.
await page.evaluate(() => { window.__re2.flags.key = true; });
await wait(300);
const unlocked = await pressEFor(() => window.__re2.world.bossDoors.every(d => !d.locked && d.target === 1));
check('boss doors unlock with key', unlocked);
const opened = await waitFor(() => window.__re2.world.bossDoors.every(d => d.angle > 0.8), 12000);
check('boss doors swing open', opened);

// 5. Boss takes damage (body 1x, head crit 2.5x).
const dmg = await page.evaluate(() => {
  const b = window.__re2.zombies.boss;
  b.takeHit(100, 'body', {});
  const afterBody = b.hp;
  b.takeHit(50, 'head', {});
  return { afterBody, afterHead: b.hp };
});
check('boss damage: body -100, head crit -125', dmg.afterBody === 420 && dmg.afterHead === 295,
  JSON.stringify(dmg));

// 6. Boss HP bar appears when the player is near the boss.
await page.evaluate(() => {
  const g = window.__re2;
  g.player.pos.set(0, 0, 28.5);
  g.player.yaw = Math.PI;
  g.player.hp = 100;
});
await wait(600);
check('boss HP bar visible near boss', await page.evaluate(() =>
  document.getElementById('boss-bar').classList.contains('on')));
await wait(600);
await page.evaluate(() => { window.__re2.player.pos.set(-7.3, 0, -3.75); });
await wait(600);
check('boss HP bar hidden far from boss', await page.evaluate(() =>
  !document.getElementById('boss-bar').classList.contains('on')));

console.log('errors:', errors.length ? errors.join(' | ') : 'none');
await browser.close();
process.exit(failures === 0 && errors.length === 0 ? 0 : 1);