// Focused regression test for issue #9: roll moved to SPACE, SHIFT runs
// (faster movement) and blocks shooting while running.
import puppeteer from 'puppeteer';

const URL = process.argv[2] || 'http://localhost:4191/';
const browser = await puppeteer.launch({
  headless: 'new',
  protocolTimeout: 300000,
  executablePath: process.env.CHROME_EXECUTABLE || undefined,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--disable-background-networking', '--disable-sync', '--no-first-run',
    '--disable-component-update', '--metrics-recording-only', '--renderer-process-limit=1'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/AudioContext/.test(m.text())) errors.push('console: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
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

// networkidle0 never resolves on newer headless chrome; use domcontentloaded
// and wait for the game hook instead.
for (let i = 0; i < 5; i++) {
  try { await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 }); break; } catch { await wait(1000); }
}
await page.waitForFunction(() => !!window.__re2, { timeout: 20000 });
await page.click('#btn-play');
await wait(500);
for (let i = 0; i < 50 && !(await page.evaluate(() => !!document.pointerLockElement)); i++) await wait(100);

// put the player somewhere open, facing +z, calm everything
await page.evaluate(() => {
  const g = window.__re2;
  g.player.pos.set(0, 0, 14);
  g.player.yaw = 0;
  g.player.pitch = 0;
  g.player.hp = 100;
  for (const zb of g.zombies.list) { zb.pos.copy(zb.home); zb.state = 'wander'; zb.walkTarget = null; zb.walkWait = 6; zb.hasLOS = false; }
});
await wait(300);

/* 1. SPACE triggers the dodge roll */
await page.keyboard.down('KeyW');
await page.keyboard.press('Space');
const rolled = await waitFor(() => window.__re2.player.dodgeT > 0.05, 4000);
check('space triggers dodge roll', rolled);
await waitFor(() => window.__re2.player.dodgeT <= 0, 6000);
await page.keyboard.up('KeyW');
await wait(300);

/* 2. SHIFT alone no longer rolls */
await page.evaluate(() => { window.__re2.player.dodgeCd = 0; });
await page.keyboard.down('KeyW');
await page.keyboard.down('ShiftLeft');
await wait(600);
const shiftRolled = await page.evaluate(() => window.__re2.player.dodgeT > 0.05);
check('shift does not roll', !shiftRolled);

/* 3. SHIFT running is faster than walking */
await page.keyboard.up('ShiftLeft');
await wait(250);
const walkDist = await page.evaluate(async () => {
  const g = window.__re2;
  const z0 = g.player.pos.z;
  await new Promise((res) => setTimeout(res, 1500));
  return { dist: Math.abs(g.player.pos.z - z0), wasRunning: g.player.running };
});
await page.evaluate(() => { window.__re2.player.pos.set(0, 0, 14); window.__re2.player.dodgeCd = 0; });
await wait(200);
await page.keyboard.down('ShiftLeft');
await wait(250);
const runDist = await page.evaluate(async () => {
  const g = window.__re2;
  const z0 = g.player.pos.z;
  await new Promise((res) => setTimeout(res, 1500));
  return { dist: Math.abs(g.player.pos.z - z0), wasRunning: g.player.running };
});
check('walking is not running', walkDist.wasRunning === false, JSON.stringify(walkDist));
check('running moves the player', runDist.wasRunning === true);
check('running is faster than walking', runDist.dist > walkDist.dist * 1.25,
  `walk=${walkDist.dist.toFixed(2)} run=${runDist.dist.toFixed(2)}`);
await page.keyboard.up('ShiftLeft');
await page.keyboard.up('KeyW');
await wait(400);

/* 4. Cannot shoot while running; can after release */
const shootBlocked = await page.evaluate(async () => {
  const g = window.__re2;
  g.player.pos.set(0, 0, 14);
  g.weapons.defs.pistol.mag = 10;
  g.weapons.cooldown = 0;
  g.input.keys.add('KeyW');
  g.input.keys.add('ShiftLeft');
  await new Promise((res) => setTimeout(res, 500));
  const running = g.player.running;
  g.input.lmbPressed = true;
  await new Promise((res) => setTimeout(res, 500));
  const magWhileRunning = g.weapons.defs.pistol.mag;
  g.input.keys.delete('ShiftLeft');
  await new Promise((res) => setTimeout(res, 500));
  g.weapons.cooldown = 0;
  g.input.lmbPressed = true;
  await new Promise((res) => setTimeout(res, 500));
  const magAfterRelease = g.weapons.defs.pistol.mag;
  g.input.keys.delete('KeyW');
  return { running, magWhileRunning, magAfterRelease };
});
check('player reports running while Shift+W held', shootBlocked.running === true, JSON.stringify(shootBlocked));
check('no shot while running', shootBlocked.magWhileRunning === 10, JSON.stringify(shootBlocked));
check('shot resumes after releasing Shift', shootBlocked.magAfterRelease === 9, JSON.stringify(shootBlocked));

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
process.exit(failures || errors.length ? 1 : 0);