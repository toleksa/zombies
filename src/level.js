import * as THREE from 'three';
import * as audio from './audio.js';

export const WALL_H = 3.2;
const DOOR_H = 2.6;
const BIG_DOOR_H = 3.0;
const WALL_T = 0.24;

/* ---------- procedural textures ---------- */
function noiseTexture(base, speckle, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  const img = g.getImageData(0, 0, size, size); const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * speckle;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function floorTexture() {
  const size = 256;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#1b211c'; g.fillRect(0, 0, size, size);
  const half = size / 2;
  g.fillStyle = '#181d19'; g.fillRect(0, 0, half, half); g.fillRect(half, half, half, half);
  g.strokeStyle = '#101411'; g.lineWidth = 3;
  g.strokeRect(0, 0, size, size);
  g.beginPath(); g.moveTo(half, 0); g.lineTo(half, size); g.moveTo(0, half); g.lineTo(size, half); g.stroke();
  const img = g.getImageData(0, 0, size, size); const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 14;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------- materials ---------- */
const floorTex = floorTexture(); floorTex.repeat.set(10, 19);
const wallTex = noiseTexture('#28322b', 20); wallTex.repeat.set(4, 1.5);
const wallTex2 = noiseTexture('#232c26', 20); wallTex2.repeat.set(4, 1.5);

const M = {
  floor: new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.92 }),
  wall: new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }),
  wall2: new THREE.MeshStandardMaterial({ map: wallTex2, roughness: 0.95 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0x141a16, roughness: 1 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x3a2f23, roughness: 0.85 }),
  woodDark: new THREE.MeshStandardMaterial({ color: 0x28211a, roughness: 0.85 }),
  door: new THREE.MeshStandardMaterial({ color: 0x3c3226, roughness: 0.8 }),
  bigDoor: new THREE.MeshStandardMaterial({ color: 0x3a4147, roughness: 0.5, metalness: 0.6 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x4a5158, roughness: 0.6, metalness: 0.4 }),
  paper: new THREE.MeshStandardMaterial({ color: 0xc9cec2, roughness: 1 }),
  skin: new THREE.MeshStandardMaterial({ color: 0x8a9070, roughness: 1 }),
  blood: new THREE.MeshStandardMaterial({ color: 0x2e0808, roughness: 1, transparent: true, opacity: 0.85 }),
};

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

