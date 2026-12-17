import puppeteer from 'puppeteer';

const URL = process.argv[2] || 'http://localhost:4173/';
const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('console', (m) => {
  // ignore the container's audio-backend complaint (no sound device in CI)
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

// Teleport player + face a point; also calm zombies and top up HP so the
// test isn't disrupted by combat while idle.
async function faceTo(x, z, tx, tz) {
  await page.evaluate(({ x, z, tx, tz }) => {
    const g = window.__re2;
    g.player.pos.set(x, 0, z);
    g.player.yaw = Math.atan2(tx - x, tz - z);
    g.player.pitch = 0;
    g.player.hp = 100;
    for (const zb of g.zombies.list) {
      zb.pos.copy(zb.home);
      zb.state = 'wander';
      zb.walkTarget = null;
      zb.walkWait = 6;
      zb.hasLOS = false;
    }
  }, { x, z, tx, tz });
  await wait(250);
}

await page.goto(URL, { waitUntil: 'networkidle0' });
await page.click('#btn-play');
await wait(500);
// wait for pointer lock so the first interaction isn't dropped
for (let i = 0; i < 50 && !(await page.evaluate(() => !!document.pointerLockElement)); i++) await wait(100);
const officeDoorTarget = () => page.evaluate(() =>
  window.__re2.world.doors.find((d) => d.label === 'Office door').target);
check('game starts', await page.evaluate(() => window.__re2.state.running));

/* 1. Door open/close */
await faceTo(-0.4, 10.5, -1.5, 10.5);
await page.keyboard.press('KeyE'); await wait(300);
check('office door opens', await officeDoorTarget() === 1);
await page.keyboard.press('KeyE'); await wait(300);
check('office door closes', await officeDoorTarget() === 0);
await page.evaluate(() => {
  const g = window.__re2;
  g.world.toggleDoor(g.world.doors.find((d) => d.label === 'Office door'), true);
});

/* 2. Key pickup */
await faceTo(-5, 10.5, -6, 10.5);
await page.keyboard.press('KeyE'); await wait(250);
check('key picked up', await page.evaluate(() => window.__re2.flags.key === true));

/* 3. Shotgun pickup */
await faceTo(6, 10, 6, 11);
await page.keyboard.press('KeyE'); await wait(1500);
check('shotgun owned + equipped', await page.evaluate(() => {
  const g = window.__re2;
  return g.weapons.defs.shotgun.owned && g.weapons.current === 'shotgun';
}));

/* 4. First Aid Spray */
await page.evaluate(() => { window.__re2.player.hp = 40; });
await page.keyboard.press('KeyH'); await wait(250);
check('spray heals to full', await page.evaluate(() => window.__re2.player.hp === 100 && window.__re2.inv.spray === 0));

/* 5. Reload */
await page.keyboard.press('Digit1'); await wait(600);
await page.evaluate(() => { window.__re2.weapons.defs.pistol.mag = 4; });
await page.keyboard.press('KeyR'); await wait(3000);
check('pistol reload', await page.evaluate(() => window.__re2.weapons.defs.pistol.mag === 10));

/* 6. Zombie takes damage / dies */
await page.evaluate(() => { window.__re2.zombies.list[0].takeHit(500, 'head', {}); });
await wait(200);
check('zombie dies from headshot', await page.evaluate(() => !window.__re2.zombies.list[0].alive));

/* 7. Typewriter save */
await faceTo(0, 24.0, 0, 25.2);
await page.keyboard.press('KeyE'); await wait(300);
check('save written to localStorage', await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('re2rpd_save'));
  return s && s.flags.key === true && s.weapons.shotgun.owned === true;
}));

/* 8. Unlock main doors with key */
await faceTo(0, -6.8, 0, -8);
await page.keyboard.press('KeyE'); await wait(400);
check('main doors unlocked', await page.evaluate(() =>
  window.__re2.world.mainDoors.every(d => !d.locked && d.target === 1)));

/* 9. Victory by walking out */
await faceTo(0, -9.4, 0, -10.2);
await wait(600);
check('victory triggered', await page.evaluate(() => window.__re2.state.won));
check('victory overlay shown', await page.evaluate(() =>
  !document.getElementById('victory-overlay').classList.contains('hidden')));

/* 10. Game over + restart from checkpoint */
await page.click('#victory-overlay');
await wait(1200);
await page.click('#btn-play');
await wait(500);
await page.evaluate(() => { window.__re2.player.takeDamage(200); });
await wait(300);
check('game over shown', await page.evaluate(() =>
  window.__re2.state.over && !document.getElementById('gameover-overlay').classList.contains('hidden')));
await page.click('#gameover-overlay');
await wait(600);
const after = await page.evaluate(() => ({
  over: window.__re2.state.over,
  hp: window.__re2.player.hp,
  z: window.__re2.player.pos.z,
  zombies: window.__re2.zombies.aliveCount,
}));
check('restart restores checkpoint', after.over === false && after.hp === 100 && Math.abs(after.z + 3.75) < 0.01 && after.zombies === 5,
  JSON.stringify(after));

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
process.exit(failures || errors.length ? 1 : 0);