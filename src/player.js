import * as THREE from 'three';
import { collideCircle } from './collision.js';
import * as audio from './audio.js';

const tmp = new THREE.Vector3();
const tmpR = new THREE.Vector3();

export class Player {
  constructor(scene, world, camera, ui) {
    this.scene = scene;
    this.world = world;
    this.camera = camera;
    this.ui = ui;

    this.pos = new THREE.Vector3().copy(world.playerSpawn.pos);
    this.yaw = world.playerSpawn.yaw;
    this.pitch = 0;
    this.hp = 100;
    this.maxHp = 100;
    this.alive = true;
    this.aiming = false;

    this.dodgeT = 0;          // >0 while rolling
    this.running = false;     // >0 while sprinting with Shift held
    this.dodgeDir = new THREE.Vector3();
    this.dodgeCd = 0;
    this.rollSpin = 0;

    this.stepT = 0;
    this.shakeT = 0;
    this.fovCurrent = 58;

    // camera shoulder: 1 = right (default), -1 = left (issue #3)
    this.shoulderSide = 1;

    this.buildModel();
  }

  buildModel() {
    const g = new THREE.Group();
    const jacket = new THREE.MeshStandardMaterial({ color: 0x2b3a55, roughness: 0.85 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xc9a284, roughness: 0.9 });
    const hair = new THREE.MeshStandardMaterial({ color: 0x3a2f26, roughness: 1 });

    const B = (w, h, d, mat, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); return m;
    };

