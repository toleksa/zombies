import * as THREE from 'three';
import { collideCircle } from './collision.js';
import * as audio from './audio.js';

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

class Zombie {
  constructor(scene, world, pos, opts = {}) {
    this.scene = scene;
    this.world = world;
    this.home = pos.clone();
    this.crawler = !!opts.crawler;
    this.boss = !!opts.boss;
    this.maxHp = this.boss ? 520 : 100;
    this.hp = this.maxHp;
    this.alive = true;
    this.state = 'wander';
    this.walkTarget = null;
    this.walkWait = 1 + Math.random() * 3;
    this.hasLOS = false;
    this.losT = Math.random() * 0.25;
    this.lostTimer = 0;
    this.staggerT = 0;
    this.attackCd = 0;
    this.windup = 0;
    this.groanT = 3 + Math.random() * 8;
    this.walkT = Math.random() * 10;
    this.fallT = 0;
    this.fallDir = Math.random() < 0.5 ? 1 : -1;
    this.speed = this.boss ? 1.05 : this.crawler ? 1.0 + Math.random() * 0.3 : 0.8 + Math.random() * 0.4;
    this.chaseSpeed = this.boss ? 2.3 : this.crawler ? 1.6 : 2.05;
    this.radius = this.boss ? 0.5 : 0.35;
    this.model = opts.model || null;
    this.build();
    this.group.position.copy(pos);
    this.group.rotation.y = Math.random() * Math.PI * 2;
  }

  build() {
    const g = new THREE.Group();
    const s = this.crawler ? 0.72 : 1;
    this.mats = [];
    this.flashMat = null;

    if (this.model) {
      // baked high-quality model: clone the normalized template
      this.torso = new THREE.Group();
      g.add(this.torso);
      const clone = this.model.clone(true);
      let mesh = null;
      clone.traverse((o) => {
        if (!o.isMesh) return;
        o.material = o.material.clone();
        if (!this.flashMat) this.flashMat = o.material;
        o.userData.zombie = this;
        if (!mesh) mesh = o;
      });
      this.modelMesh = mesh;
      this.torso.scale.setScalar(s);
      this.torso.add(clone);
      this.hasRig = false;
    } else {
      // procedural blocky fallback
      this.hasRig = true;
      const skin = new THREE.MeshStandardMaterial({ color: this.boss ? 0x9a7a5c : 0x8a9070, roughness: 1 });
      const cloth = new THREE.MeshStandardMaterial({ color: this.boss ? 0x46322a : this.crawler ? 0x4a4436 : 0x39424e, roughness: 1 });
      const dark = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 1 });
      this.mats = [skin, cloth, dark];

