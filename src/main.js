import * as THREE from 'three';
import { buildLevel } from './level.js';
import { Player } from './player.js';
import { Weapons } from './weapons.js';
import { ZombieManager } from './zombies.js';
import { loadZombieModel } from './zombieModel.js';
import { createUI } from './ui.js';
import * as audio from './audio.js';

/* ---------------- renderer / scene ---------------- */
const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x060a08);
scene.fog = new THREE.Fog(0x060a08, 5, 26);

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 60);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

/* ---------------- world ---------------- */
const world = buildLevel(scene);
const ui = createUI();
const player = new Player(scene, world, camera, ui);
const weapons = new Weapons(player, world, null, ui);
const zombies = new ZombieManager(scene, world);
weapons.zombies = zombies;
weapons.attach(scene);
zombies.spawnAll(world.zombieSpawns);
if (world.bossSpawn) zombies.spawnBoss(world.bossSpawn.pos);
// swap the procedural bodies for the baked model once it loads; on failure
// the blocky fallback stays in place.
loadZombieModel()
  .then((tpl) => zombies.upgrade(tpl))
  .catch(() => {});
weapons.refreshHud();
ui.setHealth(player.hp, player.maxHp);

/* ---------------- game state ---------------- */
const SAVE_KEY = 're2rpd_save';
const state = { running: false, over: false, won: false };
let invOpen = false;
let locked = false;
const flags = { key: false, saved: false, safeOpen: false, bossOpen: false };
const inv = { spray: 1, ribbon: 0 };
const lobbyDoor = world.doors.find((d) => d.label === 'Lobby door');

/* ---------------- input ---------------- */
const input = { keys: new Set(), lmb: false, rmb: false, lmbPressed: false, spacePressed: false };
const tmpDir = new THREE.Vector3();

document.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('keydown', (e) => {
  input.keys.add(e.code);
  if (e.code === 'Tab') e.preventDefault();
  if (!state.running || state.over || state.won) return;

  if (e.code === 'Space') { e.preventDefault(); input.spacePressed = true; }

  if (e.code === 'Tab' || e.code === 'KeyI') { toggleInventory(); return; }
  if (invOpen) return;

  if (e.code === 'KeyE') interact();
  if (e.code === 'KeyR') weapons.startReload();
  if (e.code === 'KeyQ') weapons.cycle(1);
  if (e.code === 'KeyC') {
    const right = player.toggleShoulder();
    ui.popup(`Camera shoulder: ${right ? 'right' : 'left'}`);
  }
  if (e.code === 'Digit1') weapons.switchTo('pistol');
  if (e.code === 'Digit2') weapons.switchTo('knife');
  if (e.code === 'Digit3') weapons.switchTo('shotgun');
  if (e.code === 'KeyH') useSpray();
});
document.addEventListener('keyup', (e) => input.keys.delete(e.code));

document.addEventListener('mousedown', (e) => {
  if (!locked || !state.running || state.over || state.won || invOpen) return;
  if (e.button === 0) { input.lmb = true; input.lmbPressed = true; }
  if (e.button === 2) input.rmb = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) input.lmb = false;
  if (e.button === 2) input.rmb = false;
});
document.addEventListener('mousemove', (e) => {
  if (!locked || !state.running || invOpen || state.over || state.won) return;
  player.look(e.movementX, e.movementY);
});

/* ---------------- pointer lock / overlays ---------------- */
const startOverlay = document.getElementById('start-overlay');
const pauseOverlay = document.getElementById('pause-overlay');
const gameoverOverlay = document.getElementById('gameover-overlay');
const victoryOverlay = document.getElementById('victory-overlay');

function requestLock() {
  renderer.domElement.requestPointerLock();
}

document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  if (!locked && state.running && !state.over && !state.won && !invOpen) {
    pauseOverlay.classList.remove('hidden');
  } else {
    pauseOverlay.classList.add('hidden');
  }
});

pauseOverlay.addEventListener('click', () => { audio.initAudio(); requestLock(); });
renderer.domElement.addEventListener('click', () => {
  if (state.running && !locked && !state.over && !state.won) requestLock();
});

/* ---------------- start / continue ---------------- */
function loadSave() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
}
function applySave(s) {
  if (!s) return;
  if (s.inv) { inv.spray = s.inv.spray ?? 1; inv.ribbon = s.inv.ribbon ?? 0; }
  if (s.flags) {
    flags.key = !!s.flags.key; flags.saved = !!s.flags.saved;
    flags.safeOpen = !!s.flags.safeOpen; flags.bossOpen = !!s.flags.bossOpen;
  }
  if (flags.bossOpen) world.unlockBossDoors();
  weapons.restore(s.weapons);
  player.hp = s.hp ?? 100;
  if (s.shoulder === 1 || s.shoulder === -1) player.shoulderSide = s.shoulder;
  weapons.refreshHud();
  ui.setHealth(player.hp, player.maxHp);
}

