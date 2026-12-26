import {
  SHIP_TIERS,
  UPGRADES,
  AMMO_TYPES,
  CREW_ROLES,
  SAIL_COLORS,
  SAIL_PATTERNS,
  HULL_COLORS,
  FLAG_COLORS,
  FULL_REPAIR_PORT_COST,
  getUpgradeCost
} from './config.js';

export class GameUI {
  constructor(state, handlers) {
    this.state = state;
    this.handlers = handlers;
    this.activeModal = null;
    this.leaderboard = [];
    this.clans = [];
    this.feed = [];
    this.lastMinimapAt = 0;

    this.cacheEls();
    this.bindUI();
    this.populateTitleInputs();
    this.updateMuteIcon(this.state.data.settings.muted);
  }

  cacheEls() {
    this.titleOverlay = document.getElementById('title-overlay');
    this.hud = document.getElementById('hud');
    this.touchLayer = document.getElementById('touch-controls');
    this.titleName = document.getElementById('title-name');
    this.titleClan = document.getElementById('title-clan');
    this.btnStart = document.getElementById('btn-start');
    this.titleModeBadge = document.getElementById('title-mode-badge');

    // Top HUD
    this.minimapCanvas = document.getElementById('minimap-canvas');
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this.windArrow = document.getElementById('wind-arrow');
    this.windLabel = document.getElementById('wind-label');
    this.portBadge = document.getElementById('port-badge');
    this.bountyStars = document.getElementById('bounty-stars');

    this.hudGold = document.getElementById('hud-gold');
    this.hudLevel = document.getElementById('hud-level');
    this.hudXpFill = document.getElementById('hud-xp-fill');
    this.hudNetDot = document.getElementById('hud-net-dot');
    this.hudNetText = document.getElementById('hud-net-text');
    this.btnMute = document.getElementById('btn-mute');

    // Bottom HUD
    this.hudHpFill = document.getElementById('hud-hp-fill');
    this.hudHpText = document.getElementById('hud-hp-text');
    this.hudSpeed = document.getElementById('hud-speed');
    this.hudAnchorState = document.getElementById('hud-anchor-state');
    this.hudCargo = document.getElementById('hud-cargo');
    this.hudModeBadge = document.getElementById('hud-mode-badge');
    this.ammoBtns = Array.from(document.querySelectorAll('.ammo-btn'));
    this.desktopControlsBar = document.getElementById('desktop-controls-bar');

    // Context action pill
    this.contextBtn = document.getElementById('context-prompt');
    this.contextKey = document.getElementById('context-key');
    this.contextText = document.getElementById('context-text');

    // Toasts, floating combat text, feed
    this.toastWrap = document.getElementById('toast-wrap');
    this.floatLayer = document.getElementById('floating-damage-layer');
    this.feedWrap = document.getElementById('feed-wrap');

    // Modal
    this.modalBackdrop = document.getElementById('modal-backdrop');
    this.modalTitle = document.getElementById('modal-title');
    this.modalBody = document.getElementById('modal-body');
    this.modalClose = document.getElementById('modal-close');

    // Touch controls
    this.joyZone = document.getElementById('joy-zone');
    this.joyBase = document.getElementById('joy-base');
    this.joyKnob = document.getElementById('joy-knob');
    this.tFireL = document.getElementById('t-fire-l');
    this.tFireR = document.getElementById('t-fire-r');
    this.tRepair = document.getElementById('t-repair');
    this.tAnchor = document.getElementById('t-anchor');
    this.tMode = document.getElementById('t-mode');
    this.tInteract = document.getElementById('t-interact');
    this.tJump = document.getElementById('t-jump');
    this.tAmmo = document.getElementById('t-ammo');
  }

  populateTitleInputs() {
    this.titleName.value = this.state.data.name;
    this.titleClan.value = this.state.data.clan;
  }