    this.legL = B(0.16, 0.82, 0.18, pants, -0.11, 0.41, 0); g.add(this.legL);
    this.legR = B(0.16, 0.82, 0.18, pants, 0.11, 0.41, 0); g.add(this.legR);
    this.torso = B(0.44, 0.6, 0.26, jacket, 0, 1.12, 0); g.add(this.torso);
    // badge
    const badge = B(0.06, 0.06, 0.02, new THREE.MeshStandardMaterial({ color: 0xb08d3e, metalness: 0.6, roughness: 0.4 }), -0.12, 1.28, 0.14);
    g.add(badge);
    this.head = B(0.22, 0.24, 0.22, skin, 0, 1.55, 0); g.add(this.head);
    g.add(B(0.23, 0.09, 0.23, hair, 0, 1.68, -0.01));
    this.armLP = new THREE.Group(); this.armLP.position.set(-0.29, 1.38, 0); g.add(this.armLP);
    this.armRP = new THREE.Group(); this.armRP.position.set(0.29, 1.38, 0); g.add(this.armRP);
    this.armLP.add(B(0.12, 0.55, 0.14, jacket, 0, -0.27, 0));
    this.armRP.add(B(0.12, 0.55, 0.14, jacket, 0, -0.27, 0));
    // gun in right hand
    this.gun = B(0.05, 0.09, 0.22, new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.5, metalness: 0.4 }), 0, -0.55, 0.08);
    this.armRP.add(this.gun);
    this.gun.visible = false;

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.4, 12),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 })
    );
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.012;
    g.add(shadow);

    this.model = g;
    this.walkT = 0;
    this.scene.add(g);
  }

  reset() {
    this.pos.copy(this.world.playerSpawn.pos);
    this.yaw = this.world.playerSpawn.yaw;
    this.pitch = 0;
    this.hp = this.maxHp;
    this.alive = true;
    this.dodgeT = 0; this.dodgeCd = 0; this.shakeT = 0; this.running = false;
    this.model.rotation.set(0, this.yaw, 0);
    this.model.position.y = 0;
  }

  get forward() {
    return tmp.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }
  get right() {
    return tmpR.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }

  look(dx, dy) {
    if (!this.alive) return;
    this.yaw -= dx * 0.0024;
    this.pitch -= dy * 0.0024;
    this.pitch = Math.max(-0.85, Math.min(0.7, this.pitch));
  }

  takeDamage(dmg) {
    if (!this.alive) return;
    if (this.dodgeT > 0.05) return; // i-frames
    this.hp = Math.max(0, this.hp - dmg);
    this.ui.damageFlash();
    audio.playerHurt();
    this.shakeT = 0.25;
    if (this.hp <= 0) {
      this.alive = false;
      if (this.onDeath) this.onDeath();
    }
  }

  tryDodge(moveDir) {
    if (this.dodgeCd > 0 || this.dodgeT > 0 || !this.alive) return false;
    this.dodgeT = 0.5;
    this.dodgeCd = 0.9;
    this.dodgeDir.copy(moveDir.lengthSq() > 0 ? moveDir : this.forward).normalize();
    return true;
  }

  toggleShoulder() {
    this.shoulderSide = -this.shoulderSide;
    return this.shoulderSide > 0;
  }

  update(dt, input) {
    if (!this.alive) { this.updateCamera(dt); return; }

    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.shakeT = Math.max(0, this.shakeT - dt);

    const f = this.forward.clone();
    const r = this.right.clone();

    let move = new THREE.Vector3();
    const ax = (input.keys.has('KeyD') ? 1 : 0) - (input.keys.has('KeyA') ? 1 : 0);
    const az = (input.keys.has('KeyW') ? 1 : 0) - (input.keys.has('KeyS') ? 1 : 0);
    if (ax || az) {
      // right vector points to the camera's left side, so negate for strafing
      // (issue #1: D went left, A went right)
      move.addScaledVector(f, az).addScaledVector(r, -ax).normalize();
    }

    if (input.spacePressed && move.lengthSq() > 0) this.tryDodge(move);

    // issue #9: Shift = run — faster movement, but no shooting while running
    const shiftHeld = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
    this.running = shiftHeld && !this.aiming && this.dodgeT <= 0 && move.lengthSq() > 0;

    if (this.dodgeT > 0) {
      this.dodgeT -= dt;
      const k = Math.max(0, this.dodgeT / 0.5);
      const speed = 2 + 3.4 * k;
      this.pos.addScaledVector(this.dodgeDir, speed * dt);
      // forward-roll animation
      this.rollSpin = (1 - k) * Math.PI * 2;
    } else {
      this.rollSpin = 0;
      const speed = this.running ? 4.1 : this.aiming ? 1.55 : 2.35;
      if (move.lengthSq() > 0) {
        this.pos.addScaledVector(move, speed * dt);
        this.walkT += dt * speed * 3.4;
        this.stepT -= dt;
        if (this.stepT <= 0) {
          this.stepT = this.running ? 0.24 : this.aiming ? 0.42 : 0.33;
          audio.footstep(this.aiming);
        }
      } else {
        this.walkT *= 0.9;
      }
    }

    collideCircle(this.pos, 0.35, this.world.colliders);

    // model transform
    this.model.position.set(this.pos.x, this.dodgeT > 0 ? -0.28 * Math.sin((1 - this.dodgeT / 0.5) * Math.PI) : 0, this.pos.z);
    this.model.rotation.y = this.yaw;
    this.model.rotation.x = this.dodgeT > 0 ? this.rollSpin : 0;

    // walk cycle / aim pose
    const swing = Math.sin(this.walkT) * (this.running ? 0.6 : this.aiming ? 0.22 : 0.45);
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    if (this.aiming) {
      this.armRP.rotation.x = -1.45;
      this.armLP.rotation.x = -1.3;
    } else {
      this.armRP.rotation.x = -Math.sin(this.walkT) * 0.3;
      this.armLP.rotation.x = Math.sin(this.walkT) * 0.3;
    }

    this.updateCamera(dt);
  }

  updateCamera(dt) {
    const f = this.forward.clone();
    const r = this.right.clone();
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dir3 = new THREE.Vector3(f.x * cp, sp, f.z * cp);

    const aim = this.aiming;
    const dist = aim ? 1.15 : 1.5;
    const shoulder = aim ? 0.46 : 0.58;
    const pivotH = this.dodgeT > 0 ? 1.05 : 1.55;

    const pivot = new THREE.Vector3(this.pos.x, pivotH, this.pos.z);
    // `right` points to the screen-left, so -side*r is the chosen shoulder side
    const side = -this.shoulderSide;
    const want = pivot.clone()
      .addScaledVector(dir3, -dist)
      .addScaledVector(r, side * shoulder)
      .add(new THREE.Vector3(0, 0.06, 0));

    // wall collision: pull camera in if a wall is between pivot and desired position
    const toCam = want.clone().sub(pivot);
    const len = toCam.length();
    toCam.normalize();
    const ray = new THREE.Raycaster(pivot, toCam, 0.1, len + 0.5);
    const hits = ray.intersectObjects(this.world.occluders, false);
    let camPos = want;
    if (hits.length && hits[0].distance < len) {
      camPos = pivot.clone().addScaledVector(toCam, Math.max(0.12, hits[0].distance - 0.18));
    }

    // shake
    if (this.shakeT > 0) {
      camPos.x += (Math.random() - 0.5) * this.shakeT * 0.12;
      camPos.y += (Math.random() - 0.5) * this.shakeT * 0.12;
    }

    this.camera.position.copy(camPos);
    const lookAt = pivot.clone().addScaledVector(dir3, 9).addScaledVector(r, side * shoulder * 0.55);
    this.camera.lookAt(lookAt);

    // FOV
    const targetFov = aim ? 42 : 58;
    this.fovCurrent += (targetFov - this.fovCurrent) * Math.min(1, dt * 10);
    if (Math.abs(this.camera.fov - this.fovCurrent) > 0.01) {
      this.camera.fov = this.fovCurrent;
      this.camera.updateProjectionMatrix();
    }
  }

  // Ray used for shooting: from the camera through the screen center.
  getShotRay() {
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    return { origin, dir };
  }

  // Approximate muzzle position for tracers (matches the camera shoulder side).
  getMuzzlePos() {
    const f = this.forward.clone();
    const r = this.right.clone();
    return this.pos.clone()
      .addScaledVector(f, this.aiming ? 0.55 : 0.4)
      .addScaledVector(r, -this.shoulderSide * (this.aiming ? 0.24 : 0.18))
      .setY(1.32);
  }
}