const saved = loadSave();
if (saved) document.getElementById('btn-continue').classList.remove('hidden');

document.getElementById('btn-play').addEventListener('click', () => {
  audio.initAudio();
  localStorage.removeItem(SAVE_KEY);
  beginGame(false);
});
document.getElementById('btn-continue').addEventListener('click', () => {
  audio.initAudio();
  beginGame(true);
});

function beginGame(useSave) {
  startOverlay.classList.add('hidden');
  state.running = true;
  if (useSave) applySave(loadSave());
  requestLock();
}

/* ---------------- inventory ---------------- */
function renderInventory() {
  ui.renderInventory(
    {
      pistol: { mag: weapons.defs.pistol.mag, reserve: weapons.defs.pistol.reserve },
      shotgun: { owned: weapons.defs.shotgun.owned, mag: weapons.defs.shotgun.mag, reserve: weapons.defs.shotgun.reserve },
      current: weapons.current,
      spray: inv.spray,
      key: flags.key,
      ribbon: inv.ribbon,
    },
    (action) => {
      audio.clickUI();
      if (action.startsWith('equip:')) weapons.switchTo(action.slice(6));
      if (action === 'spray') useSpray();
      renderInventory();
    }
  );
}
function toggleInventory() {
  invOpen = !invOpen;
  if (invOpen) { ui.showInventory(); renderInventory(); }
  else ui.hideInventory();
}

function useSpray() {
  if (inv.spray <= 0 || !player.alive || player.hp >= player.maxHp) return;
  inv.spray--;
  player.hp = player.maxHp;
  audio.sprayUse();
  ui.popup('First Aid Spray used — health restored');
  ui.setHealth(player.hp, player.maxHp);
  if (invOpen) renderInventory();
}

/* ---------------- interaction ---------------- */
let currentTarget = null;

function updateInteraction() {
  currentTarget = null;
  let bestD = Infinity;
  const p = player.pos;
  camera.getWorldDirection(tmpDir);

  const consider = (pos, radius, kind, data, label) => {
    const dx = pos.x - p.x, dz = pos.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > radius || d >= bestD) return;
    let dot = 0;
    if (d > 0.05) dot = (dx / d) * tmpDir.x + (dz / d) * tmpDir.z;
    if (dot < 0.05) return;
    bestD = d;
    currentTarget = { kind, data, label };
  };

  for (const door of world.doors) {
    let label;
    if (door.locked) {
      label = door.isMain
        ? (flags.key ? '[E] Unlock entrance doors' : 'Locked — requires the R.P.D. Key')
        : door.isBoss
          ? (flags.key ? '[E] Unlock heavy doors' : 'Locked — heavy doors, requires the R.P.D. Key')
          : `${door.label} — locked`;
    } else {
      label = `[E] ${door.target > 0.5 ? 'Close' : 'Open'} ${door.isMain ? 'entrance doors' : door.isBoss ? 'heavy doors' : door.label.toLowerCase()}`;
    }
    consider(door.center, 1.9, 'door', door, label);
  }

  for (const p2 of world.pickups) {
    if (p2.taken) continue;
    const names = {
      key: 'R.P.D. Key', shotgun: 'Shotgun', shells: 'Shotgun Shells',
      pistolAmmo: 'Pistol Ammo', spray: 'First Aid Spray', ribbon: 'Ink Ribbon',
    };
    consider(p2.pos, 1.5, 'pickup', p2, `[E] Take ${names[p2.type]}`);
  }

  const tw = world.typewriter;
  consider(tw.interactPos, tw.radius, 'typewriter', tw, '[E] Save — typewriter & ink ribbon');

  ui.prompt(currentTarget ? currentTarget.label : '');
}

function interact() {
  const t = currentTarget;
  if (!t) return;
  if (t.kind === 'door') {
    const door = t.data;
    if (door.locked) {
      if (door.isMain && flags.key) {
        world.unlockMainDoors();
        ui.popup('The entrance doors are unlocked!');
      } else if (door.isBoss && flags.key) {
        world.unlockBossDoors();
        flags.bossOpen = true;
        ui.popup('The heavy doors grind open…');
      } else {
        ui.popup('Locked.');
      }
    } else {
      world.toggleDoor(door);
    }
  } else if (t.kind === 'pickup') {
    applyPickup(t.data);
  } else if (t.kind === 'typewriter') {
    audio.typewriter();
    saveGame();
    flags.saved = true;
    ui.popup('Progress saved.');
  }
}