export function buildLevel(scene) {
  const colliders = [];   // AABBs {minX,maxX,minZ,maxZ,active}
  const occluders = [];   // meshes blocking camera + zombie line of sight
  const doors = [];
  const pickups = [];
  const lights = [];
  const zombieSpawns = [];

  const addCollider = (x1, z1, x2, z2) => {
    colliders.push({
      minX: Math.min(x1, x2), maxX: Math.max(x1, x2),
      minZ: Math.min(z1, z2), maxZ: Math.max(z1, z2), active: true,
    });
  };

  /* floor + ceiling */
  const floor = new THREE.Mesh(new THREE.BoxGeometry(22, 0.1, 38), M.floor);
  floor.position.set(0, -0.05, 8); scene.add(floor);
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(22, 0.1, 38), M.ceiling);
  ceiling.position.set(0, WALL_H + 0.05, 8); scene.add(ceiling);
  occluders.push(ceiling);

  /* walls: wall(x1,z1,x2,z2) axis-aligned; noCollide skips the AABB (used above door gaps) */
  function wall(x1, z1, x2, z2, mat = M.wall, noCollide = false) {
    const horizontal = z1 === z2;
    const len = horizontal ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    const w = horizontal ? len + WALL_T : WALL_T;
    const d = horizontal ? WALL_T : len + WALL_T;
    const m = box(w, WALL_H, d, mat, cx, WALL_H / 2, cz);
    scene.add(m); occluders.push(m);
    if (!noCollide) addCollider(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2);
    return m;
  }
  function lintel(x1, z1, x2, z2, top = DOOR_H) {
    const horizontal = z1 === z2;
    const len = horizontal ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
    const w = horizontal ? len : WALL_T;
    const d = horizontal ? WALL_T : len;
    const h = WALL_H - top;
    const m = box(w, h, d, M.wall2, cx, top + h / 2, cz);
    scene.add(m); occluders.push(m);
  }

  /* ---------------- Entrance Hall  x:-6..6  z:-8..4 ---------------- */
  wall(-6, -8, -1.25, -8, M.wall);           // south, left of entrance
  wall(1.25, -8, 6, -8, M.wall);             // south, right of entrance
  lintel(-1.25, -8, 1.25, -8);
  wall(-6, 4, -1.5, 4, M.wall);              // north, left of corridor
  wall(1.5, 4, 6, 4, M.wall);                // north, right of corridor
  lintel(-1.5, 4, 1.5, 4);
  wall(-6, -8, -6, -4.5, M.wall2);           // west, before lobby door
  lintel(-6, -4.5, -6, -3);
  wall(-6, -3, -6, 4, M.wall2);              // west, after lobby door
  wall(6, -8, 6, 4, M.wall2);                // east

  /* ---------------- Corridor  x:-1.5..1.5  z:4..20 ---------------- */
  wall(-1.5, 4, -1.5, 9.75, M.wall2);        // west corridor, before office A door
  wall(-1.5, 11.25, -1.5, 20, M.wall2);      // west corridor, after office A door
  lintel(-1.5, 9.75, -1.5, 11.25);
  wall(1.5, 4, 1.5, 9.75, M.wall2);          // east corridor, before office B door
  wall(1.5, 11.25, 1.5, 20, M.wall2);        // east corridor, after office B door
  lintel(1.5, 9.75, 1.5, 11.25);

  /* ---------------- Office A (west)  x:-9..-1.5  z:7..14 ---------------- */
  wall(-9, 7, -9, 14, M.wall);
  wall(-9, 7, -1.5, 7, M.wall);
  wall(-9, 14, -1.5, 14, M.wall);

  /* ---------------- Office B (east)  x:1.5..9  z:7..14 ---------------- */
  wall(9, 7, 9, 14, M.wall);
  wall(1.5, 7, 9, 7, M.wall);
  wall(1.5, 14, 9, 14, M.wall);

  /* ---------------- Save Room (north)  x:-4..4  z:20..26 ---------------- */
  wall(-4, 20, -1.5, 20, M.wall2);
  wall(1.5, 20, 4, 20, M.wall2);
  lintel(-1.5, 20, 1.5, 20);
  wall(-4, 20, -4, 26, M.wall2);
  wall(4, 20, 4, 26, M.wall2);
  /* north wall of the save room = south wall of the boss chamber, with a big
     key-locked double door in the middle (issue #8) */
  wall(-4, 26, -1.7, 26, M.wall2);
  wall(1.7, 26, 4, 26, M.wall2);
  lintel(-1.7, 26, 1.7, 26, BIG_DOOR_H);

  /* ---------------- Boss chamber (far north)  x:-4..4  z:26..33 ---------------- */
  const bossFloor = new THREE.Mesh(new THREE.BoxGeometry(8.48, 0.1, 6.0), M.floor);
  bossFloor.position.set(0, -0.05, 30); scene.add(bossFloor);
  const bossCeil = new THREE.Mesh(new THREE.BoxGeometry(8.48, 0.1, 6.0), M.ceiling);
  bossCeil.position.set(0, WALL_H + 0.05, 30); scene.add(bossCeil);
  occluders.push(bossCeil);
  wall(-4, 26, -4, 33, M.wall2);
  wall(4, 26, 4, 33, M.wall2);
  wall(-4, 33, 4, 33, M.wall2);

  /* ---------------- Safe lobby room (west of the hall)  x:-11..-6  z:-7..-2 ---------------- */
  wall(-11, -7, -6, -7, M.wall);
  wall(-11, -2, -6, -2, M.wall);
  wall(-11, -7, -11, -2, M.wall);

  /* ---------------- Entrance porch (victory alcove) ---------------- */
  const porchFloor = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.1, 2.6), M.floor);
  porchFloor.position.set(0, -0.05, -9.3); scene.add(porchFloor);
  wall(-2.2, -8, -2.2, -10.4, M.wall2);
  wall(2.2, -8, 2.2, -10.4, M.wall2);
  wall(-2.2, -10.4, 2.2, -10.4, M.wall2);
  const porchCeil = box(4.6, 0.1, 2.6, M.ceiling, 0, WALL_H + 0.05, -9.3); scene.add(porchCeil);

  /* ---------------- Doors ---------------- */
  function makeDoor(o) {
    const { x, z, axis, width, dir = 1, swingDir = 1, locked = false, label = 'Door', isMain = false, noAuto = false, big = false, isBoss = false } = o;
    const h = big ? BIG_DOOR_H : DOOR_H;
    const t = big ? 0.14 : 0.08;
    const mat = big ? M.bigDoor : M.door;
    const margin = big ? 0.17 : 0.13;
    const group = new THREE.Group(); group.position.set(x, 0, z); scene.add(group);
    const pivot = new THREE.Group(); group.add(pivot);
    const panel = axis === 'x'
      ? box(width, h, t, mat, dir * width / 2, h / 2, 0)
      : box(t, h, width, mat, 0, h / 2, dir * width / 2);
    pivot.add(panel);
    if (big) {
      // steel cross-braces + wheel handle instead of a knob
      for (const fy of [0.3, 0.7]) {
        const brace = axis === 'x'
          ? box(width * 0.94, 0.14, t + 0.04, M.metal, dir * width / 2, h * fy, 0)
          : box(t + 0.04, 0.14, width * 0.94, M.metal, 0, h * fy, dir * width / 2);
        pivot.add(brace);
      }
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.032, 8, 18), M.metal);
      wheel.position.set(dir * (width - 0.5), h * 0.5, t / 2 + 0.04);
      pivot.add(wheel);
    } else {
      const knob = axis === 'x'
        ? box(0.12, 0.05, 0.05, M.metal, dir * (width - 0.18), DOOR_H * 0.5, 0.07)
        : box(0.05, 0.05, 0.12, M.metal, 0.07, DOOR_H * 0.5, dir * (width - 0.18));
      pivot.add(knob);
    }
    const c = axis === 'x'
      ? { minX: Math.min(x, x + dir * width), maxX: Math.max(x, x + dir * width), minZ: z - margin, maxZ: z + margin }
      : { minX: x - margin, maxX: x + margin, minZ: Math.min(z, z + dir * width), maxZ: Math.max(z, z + dir * width) };
    colliders.push(c);
    occluders.push(panel);
    const door = {
      group, pivot, panel, collider: c, locked, label, isMain, isBoss, noAuto,
      angle: 0, target: 0, swingDir,
      center: new THREE.Vector3(
        x + (axis === 'x' ? dir * width / 2 : 0), big ? 1.5 : 1.2,
        z + (axis === 'z' ? dir * width / 2 : 0)),
    };
    doors.push(door);
    return door;
  }

  makeDoor({ x: -6, z: -4.5, axis: 'z', width: 1.5, dir: 1, swingDir: 1, label: 'Lobby door', noAuto: true });
  makeDoor({ x: -1.5, z: 9.75, axis: 'z', width: 1.5, dir: 1, swingDir: -1, label: 'Office door' });
  makeDoor({ x: 1.5, z: 9.75, axis: 'z', width: 1.5, dir: 1, swingDir: 1, label: 'SWT room door' });
  const mainL = makeDoor({ x: -1.25, z: -8, axis: 'x', width: 1.25, dir: 1, swingDir: 1, locked: true, label: 'Entrance doors', isMain: true });
  const mainR = makeDoor({ x: 1.25, z: -8, axis: 'x', width: 1.25, dir: -1, swingDir: -1, locked: true, label: 'Entrance doors', isMain: true });
  const bossL = makeDoor({ x: -1.7, z: 26, axis: 'x', width: 1.7, dir: 1, swingDir: -1, locked: true, label: 'Heavy doors', isBoss: true, big: true });
  const bossR = makeDoor({ x: 1.7, z: 26, axis: 'x', width: 1.7, dir: -1, swingDir: 1, locked: true, label: 'Heavy doors', isBoss: true, big: true });

  function toggleDoor(door, forceOpen = false) {
    if (forceOpen) door.target = 1;
    else door.target = door.target > 0.5 ? 0 : 1;
    audio.doorCreak();
  }
  function unlockMainDoors() {
    mainL.locked = false; mainR.locked = false;
    mainL.target = 1; mainR.target = 1;
    audio.unlock();
  }
  function unlockBossDoors() {
    bossL.locked = false; bossR.locked = false;
    bossL.target = 1; bossR.target = 1;
    audio.unlock();
  }
  function updateDoors(dt) {
    for (const d of doors) {
      if (d.angle !== d.target) {
        d.angle += (d.target - d.angle) * Math.min(1, dt * 3.5);
        if (Math.abs(d.angle - d.target) < 0.01) d.angle = d.target;
      }
      d.pivot.rotation.y = d.angle * d.swingDir * Math.PI / 2 * 0.96;
      d.collider.active = d.angle < 0.5;
    }
  }

  /* ---------------- Lighting ---------------- */
  scene.add(new THREE.HemisphereLight(0x2c3a30, 0x050706, 0.55));
  scene.add(new THREE.AmbientLight(0x223028, 0.4));

  function addLight(x, y, z, color, intensity, mode) {
    const light = new THREE.PointLight(color, intensity, 17, 1.8);
    light.position.set(x, y, z); scene.add(light);
    const fixtureMat = new THREE.MeshStandardMaterial({
      color: 0x202420, emissive: color, emissiveIntensity: 0.9, roughness: 1,
    });
    const fixture = box(1.1, 0.08, 0.35, fixtureMat, x, WALL_H - 0.06, z);
    scene.add(fixture);
    lights.push({ light, fixtureMat, base: intensity, mode, timer: Math.random() * 2, flickering: false });
  }

  addLight(0, 2.95, -2, 0xd6e6d2, 46, 'flicker');       // hall
  addLight(-8.5, 2.7, -4.5, 0xd8c9a4, 30, 'steady');     // lobby (warm, safe)
  addLight(0, 2.95, 7.5, 0xcfe0d0, 30, 'heavy');        // corridor S
  addLight(0, 2.95, 16.5, 0xcfe0d0, 30, 'heavy');       // corridor N
  addLight(-5.5, 2.95, 10.5, 0xd2e2cc, 22, 'steady');   // office A
  addLight(5.5, 2.95, 10.5, 0xd2e2cc, 22, 'flicker');   // office B
  addLight(0, 2.95, 23, 0xd8e6c8, 34, 'steady');        // save room
  addLight(0, 2.7, -9.2, 0xbfd0c0, 10, 'heavy');        // porch
  addLight(0, 2.95, 29.5, 0xd9a98c, 30, 'flicker');     // boss chamber (sickly warm)

  function updateLights(dt) {
    for (const L of lights) {
      let k = 1;
      if (L.mode !== 'steady') {
        L.timer -= dt;
        if (L.timer <= 0) {
          if (L.flickering) {
            L.flickering = false;
            L.timer = L.mode === 'heavy' ? 0.15 + Math.random() * 0.7 : 0.6 + Math.random() * 2.8;
          } else {
            L.flickering = Math.random() < (L.mode === 'heavy' ? 0.65 : 0.3);
            L.timer = L.flickering ? 0.05 + Math.random() * 0.22 : 0.1 + Math.random() * 0.25;
          }
        }
        if (L.flickering) k = Math.random() < 0.5 ? 0.12 + Math.random() * 0.25 : 0.75 + Math.random() * 0.4;
      }
      L.light.intensity = L.base * k;
      L.fixtureMat.emissiveIntensity = 0.15 + 0.85 * k;
    }
  }

  /* ---------------- Props ---------------- */
  function desk(x, z, w, d, mat = M.wood) {
    const m = box(w, 0.78, d, mat, x, 0.39, z); scene.add(m);
    const top = box(w + 0.08, 0.05, d + 0.08, M.woodDark, x, 0.8, z); scene.add(top);
    addCollider(x - w / 2 - 0.04, z - d / 2 - 0.04, x + w / 2 + 0.04, z + d / 2 + 0.04);
    occluders.push(m);
  }
  function chair(x, z) {
    const seat = box(0.44, 0.06, 0.44, M.woodDark, x, 0.45, z); scene.add(seat);
    const back = box(0.44, 0.5, 0.06, M.woodDark, x, 0.72, z - 0.19); scene.add(back);
    const leg = box(0.08, 0.45, 0.08, M.metal, x, 0.22, z); scene.add(leg);
    addCollider(x - 0.24, z - 0.24, x + 0.24, z + 0.24);
  }
  function shelf(x, z, w = 1.6) {
    const m = box(w, 2.0, 0.4, M.woodDark, x, 1.0, z); scene.add(m);
    for (let i = 0; i < 3; i++) {
      const books = box(w * 0.8, 0.28, 0.3, M.wood, x, 0.45 + i * 0.6, z); scene.add(books);
    }
    addCollider(x - w / 2, z - 0.22, x + w / 2, z + 0.22);
    occluders.push(m);
  }
  function cabinet(x, z) {
    const m = box(0.6, 1.3, 0.5, M.metal, x, 0.65, z); scene.add(m);
    addCollider(x - 0.32, z - 0.27, x + 0.32, z + 0.27);
    occluders.push(m);
  }
  function locker(x, z) {
    const m = box(0.55, 1.9, 0.5, new THREE.MeshStandardMaterial({ color: 0x33413a, roughness: 0.7, metalness: 0.3 }), x, 0.95, z);
    scene.add(m);
    addCollider(x - 0.3, z - 0.28, x + 0.3, z + 0.28);
    occluders.push(m);
  }
  function blood(x, z, r = 0.45) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 12), M.blood);
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.005, z); scene.add(m);
  }
  function papers(x, z, n = 3) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.3), M.paper);
      m.rotation.x = -Math.PI / 2; m.rotation.z = Math.random() * Math.PI;
      m.position.set(x + (Math.random() - 0.5) * 0.8, 0.006, z + (Math.random() - 0.5) * 0.8);
      scene.add(m);
    }
  }
  function corpse(x, z, rotY = 0, shirt = 0x39424e) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY;
    const cloth = new THREE.MeshStandardMaterial({ color: shirt, roughness: 1 });
    const torso = box(0.52, 0.2, 1.35, cloth, 0, 0.12, 0); g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), M.skin);
    head.position.set(0, 0.16, 0.8); g.add(head);
    const armL = box(0.14, 0.12, 0.7, cloth, -0.36, 0.08, 0.25); armL.rotation.y = 0.5; g.add(armL);
    const armR = box(0.14, 0.12, 0.7, cloth, 0.36, 0.08, 0.2); armR.rotation.y = -0.3; g.add(armR);
    scene.add(g);
    blood(x, z, 0.7);
    addCollider(x - 0.7, z - 0.7, x + 0.7, z + 0.7);
  }

  /* Lobby dressing — cozy safe room */
  const couchMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 0.95 });
  scene.add(box(0.62, 0.32, 1.7, couchMat, -10.45, 0.28, -4.5));    // couch seat
  scene.add(box(0.16, 0.78, 1.7, couchMat, -10.8, 0.55, -4.5));     // couch back
  scene.add(box(0.62, 0.26, 0.16, couchMat, -10.45, 0.53, -3.7));   // armrest N
  scene.add(box(0.62, 0.26, 0.16, couchMat, -10.45, 0.53, -5.3));   // armrest S
  addCollider(-10.92, -5.45, -10.0, -3.55);
  scene.add(box(2.0, 0.02, 1.6,
    new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 1 }), -9.4, 0.011, -4.5)); // rug
  desk(-7.2, -2.55, 0.62, 0.5, M.woodDark);                          // side table
  scene.add(box(0.04, 0.32, 0.04, M.metal, -7.2, 0.98, -2.55));      // lamp pole
  scene.add(box(0.2, 0.14, 0.2,
    new THREE.MeshStandardMaterial({ color: 0x6b5a3a, emissive: 0xd8c9a4, emissiveIntensity: 0.8, roughness: 0.9 }),
    -7.2, 1.2, -2.55));                                              // lamp shade
  scene.add(box(0.24, 0.26, 0.24,
    new THREE.MeshStandardMaterial({ color: 0x5a3428, roughness: 0.95 }), -6.45, 0.13, -5.55)); // plant pot
  scene.add(box(0.3, 0.34, 0.3,
    new THREE.MeshStandardMaterial({ color: 0x2c4028, roughness: 1 }), -6.45, 0.42, -5.55));    // plant
  addCollider(-6.65, -5.75, -6.25, -5.35);
  const paintFrame = box(0.78, 0.58, 0.04, M.woodDark, -7.1, 1.85, -2.15); scene.add(paintFrame);
  scene.add(box(0.66, 0.46, 0.05,
    new THREE.MeshStandardMaterial({ color: 0x1e2a22, roughness: 1 }), -7.1, 1.85, -2.16));
  papers(-6.7, -3.1, 2);

  /* Entrance hall dressing */
  desk(3.6, 0.2, 2.6, 1.1);                    // reception desk
  desk(4.9, -1.4, 1.1, 1.1);                   // reception return
  const monitor = box(0.5, 0.4, 0.1, M.metal, 3.2, 1.05, 0.2); scene.add(monitor);
  const monitorScreen = box(0.42, 0.3, 0.02, new THREE.MeshStandardMaterial({ color: 0x0a120c, emissive: 0x1d3a26, emissiveIntensity: 0.7 }), 3.2, 1.05, 0.14); scene.add(monitorScreen);
  chair(3.6, 1.4);
  chair(-4.5, -6.5); chair(-3.6, -6.5);        // hall benches-ish chairs
  const bench = box(2.2, 0.45, 0.5, M.woodDark, -4.05, 0.22, -6.5); scene.add(bench);
  addCollider(-5.2, -6.8, -2.9, -6.2);
  cabinet(-5.5, -3); cabinet(-5.5, -1.8);      // filing cabinets
  corpse(1.8, -3.5, 2.4, 0x2f3a4a);            // dead officer in hall
  papers(1.5, -2.6); blood(1.8, -3.0, 0.5);
  papers(-2, 2);

  /* Corridor dressing */
  const bench2 = box(0.5, 0.45, 2.0, M.woodDark, -1.1, 0.22, 15.5); scene.add(bench2);
  addCollider(-1.4, 14.4, -0.8, 16.6);
  papers(0.4, 12.5); blood(0.2, 17.5, 0.4);
  locker(-1.1, 6);

  /* Office A — the key office */
  desk(-6, 10.5, 1.7, 0.9);                    // desk holding the RPD key
  chair(-6, 11.6);
  shelf(-8.6, 12.5, 1.8);
  cabinet(-8.5, 8);
  corpse(-4.3, 12.2, -1.1, 0x4a3b2c);          // corpse with the key nearby
  papers(-5.5, 11.5); blood(-4.3, 12.2, 0.5);
  const boardA = box(1.4, 0.9, 0.05, new THREE.MeshStandardMaterial({ color: 0x2a3328, roughness: 1 }), -5.2, 1.9, 13.85); scene.add(boardA);

  /* Office B — SWT room with the shotgun */
  desk(6, 11, 1.8, 0.95);                      // shotgun desk
  chair(6, 12.1);
  desk(4.6, 8.3, 1.1, 0.7);                    // side table (shells)
  locker(8.5, 8); locker(8.5, 9);
  shelf(3, 13.6, 1.6);
  cabinet(8.5, 13.2);
  blood(4.2, 10.2, 0.5); papers(4.5, 10.8);
  const boardB = box(1.4, 0.9, 0.05, new THREE.MeshStandardMaterial({ color: 0x332a2a, roughness: 1 }), 5.2, 1.9, 7.15); scene.add(boardB);

  /* Save room */
  desk(0, 25.2, 1.9, 0.9);                     // typewriter desk
  chair(0, 24.2);
  /* typewriter */
  const twBase = box(0.42, 0.14, 0.3, new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.5, metalness: 0.4 }), 0, 0.9, 25.2); scene.add(twBase);
  const twPaper = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.36), M.paper);
  twPaper.rotation.x = -1.1; twPaper.position.set(0, 1.06, 25.32); scene.add(twPaper);
  const twLever = box(0.04, 0.04, 0.22, M.metal, 0.24, 0.95, 25.2); scene.add(twLever);
  const crate = box(0.8, 0.6, 0.8, M.wood, -3.2, 0.3, 21.2); scene.add(crate);
  addCollider(-3.6, 20.8, -2.8, 21.6);
  const shelfSR = box(1.6, 1.6, 0.4, M.woodDark, 3.3, 0.8, 25.6); scene.add(shelfSR);
  addCollider(2.5, 25.35, 4.1, 25.85);

  /* Boss chamber dressing */
  const crateBB = box(0.9, 0.7, 0.9, M.wood, -3.0, 0.35, 31.7); scene.add(crateBB);
  addCollider(-3.45, 31.25, -2.55, 32.15);
  const crateBC = box(0.7, 0.55, 0.7, M.woodDark, 3.0, 0.275, 30.6); scene.add(crateBC);
  addCollider(2.65, 30.25, 3.35, 30.95);
  blood(0.5, 29.3, 0.85);
  blood(-1.3, 31.9, 0.55);
  corpse(2.1, 32.5, 0.7, 0x4a3a3a);
  const chain = box(0.045, 1.5, 0.045, M.metal, -0.9, WALL_H - 0.75, 30.9); scene.add(chain);
  const chain2 = box(0.045, 1.1, 0.045, M.metal, 1.4, WALL_H - 0.55, 28.6); scene.add(chain2);

  /* ---------------- Pickups ---------------- */
  function pickupMesh(type) {
    const g = new THREE.Group();
    const glow = (mat) => { mat.emissiveIntensity = 0.45; return mat; };
    if (type === 'key') {
      const gold = glow(new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.4, metalness: 0.7 }));
      const shaft = box(0.03, 0.03, 0.16, gold, 0, 0, 0); g.add(shaft);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.015, 6, 10), gold);
      ring.position.z = -0.09; g.add(ring);
      const tooth = box(0.05, 0.02, 0.03, gold, 0.03, 0, 0.06); g.add(tooth);
    } else if (type === 'shotgun') {
      const wood = new THREE.MeshStandardMaterial({ color: 0x4a3620, roughness: 0.7 });
      const steel = glow(new THREE.MeshStandardMaterial({ color: 0x33383d, roughness: 0.4, metalness: 0.6 }));
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 8), steel);
      barrel.rotation.z = Math.PI / 2; barrel.position.x = 0.15; g.add(barrel);
      const stock = box(0.32, 0.07, 0.06, wood, -0.35, -0.02, 0); g.add(stock);
      const pump = box(0.16, 0.05, 0.05, wood, 0.18, -0.045, 0); g.add(pump);
    } else if (type === 'shells') {
      const red = glow(new THREE.MeshStandardMaterial({ color: 0x7a1f1a, roughness: 0.8 }));
      const brass = new THREE.MeshStandardMaterial({ color: 0xb08d3e, roughness: 0.4, metalness: 0.6 });
      for (let i = 0; i < 3; i++) {
        const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.07, 8), i === 0 ? red : brass);
        shell.rotation.z = Math.PI / 2; shell.rotation.y = Math.random();
        shell.position.set((i - 1) * 0.05, 0.02, (Math.random() - 0.5) * 0.05);
        g.add(shell);
      }
    } else if (type === 'pistolAmmo') {
      const brass = glow(new THREE.MeshStandardMaterial({ color: 0xb08d3e, roughness: 0.4, metalness: 0.6 }));
      for (let i = 0; i < 4; i++) {
        const round = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.06, 8), brass);
        round.rotation.z = Math.PI / 2; round.rotation.y = Math.random() * Math.PI;
        round.position.set((Math.random() - 0.5) * 0.1, 0.02, (Math.random() - 0.5) * 0.1);
        g.add(round);
      }
    } else if (type === 'spray') {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 10),
        glow(new THREE.MeshStandardMaterial({ color: 0xd8dcd4, roughness: 0.5 })));
      g.add(can);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.05, 10),
        new THREE.MeshStandardMaterial({ color: 0x8a1f1f, roughness: 0.6 }));
      cap.position.y = 0.13; g.add(cap);
    } else if (type === 'ribbon') {
      const boxM = glow(new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.6 }));
      g.add(box(0.14, 0.06, 0.1, boxM, 0, 0, 0));
      const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 8),
        new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.9 }));
      spool.position.y = 0.05; g.add(spool);
    }
    return g;
  }

  function addPickup(type, x, y, z) {
    const mesh = pickupMesh(type);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    pickups.push({ type, mesh, pos: new THREE.Vector3(x, y, z), taken: false, phase: Math.random() * 6 });
  }

  addPickup('key', -6, 0.92, 10.5);             // on the office A desk
  addPickup('shotgun', 6, 0.95, 11);            // SWT room desk
  addPickup('shells', 4.6, 0.9, 8.3);           // office B side table
  addPickup('shells', -3.2, 0.68, 21.2);        // save room crate
  addPickup('pistolAmmo', 4.3, 0.9, -0.3);      // reception desk
  addPickup('pistolAmmo', 7.9, 0.1, 12.6);      // office B floor corner
  addPickup('spray', -8.5, 1.42, 8);            // office A cabinet top
  addPickup('spray', 3.3, 1.72, 25.6);          // save room shelf
  addPickup('ribbon', 3.6, 0.9, -1.4);          // reception return (flavor)

  /* typewriter interactable */
  const typewriter = {
    pos: new THREE.Vector3(0, 1.0, 25.2),
    interactPos: new THREE.Vector3(0, 0, 24.2),
    radius: 1.9,
    label: 'Typewriter',
  };

  /* zombie spawns */
  zombieSpawns.push({ pos: new THREE.Vector3(-3, 0, -1), crawler: false });
  zombieSpawns.push({ pos: new THREE.Vector3(2.5, 0, 1.5), crawler: false });
  zombieSpawns.push({ pos: new THREE.Vector3(0.3, 0, 14), crawler: true });
  zombieSpawns.push({ pos: new THREE.Vector3(5, 0, 9.5), crawler: false });
  zombieSpawns.push({ pos: new THREE.Vector3(0.5, 0, 22.5), crawler: false });

  /* the boss waits behind the heavy doors (issue #8) */
  const bossSpawn = { pos: new THREE.Vector3(0, 0, 30) };

  const playerSpawn = { pos: new THREE.Vector3(-7.3, 0, -3.75), yaw: Math.PI / 2 };

  function updatePickups(t) {
    for (const p of pickups) {
      if (p.taken) continue;
      p.mesh.rotation.y = t * 0.8 + p.phase;
      p.mesh.position.y = p.pos.y + Math.sin(t * 1.6 + p.phase) * 0.02;
    }
  }

  return {
    colliders, occluders, doors, pickups, lights,
    toggleDoor, unlockMainDoors, unlockBossDoors, updateDoors, updateLights, updatePickups,
    mainDoors: [mainL, mainR],
    bossDoors: [bossL, bossR],
    bossSpawn,
    typewriter, zombieSpawns, playerSpawn,
  };
}