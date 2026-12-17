import puppeteer from 'puppeteer';

const URL = process.argv[2] || 'http://localhost:4173/';
// Set CHROME_TIGHT_PIDS=1 in constrained containers (low pids cgroup limit)
// to run chrome in single-process mode and avoid thread exhaustion.
// Optionally set CHROME_EXECUTABLE to a wrapper (e.g. taskset-pinned chrome).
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
// Poll a page condition until true (or timeout). Animations run on clamped dt,
// so fixed waits are unreliable when the renderer is slow (CI / software GL).
async function waitFor(fn, ms = 10000, step = 150) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn)) return true;
    await wait(step);
  }
  return false;
}
// Press E repeatedly until a page condition holds. interact() acts on the
// per-frame currentTarget, so a press can land before the camera/pose sync
// under slow frames; retrying makes the interaction steps deterministic.
async function pressEFor(fn, ms = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn)) return true;
    await page.keyboard.press('KeyE');
    await wait(250);
  }
  return page.evaluate(fn);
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

// networkidle0 never resolves on newer headless chrome; use domcontentloaded
// and wait for the game hook instead.
for (let i = 0; i < 5; i++) {
  try { await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 }); break; } catch { await wait(1000); }
}
await page.waitForFunction(() => !!window.__re2, { timeout: 20000 });
await page.click('#btn-play');
await wait(500);
// wait for pointer lock so the first interaction isn't dropped
for (let i = 0; i < 50 && !(await page.evaluate(() => !!document.pointerLockElement)); i++) await wait(100);
const officeDoorTarget = () => page.evaluate(() =>
  window.__re2.world.doors.find((d) => d.label === 'Office door').target);
check('game starts', await page.evaluate(() => window.__re2.state.running));

/* 1. Door open/close */
await faceTo(-0.4, 10.5, -1.5, 10.5);
await pressEFor(() => window.__re2.world.doors.find((d) => d.label === 'Office door').target === 1);
check('office door opens', await officeDoorTarget() === 1);
await pressEFor(() => window.__re2.world.doors.find((d) => d.label === 'Office door').target === 0);
check('office door closes', await officeDoorTarget() === 0);
await page.evaluate(() => {
  const g = window.__re2;
  g.world.toggleDoor(g.world.doors.find((d) => d.label === 'Office door'), true);
});

/* 2. Key pickup */
await faceTo(-5, 10.5, -6, 10.5);
await pressEFor(() => window.__re2.flags.key === true);
check('key picked up', await page.evaluate(() => window.__re2.flags.key === true));

/* 3. Shotgun pickup */
await faceTo(6, 10, 6, 11);
await pressEFor(() => {
  const g = window.__re2;
  return g.weapons.defs.shotgun.owned && g.weapons.current === 'shotgun';
});
check('shotgun owned + equipped', await page.evaluate(() => {
  const g = window.__re2;
  return g.weapons.defs.shotgun.owned && g.weapons.current === 'shotgun';
}));

/* 4. First Aid Spray */
await page.evaluate(() => { window.__re2.player.hp = 40; });
await page.keyboard.press('KeyH'); await wait(250);
check('spray heals to full', await page.evaluate(() => window.__re2.player.hp === 100 && window.__re2.inv.spray === 0));

/* 5. Reload */
await page.keyboard.press('Digit1');
// wait for the switch animation to finish (startReload bails while switchT > 0)
await waitFor(() => {
  const g = window.__re2;
  return g.weapons.current === 'pistol' && g.weapons.switchT <= 0;
});
await page.evaluate(() => { window.__re2.weapons.defs.pistol.mag = 4; });
await page.keyboard.press('KeyR');
// software-GL CI can drop to a few fps; game time (dt clamped) then runs
// slower than wall clock, so give the 1.3s reload a generous budget
const reloaded = await waitFor(() => window.__re2.weapons.defs.pistol.mag === 10, 25000);
check('pistol reload', reloaded);

/* 6. Zombie takes damage / dies */
await page.evaluate(() => { window.__re2.zombies.list[0].takeHit(500, 'head', {}); });
await wait(200);
check('zombie dies from headshot', await page.evaluate(() => !window.__re2.zombies.list[0].alive));

/* 7. Typewriter save */
await faceTo(0, 24.0, 0, 25.2);
await pressEFor(() => {
  const s = JSON.parse(localStorage.getItem('re2rpd_save') || 'null');
  return !!(s && s.flags.key === true && s.weapons.shotgun.owned === true);
});
check('save written to localStorage', await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('re2rpd_save'));
  return s && s.flags.key === true && s.weapons.shotgun.owned === true;
}));

/* 8. Unlock main doors with key */
await faceTo(0, -6.8, 0, -8);
await pressEFor(() => window.__re2.world.mainDoors.every(d => !d.locked && d.target === 1));
check('main doors unlocked', await page.evaluate(() =>
  window.__re2.world.mainDoors.every(d => !d.locked && d.target === 1)));

/* 9. Victory by walking out */
await faceTo(0, -9.4, 0, -10.2);
// victory needs the door swing animation to progress (angle > 0.8)
await waitFor(() => window.__re2.world.mainDoors.every(d => d.angle > 0.8), 12000);
await wait(400);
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
  // boss zombie is spawned at init and never dies with the lobby pack, so
  // count only non-boss zombies for the checkpoint-restore expectation
  zombies: window.__re2.zombies.list.filter((z) => !z.boss && z.alive).length,
}));
check('restart restores checkpoint', after.over === false && after.hp === 100 && Math.abs(after.z + 3.75) < 0.01 && after.zombies === 5,
  JSON.stringify(after));

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
process.exit(failures || errors.length ? 1 : 0);