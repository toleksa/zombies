import * as THREE from 'three';
import * as audio from './audio.js';

const raycaster = new THREE.Raycaster();

export class Weapons {
  constructor(player, world, zombies, ui) {
    this.player = player;
    this.world = world;
    this.zombies = zombies;
    this.ui = ui;

    this.defs = {
      pistol: { name: 'PISTOL', owned: true, mag: 10, magSize: 10, reserve: 10, dmg: 34, rate: 0.28, reloadTime: 1.3, spreadHip: 0.035, spreadAim: 0.008 },
      knife: { name: 'KNIFE', melee: true, rate: 0.85 },
      shotgun: { name: 'SHOTGUN', owned: false, mag: 0, magSize: 6, reserve: 0, dmg: 16, pellets: 7, rate: 0.95, reloadTime: 0.7, spreadHip: 0.11, spreadAim: 0.045 },
    };
    this.order = ['pistol', 'knife', 'shotgun'];
    this.current = 'pistol';
    this.cooldown = 0;
    this.reloadT = 0;
    this.switchT = 0;
    this.pendingSwitch = null;
    this.muzzleLight = new THREE.PointLight(0xffd9a0, 0, 6, 2);
    this.tracers = [];
    this.onSwitch = null;
  }

  attach(scene) { scene.add(this.muzzleLight); }

  get def() { return this.defs[this.current]; }

  ownedNames() {
    return this.order.filter(n => n === 'knife' || this.defs[n].owned);
  }

  cycle(dir = 1) {
    const owned = this.ownedNames();
    const i = owned.indexOf(this.current);
    const next = owned[(i + dir + owned.length) % owned.length];
    this.switchTo(next);
  }

  switchTo(name) {
    if (name === this.current || this.switchT > 0) return;
    if (name !== 'knife' && !this.defs[name].owned) return;
    this.pendingSwitch = name;
    this.switchT = 0.4;
    this.reloadT = 0;
    audio.equip();
  }

  giveShotgun() {
    this.defs.shotgun.owned = true;
    this.switchTo('shotgun');
  }

  addPistolAmmo(n) { this.defs.pistol.reserve += n; }
  addShells(n) { this.defs.shotgun.reserve += n; }

  snapshot() {
    return {
      pistol: { mag: this.defs.pistol.mag, reserve: this.defs.pistol.reserve },
      shotgun: { owned: this.defs.shotgun.owned, mag: this.defs.shotgun.mag, reserve: this.defs.shotgun.reserve },
      current: this.current,
    };
  }

  restore(s) {
    if (!s) return;
    if (s.pistol) { this.defs.pistol.mag = s.pistol.mag; this.defs.pistol.reserve = s.pistol.reserve; }
    if (s.shotgun) {
      this.defs.shotgun.owned = s.shotgun.owned;
      this.defs.shotgun.mag = s.shotgun.mag;
      this.defs.shotgun.reserve = s.shotgun.reserve;
    }
    if (s.current && (s.current === 'knife' || this.defs[s.current]?.owned)) this.current = s.current;
    this.reloadT = 0; this.switchT = 0; this.cooldown = 0;
  }