      const B = (w, h, d, mat, x, y, z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w * s, h * s, d * s), mat);
        m.position.set(x * s, y * s, z * s);
        return m;
      };

      this.legL = B(0.16, 0.85, 0.18, dark, -0.11, 0.425, 0);
      this.legR = B(0.16, 0.85, 0.18, dark, 0.11, 0.425, 0);
      this.legL.userData.part = 'legs'; this.legL.userData.zombie = this;
      g.add(this.legL); g.add(this.legR);

      this.torso = B(0.44, 0.62, 0.26, cloth, 0, 1.16, 0);
      this.torso.userData.part = 'body'; this.torso.userData.zombie = this;
      g.add(this.torso);

      this.head = B(0.22, 0.24, 0.22, skin, 0, 1.6, 0);
      this.head.userData.part = 'head'; this.head.userData.zombie = this;
      g.add(this.head);
      // dirty hair patch
      const hair = B(0.23, 0.08, 0.23, dark, 0, 1.72, 0); g.add(hair);

      this.armLP = new THREE.Group(); this.armLP.position.set(-0.29 * s, 1.42 * s, 0); g.add(this.armLP);
      this.armRP = new THREE.Group(); this.armRP.position.set(0.29 * s, 1.42 * s, 0); g.add(this.armRP);
      const armL = B(0.12, 0.58, 0.14, cloth, 0, -0.29, 0); this.armLP.add(armL);
      const armR = B(0.12, 0.58, 0.14, cloth, 0, -0.29, 0); this.armRP.add(armR);
      if (this.crawler) {
        this.armLP.rotation.x = -0.9; this.armRP.rotation.x = -0.9;
      }
    }

    // blob shadow
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.42 * s, 12),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 })
    );
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.012;
    g.add(shadow);

    this.group = g;
    if (this.boss) {
      // bigger, stronger: scale the whole body up and add smoldering eyes
      g.scale.setScalar(1.7);
      const eyeMat = new THREE.MeshStandardMaterial({
        color: 0x1a0500, emissive: 0xff4422, emissiveIntensity: 1.8, roughness: 0.5,
      });
      if (this.hasRig) {
        const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.032, 0.02), eyeMat);
        eyeL.position.set(-0.052, 0.035, 0.112);
        const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.032, 0.02), eyeMat);
        eyeR.position.set(0.052, 0.035, 0.112);
        this.head.add(eyeL); this.head.add(eyeR);
      } else {
        this.addBossEyes(this.torso.children[0], eyeMat);
      }
    }
    this.scene.add(g);
    this.hitMeshes = this.hasRig ? [this.head, this.torso, this.legL] : [this.modelMesh];
  }

  // glow the boss eyes at the baked model's eye anchors (exported as empties)
  addBossEyes(clone, eyeMat) {
    const el = clone.getObjectByName('eyeL');
    const er = clone.getObjectByName('eyeR');
    if (!el || !er) return;
    for (const e of [el, er]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), eyeMat);
      m.position.copy(e.position);
      e.parent.add(m);
    }
  }

  // the baked mesh has no per-part nodes: derive the hit part from local height
  partAt(hit) {
    const local = this.torso.worldToLocal(hit.point.clone());
    const h = local.y / 1.8;
    if (h > 0.82) return 'head';
    if (h < 0.38) return 'legs';
    return 'body';
  }

  get pos() { return this.group.position; }
  get headPos() {
    const mul = this.boss ? 1.7 : this.crawler ? 0.72 : 1;
    return tmp2.copy(this.group.position).setY(1.5 * mul);
  }

  reset() {
    this.hp = this.maxHp; this.alive = true; this.state = 'wander';
    this.staggerT = 0; this.attackCd = 0; this.windup = 0; this.fallT = 0;
    this.walkTarget = null; this.walkWait = 1 + Math.random() * 3; this.lostTimer = 0;
    this.group.position.copy(this.home);
    this.group.rotation.set(0, Math.random() * Math.PI * 2, 0);
    this.group.visible = true;
  }

  checkLOS(player) {
    // NOTE: must not touch the shared `tmp`/`tmp2` temps — update() keeps the
    // chase direction in `tmp` across this call (issue #6: clobbering it made
    // chasing zombies drift upward and move in the wrong direction).
    const from = this.headPos.clone();
    const to = new THREE.Vector3(player.pos.x, 1.55, player.pos.z);
    const dir = to.sub(from);
    const dist = dir.length();
    dir.normalize();
    const ray = new THREE.Raycaster(from, dir, 0.2, dist - 0.3);
    const hits = ray.intersectObjects(this.world.occluders, false);
    return hits.length === 0;
  }

  tryOpenDoors() {
    for (const d of this.world.doors) {
      if (d.locked || d.noAuto || d.target > 0.5) continue;
      if (tmp.copy(d.center).setY(0).distanceTo(tmp2.copy(this.pos).setY(0)) < 1.25) {
        this.world.toggleDoor(d, true);
      }
    }
  }

  takeHit(dmg, part, opts = {}) {
    if (!this.alive) return false;
    const crit = part === 'head';
    this.hp -= crit ? dmg * 2.5 : dmg;
    audio.zombieHit();
    // flash the hit part (baked model: single cloned material per zombie)
    const mat = this.flashMat ||
      (part === 'head' ? this.mats[0] : (part === 'legs' ? this.mats[2] : this.mats[1]));
    const orig = mat.emissive ? mat.emissive.getHex() : 0;
    mat.emissive.setHex(0x661111);
    setTimeout(() => { if (mat.emissive) mat.emissive.setHex(orig); }, 140);
    // knockback (the boss barely flinches)
    this.pos.x += (Math.random() - 0.5) * (this.boss ? 0.025 : 0.08);
    // stagger (the boss resists it)
    let chance = opts.forceStun ? 1 : crit ? 0.85 : part === 'legs' ? 0.55 : 0.28;
    if (this.boss) chance *= 0.35;
    if (Math.random() < chance) {
      this.staggerT = (opts.forceStun ? 2.4 : 1.2) * (this.boss ? 0.5 : 1);
      this.windup = 0;
    }
    if (this.hp <= 0) { this.die(); return true; }
    return false;
  }

  die() {
    this.alive = false;
    this.state = 'dead';
    this.fallT = 0;
    audio.zombieDie(this.pos.distanceTo(new THREE.Vector3()));
  }

  update(dt, player, others, awake = true) {
    if (!this.alive) { this.animateFall(dt); return; }

    // occasional groan
    this.groanT -= dt;
    if (this.groanT <= 0) {
      this.groanT = 5 + Math.random() * 7;
      const d = this.pos.distanceTo(player.pos);
      if (d < 16) audio.groan(d, this.crawler);
    }

    if (this.staggerT > 0) {
      this.staggerT -= dt;
      // wobble in place
      this.group.rotation.z = Math.sin(this.staggerT * 12) * 0.14;
      this.torso.rotation.x = -0.25;
      return;
    }
    this.group.rotation.z *= 0.9;
    this.torso.rotation.x *= 0.9;

    const toP = tmp.copy(player.pos).setY(0).sub(tmp2.copy(this.pos).setY(0));
    const dist = toP.length();

    // line of sight (throttled); ignored entirely while the manager is asleep
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.25;
      this.hasLOS = awake && player.alive && dist < 14 && this.checkLOS(player);
    }

    if (player.alive && this.hasLOS && dist < 13) {
      this.state = 'chase';
      this.lostTimer = 3.5;
    } else if (this.state === 'chase') {
      this.lostTimer -= dt;
      if (this.lostTimer <= 0) this.state = 'wander';
    }

    let moveDir = null;
    let speed = this.speed;

    if (this.state === 'chase') {
      if (this.windup > 0) {
        this.windup -= dt;
        if (this.windup <= 0) this.strike(player, dist);
        moveDir = null;
      } else if (dist < (this.boss ? 2.1 : 1.55)) {
        // in range: swipe
        this.attackCd -= dt;
        if (this.attackCd <= 0) {
          this.windup = 0.35;
          this.attackCd = this.boss ? 1.9 : 1.5;
          audio.groan(Math.max(1, dist), this.crawler);
        }
        moveDir = null;
      } else {
        moveDir = toP.clone().normalize();
        this.tryOpenDoors();
      }
    } else {
      // wander around home
      if (this.walkTarget) {
        moveDir = tmp.copy(this.walkTarget).setY(0).sub(tmp2.copy(this.pos).setY(0));
        if (moveDir.length() < 0.3) { this.walkTarget = null; this.walkWait = 1.5 + Math.random() * 3.5; moveDir = null; }
        else moveDir.normalize();
      } else {
        this.walkWait -= dt;
        if (this.walkWait <= 0) {
          this.walkTarget = new THREE.Vector3(
            this.home.x + (Math.random() - 0.5) * 5,
            0,
            this.home.z + (Math.random() - 0.5) * 5
          );
        }
      }
    }

    // move + collide
    if (moveDir && this.windup <= 0) {
      speed = this.state === 'chase' ? this.chaseSpeed : this.speed;
      this.pos.addScaledVector(moveDir, speed * dt);
      collideCircle(this.pos, this.radius, this.world.colliders);
      // face movement direction
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      let dy = targetYaw - this.group.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      this.group.rotation.y += dy * Math.min(1, dt * 6);
      this.walkT += dt * speed * 3.2;
    }

    // separation from other zombies
    for (const o of others) {
      if (o === this || !o.alive) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 0.55 * 0.55 && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        this.pos.x += (dx / d) * (0.55 - d) * 0.5;
        this.pos.z += (dz / d) * (0.55 - d) * 0.5;
      }
    }

    this.animate(dt, !!moveDir && this.state === 'chase');
  }

  strike(player, dist) {
    // arms slam down
    if (dist < (this.boss ? 2.6 : 1.95) && player.alive) {
      player.takeDamage(this.boss ? 38 + Math.floor(Math.random() * 14) : 25 + Math.floor(Math.random() * 11));
    }
  }

  animate(dt, chasing) {
    if (!this.hasRig) { this.animateModel(chasing); return; }
    const swing = Math.sin(this.walkT) * (chasing ? 0.55 : 0.3);
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    if (!this.crawler) {
      if (this.windup > 0) {
        const k = 1 - this.windup / 0.35;
        this.armRP.rotation.x = -2.3 * k;
        this.armLP.rotation.x = -2.0 * k;
      } else if (chasing) {
        // arms reaching forward
        this.armRP.rotation.x = -1.15 + Math.sin(this.walkT * 1.3) * 0.15;
        this.armLP.rotation.x = -1.05 - Math.sin(this.walkT * 1.3) * 0.15;
        this.torso.rotation.x = 0.18;
      } else {
        this.armRP.rotation.x = Math.sin(this.walkT) * 0.25;
        this.armLP.rotation.x = -Math.sin(this.walkT) * 0.25;
        this.torso.rotation.x = 0.06;
      }
    } else {
      // crawler shuffle
      this.legL.rotation.x = Math.sin(this.walkT * 1.7) * 0.4;
      this.legR.rotation.x = -Math.sin(this.walkT * 1.7) * 0.4;
      this.armRP.rotation.x = -0.9 + Math.sin(this.walkT * 1.7) * 0.3;
      this.armLP.rotation.x = -0.9 - Math.sin(this.walkT * 1.7) * 0.3;
    }
  }

  // static baked model: hunch / bob / sway instead of limb-rig animation
  animateModel(chasing) {
    const t = this.walkT;
    if (this.windup > 0) {
      const k = 1 - this.windup / 0.35;
      this.torso.rotation.x = -0.32 * k;
      this.torso.rotation.z = 0.1 * k;
      this.torso.position.y = 0;
    } else if (chasing) {
      const base = this.crawler ? 0.42 : 0.16;
      this.torso.rotation.x = base + Math.sin(t * 1.3) * 0.035;
      this.torso.rotation.z = Math.sin(t * 0.65) * 0.06;
      this.torso.position.y = Math.abs(Math.sin(t)) * (this.crawler ? 0.02 : 0.028);
    } else {
      this.torso.rotation.x = this.crawler ? 0.4 : 0.06;
      this.torso.rotation.z = Math.sin(t * 0.5) * 0.045;
      this.torso.position.y = Math.abs(Math.sin(t)) * 0.018;
    }
  }

  animateFall(dt) {
    this.fallT += dt;
    const k = Math.min(1, this.fallT / 0.8);
    const e = 1 - (1 - k) * (1 - k); // ease out
    this.group.rotation.x = e * Math.PI / 2 * this.fallDir;
    this.group.rotation.z = e * 0.25 * this.fallDir;
    if (k >= 1) this.group.position.y = -0.06;
  }
}

