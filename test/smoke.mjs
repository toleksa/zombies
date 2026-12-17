import puppeteer from 'puppeteer';

const URL = process.argv[2] || 'http://localhost:4173/';

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });

const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('response', (r) => { if (r.status() === 404) errors.push('404: ' + r.url()); });

await page.goto(URL, { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 800));

// Start the game
await page.click('#btn-play');
await new Promise(r => setTimeout(r, 500));

const lockState = await page.evaluate(() => ({
  locked: document.pointerLockElement !== null,
  running: window.__re2?.state.running,
}));
console.log('after start:', JSON.stringify(lockState));

// If pointer lock didn't engage in headless, force it for the test
if (!lockState.locked) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'pointerLockElement', {
      get() { return window.__forcedLock ? document.querySelector('canvas') : null; },
      configurable: true,
    });
    window.__forcedLock = true;
    document.dispatchEvent(new Event('pointerlockchange'));
  });
  await new Promise(r => setTimeout(r, 300));
}

// Move forward, look around, fire
async function holdKey(code, ms) {
  await page.keyboard.down(code);
  await new Promise(r => setTimeout(r, ms));
  await page.keyboard.up(code);
}

await holdKey('KeyW', 1500);
await page.mouse.move(640, 360);
await page.evaluate(() => { for (let i = 0; i < 40; i++) document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); });
// mousemove events with movementX need direct dispatch
await page.evaluate(() => {
  for (let i = 0; i < 30; i++) {
    const e = new MouseEvent('mousemove');
    Object.defineProperty(e, 'movementX', { value: 8 });
    Object.defineProperty(e, 'movementY', { value: 0 });
    document.dispatchEvent(e);
  }
});
await new Promise(r => setTimeout(r, 200));

// Fire a few shots
for (let i = 0; i < 3; i++) {
  await page.mouse.down({ button: 'left' });
  await new Promise(r => setTimeout(r, 80));
  await page.mouse.up({ button: 'left' });
  await new Promise(r => setTimeout(r, 350));
}

// Aim mode
await page.mouse.down({ button: 'right' });
await new Promise(r => setTimeout(r, 600));
await page.mouse.up({ button: 'right' });

// Reload, switch weapons, dodge
await page.keyboard.press('KeyR');
await new Promise(r => setTimeout(r, 1500));
await page.keyboard.press('KeyQ');
await new Promise(r => setTimeout(r, 500));
await page.keyboard.press('Digit2');
await new Promise(r => setTimeout(r, 500));
await page.keyboard.down('KeyW');
await page.keyboard.down('ShiftLeft');
await new Promise(r => setTimeout(r, 100));
await page.keyboard.up('ShiftLeft');
await new Promise(r => setTimeout(r, 800));
await page.keyboard.up('KeyW');
await page.keyboard.press('Digit1');
await new Promise(r => setTimeout(r, 500));

// Inventory open/close
await page.keyboard.press('Tab');
await new Promise(r => setTimeout(r, 700));
await page.screenshot({ path: 'test/re2-inventory.png' });
await page.keyboard.press('Tab');
await new Promise(r => setTimeout(r, 300));

// Walk toward the hall zombie and interact around
await holdKey('KeyW', 2500);
await page.keyboard.press('KeyE');
await new Promise(r => setTimeout(r, 300));

const st = await page.evaluate(() => {
  const g = window.__re2;
  return {
    hp: g.player.hp, pos: g.player.pos.toArray().map(v => +v.toFixed(2)),
    zombiesAlive: g.zombies.aliveCount,
    weapon: g.weapons.current, mag: g.weapons.defs.pistol.mag, reserve: g.weapons.defs.pistol.reserve,
    running: g.state.running,
  };
});
console.log('game state:', JSON.stringify(st));

// Teleport near a pickup, face it, and interact (sanity: pickup logic path)
await page.evaluate(() => {
  const g = window.__re2;
  g.player.pos.set(4.3, 0, 0.6); // near reception ammo (item at 4.3, 0.9, -0.3)
  g.player.yaw = Math.PI;        // face -z toward the item
  g.player.pitch = 0;
});
await new Promise(r => setTimeout(r, 400));
await page.keyboard.press('KeyE');
await new Promise(r => setTimeout(r, 300));
const afterPickup = await page.evaluate(() => window.__re2.weapons.defs.pistol.reserve);
console.log('reserve after pickup attempt:', afterPickup);

await page.screenshot({ path: 'test/re2-gameplay.png' });

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
process.exit(errors.length ? 1 : 0);