  update(dt, input) {
    this.cooldown = Math.max(0, this.cooldown - dt);

    if (this.switchT > 0) {
      this.switchT -= dt;
      if (this.switchT <= 0 && this.pendingSwitch) {
        this.current = this.pendingSwitch;
        this.pendingSwitch = null;
        this.refreshHud();
        if (this.onSwitch) this.onSwitch(this.def.name);
      }
      return;
    }

    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) this.finishReload();
      return;
    }

    // issue #9: no shooting while running (Shift)
    if (input.lmbPressed && this.player.alive && this.cooldown <= 0 && !this.player.running) this.fire();
  }

  fire() {
    const def = this.def;
    if (def.melee) { this.knifeSwing(); this.cooldown = def.rate; return; }
    if (def.mag <= 0) {
      audio.dryFire();
      this.ui.popup('Empty — press R to reload');
      this.cooldown = 0.3;
      return;
    }
    def.mag--;
    this.cooldown = def.rate;

    const shot = this.current === 'shotgun';
    if (shot) audio.shotgunShot(); else audio.gunshot();

    // muzzle flash
    this.muzzleLight.position.copy(this.player.getMuzzlePos());
    this.muzzleLight.intensity = shot ? 9 : 6;

    // recoil
    this.player.pitch += shot ? 0.028 : 0.012;
    this.player.shakeT = Math.max(this.player.shakeT, shot ? 0.22 : 0.1);

    const pellets = shot ? def.pellets : 1;
    const spread = this.player.aiming ? def.spreadAim : def.spreadHip;
    for (let i = 0; i < pellets; i++) this.shootRay(spread, shot);

    this.refreshHud();
    if (def.mag === 0) this.ui.popup('Press R to reload');
  }

  shootRay(spread, shot = false) {
    const { origin, dir } = this.player.getShotRay();
    // apply spread
    const d = dir.clone();
    d.x += (Math.random() - 0.5) * spread * 2;
    d.y += (Math.random() - 0.5) * spread * 2;
    d.z += (Math.random() - 0.5) * spread * 2;
    d.normalize();

    raycaster.set(origin, d);
    raycaster.far = 40;

    const zHits = raycaster.intersectObjects(this.zombies.groups(), true)
      .filter(h => h.object.userData.zombie && h.object.userData.zombie.alive && h.object.userData.part);
    const wHits = raycaster.intersectObjects(this.world.occluders, false);

    let endPos = origin.clone().addScaledVector(d, 40);
    let hitZ = zHits.length ? zHits[0] : null;
    let hitW = wHits.length ? wHits[0] : null;

    if (hitZ && (!hitW || hitZ.distance < hitW.distance)) {
      endPos = hitZ.point.clone();
      const z = hitZ.object.userData.zombie;
      const crit = hitZ.object.userData.part === 'head';
      // shotgun pellets lose energy with distance: full damage up close,
      // reduced further out (issue #7 — multiple spreading particles).
      let dmg = this.def.dmg;
      if (shot) dmg *= THREE.MathUtils.clamp(1 - Math.max(0, hitZ.distance - 4) / 12, 0.35, 1);
      const killed = z.takeHit(dmg, hitZ.object.userData.part, {});
      if (crit) {
        audio.criticalPing();
        this.ui.popup('CRITICAL HIT');
      }
      if (killed) this.ui.popup('');
    } else if (hitW) {
      endPos = hitW.point.clone();
    }

    this.addTracer(this.player.getMuzzlePos(), endPos);
  }

  knifeSwing() {
    audio.knifeSwing();
    const f = this.player.forward.clone();
    const p = this.player.pos;
    for (const z of this.zombies.list) {
      if (!z.alive) continue;
      const to = z.pos.clone().sub(p).setY(0);
      const dist = to.length();
      if (dist > 1.8) continue;
      to.normalize();
      if (to.dot(f) < 0.3) continue;
      z.takeHit(22, 'body', { forceStun: true });
      // knockback
      z.pos.addScaledVector(to, 0.9);
    }
  }

  startReload() {
    const def = this.def;
    if (def.melee || this.reloadT > 0 || this.switchT > 0) return;
    if (def.mag >= def.magSize || def.reserve <= 0) return;
    this.reloadT = def.reloadTime;
    audio.reloadClick(this.current === 'shotgun');
    this.refreshHud();
  }

  finishReload() {
    const def = this.def;
    if (this.current === 'shotgun') {
      const take = Math.min(1, def.reserve);
      def.mag += take; def.reserve -= take;
      audio.reloadClick(true);
      if (def.reserve > 0 && def.mag < def.magSize) {
        // manual reload: continue automatically for remaining shells
        this.reloadT = def.reloadTime;
      }
    } else {
      const take = Math.min(def.magSize - def.mag, def.reserve);
      def.mag += take; def.reserve -= take;
      audio.reloadClick(false);
    }
    this.refreshHud();
  }

  addTracer(a, b) {
    const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
    const mat = new THREE.LineBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.8 });
    const line = new THREE.Line(geo, mat);
    this.zombies.scene.add(line);
    this.tracers.push({ line, t: 0.09 });
  }

  updateTracers(dt) {
    const scene = this.zombies.scene;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.t -= dt;
      tr.line.material.opacity = Math.max(0, tr.t / 0.09) * 0.8;
      if (tr.t <= 0) { scene.remove(tr.line); tr.line.geometry.dispose(); this.tracers.splice(i, 1); }
    }
    this.muzzleLight.intensity *= Math.pow(0.0001, dt); // fast decay
    if (this.muzzleLight.intensity < 0.05) this.muzzleLight.intensity = 0;
  }

  refreshHud() {
    const def = this.def;
    if (def.melee) {
      this.ui.setWeapon(def.name, null, null);
    } else {
      this.ui.setWeapon(def.name, def.mag, def.reserve, this.reloadT > 0);
    }
    this.player.gun.visible = this.current !== 'knife';
  }
}