export class ZombieManager {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.list = [];
    this.template = null;
    // While false, zombies ignore the player entirely (safe-room behavior).
    this.awake = false;
  }

  spawnAll(spawns) {
    for (const s of spawns) this.list.push(new Zombie(this.scene, this.world, s.pos, { ...s, model: this.template }));
  }

  spawnBoss(pos) {
    this.boss = new Zombie(this.scene, this.world, pos, { boss: true, model: this.template });
    this.list.push(this.boss);
  }

  // swap the procedural bodies for the baked model once it has loaded
  upgrade(template) {
    this.template = template;
    for (const z of this.list) {
      const pos = z.group.position.clone();
      const rotY = z.group.rotation.y;
      z.scene.remove(z.group);
      z.model = template;
      z.build();
      z.group.position.copy(pos);
      z.group.rotation.set(0, rotY, 0);
    }
  }

  get aliveCount() { return this.list.filter(z => z.alive).length; }

  groups() { return this.list.map(z => z.group); }

  update(dt, player) {
    for (const z of this.list) z.update(dt, player, this.list, this.awake);
    // body-block the player
    if (player.alive) {
      for (const z of this.list) {
        if (!z.alive) continue;
        const dx = player.pos.x - z.pos.x, dz = player.pos.z - z.pos.z;
        const d2 = dx * dx + dz * dz;
        const minD = 0.72;
        if (d2 < minD * minD && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          player.pos.x += (dx / d) * (minD - d);
          player.pos.z += (dz / d) * (minD - d);
        }
      }
    }
  }

  resetAll() { for (const z of this.list) z.reset(); }
}