  bindUI() {
    this.btnStart.addEventListener('click', () => {
      this.handlers.startGame(this.titleName.value, this.titleClan.value);
    });

    this.contextBtn.addEventListener('click', () => this.handlers.triggerAction());
    this.btnMute.addEventListener('click', () => this.handlers.toggleMute());

    document.querySelectorAll('[data-open-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-open-modal');
        if (this.activeModal === target) this.closeModal();
        else this.openModal(target);
      });
    });

    this.modalClose.addEventListener('click', () => this.closeModal());
    this.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.modalBackdrop) this.closeModal();
    });

    this.ammoBtns.forEach((btn) => {
      btn.addEventListener('click', () => this.handlers.setAmmo(btn.getAttribute('data-ammo')));
    });

    // Touch buttons
    const bindTap = (el, fn) => {
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.add('pressed');
        fn();
      });
      const release = () => el.classList.remove('pressed');
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('pointerleave', release);
    };

    bindTap(this.tFireL, () => this.handlers.fireBroadside('left'));
    bindTap(this.tFireR, () => this.handlers.fireBroadside('right'));
    bindTap(this.tRepair, () => this.handlers.triggerRepair());
    bindTap(this.tAnchor, () => this.handlers.toggleAnchor());
    bindTap(this.tMode, () => this.handlers.triggerAction());
    bindTap(this.tInteract, () => this.handlers.triggerAction());
    bindTap(this.tJump, () => this.handlers.triggerJump());
    bindTap(this.tAmmo, () => this.handlers.cycleAmmo());

    // Floating virtual joystick (multi-touch pointerId isolated!)
    let joyPointerId = null;
    let joyOriginX = 0;
    let joyOriginY = 0;
    const maxR = 46;

    this.joyZone.addEventListener('pointerdown', (e) => {
      if (joyPointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      joyPointerId = e.pointerId;
      this.joyZone.setPointerCapture(e.pointerId);
      const rect = this.joyZone.getBoundingClientRect();
      joyOriginX = e.clientX;
      joyOriginY = e.clientY;
      this.joyBase.style.left = `${e.clientX - rect.left}px`;
      this.joyBase.style.top = `${e.clientY - rect.top}px`;
      this.joyBase.classList.add('active');
      this.joyKnob.style.transform = `translate(-50%, -50%)`;
    });

    this.joyZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyPointerId) return;
      e.preventDefault();
      e.stopPropagation();
      const dx = e.clientX - joyOriginX;
      const dy = e.clientY - joyOriginY;
      const dist = Math.hypot(dx, dy);
      const clampD = Math.min(dist, maxR);
      const nx = dist > 0 ? dx / dist : 0;
      const ny = dist > 0 ? dy / dist : 0;
      const kx = nx * clampD;
      const ky = ny * clampD;
      this.joyKnob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
      this.handlers.setTouchMove(kx / maxR, ky / maxR);
    });

    const resetJoy = (e) => {
      if (e.pointerId !== joyPointerId) return;
      joyPointerId = null;
      this.joyBase.classList.remove('active');
      this.joyBase.style.left = '50%';
      this.joyBase.style.top = '50%';
      this.joyKnob.style.transform = 'translate(-50%, -50%)';
      this.handlers.setTouchMove(0, 0);
    };
    this.joyZone.addEventListener('pointerup', resetJoy);
    this.joyZone.addEventListener('pointercancel', resetJoy);
  }

  triggerStartFromEnter() {
    if (!this.titleOverlay.classList.contains('hidden')) {
      this.handlers.startGame(this.titleName.value, this.titleClan.value);
    }
  }

  setTitleVisible(visible) {
    this.titleOverlay.classList.toggle('hidden', !visible);
    this.hud.classList.toggle('hidden', visible);
  }

  setTouchVisible(visible) {
    this.touchLayer.classList.toggle('hidden', !visible);
    this.desktopControlsBar.classList.toggle('touch-compact', visible);
  }

  setNetStatus(mode) {
    const isMulti = mode === 'multi';
    this.hudNetDot.classList.toggle('online', isMulti);
    this.hudNetText.textContent = isMulti ? 'Live Sea' : 'Solo Fleet';
    this.titleModeBadge.textContent = isMulti
      ? 'Multiplayer Server Connected'
      : 'Single-Player Fleet Ready (AI Rivals)';
    this.titleModeBadge.classList.toggle('online', isMulti);
  }

  updateMuteIcon(muted) {
    this.btnMute.textContent = muted ? '🔇' : '🔊';
    this.btnMute.title = muted ? 'Unmute Audio' : 'Mute Audio';
  }

  setLeaderboard(lb, clans) {
    this.leaderboard = lb || [];
    this.clans = clans || [];
    if (this.activeModal === 'leaderboard' || this.activeModal === 'clan') {
      this.refreshActiveModal();
    }
  }

  pushFeed(text, kind = 'info') {
    this.feed.unshift({ text, kind, id: Date.now() + Math.random() });
    this.feed = this.feed.slice(0, 4);
    this.feedWrap.innerHTML = this.feed
      .map((f) => `<div class="feed-line ${f.kind}">${this.escapeHtml(f.text)}</div>`)
      .join('');
  }

  toast(text, kind = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    this.toastWrap.appendChild(el);
    setTimeout(() => el.classList.add('show'), 10);
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 300);
    }, 3200);
  }

  renderFloatingTexts(list) {
    if (!list.length) {
      if (this.floatLayer.childElementCount) this.floatLayer.innerHTML = '';
      return;
    }
    this.floatLayer.innerHTML = list
      .map(
        (ft) =>
          `<span class="dmg-float" style="left:${ft.x.toFixed(0)}px;top:${ft.y.toFixed(0)}px;color:${ft.color};opacity:${ft.opacity.toFixed(2)}">${this.escapeHtml(ft.text)}</span>`
      )
      .join('');
  }

  updateHud(s) {
    if (!s.started) return;

    // Gold / XP / Level
    this.hudGold.textContent = `${s.gold.toLocaleString()}g`;
    this.hudLevel.textContent = `Lv.${s.level}`;
    this.hudXpFill.style.width = `${Math.min(100, (s.xp / Math.max(1, s.xpNext)) * 100).toFixed(1)}%`;
    this.hudNetText.textContent = s.netMode === 'multi' ? `${s.playerCount} Online` : 'Solo Fleet';

    // Wind compass arrow relative to ship heading!
    const relDeg = ((s.windAngle - (Math.PI / 2 - s.shipYaw)) * 180) / Math.PI;
    this.windArrow.style.transform = `rotate(${relDeg.toFixed(0)}deg)`;
    this.windLabel.textContent = s.windAlign > 0.72 ? 'Full Wind' : s.windAlign > 0.4 ? 'Crosswind' : 'Headwind';
    this.windLabel.className = s.windAlign > 0.72 ? 'wind-good' : s.windAlign > 0.4 ? 'wind-mid' : 'wind-low';

    // Safe Port badge
    if (s.safePortName) {
      this.portBadge.textContent = `Safe Port: ${s.safePortName}`;
      this.portBadge.classList.remove('hidden');
    } else {
      this.portBadge.classList.add('hidden');
    }

    // Bounty wanted stars
    if (s.bounty > 0) {
      this.bountyStars.textContent = '★'.repeat(s.bounty) + '☆'.repeat(5 - s.bounty);
      this.bountyStars.classList.remove('hidden');
    } else {
      this.bountyStars.classList.add('hidden');
    }

    // HP, speed, cargo, mode
    const hpPct = Math.max(0, Math.min(100, (s.hp / Math.max(1, s.maxHp)) * 100));
    this.hudHpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hudHpFill.className = hpPct > 55 ? 'bar-fill hp-ok' : hpPct > 28 ? 'bar-fill hp-warn' : 'bar-fill hp-low';
    this.hudHpText.textContent = `${Math.round(s.hp)} / ${Math.round(s.maxHp)}`;
    this.hudSpeed.textContent = `${Math.round(s.speed * 1.4)} kts`;
    this.hudAnchorState.textContent = s.anchored ? '⚓ Anchored' : `Sail ${Math.round(Math.max(0, s.throttle) * 100)}%`;
    this.hudAnchorState.classList.toggle('anchored', s.anchored);
    this.hudCargo.textContent = s.carrying ? `💎 Carrying Chest + ${s.cargo}/${s.cargoCap}` : `📦 ${s.cargo}/${s.cargoCap}`;
    this.hudModeBadge.textContent = s.mode === 'foot' ? 'ON FOOT' : 'HELM';

    // Ammo counts & active state
    this.ammoBtns.forEach((btn) => {
      const id = btn.getAttribute('data-ammo');
      btn.classList.toggle('active', id === s.selectedAmmo);
      const countEl = btn.querySelector('.ammo-cnt');
      if (countEl) {
        countEl.textContent = id === 'round' ? '∞' : String(s.ammo[id] || 0);
      }
    });
    if (this.tAmmo) {
      const spec = AMMO_TYPES[s.selectedAmmo];
      const cnt = s.selectedAmmo === 'round' ? '∞' : s.ammo[s.selectedAmmo] || 0;
      this.tAmmo.textContent = `${spec.short}\n${cnt}`;
    }

    // Touch mode contextual visibility
    const inFoot = s.mode === 'foot';
    this.touchLayer.classList.toggle('foot-mode', inFoot);
    if (this.tMode) {
      this.tMode.textContent = inFoot ? 'Board' : 'Leave';
    }
    if (this.tInteract) {
      this.tInteract.classList.toggle('glow', Boolean(s.contextAction && inFoot));
    }
    if (this.tRepair) {
      this.tRepair.classList.toggle('cooldown', s.repairCd > 0);
    }
    if (this.tFireL) this.tFireL.classList.toggle('cooldown', s.reloadL > 0);
    if (this.tFireR) this.tFireR.classList.toggle('cooldown', s.reloadR > 0);

    // Floating context prompt
    if (s.contextAction && !this.activeModal) {
      this.contextBtn.classList.remove('hidden');
      this.contextKey.textContent = s.contextAction.key || 'F';
      this.contextText.textContent = s.contextAction.label;
    } else {
      this.contextBtn.classList.add('hidden');
    }

    // Draw radar/minimap at ~10 Hz
    const now = performance.now();
    if (now - this.lastMinimapAt > 95) {
      this.lastMinimapAt = now;
      this.drawMinimap(s.minimap);
    }
  }

  drawMinimap(m) {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const scale = 0.25; // world units -> pixels

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    ctx.clip();

    // Sea backdrop
    ctx.fillStyle = '#0e4964';
    ctx.fillRect(0, 0, w, h);

    // Range rings
    ctx.strokeStyle = 'rgba(130, 224, 240, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 32, 0, Math.PI * 2);
    ctx.stroke();

    const toMap = (wx, wz) => [cx + (wx - m.playerX) * scale, cy + (wz - m.playerZ) * scale];

    // Islands
    for (const isl of m.islands) {
      const [ix, iz] = toMap(isl.x, isl.z);
      const r = Math.max(4, isl.radius * scale);
      ctx.fillStyle = isl.type === 'port' ? '#3be6b8' : isl.type === 'fort' ? '#e86858' : '#e6ca83';
      ctx.beginPath();
      ctx.arc(ix, iz, r, 0, Math.PI * 2);
      ctx.fill();
      if (isl.type === 'port') {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // Treasure hints (gold X pings)
    for (const tr of m.treasures) {
      if (Math.hypot(tr.x - m.playerX, tr.z - m.playerZ) > m.treasureRange) continue;
      const [tx, tz] = toMap(tr.x, tr.z);
      ctx.fillStyle = '#ffd94f';
      ctx.fillRect(tx - 2, tz - 2, 4, 4);
    }

    // Floating loot pings
    for (const l of m.loot) {
      const [lx, lz] = toMap(l.x, l.z);
      ctx.fillStyle = l.kind === 'chest' ? '#ffe066' : '#d2efff';
      ctx.beginPath();
      ctx.arc(lx, lz, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // AI ships
    for (const ai of m.aiShips) {
      const [ax, az] = toMap(ai.x, ai.z);
      ctx.fillStyle =
        ai.faction === 'merchant' ? '#f5c04e' :
        ai.faction === 'navy' ? '#58a6ff' :
        ai.faction === 'pirate' ? '#ff594d' : '#3ee0cf';
      ctx.beginPath();
      ctx.arc(ax, az, 3.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Remote multiplayer ships
    for (const rp of m.remotePlayers) {
      const [rx, rz] = toMap(rp.x, rp.z);
      ctx.fillStyle = '#3ee0cf';
      ctx.beginPath();
      ctx.arc(rx, rz, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Own ship marker if exploring on foot
    if (Math.hypot(m.shipX - m.playerX, m.shipZ - m.playerZ) > 3) {
      const [sx, sz] = toMap(m.shipX, m.shipZ);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sx, sz, 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Player heading chevron in center
    ctx.translate(cx, cy);
    ctx.rotate(-m.playerYaw + Math.PI);
    ctx.fillStyle = '#fff9ec';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  isModalOpen() {
    return Boolean(this.activeModal);
  }

  openModal(name) {
    this.activeModal = name;
    this.modalBackdrop.classList.remove('hidden');
    this.refreshActiveModal();
  }

  closeModal() {
    this.activeModal = null;
    this.modalBackdrop.classList.add('hidden');
  }

  refreshActiveModal() {
    if (!this.activeModal) return;
    switch (this.activeModal) {
      case 'shop':
        this.renderShopModal();
        break;
      case 'shipyard':
        this.renderShipyardModal();
        break;
      case 'clan':
        this.renderClanModal();
        break;
      case 'leaderboard':
        this.renderLeaderboardModal();
        break;
      case 'profile':
        this.renderProfileModal();
        break;
    }
  }

  renderShopModal() {
    const port = this.handlers.getSafePortName();
    const { hp, maxHp } = this.handlers.getShipHp();
    const cargoTotal = this.state.data.cargo + (this.state.data.carrying ? 1 : 0);
    const cargoVal = this.state.data.cargoValue + (this.state.data.carrying ? this.state.data.carryingValue : 0);

    this.modalTitle.textContent = port ? `${port} · Outpost Shop` : 'Merchant & Ship Upgrades';

    const upgHtml = Object.values(UPGRADES).map((u) => {
      const rank = this.state.data.upgrades[u.id] || 0;
      const cost = getUpgradeCost(u.id, rank);
      const maxed = cost === null;
      return `
        <div class="shop-row">
          <div>
            <strong>${u.name}</strong> <span class="tag-pill">Rank ${rank}/${u.maxLevel}</span>
            <p>${u.desc}</p>
          </div>
          <button class="brass-btn sm" data-buy-upg="${u.id}" ${maxed ? 'disabled' : ''}>
            ${maxed ? 'MAX' : `${cost}g`}
          </button>
        </div>
      `;
    }).join('');

    const ammoHtml = ['chain', 'fire'].map((id) => {
      const a = AMMO_TYPES[id];
      return `
        <div class="shop-row">
          <div>
            <strong>${a.name} ×${a.packSize}</strong> <span class="tag-pill">Owned: ${this.state.data.ammo[id] || 0}</span>
            <p>${id === 'chain' ? 'Slows enemy sails for 6.5s.' : 'Ignites enemy hulls for burn damage.'}</p>
          </div>
          <button class="brass-btn sm" data-buy-ammo="${id}">${a.packCost}g</button>
        </div>
      `;
    }).join('');

    this.modalBody.innerHTML = `
      <div class="port-strip">
        <div>
          <strong>Gold: ${this.state.data.gold.toLocaleString()}g</strong>
          <span> · Cargo: ${cargoTotal} chest${cargoTotal !== 1 ? 's' : ''} (~${cargoVal}g)</span>
        </div>
        <div class="btn-row">
          <button class="brass-btn sm green" id="btn-sell-cargo" ${!port || !cargoTotal ? 'disabled' : ''}>Sell Loot</button>
          <button class="brass-btn sm" id="btn-full-repair" ${!port || hp >= maxHp ? 'disabled' : ''}>Repair (${FULL_REPAIR_PORT_COST}g)</button>
          ${this.state.data.bounty > 0 ? `<button class="brass-btn sm danger" id="btn-clear-bounty">Pardon (${this.state.data.bounty * 65}g)</button>` : ''}
        </div>
      </div>
      ${!port ? `<p class="hint-line">Sail near an Outpost Port (teal beacon) to sell loot or buy full hull repairs. Upgrades can be ordered anytime!</p>` : ''}
      <h4>Ship Upgrades</h4>
      <div class="card-list">${upgHtml}</div>
      <h4>Special Munitions</h4>
      <div class="card-list">${ammoHtml}</div>
    `;

    this.modalBody.querySelector('#btn-sell-cargo')?.addEventListener('click', () => this.handlers.sellAllCargo(false));
    this.modalBody.querySelector('#btn-full-repair')?.addEventListener('click', () => this.handlers.repairShipFull());
    this.modalBody.querySelector('#btn-clear-bounty')?.addEventListener('click', () => this.handlers.payBounty());
    this.modalBody.querySelectorAll('[data-buy-upg]').forEach((b) =>
      b.addEventListener('click', () => this.handlers.buyUpgrade(b.getAttribute('data-buy-upg')))
    );
    this.modalBody.querySelectorAll('[data-buy-ammo]').forEach((b) =>
      b.addEventListener('click', () => this.handlers.buyAmmo(b.getAttribute('data-buy-ammo')))
    );
  }

  renderShipyardModal() {
    this.modalTitle.textContent = 'Shipyard & Fleet Cosmetics';
    const d = this.state.data;

    const shipsHtml = SHIP_TIERS.map((t) => {
      const owned = d.ownedTiers.includes(t.tier);
      const active = d.activeTier === t.tier;
      const locked = !owned && d.level < t.unlockLevel;
      return `
        <div class="ship-card ${active ? 'active' : ''}">
          <div class="ship-head">
            <strong>${t.name}</strong>
            <span class="tag-pill">${t.cannonsPerSide * 2} Guns · ${t.mastCount} Mast${t.mastCount > 1 ? 's' : ''}</span>
          </div>
          <p>${t.desc}</p>
          <div class="stat-mini">HP ${t.hp} · Spd ${t.speed} · Cargo ${t.cargoCap} · Crew ${t.crewSlots}</div>
          <button class="brass-btn sm ${active ? 'green' : ''}" data-ship-tier="${t.tier}" ${active ? 'disabled' : ''}>
            ${active ? 'Sailing' : owned ? 'Equip' : locked ? `Unlock Lv.${t.unlockLevel}` : `Buy ${t.cost}g`}
          </button>
        </div>
      `;
    }).join('');

    const sailSwatches = SAIL_COLORS.map((c) => {
      const owned = d.ownedCosmetics.sails.includes(c.id);
      const sel = d.cosmetics.sailColorId === c.id;
      return `<button class="swatch-btn ${sel ? 'sel' : ''}" data-cos-sail="${c.id}" title="${c.name}${owned ? '' : ` (${c.cost}g)`}" style="background:${c.hex}">${owned ? '' : `<span>${c.cost}</span>`}</button>`;
    }).join('');

    const patternBtns = SAIL_PATTERNS.map((p) => {
      const owned = d.ownedCosmetics.patterns.includes(p.id);
      const sel = d.cosmetics.sailPatternId === p.id;
      return `<button class="chip-btn ${sel ? 'sel' : ''}" data-cos-pat="${p.id}">${p.name}${owned ? '' : ` · ${p.cost}g`}</button>`;
    }).join('');

    const hullSwatches = HULL_COLORS.map((h) => {
      const owned = d.ownedCosmetics.hulls.includes(h.id);
      const sel = d.cosmetics.hullColorId === h.id;
      return `<button class="swatch-btn ${sel ? 'sel' : ''}" data-cos-hull="${h.id}" title="${h.name}${owned ? '' : ` (${h.cost}g)`}" style="background:${h.hex}">${owned ? '' : `<span>${h.cost}</span>`}</button>`;
    }).join('');

    const flagSwatches = FLAG_COLORS.map((f) => {
      const sel = d.cosmetics.flagColorId === f.id;
      return `<button class="swatch-btn ${sel ? 'sel' : ''}" data-cos-flag="${f.id}" title="${f.name}" style="background:${f.hex}"></button>`;
    }).join('');

    this.modalBody.innerHTML = `
      <h4>Progressive Ship Classes</h4>
      <div class="ship-grid">${shipsHtml}</div>
      <h4>Sail Color</h4>
      <div class="swatch-row">${sailSwatches}</div>
      <h4>Sail Emblem / Pattern</h4>
      <div class="swatch-row">${patternBtns}</div>
      <h4>Hull Timber & Pennant</h4>
      <div class="swatch-row">${hullSwatches} <span class="divider"></span> ${flagSwatches}</div>
    `;

    this.modalBody.querySelectorAll('[data-ship-tier]').forEach((b) =>
      b.addEventListener('click', () => this.handlers.buyOrSelectShip(Number(b.getAttribute('data-ship-tier'))))
    );
    this.modalBody.querySelectorAll('[data-cos-sail]').forEach((b) =>
      b.addEventListener('click', () => this.handlers.cosmeticAction('sail', b.getAttribute('data-cos-sail')))
    );
    this.modalBody.querySelectorAll('[data-cos-pat]').forEach((b) =>
      b.addEventListener('click', () => this.handlers.cosmeticAction('pattern', b.getAttribute('data-cos-pat')))
    );
    this.modalBody.querySelectorAll('[data-cos-hull]').forEach((b) =>
      b.addEventListener('click', () => this.handlers.cosmeticAction('hull', b.getAttribute('data-cos-hull')))
    );
    this.modalBody.querySelectorAll('[data-cos-flag]').forEach((b) =>
      b.addEventListener('click', () => this.handlers.cosmeticAction('flag', b.getAttribute('data-cos-flag')))
    );
  }

  renderClanModal() {
    this.modalTitle.textContent = 'AI Crew & Clans';
    const d = this.state.data;
    const maxSlots = this.state.getTierSpec().crewSlots;

    const crewHtml = CREW_ROLES.map((r) => {
      const hired = d.crew.includes(r.id);
      return `
        <div class="shop-row">
          <div>
            <strong style="color:${r.accent}">${r.name}</strong>
            <p>${r.desc}</p>
          </div>
          <button class="brass-btn sm ${hired ? 'green' : ''}" data-hire-crew="${r.id}" ${hired ? 'disabled' : ''}>
            ${hired ? 'Aboard' : `Hire ${r.cost}g`}
          </button>
        </div>
      `;
    }).join('');

    const clansHtml = this.clans.length
      ? this.clans.map((c) => `
          <tr>
            <td><strong>[${this.escapeHtml(c.tag)}]</strong></td>
            <td>${c.members}</td>
            <td>${c.goldTotal.toLocaleString()}g</td>
            <td>${c.sinksTotal}</td>
          </tr>
        `).join('')
      : `<tr><td colspan="4" style="text-align:center;opacity:0.7">Set a Clan Tag in Profile to fly your fleet banner!</td></tr>`;

    this.modalBody.innerHTML = `
      <h4>Hired Crewmates (${d.crew.length}/${maxSlots} Slots)</h4>
      <div class="card-list">${crewHtml}</div>
      <h4>Active Clans / Crews</h4>
      <table class="naut-table">
        <thead><tr><th>Tag</th><th>Captains</th><th>Gold</th><th>Sinks</th></tr></thead>
        <tbody>${clansHtml}</tbody>
      </table>
      <h4>Sea Hail / Fleet Chat</h4>
      <div class="chat-bar">
        <input id="chat-input" type="text" maxlength="80" placeholder="Ahoy! Hail fellow captains..." />
        <button class="brass-btn sm" id="btn-chat-send">Send</button>
      </div>
    `;

    this.modalBody.querySelectorAll('[data-hire-crew]').forEach((b) =>
      b.addEventListener('click', () => this.handlers.hireCrew(b.getAttribute('data-hire-crew')))
    );
    const send = () => {
      const inp = this.modalBody.querySelector('#chat-input');
      if (inp && inp.value.trim()) {
        this.handlers.sendChat(inp.value);
        inp.value = '';
      }
    };
    this.modalBody.querySelector('#btn-chat-send')?.addEventListener('click', send);
    this.modalBody.querySelector('#chat-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') send();
    });
  }

  renderLeaderboardModal() {
    this.modalTitle.textContent = 'Fleet Leaderboard';
    const rows = this.leaderboard.map((p, idx) => `
      <tr class="${p.id === 'self' ? 'me' : ''}">
        <td>#${idx + 1}</td>
        <td>${p.clan ? `<span class="clan-tag">[${this.escapeHtml(p.clan)}]</span> ` : ''}${this.escapeHtml(p.name)}${p.isAI ? ' <em class="ai-mark">AI</em>' : ''}</td>
        <td>Lv.${p.level}</td>
        <td>${p.gold.toLocaleString()}g</td>
        <td>${p.sinks}</td>
      </tr>
    `).join('');

    this.modalBody.innerHTML = `
      <table class="naut-table">
        <thead><tr><th>Rank</th><th>Captain</th><th>Level</th><th>Gold</th><th>Sinks</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5">Loading seas...</td></tr>'}</tbody>
      </table>
    `;
  }

  renderProfileModal() {
    this.modalTitle.textContent = 'Captain Profile & Settings';
    const d = this.state.data;
    this.modalBody.innerHTML = `
      <div class="form-grid">
        <label>Captain Name <input id="prof-name" maxlength="16" value="${this.escapeHtml(d.name)}" /></label>
        <label>Clan Tag (4 chars) <input id="prof-clan" maxlength="4" value="${this.escapeHtml(d.clan)}" placeholder="KRKN" /></label>
      </div>
      <div class="btn-row" style="margin:10px 0 16px">
        <button class="brass-btn sm green" id="btn-save-prof">Save Profile</button>
      </div>
      <div class="stats-grid">
        <div class="stat-box"><span>Level</span><strong>${d.level}</strong></div>
        <div class="stat-box"><span>Gold</span><strong>${d.gold.toLocaleString()}g</strong></div>
        <div class="stat-box"><span>Ships Sunk</span><strong>${d.sinks}</strong></div>
        <div class="stat-box"><span>Chests Dug</span><strong>${d.treasuresDug}</strong></div>
        <div class="stat-box"><span>Bounty</span><strong>${d.bounty}★</strong></div>
        <div class="stat-box"><span>Ship</span><strong>${this.state.getTierSpec().name}</strong></div>
      </div>
      <h4>Device Optimization</h4>
      <div class="form-grid">
        <label>Graphics Quality
          <select id="set-quality">
            <option value="auto" ${d.settings.quality === 'auto' ? 'selected' : ''}>Auto (Recommended)</option>
            <option value="high" ${d.settings.quality === 'high' ? 'selected' : ''}>High Desktop</option>
            <option value="eco" ${d.settings.quality === 'eco' ? 'selected' : ''}>Eco (Chromebook/Battery)</option>
          </select>
        </label>
        <label>Touch Controls
          <select id="set-touch">
            <option value="auto" ${d.settings.touchMode === 'auto' ? 'selected' : ''}>Auto-Detect</option>
            <option value="on" ${d.settings.touchMode === 'on' ? 'selected' : ''}>Always On</option>
            <option value="off" ${d.settings.touchMode === 'off' ? 'selected' : ''}>Always Off</option>
          </select>
        </label>
      </div>
    `;

    this.modalBody.querySelector('#btn-save-prof')?.addEventListener('click', () => {
      const n = this.modalBody.querySelector('#prof-name').value;
      const c = this.modalBody.querySelector('#prof-clan').value;
      this.handlers.updateProfile(n, c);
    });
    this.modalBody.querySelector('#set-quality')?.addEventListener('change', (e) => {
      this.handlers.updateSettings({ quality: e.target.value });
    });
    this.modalBody.querySelector('#set-touch')?.addEventListener('change', (e) => {
      this.handlers.updateSettings({ touchMode: e.target.value });
    });
  }

  escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }
}
