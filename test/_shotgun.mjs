import puppeteer from 'puppeteer';
// Focused regression test for issue #7: shotgun pellets must damage zombies,
// with close-range hits stronger than long-range ones. Run against a preview
// server: node test/_shotgun.mjs http://localhost:4190/
// Set CHROME_TIGHT_PIDS=1 / CHROME_EXECUTABLE for constrained containers
// (same convention as test/functional.mjs).
const URL = process.argv[2] || 'http://localhost:4190/';
const tightPids = process.env.CHROME_TIGHT_PIDS === '1';
const b = await puppeteer.launch({
  headless: 'new',
  protocolTimeout: 300000,
  executablePath: process.env.CHROME_EXECUTABLE || undefined,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--disable-background-networking', '--disable-sync', '--no-first-run',
    '--disable-component-update', '--metrics-recording-only', '--renderer-process-limit=1',
    ...(tightPids ? ['--single-process', '--no-zygote', '--disable-dev-shm-usage'] : [])],
});
const p = await b.newPage();
p.on('pageerror', e => console.log('pageerror:', e.message));
const wait = ms => new Promise(r => setTimeout(r, ms));
await wait(1500);
for (let i = 0; i < 5; i++) { try { await p.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 }); break; } catch { await wait(1000); } }
await wait(2500);
await p.evaluate(() => document.getElementById('btn-play').click());
await wait(1200);

// equip shotgun with ammo
await p.evaluate(() => {
  const g = window.__re2;
  g.weapons.defs.shotgun.owned = true;
  g.weapons.defs.shotgun.mag = 6;
  g.weapons.switchTo('shotgun');
});
await wait(1200);

// wall-distance probe against level occluders (ray vs AABB), no camera needed
await p.evaluate(() => {
  window.__probe = (ox, oy, oz, dx, dy, dz) => {
    const g = window.__re2;
    const origin = { x: ox, y: oy, z: oz };
    const dir = { x: dx, y: dy, z: dz };
    let best = 40;
    for (const o of g.world.occluders) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      let tmin = 0.01, tmax = best, ok = true;
      for (const ax of ['x', 'y', 'z']) {
        const dv = dir[ax];
        const inv = 1 / (Math.abs(dv) < 1e-9 ? 1e-9 : dv);
        let t1 = (bb.min[ax] - origin[ax]) * inv;
        let t2 = (bb.max[ax] - origin[ax]) * inv;
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) { ok = false; break; }
      }
      if (ok && tmin < best) best = tmin;
    }
    return best;
  };
});

// find a pose with >=13m clear lane (corridor runs x:-1.5..1.5, z:4..20)
const spots = [
  { x: 0, z: 5.5, yaw: 0 }, { x: 0, z: 15, yaw: 0 }, { x: 0, z: 5.5, yaw: Math.PI },
  { x: 0, z: 15, yaw: Math.PI }, { x: -7.3, z: -3.75, yaw: 0 }, { x: 0, z: -2, yaw: 0 },
];
let lane = null;
for (const s of spots) {
  for (const dyaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const yaw = s.yaw + dyaw;
    const dist = await p.evaluate(({ s, yaw }) => {
      return window.__probe(s.x, 1.6, s.z, Math.sin(yaw), 0, Math.cos(yaw));
    }, { s, yaw });
    console.log('spot', s.x, s.z, 'yaw', yaw.toFixed(2), 'wallDist', dist.toFixed(2));
    if (dist >= 13) { lane = { ...s, yaw, dist }; break; }
  }
  if (lane) break;
}
if (!lane) { console.log('FAIL: no clear lane found'); await b.close(); process.exit(1); }
console.log('lane:', JSON.stringify(lane));

// pick a stable test zombie (big hp so it survives)
const zi = await p.evaluate(() => {
  const g = window.__re2;
  return g.zombies.list.findIndex(z => z.alive && !z.crawler);
});
console.log('test zombie index:', zi);

async function shoot(dist) {
  return p.evaluate(({ dist, zi, lane }) => {
    const g = window.__re2;
    g.player.pos.set(lane.x, 0, lane.z); g.player.yaw = lane.yaw; g.player.pitch = 0;
    return new Promise(resolve => {
      let n = 0;
      const tick = () => {
        n++;
        if (n < 3) { requestAnimationFrame(tick); return; }
        const { origin, dir } = g.player.getShotRay();
        const flat = dir.clone(); flat.y = 0; flat.normalize();
        const z = g.zombies.list[zi];
        z.hp = 500; z.alive = true;
        z.pos.set(origin.x + flat.x * dist, 0, origin.z + flat.z * dist);
        z.state = 'wander'; z.walkTarget = null;
        z.group.updateMatrixWorld(true);
        const hp0 = z.hp;
        const mag0 = g.weapons.defs.shotgun.mag;
        g.weapons.cooldown = 0;
        g.weapons.fire();
        resolve({ hp0, hp1: z.hp, delta: hp0 - z.hp, magFired: mag0 - g.weapons.defs.shotgun.mag });
      };
      requestAnimationFrame(tick);
    });
  }, { dist, zi, lane });
}

const close = await shoot(2.5);
console.log('close (2.5m):', JSON.stringify(close));
await wait(300);
const far = await shoot(10);
console.log('far (10m):', JSON.stringify(far));

const nan = await p.evaluate(() =>
  window.__re2.weapons.tracers.some(t => t.line.geometry.attributes.position.array.some(Number.isNaN)));
console.log('nanTracers:', nan);
await b.close();
const ok = close.delta > 0 && close.magFired === 1 && far.delta > 0 && far.magFired === 1 &&
  close.delta > far.delta && !nan;
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);