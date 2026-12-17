const $ = (id) => document.getElementById(id);

export function createUI() {
  const promptEl = $('prompt');
  const popupEl = $('popup');
  const crosshairEl = $('crosshair');
  const heartEl = $('heart');
  const healthFillEl = $('health-fill');
  const weaponNameEl = $('weapon-name');
  const weaponAmmoEl = $('weapon-ammo');
  const hpVignetteEl = $('hp-vignette');
  const damageEl = $('damage-flash');
  const invEl = $('inventory');
  const invGridEl = $('inv-grid');
  const invStatusEl = $('inv-status');
  const ekgCanvas = $('ekg');
  const ekgCtx = ekgCanvas.getContext('2d');
  const bossBarEl = $('boss-bar');
  const bossFillEl = $('boss-bar-fill');

  let popupTimer = 0;
  let flashV = 0;

  /* film grain */
  const grainCanvas = $('grain');
  const grainCtx = grainCanvas.getContext('2d');
  grainCanvas.width = 160; grainCanvas.height = 90;
  let grainT = 0;
  function drawGrain(dt) {
    grainT -= dt;
    if (grainT > 0) return;
    grainT = 0.09;
    const img = grainCtx.createImageData(grainCanvas.width, grainCanvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.random() * 255;
      d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
    grainCtx.putImageData(img, 0, 0);
  }

  return {
    prompt(text) {
      if (text) { promptEl.textContent = text; promptEl.style.opacity = 1; }
      else promptEl.style.opacity = 0;
    },
    popup(text, hold = 1.8) {
      if (!text) { popupEl.style.opacity = 0; return; }
      popupEl.textContent = text;
      popupEl.style.opacity = 1;
      popupTimer = hold;
    },
    setHealth(hp, max) {
      const k = Math.max(0, hp / max);
      healthFillEl.style.width = `${k * 100}%`;
      const color = k > 0.55 ? '#7fae87' : k > 0.28 ? '#d8b45a' : '#c0392b';
      healthFillEl.style.background = color;
      heartEl.style.color = color;
      heartEl.classList.toggle('critical', k <= 0.28);
      hpVignetteEl.style.opacity = k < 0.4 ? String((0.4 - k) / 0.4 * 0.9) : '0';
    },
    setWeapon(name, mag, reserve, reloading = false) {
      weaponNameEl.textContent = name;
      if (mag === null) {
        weaponAmmoEl.textContent = 'MELEE';
        weaponAmmoEl.classList.remove('reload');
      } else {
        weaponAmmoEl.textContent = reloading ? 'RELOADING…' : `${mag} / ${reserve}`;
        weaponAmmoEl.classList.toggle('reload', reloading);
      }
    },
    setBossHp(k) {
      if (k < 0) { bossBarEl.classList.remove('on'); return; }
      bossBarEl.classList.add('on');
      bossFillEl.style.width = `${Math.max(0, Math.min(1, k)) * 100}%`;
    },
    setCrosshair(visible) { crosshairEl.style.opacity = visible ? 1 : 0; },
    damageFlash() { flashV = 0.8; },
    stepEffects(dt) {
      if (popupTimer > 0) {
        popupTimer -= dt;
        if (popupTimer <= 0) popupEl.style.opacity = 0;
      }
      if (flashV > 0) {
        flashV = Math.max(0, flashV - dt * 2.2);
        damageEl.style.opacity = String(flashV);
      }
      drawGrain(dt);
    },

    /* ---------- inventory ---------- */
    showInventory(inv) { invEl.classList.remove('hidden'); },
    hideInventory() { invEl.classList.add('hidden'); },

    renderInventory(data, onAction) {
      invGridEl.innerHTML = '';
      const slots = [];
      slots.push({ icon: '🔫', label: 'PISTOL', sub: `${data.pistol.mag} / ${data.pistol.reserve}`, action: 'equip:pistol', equipped: data.current === 'pistol' });
      slots.push({ icon: '🗡', label: 'KNIFE', sub: 'MELEE', action: 'equip:knife', equipped: data.current === 'knife' });
      if (data.shotgun.owned) {
        slots.push({ icon: '🔫', label: 'SHOTGUN', sub: `${data.shotgun.mag} / ${data.shotgun.reserve}`, action: 'equip:shotgun', equipped: data.current === 'shotgun' });
      } else {
        slots.push({ icon: '', label: '—', sub: '', empty: true });
      }
      slots.push({ icon: '🧴', label: 'FIRST AID SPRAY', sub: `×${data.spray}`, action: 'spray', clickable: data.spray > 0 });
      slots.push(data.key ? { icon: '🔑', label: 'R.P.D. KEY', sub: 'Opens the entrance doors' } : { empty: true });
      slots.push({ icon: '🎞', label: 'INK RIBBON', sub: `×${data.ribbon}`, empty: data.ribbon === 0 });
      slots.push({ empty: true });
      slots.push({ empty: true });

      for (const s of slots) {
        const div = document.createElement('div');
        div.className = 'inv-slot' + (s.empty ? ' empty' : '') + (s.clickable ? ' clickable' : '');
        if (s.equipped) div.style.borderColor = '#9fc7a4';
        div.innerHTML = `<div class="icon">${s.icon || ''}</div><div>${s.label || ''}</div><div class="count">${s.sub || ''}</div>`;
        if (s.action && s.clickable !== false) {
          div.classList.add('clickable');
          div.addEventListener('click', () => onAction(s.action));
        }
        invGridEl.appendChild(div);
      }
    },

    /* ---------- EKG monitor ---------- */
    _ekgSamples: new Array(280).fill(0),
    _ekgPhase: 0,
    drawEkg(hp, dt) {
      const rate = (58 + (100 - hp) * 0.85) / 60; // beats per second
      this._ekgPhase += dt * rate;
      const v = this._beatWave(this._ekgPhase % 1);
      this._ekgSamples.push(v);
      this._ekgSamples.shift();

      const w = ekgCanvas.width, h = ekgCanvas.height;
      ekgCtx.fillStyle = '#050806';
      ekgCtx.fillRect(0, 0, w, h);
      ekgCtx.strokeStyle = 'rgba(60,90,66,0.25)';
      ekgCtx.lineWidth = 1;
      for (let x = 0; x < w; x += 28) { ekgCtx.beginPath(); ekgCtx.moveTo(x, 0); ekgCtx.lineTo(x, h); ekgCtx.stroke(); }
      for (let y = 0; y < h; y += 22) { ekgCtx.beginPath(); ekgCtx.moveTo(0, y); ekgCtx.lineTo(w, y); ekgCtx.stroke(); }

      const crit = hp <= 28;
      ekgCtx.strokeStyle = crit ? '#c0392b' : hp <= 55 ? '#d8b45a' : '#7fae87';
      ekgCtx.lineWidth = 2;
      ekgCtx.beginPath();
      const n = this._ekgSamples.length;
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * w;
        const y = h * 0.62 - this._ekgSamples[i] * h * 0.42;
        if (i === 0) ekgCtx.moveTo(x, y); else ekgCtx.lineTo(x, y);
      }
      ekgCtx.stroke();

      const status = hp > 60 ? 'HEALTHY' : hp > 30 ? 'CAUTION' : hp > 12 ? 'DANGER' : 'CRITICAL';
      invStatusEl.textContent = status;
      invStatusEl.style.color = hp > 60 ? '#7fae87' : hp > 30 ? '#d8b45a' : '#c0392b';
    },
    _beatWave(p) {
      if (p < 0.08) return Math.sin((p / 0.08) * Math.PI) * 0.14;          // P wave
      if (p < 0.16) return -0.08;
      if (p < 0.22) return -0.08 + ((p - 0.16) / 0.06) * 1.3;              // Rise
      if (p < 0.28) return 1.22 - ((p - 0.22) / 0.06) * 1.95;              // S fall
      if (p < 0.34) return -0.73 + ((p - 0.28) / 0.06) * 0.65;
      if (p > 0.46 && p < 0.64) return Math.sin(((p - 0.46) / 0.18) * Math.PI) * 0.24; // T wave
      return 0.02 * Math.sin(p * 42);
    },
  };
}