function applyPickup(p) {
  p.taken = true;
  scene.remove(p.mesh);
  audio.pickup();
  switch (p.type) {
    case 'key': flags.key = true; ui.popup('Got: R.P.D. Key'); break;
    case 'shotgun': weapons.giveShotgun(); ui.popup('Got: Shotgun'); break;
    case 'shells': weapons.addShells(4); ui.popup('Got: Shotgun Shells ×4'); break;
    case 'pistolAmmo': weapons.addPistolAmmo(10); ui.popup('Got: Pistol Ammo ×10'); break;
    case 'spray': inv.spray++; ui.popup('Got: First Aid Spray'); break;
    case 'ribbon': inv.ribbon++; ui.popup('Got: Ink Ribbon'); break;
  }
  weapons.refreshHud();
  if (invOpen) renderInventory();
}

/* ---------------- save ---------------- */
function saveGame() {
  localStorage.setItem(SAVE_KEY, JSON.stringify({
    inv: { spray: inv.spray, ribbon: inv.ribbon },
    flags: { key: flags.key, saved: flags.saved, safeOpen: flags.safeOpen, bossOpen: flags.bossOpen },
    weapons: weapons.snapshot(),
    hp: player.hp,
    shoulder: player.shoulderSide,
  }));
}

/* ---------------- death & victory ---------------- */
player.onDeath = () => {
  state.over = true;
  gameoverOverlay.classList.remove('hidden');
  document.exitPointerLock();
  ui.prompt('');
};

gameoverOverlay.addEventListener('click', () => {
  // Restart from checkpoint: restore last save if one exists, otherwise keep current gear.
  const s = loadSave();
  applySave(s);
  player.reset();
  if (!s) player.hp = player.maxHp;
  zombies.resetAll();
  weapons.refreshHud();
  ui.setHealth(player.hp, player.maxHp);
  gameoverOverlay.classList.add('hidden');
  state.over = false;
  requestLock();
});

function checkVictory() {
  if (state.won || !player.alive) return;
  const doorsOpen = world.mainDoors.every((d) => d.angle > 0.8);
  if (doorsOpen && player.pos.z < -8.9 && Math.abs(player.pos.x) < 1.6) {
    state.won = true;
    victoryOverlay.classList.remove('hidden');
    document.exitPointerLock();
    ui.prompt('');
    audio.unlock();
  }
}

victoryOverlay.addEventListener('click', () => window.location.reload());

/* ---------------- heartbeat at low HP ---------------- */
let hbT = 0;
function updateHeartbeat(dt) {
  if (player.hp >= 35 || !player.alive) return;
  hbT -= dt;
  if (hbT <= 0) {
    hbT = 0.5 + (player.hp / 35) * 0.55;
    audio.heartbeat();
  }
}

/* ---------------- main loop ---------------- */
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.1, clock.getDelta());
  const t = clock.elapsedTime;

  ui.stepEffects(dt);

  const simulate = state.running && locked && !state.over && !state.won && !invOpen;

  if (simulate) {
    player.aiming = input.rmb && player.alive;
    ui.setCrosshair(player.aiming);

    weapons.update(dt, input);
    player.update(dt, input);
    // Zombies stay dormant until the player first opens the safe-room door.
    if (lobbyDoor && lobbyDoor.target > 0.5) flags.safeOpen = true;
    zombies.awake = flags.safeOpen;
    zombies.update(dt, player);
    world.updateDoors(dt);
    world.updatePickups(t);
    weapons.updateTracers(dt);
    updateInteraction();
    checkVictory();
    ui.setHealth(player.hp, player.maxHp);
    const boss = zombies.boss;
    ui.setBossHp(boss && boss.alive && player.pos.distanceTo(boss.pos) < 22
      ? boss.hp / boss.maxHp : -1);
    updateHeartbeat(dt);
  }

  world.updateLights(dt);

  if (invOpen) ui.drawEkg(player.hp, dt);

  // clear edge-triggered inputs
  input.lmbPressed = false;
  input.spacePressed = false;

  renderer.render(scene, camera);
}

animate();

// Debug/testing hook
window.__re2 = { state, flags, inv, player, weapons, zombies, world, input, ui, camera };