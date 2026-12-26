import * as THREE from 'three';
import {
  WORLD_HALF,
  WORLD_SOFT_LIMIT,
  SAFE_PORT_RADIUS,
  DAY_CYCLE_SECONDS,
  SHIP_TIERS,
  UPGRADES,
  AMMO_TYPES,
  CREW_ROLES,
  SAIL_COLORS,
  SAIL_PATTERNS,
  HULL_COLORS,
  FLAG_COLORS,
  REPAIR_COST,
  REPAIR_COOLDOWN,
  REPAIR_AMOUNT_RATIO,
  FULL_REPAIR_PORT_COST,
  AI_RIVAL_PROFILES,
  getShipTier,
  getUpgradeCost,
  xpForLevel,
  sanitizeText,
  sanitizeClan
} from './config.js';
import {
  ISLAND_DEFS,
  FORT_ISLANDS,
  DEFAULT_SPAWN,
  TRADE_ROUTE,
  getGroundInfo,
  getDockTransform,
  getNearestIsland,
  getWorldNpcLocations,
  getAllTreasureSpots,
  getShoreRadius
} from './worldData.js';
import { sound } from './audio.js';
import { OceanAndSky, getWaveHeight } from './ocean.js';
import {
  createShipModel,
  applyShipCosmetics,
  updateShipAnimation,
  createPirateCharacter,
  animatePirateCharacter,
  createIslandModel,
  createFloatingLootModel,
  createTreasureSpotVisual,
  createProjectileMesh
} from './models.js';
import { getParticleTexture } from './textures.js';
import { GameState } from './state.js';
import { NetClient } from './net.js';
import { GameUI } from './ui.js';

function isTouchDevice() {
  return (
    window.matchMedia?.('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0
  );
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

class SaltyHorizonGame {
  constructor() {
    this.state = new GameState();
    this.started = false;
    this.isLowPower = this.detectLowPower();
    this.time = 0;
    this.timeOfDay = 0.32; // Crisp bright morning sunlight
    this.windAngle = 0.65;
    this.windSpeed = 0.85;
    this.hitCooldown = 0;
    this.shakeAmount = 0;

    // Player runtime ship & character state
    this.ship = {
      x: DEFAULT_SPAWN.x,
      z: DEFAULT_SPAWN.z,
      yaw: DEFAULT_SPAWN.yaw,
      speed: 0,
      throttle: 0.45,
      vx: 0,
      vz: 0,
      turnVel: 0,
      anchored: true,
      hp: this.state.getMaxHp(),
      maxHp: this.state.getMaxHp(),
      reloadL: 0,
      reloadR: 0,
      repairCd: 0,
      burningTimer: 0,
      slowedTimer: 0,
      sunk: false,
      sunkTimer: 0,
      sinkDepth: 0,
      selectedAmmo: 'round',
      model: null,
      deckTiltZ: 0,
      deckTiltX: 0
    };

    this.mode = 'ship'; // 'ship' | 'foot'
    this.foot = {
      x: DEFAULT_SPAWN.x,
      y: 2.0,
      z: DEFAULT_SPAWN.z,
      vy: 0,
      yaw: DEFAULT_SPAWN.yaw,
      grounded: true,
      swimming: false,
      onDeck: false,
      diggingTimer: 0,
      digTarget: null,
      stepTimer: 0,
      model: null
    };

    // Camera orbit & zoom state
    this.camYaw = DEFAULT_SPAWN.yaw;
    this.camPitch = 0.36;
    this.camDist = 24;
    this.camTarget = new THREE.Vector3();
    this.camCurrentPos = new THREE.Vector3(-48, 12, 62);

    // Input state
    this.keys = new Set();
    this.touchMove = { x: 0, y: 0 };
    this.activePointers = new Map();
    this.pointerOrbit = null;

    // World entities
    this.islands = [];
    this.npcs = [];
    this.treasureSpots = [];
    this.lootItems = new Map();
    this.localLootSeq = 1;
    this.aiShips = [];
    this.remotePlayers = new Map();
    this.projectiles = [];
    this.particles = [];
    this.floatingTexts = [];
    this.contextAction = null;
    this.lastHudUpdate = 0;
    this.lastLbUpdate = 0;
    this.safePortName = '';
    this.leaderboard = [];
    this.clans = [];

    this.particleTex = getParticleTexture();
    this.sharedBoxGeo = new THREE.BoxGeometry(0.32, 0.14, 0.85);
    this.sharedDropGeo = new THREE.SphereGeometry(0.35, 5, 4);

    // Setup Three.js Renderer + Scene + Camera
    this.canvas = document.getElementById('game-canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.isLowPower,
      powerPreference: 'high-performance'
    });
    this.applyPixelRatio();
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.4, 720);

    // Ocean & Sky
    this.env = new OceanAndSky(this.scene, this.isLowPower);

    // Build Islands, Docks, Forts, NPCs & Treasure Spots
    this.buildWorld();

    // Build Player Ship & On-Foot Pirate
    this.rebuildPlayerShip();
    this.foot.model = createPirateCharacter('#c83e37', 'tricorn');
    this.foot.model.root.visible = false;
    this.scene.add(this.foot.model.root);

    // Spawn AI Fleet (Merchants, Pirates, Navy patrols) + initial floating loot
    this.spawnInitialAIFleet();
    this.seedFloatingLoot();

    // Setup Audio
    sound.setMuted(this.state.data.settings.muted);

    // Setup UI
    this.ui = new GameUI(this.state, this.buildUIHandlers());
    this.ui.setTouchVisible(this.shouldShowTouchControls());
    this.ui.setTitleVisible(true);

    // Networking (auto-falls back to Single-Player cleanly)
    this.net = new NetClient(this.buildNetCallbacks());
    this.connectNetwork();

    // Input listeners
    this.bindEvents();

    // Start loop immediately so the Title Screen shows the living 3D sunlit world!
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  detectLowPower() {
    const q = this.state.data.settings.quality;
    if (q === 'eco') return true;
    if (q === 'high') return false;
    return isTouchDevice() || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
  }

  shouldShowTouchControls() {
    const m = this.state.data.settings.touchMode;
    if (m === 'on') return true;
    if (m === 'off') return false;
    return isTouchDevice();
  }

  applyPixelRatio() {
    const q = this.state.data.settings.quality;
    const raw = window.devicePixelRatio || 1;
    const cap = q === 'eco' ? 1.0 : this.isLowPower ? 1.35 : 1.75;
    this.renderer.setPixelRatio(Math.min(raw, cap));
  }

  buildWorld() {
    for (const def of ISLAND_DEFS) {
      const visual = createIslandModel(def);
      this.scene.add(visual.root);
      this.islands.push({ def, visual });
      if (def.type === 'port') {
        this.npcs.push(...getWorldNpcLocations(def));
      }
    }

    const spots = getAllTreasureSpots();
    for (const s of spots) {
      const visual = createTreasureSpotVisual(s);
      this.scene.add(visual.root);
      this.treasureSpots.push({
        ...s,
        visual,
        respawnAt: 0,
        active: true
      });
    }
  }

  rebuildPlayerShip() {
    if (this.ship.model) {
      this.scene.remove(this.ship.model.root);
    }
    const c = this.state.getCosmeticColors();
    this.ship.model = createShipModel({
      tierIndex: this.state.data.activeTier,
      sailColor: c.sailColor,
      sailPattern: c.sailPattern,
      hullColor: c.hullColor,
      trimColor: c.trimColor,
      flagColor: c.flagColor,
      faction: 'player',
      name: '',
      clan: ''
    });
    this.ship.maxHp = this.state.getMaxHp();
    this.ship.hp = Math.min(this.ship.hp || this.ship.maxHp, this.ship.maxHp);
    if (this.ship.hp <= 0) this.ship.hp = this.ship.maxHp;
    this.updateCrewVisuals();
    this.ship.model.root.position.set(this.ship.x, getWaveHeight(this.ship.x, this.ship.z, this.time), this.ship.z);
    this.ship.model.root.rotation.y = this.ship.yaw;
    this.scene.add(this.ship.model.root);
  }

  updateCrewVisuals() {
    if (!this.ship.model) return;
    for (const [role, mesh] of Object.entries(this.ship.model.crewMeshes)) {
      mesh.visible = this.state.data.crew.includes(role);
    }
  }

  seedFloatingLoot() {
    const spots = [
      { x: -4, z: 34, value: 45, kind: 'barrel' },
      { x: 34, z: -18, value: 65, kind: 'chest' },
      { x: 76, z: 42, value: 55, kind: 'barrel' },
      { x: -48, z: -42, value: 80, kind: 'chest' },
      { x: 108, z: -64, value: 60, kind: 'barrel' },
      { x: 52, z: 108, value: 85, kind: 'chest' }
    ];
    for (const s of spots) {
      this.spawnLootLocal(`loc_${this.localLootSeq++}`, s.x, s.z, s.value, s.kind);
    }
  }

  spawnLootLocal(id, x, z, value, kind = 'chest') {
    if (this.lootItems.has(id)) return;
    const mesh = createFloatingLootModel(kind);
    mesh.position.set(x, getWaveHeight(x, z, this.time), z);
    this.scene.add(mesh);
    this.lootItems.set(id, { id, x, z, value, kind, mesh, phase: Math.random() * 6 });
  }

  removeLootLocal(id) {
    const item = this.lootItems.get(id);
    if (!item) return;
    this.scene.remove(item.mesh);
    this.lootItems.delete(id);
  }

  spawnInitialAIFleet() {
    // 3 Merchant cargo ships patrolling between ports
    for (let i = 0; i < 3; i++) {
      const wp = TRADE_ROUTE[i % TRADE_ROUTE.length];
      this.spawnAIShip('merchant', wp.x + 12, wp.z + 10, i === 2 ? 1 : 0, {
        name: ['Golden Fleece', 'Spice Runner', 'Coral Trader'][i],
        routeIndex: (i + 1) % TRADE_ROUTE.length
      });
    }
    // 3 Pirate raiders roaming open seas (well clear of Port Tortuga exit lane)
    const pCoords = [
      { x: 92, z: -56, tier: 0 },
      { x: 52, z: 112, tier: 1 },
      { x: -122, z: -68, tier: 0 }
    ];
    pCoords.forEach((p, idx) => {
      this.spawnAIShip('pirate', p.x, p.z, p.tier, {
        name: ['Scurvy Dog', 'Crimson Fang', 'Bone Rattler'][idx]
      });
    });
    // 2 Royal Navy ships patrolling near the 2 forts
    FORT_ISLANDS.forEach((f, idx) => {
      this.spawnAIShip('navy', f.x + 56, f.z + (idx === 0 ? 38 : -38), 1, {
        name: idx === 0 ? 'HMS Vanguard' : 'HMS Sovereign',
        homeFort: f
      });
    });

    // 5 Named AI Rival Captains simulating bustling multiplayer leaderboard & seas (used in Single-Player)
    AI_RIVAL_PROFILES.forEach((prof, idx) => {
      const angle = (idx / AI_RIVAL_PROFILES.length) * Math.PI * 2 + 0.4;
      const dist = 120 + (idx % 2) * 55;
      const rx = Math.cos(angle) * dist;
      const rz = Math.sin(angle) * dist;
      const tierIdx = idx === 0 ? 2 : idx <= 2 ? 1 : 0;
      this.spawnAIShip('rival', rx, rz, tierIdx, {
        name: prof.name,
        clan: prof.clan,
        sailColor: prof.sailColor,
        sailPattern: prof.sailPattern,
        hullColor: prof.hullColor,
        flagColor: prof.flagColor,
        gold: 260 + idx * 145 + Math.round(Math.random() * 120),
        level: 2 + (tierIdx * 3) + (idx % 2),
        sinks: 1 + (idx * 2) % 6
      });
    });
  }

  spawnAIShip(faction, x, z, tierIndex = 0, extra = {}) {
    const tier = getShipTier(tierIndex);
    const sailColor =
      extra.sailColor ||
      (faction === 'merchant' ? '#f5ecd7' :
      faction === 'pirate' ? '#2c292b' :
      faction === 'navy' ? '#244b85' : '#2396a8');
    const sailPattern =
      extra.sailPattern ||
      (faction === 'merchant' ? 'sun' :
      faction === 'pirate' ? 'skull' :
      faction === 'navy' ? 'solid' : 'hstripes');
    const hullColor =
      extra.hullColor ||
      (faction === 'merchant' ? '#8c6137' :
      faction === 'pirate' ? '#3a2d28' :
      faction === 'navy' ? '#5e4229' : '#7a4b2a');
    const flagColor =
      extra.flagColor ||
      (faction === 'merchant' ? '#f0b429' :
      faction === 'pirate' ? '#d9382e' :
      faction === 'navy' ? '#3b82f6' : '#1ec8b8');

    const model = createShipModel({
      tierIndex,
      sailColor,
      sailPattern,
      hullColor,
      flagColor,
      faction,
      name: extra.name || '',
      clan: extra.clan || ''
    });
    model.root.position.set(x, 0, z);
    this.scene.add(model.root);

    const maxHp = Math.round(tier.hp * (faction === 'merchant' ? 0.85 : faction === 'navy' ? 1.15 : 0.92));
    const ai = {
      id: `ai_${faction}_${Math.random().toString(36).slice(2, 8)}`,
      faction,
      name: extra.name || faction,
      clan: extra.clan || '',
      tierIndex,
      tier,
      x,
      z,
      yaw: Math.random() * Math.PI * 2,
      speed: 0,
      hp: maxHp,
      maxHp,
      reload: 1.5 + Math.random() * 1.5,
      state: faction === 'merchant' ? 'trade' : 'patrol',
      routeIndex: extra.routeIndex || 0,
      homeFort: extra.homeFort || null,
      targetX: x + (Math.random() - 0.5) * 90,
      targetZ: z + (Math.random() - 0.5) * 90,
      wanderTimer: 4 + Math.random() * 6,
      burningTimer: 0,
      slowedTimer: 0,
      sunk: false,
      sunkTimer: 0,
      sinkDepth: 0,
      model,
      gold: extra.gold || 0,
      level: extra.level || tierIndex * 3 + 1,
      sinks: extra.sinks || 0,
      bounty: faction === 'pirate' ? 2 : 0,
      isHunter: Boolean(extra.isHunter)
    };
    this.aiShips.push(ai);
    return ai;
  }

  buildNetCallbacks() {
    return {
      onStatus: (mode) => {
        this.ui.setNetStatus(mode);
        // Hide rival AI bots when real multiplayer is active so players fight real humans + bots!
        const showRivals = mode !== 'multi';
        for (const ai of this.aiShips) {
          if (ai.faction === 'rival') {
            ai.model.root.visible = showRivals && !ai.sunk;
          }
        }
        this.refreshLeaderboard();
      },
      onWorldInit: (data) => {
        this.timeOfDay = data.timeOfDay ?? this.timeOfDay;
        this.windAngle = data.windAngle ?? this.windAngle;
        this.windSpeed = data.windSpeed ?? this.windSpeed;
        if (Array.isArray(data.loot)) {
          for (const item of data.loot) {
            this.spawnLootLocal(item.id, item.x, item.z, item.value, item.kind);
          }
        }
        if (data.treasureCooldowns) {
          for (const [id, until] of Object.entries(data.treasureCooldowns)) {
            const s = this.treasureSpots.find((t) => t.id === id);
            if (s) s.respawnAt = until;
          }
        }
        if (Array.isArray(data.players)) {
          for (const p of data.players) {
            if (p.id !== this.net.selfId) this.upsertRemotePlayer(p);
          }
        }
        if (data.leaderboard) {
          this.leaderboard = data.leaderboard;
          this.clans = data.clans || [];
          this.ui.setLeaderboard(this.leaderboard, this.clans);
        }
      },
      onWorldTick: (data) => {
        if (Number.isFinite(data.timeOfDay)) this.timeOfDay = data.timeOfDay;
        if (Number.isFinite(data.windAngle)) this.windAngle = data.windAngle;
        if (Number.isFinite(data.windSpeed)) this.windSpeed = data.windSpeed;
        if (Array.isArray(data.players)) {
          const seen = new Set();
          for (const p of data.players) {
            if (p.id === this.net.selfId) continue;
            seen.add(p.id);
            this.upsertRemotePlayer(p);
          }
          for (const id of this.remotePlayers.keys()) {
            if (!seen.has(id)) this.removeRemotePlayer(id);
          }
        }
      },
      onPlayerJoined: (p) => {
        if (p.id !== this.net.selfId) this.upsertRemotePlayer(p);
      },
      onPlayerLeft: (d) => this.removeRemotePlayer(d.id),
      onCannonFired: (d) => {
        if (d.shooterId === this.net.selfId) return;
        this.spawnProjectile(d.x, d.y, d.z, d.vx, d.vy, d.vz, d.ammo, d.damage, d.shooterId, false);
        const dist = Math.hypot(d.x - this.ship.x, d.z - this.ship.z);
        if (dist < 130) sound.playCannon(Math.max(0.08, 1 - dist / 130));
      },
      onShipDamaged: (d) => {
        this.damagePlayerShip(d.damage, d.ammo, d.attackerName);
      },
      onKillCredit: (d) => {
        const reward = 140 + (d.victimTier || 0) * 90;
        this.state.addGold(reward);
        this.state.data.sinks += 1;
        this.state.data.bounty = Math.min(5, this.state.data.bounty + 1);
        const lvl = this.state.addXp(110 + (d.victimTier || 0) * 60);
        this.ui.toast(`Sank ${d.victimName}! +${reward}g`, 'gold');
        sound.playGold();
        if (lvl) this.onLevelUp();
      },
      onLootSpawn: (item) => {
        this.spawnLootLocal(item.id, item.x, item.z, item.value, item.kind);
      },
      onLootRemoved: (d) => this.removeLootLocal(d.id),
      onLootAward: (d) => {
        this.awardLoot(d.value, d.kind);
      },
      onTreasureDug: (d) => {
        const s = this.treasureSpots.find((t) => t.id === d.spotId);
        if (s) s.respawnAt = d.respawnAt;
      },
      onFeedEvent: (ev) => this.ui.pushFeed(ev.text, ev.kind),
      onLeaderboard: (data) => {
        if (this.net.mode === 'multi') {
          this.leaderboard = data.leaderboard || [];
          this.clans = data.clans || [];
          this.ui.setLeaderboard(this.leaderboard, this.clans);
        }
      }
    };
  }

  connectNetwork() {
    const c = this.state.getCosmeticColors();
    this.net.connect({
      name: this.state.data.name,
      clan: this.state.data.clan,
      tier: this.state.data.activeTier,
      level: this.state.data.level,
      gold: this.state.data.gold,
      sinks: this.state.data.sinks,
      bounty: this.state.data.bounty,
      hp: this.ship.hp,
      maxHp: this.ship.maxHp,
      ...c
    });
  }

  upsertRemotePlayer(p) {
    let rp = this.remotePlayers.get(p.id);
    if (!rp || rp.tier !== p.tier || rp.sailColor !== p.sailColor || rp.sailPattern !== p.sailPattern || rp.hullColor !== p.hullColor || rp.clan !== p.clan || rp.name !== p.name) {
      if (rp) {
        this.scene.remove(rp.model.root);
        this.scene.remove(rp.footModel.root);
      }
      const model = createShipModel({
        tierIndex: p.tier || 0,
        sailColor: p.sailColor,
        sailPattern: p.sailPattern,
        hullColor: p.hullColor,
        flagColor: p.flagColor,
        faction: 'player',
        name: p.name,
        clan: p.clan
      });
      const footModel = createPirateCharacter(p.flagColor || '#3ee0cf', 'tricorn');
      this.scene.add(model.root);
      this.scene.add(footModel.root);
      rp = {
        id: p.id,
        model,
        footModel,
        tier: p.tier,
        sailColor: p.sailColor,
        sailPattern: p.sailPattern,
        hullColor: p.hullColor,
        clan: p.clan,
        name: p.name,
        target: p,
        x: p.x,
        z: p.z,
        yaw: p.yaw,
        footX: p.footX,
        footY: p.footY,
        footZ: p.footZ,
        footYaw: p.footYaw
      };
      this.remotePlayers.set(p.id, rp);
    } else {
      rp.target = p;
    }
  }

  removeRemotePlayer(id) {
    const rp = this.remotePlayers.get(id);
    if (!rp) return;
    this.scene.remove(rp.model.root);
    this.scene.remove(rp.footModel.root);
    this.remotePlayers.delete(id);
  }

  buildUIHandlers() {
    return {
      startGame: (name, clan) => {
        sound.unlock();
        this.state.data.name = sanitizeText(name, 16, this.state.data.name);
        this.state.data.clan = sanitizeClan(clan);
        this.state.save();
        this.started = true;
        this.ship.anchored = false;
        this.ui.setTitleVisible(false);
        this.ui.toast(`Set sail, Capt. ${this.state.data.name}!`, 'info');
        sound.playAnchor(false);
        this.net.sendJoinUpdate({
          name: this.state.data.name,
          clan: this.state.data.clan,
          tier: this.state.data.activeTier,
          level: this.state.data.level,
          gold: this.state.data.gold,
          sinks: this.state.data.sinks,
          bounty: this.state.data.bounty,
          hp: this.ship.hp,
          maxHp: this.ship.maxHp,
          ...this.state.getCosmeticColors()
        });
      },
      fireBroadside: (side) => {
        sound.unlock();
        this.firePlayerBroadside(side);
      },
      triggerRepair: () => {
        sound.unlock();
        this.repairQuick();
      },
      toggleAnchor: () => {
        sound.unlock();
        this.toggleAnchor();
      },
      triggerAction: () => {
        sound.unlock();
        this.performContextAction();
      },
      triggerJump: () => {
        sound.unlock();
        this.performJump();
      },
      setTouchMove: (x, y) => {
        this.touchMove.x = x;
        this.touchMove.y = y;
      },
      cycleAmmo: () => {
        const order = ['round', 'chain', 'fire'];
        const next = order[(order.indexOf(this.ship.selectedAmmo) + 1) % order.length];
        this.setAmmo(next);
      },
      setAmmo: (id) => this.setAmmo(id),
      buyUpgrade: (upgradeId) => {
        const cur = this.state.data.upgrades[upgradeId] || 0;
        const cost = getUpgradeCost(upgradeId, cur);
        if (cost === null) return;
        if (!this.state.spendGold(cost)) {
          this.ui.toast('Not enough gold!', 'warn');
          return;
        }
        this.state.data.upgrades[upgradeId] = cur + 1;
        this.state.save();
        this.ship.maxHp = this.state.getMaxHp();
        if (upgradeId === 'hull') this.ship.hp = Math.min(this.ship.maxHp, this.ship.hp + 45);
        sound.playGold();
        this.ui.toast(`${UPGRADES[upgradeId].name} Rank ${cur + 1}!`, 'gold');
        this.ui.refreshActiveModal();
      },
      buyAmmo: (ammoId) => {
        const spec = AMMO_TYPES[ammoId];
        if (!spec || spec.unlimited) return;
        if (!this.state.spendGold(spec.packCost)) {
          this.ui.toast('Not enough gold!', 'warn');
          return;
        }
        this.state.data.ammo[ammoId] = (this.state.data.ammo[ammoId] || 0) + spec.packSize;
        this.state.save();
        sound.playGold();
        this.ui.toast(`+${spec.packSize} ${spec.name}!`, 'gold');
        this.ui.refreshActiveModal();
      },
      buyOrSelectShip: (tierIdx) => {
        const spec = getShipTier(tierIdx);
        if (this.state.data.ownedTiers.includes(tierIdx)) {
          this.state.data.activeTier = tierIdx;
          this.state.save();
          this.rebuildPlayerShip();
          this.ship.hp = this.ship.maxHp;
          sound.playAnchor(false);
          this.ui.toast(`Boarded ${spec.name}!`, 'info');
          this.ui.refreshActiveModal();
          return;
        }
        if (this.state.data.level < spec.unlockLevel) {
          this.ui.toast(`Reach Level ${spec.unlockLevel} to unlock!`, 'warn');
          return;
        }
        if (!this.state.spendGold(spec.cost)) {
          this.ui.toast('Not enough gold!', 'warn');
          return;
        }
        this.state.data.ownedTiers.push(tierIdx);
        this.state.data.activeTier = tierIdx;
        this.state.save();
        this.rebuildPlayerShip();
        this.ship.hp = this.ship.maxHp;
        sound.playLevelUp();
        this.ui.toast(`New Ship: ${spec.name}!`, 'gold');
        this.ui.refreshActiveModal();
      },
      cosmeticAction: (kind, id) => {
        if (kind === 'sail') {
          const item = SAIL_COLORS.find((c) => c.id === id);
          if (!item) return;
          if (!this.state.data.ownedCosmetics.sails.includes(id)) {
            if (!this.state.spendGold(item.cost)) return this.ui.toast('Not enough gold!', 'warn');
            this.state.data.ownedCosmetics.sails.push(id);
            sound.playGold();
          }
          this.state.data.cosmetics.sailColorId = id;
        } else if (kind === 'pattern') {
          const item = SAIL_PATTERNS.find((c) => c.id === id);
          if (!item) return;
          if (!this.state.data.ownedCosmetics.patterns.includes(id)) {
            if (!this.state.spendGold(item.cost)) return this.ui.toast('Not enough gold!', 'warn');
            this.state.data.ownedCosmetics.patterns.push(id);
            sound.playGold();
          }
          this.state.data.cosmetics.sailPatternId = id;
        } else if (kind === 'hull') {
          const item = HULL_COLORS.find((c) => c.id === id);
          if (!item) return;
          if (!this.state.data.ownedCosmetics.hulls.includes(id)) {
            if (!this.state.spendGold(item.cost)) return this.ui.toast('Not enough gold!', 'warn');
            this.state.data.ownedCosmetics.hulls.push(id);
            sound.playGold();
          }
          this.state.data.cosmetics.hullColorId = id;
        } else if (kind === 'flag') {
          this.state.data.cosmetics.flagColorId = id;
        }
        this.state.save();
        applyShipCosmetics(this.ship.model, this.state.getCosmeticColors());
        this.ui.refreshActiveModal();
      },
      hireCrew: (roleId) => {
        const role = CREW_ROLES.find((r) => r.id === roleId);
        if (!role || this.state.data.crew.includes(roleId)) return;
        const maxSlots = this.state.getTierSpec().crewSlots;
        if (this.state.data.crew.length >= maxSlots) {
          this.ui.toast(`Upgrade ship for more crew slots (${maxSlots}/${maxSlots})!`, 'warn');
          return;
        }
        if (!this.state.spendGold(role.cost)) {
          this.ui.toast('Not enough gold!', 'warn');
          return;
        }
        this.state.data.crew.push(roleId);
        this.state.save();
        this.updateCrewVisuals();
        sound.playGold();
        this.ui.toast(`Hired ${role.name}!`, 'gold');
        this.ui.refreshActiveModal();
      },
      sellAllCargo: (onFootBonus = false) => {
        if (!this.safePortName && !onFootBonus) {
          this.ui.toast('Sail into an Outpost Port to sell cargo!', 'warn');
          return;
        }
        let sold = 0;
        let totalGold = 0;
        if (this.state.data.carrying) {
          totalGold += Math.round(this.state.data.carryingValue * (onFootBonus ? 1.15 : 1.0));
          this.state.data.carrying = false;
          this.state.data.carryingValue = 0;
          sold += 1;
        }
        if (this.state.data.cargo > 0) {
          totalGold += Math.round(this.state.data.cargoValue);
          sold += this.state.data.cargo;
          this.state.data.cargo = 0;
          this.state.data.cargoValue = 0;
        }
        if (sold === 0) {
          this.ui.toast('No treasure chests to sell yet!', 'info');
          return;
        }
        this.state.addGold(totalGold);
        this.state.data.chestsSold += sold;
        this.state.data.bounty = Math.max(0, this.state.data.bounty - 1);
        const lvl = this.state.addXp(sold * 48);
        sound.playGold();
        this.ui.toast(`Sold ${sold} chest${sold > 1 ? 's' : ''} for +${totalGold}g!${onFootBonus ? ' (+15% foot bonus!)' : ''}`, 'gold');
        if (lvl) this.onLevelUp();
        this.ui.refreshActiveModal();
      },
      repairShipFull: () => {
        if (!this.safePortName) {
          this.ui.toast('Visit an Outpost Port for full repair!', 'warn');
          return;
        }
        if (this.ship.hp >= this.ship.maxHp) {
          this.ui.toast('Hull is already spotless!', 'info');
          return;
        }
        if (!this.state.spendGold(FULL_REPAIR_PORT_COST)) {
          this.ui.toast('Not enough gold!', 'warn');
          return;
        }
        this.ship.hp = this.ship.maxHp;
        this.ship.burningTimer = 0;
        this.ship.slowedTimer = 0;
        sound.playRepair();
        this.ui.toast('Hull fully restored!', 'info');
        this.ui.refreshActiveModal();
      },
      payBounty: () => {
        if (this.state.data.bounty <= 0) return;
        const cost = this.state.data.bounty * 65;
        if (!this.state.spendGold(cost)) {
          this.ui.toast('Not enough gold to clear bounty!', 'warn');
          return;
        }
        this.state.data.bounty = 0;
        this.state.save();
        sound.playGold();
        this.ui.toast('Royal Navy pardon granted!', 'info');
        this.ui.refreshActiveModal();
      },
      updateProfile: (name, clan) => {
        this.state.data.name = sanitizeText(name, 16, this.state.data.name);
        this.state.data.clan = sanitizeClan(clan);
        this.state.save();
        this.ui.toast('Profile saved!', 'info');
        this.refreshLeaderboard();
      },
      sendChat: (msg) => {
        if (this.net.mode === 'multi') {
          this.net.emitChat(msg);
        } else {
          this.ui.pushFeed(`${this.state.data.clan ? `[${this.state.data.clan}] ` : ''}${this.state.data.name}: ${sanitizeText(msg, 80, '')}`, 'chat');
        }
      },
      updateSettings: (partial) => {
        Object.assign(this.state.data.settings, partial);
        this.state.save();
        sound.setMuted(this.state.data.settings.muted);
        this.isLowPower = this.detectLowPower();
        this.applyPixelRatio();
        this.ui.setTouchVisible(this.shouldShowTouchControls());
      },
      toggleMute: () => {
        sound.unlock();
        const next = !this.state.data.settings.muted;
        this.state.data.settings.muted = next;
        this.state.save();
        sound.setMuted(next);
        this.ui.updateMuteIcon(next);
      },
      getSafePortName: () => this.safePortName,
      getShipHp: () => ({ hp: Math.round(this.ship.hp), maxHp: Math.round(this.ship.maxHp) })
    };
  }

  setAmmo(id) {
    if (!AMMO_TYPES[id]) return;
    if (id !== 'round' && (this.state.data.ammo[id] || 0) <= 0) {
      this.ui.toast(`Out of ${AMMO_TYPES[id].name}! Buy more at port.`, 'warn');
      return;
    }
    this.ship.selectedAmmo = id;
    sound.playTone(id === 'fire' ? 480 : id === 'chain' ? 360 : 280, 0.12, 0.08);
  }

  bindEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
      this.applyPixelRatio();
    });

    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      sound.unlock();
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
        e.preventDefault();
      }
      this.keys.add(k);

      if (!this.started) {
        if (k === 'enter') this.ui.triggerStartFromEnter();
        return;
      }
      if (k === 'q') this.firePlayerBroadside('left');
      else if (k === 'e') this.firePlayerBroadside('right');
      else if (k === 'r') this.repairQuick();
      else if (k === 'f') this.performContextAction();
      else if (k === 'shift' || k === 'x') this.toggleAnchor();
      else if (k === ' ') this.performJump();
      else if (k === '1') this.setAmmo('round');
      else if (k === '2') this.setAmmo('chain');
      else if (k === '3') this.setAmmo('fire');
      else if (k === 'escape') this.ui.closeModal();
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    // Canvas mouse/touch camera orbit & desktop click broadsides
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerdown', (e) => {
      sound.unlock();
      if (!this.started) return;
      this.canvas.setPointerCapture(e.pointerId);
      this.activePointers.set(e.pointerId, {
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: 0,
        button: e.button,
        pointerType: e.pointerType
      });
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const p = this.activePointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.lastX;
      const dy = e.clientY - p.lastY;
      p.moved += Math.hypot(dx, dy);
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      if (p.moved > 5 || p.pointerType === 'touch') {
        this.camYaw -= dx * 0.0068;
        this.camPitch = clamp(this.camPitch + dy * 0.0052, 0.14, 1.08);
      }
    });

    const onPointerUp = (e) => {
      const p = this.activePointers.get(e.pointerId);
      if (!p) return;
      this.activePointers.delete(e.pointerId);
      // Short mouse click fires Left/Right broadside on desktop/Chromebook
      if (p.pointerType === 'mouse' && p.moved < 8 && this.mode === 'ship' && !this.ui.isModalOpen()) {
        if (p.button === 0) this.firePlayerBroadside('left');
        else if (p.button === 2) this.firePlayerBroadside('right');
      }
    };
    this.canvas.addEventListener('pointerup', onPointerUp);
    this.canvas.addEventListener('pointercancel', onPointerUp);

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.camDist = clamp(this.camDist + e.deltaY * 0.018, this.mode === 'foot' ? 6 : 13, 48);
    }, { passive: false });
  }

  toggleAnchor() {
    if (this.mode !== 'ship' || this.ship.sunk) return;
    this.ship.anchored = !this.ship.anchored;
    sound.playAnchor(this.ship.anchored);
    this.ui.toast(this.ship.anchored ? 'Anchor Dropped!' : 'Anchor Raised — Full Sail!', 'info');
  }

  repairQuick() {
    if (this.ship.sunk) return;
    if (this.ship.repairCd > 0) return;
    if (this.ship.hp >= this.ship.maxHp) {
      this.ui.toast('Hull is already intact!', 'info');
      return;
    }
    if (!this.safePortName && this.state.data.gold >= REPAIR_COST) {
      this.state.spendGold(REPAIR_COST);
    }
    const carpBonus = this.state.data.crew.includes('carpenter') ? 1.35 : 1.0;
    const heal = Math.round(this.ship.maxHp * REPAIR_AMOUNT_RATIO * carpBonus);
    this.ship.hp = Math.min(this.ship.maxHp, this.ship.hp + heal);
    this.ship.burningTimer = 0;
    this.ship.repairCd = REPAIR_COOLDOWN;
    sound.playRepair();
    this.spawnBurst(this.ship.x, 2.2, this.ship.z, '#94f2c9', 8, 5);
    this.ui.toast(`Repaired +${heal} HP!`, 'info');
  }

  performJump() {
    if (this.mode !== 'foot') return;
    if (this.foot.grounded || this.foot.swimming) {
      this.foot.vy = this.foot.swimming ? 6.2 : 8.5;
      this.foot.grounded = false;
      this.foot.swimming = false;
      sound.playTone(230, 0.08, 0.1);
    }
  }

  performContextAction() {
    if (this.ship.sunk) return;
    if (this.mode === 'ship') {
      // Disembark onto nearby dock/beach, OR onto own ship deck if at open sea
      this.disembark();
      return;
    }

    // On-foot prioritized smart actions
    const ca = this.contextAction;
    if (!ca) return;

    if (ca.type === 'sell_npc') {
      this.buildUIHandlers().sellAllCargo(true);
      this.spawnBurst(ca.npc.x, ca.npc.y + 1.8, ca.npc.z, '#ffd859', 14, 7);
    } else if (ca.type === 'npc') {
      if (ca.npc.id === 'merchant') this.ui.openModal('shop');
      else if (ca.npc.id === 'shipwright') this.ui.openModal('shipyard');
      else this.ui.openModal('clan');
    } else if (ca.type === 'stow') {
      const cap = this.state.getTierSpec().cargoCap;
      if (this.state.data.cargo >= cap) {
        this.ui.toast(`Cargo hold full (${cap}/${cap})! Sell at an Outpost.`, 'warn');
        return;
      }
      this.state.data.cargo += 1;
      this.state.data.cargoValue += this.state.data.carryingValue;
      this.state.data.carrying = false;
      this.state.data.carryingValue = 0;
      this.state.save();
      sound.playGold();
      this.ui.toast('Chest stowed safely aboard ship!', 'gold');
    } else if (ca.type === 'dig') {
      this.startDigging(ca.spot);
    } else if (ca.type === 'board') {
      this.boardShip();
    }
  }

  disembark() {
    this.ship.anchored = true;
    const { island, edgeDist } = getNearestIsland(this.ship.x, this.ship.z);
    let spawnX = this.ship.x;
    let spawnZ = this.ship.z;
    let spawnY = this.ship.model.tier.deckHeight + 0.35;
    let placedOnLand = false;

    if (island && edgeDist < 34) {
      const d = getDockTransform(island);
      const dToDock = Math.hypot(this.ship.x - d.endX, this.ship.z - d.endZ);
      if (dToDock < 28) {
        spawnX = d.endX - d.dirX * 3.0;
        spawnZ = d.endZ - d.dirZ * 3.0;
        spawnY = d.height + 0.25;
        placedOnLand = true;
      } else {
        const angle = Math.atan2(this.ship.z - island.z, this.ship.x - island.x);
        const sr = getShoreRadius(island, angle) - 2.6;
        spawnX = island.x + Math.cos(angle) * sr;
        spawnZ = island.z + Math.sin(angle) * sr;
        spawnY = Math.max(0.8, getGroundInfo(spawnX, spawnZ).height + 0.2);
        placedOnLand = true;
      }
      this.foot.yaw = Math.atan2(island.x - spawnX, island.z - spawnZ);
    } else {
      // Step right onto your ship's walkable deck
      this.foot.yaw = this.ship.yaw;
    }

    this.mode = 'foot';
    this.foot.x = spawnX;
    this.foot.y = spawnY;
    this.foot.z = spawnZ;
    this.foot.vy = 0;
    this.foot.onDeck = !placedOnLand;
    this.foot.model.root.visible = true;
    this.camDist = 11.5;
    this.camPitch = 0.32;
    this.camYaw = this.foot.yaw;
    sound.playAnchor(true);
    this.ui.toast(placedOnLand ? `Went ashore at ${island.name}!` : 'Stepped onto deck — walk freely or press F to helm!', 'info');
  }

  boardShip() {
    this.mode = 'ship';
    this.foot.model.root.visible = false;
    this.foot.diggingTimer = 0;
    this.camDist = 24;
    this.camPitch = 0.36;
    this.camYaw = this.ship.yaw;
    sound.playAnchor(false);
    this.ui.toast('At the helm! Ready to sail.', 'info');
  }

  startDigging(spot) {
    if (this.state.data.carrying) {
      this.ui.toast('Carry your chest to your ship or Merchant first!', 'warn');
      return;
    }
    this.foot.diggingTimer = 1.15;
    this.foot.digTarget = spot;
    this.foot.yaw = Math.atan2(spot.x - this.foot.x, spot.z - this.foot.z);
    sound.playDig();
    this.spawnBurst(spot.x, spot.y + 0.4, spot.z, '#e8cb82', 12, 5.5);
  }

  completeDig(spot) {
    const nowMs = Date.now();
    spot.respawnAt = nowMs + 95000;
    this.net.emitTreasureDig(spot.id);
    const val = 110 + Math.round(Math.random() * 85) + (spot.islandId === 'sunken_crown' ? 55 : 0);
    this.state.data.carrying = true;
    this.state.data.carryingValue = val;
    this.state.data.treasuresDug += 1;
    const lvl = this.state.addXp(55);
    sound.playGold();
    this.spawnBurst(spot.x, spot.y + 1.0, spot.z, '#ffd954', 16, 7);
    this.ui.toast(`Dug up a Treasure Chest (~${val}g)! Bring to Ship or Merchant (+15% bonus)!`, 'gold');
    if (lvl) this.onLevelUp();
  }

  // Broadside cannon volley (side: 'left' | 'right')
  firePlayerBroadside(side) {
    if (this.mode !== 'ship' || this.ship.sunk) return;
    if (side === 'left' && this.ship.reloadL > 0) return;
    if (side === 'right' && this.ship.reloadR > 0) return;

    let ammo = this.ship.selectedAmmo;
    if (ammo !== 'round' && (this.state.data.ammo[ammo] || 0) <= 0) {
      ammo = 'round';
      this.ship.selectedAmmo = 'round';
    }
    if (ammo !== 'round') {
      this.state.data.ammo[ammo] = Math.max(0, this.state.data.ammo[ammo] - 1);
      this.state.save();
    }

    const ammoSpec = AMMO_TYPES[ammo];
    const reload = this.state.getReloadTime();
    if (side === 'left') {
      this.ship.reloadL = reload;
      this.ship.model.recoilRight = 1.0; // local +X is screen-left (port) from behind bow +Z
    } else {
      this.ship.reloadR = reload;
      this.ship.model.recoilLeft = 1.0; // local -X is screen-right (starboard) from behind bow +Z
    }

    const tier = this.state.getTierSpec();
    const dmg = Math.round(this.state.getCannonDamage() * ammoSpec.damageMult);
    const waveY = getWaveHeight(this.ship.x, this.ship.z, this.time);

    // Direction vectors for yaw where bow = (sin(yaw), 0, cos(yaw))
    const fwdX = Math.sin(this.ship.yaw);
    const fwdZ = Math.cos(this.ship.yaw);
    const dirX = side === 'left' ? Math.cos(this.ship.yaw) : -Math.cos(this.ship.yaw);
    const dirZ = side === 'left' ? -Math.sin(this.ship.yaw) : Math.sin(this.ship.yaw);
    const count = tier.cannonsPerSide;
    const span = tier.deckLength * 0.52;

    for (let i = 0; i < count; i++) {
      const zOff = count === 1 ? 0 : ((i / (count - 1)) - 0.5) * span;
      const sx = this.ship.x + fwdX * zOff + dirX * (tier.deckWidth * 0.65);
      const sz = this.ship.z + fwdZ * zOff + dirZ * (tier.deckWidth * 0.65);
      const sy = waveY + tier.deckHeight + 0.55;
      const spread = (Math.random() - 0.5) * 0.08;
      const vx = (dirX + fwdX * spread) * ammoSpec.speed + this.ship.vx * 0.35;
      const vz = (dirZ + fwdZ * spread) * ammoSpec.speed + this.ship.vz * 0.35;
      const vy = 6.2 + (Math.random() - 0.5) * 1.1;

      this.spawnProjectile(sx, sy, sz, vx, vy, vz, ammo, dmg, 'player', true);
      this.net.emitCannon({ x: sx, y: sy, z: sz, vx, vy, vz, ammo, damage: dmg });
      this.spawnSmoke(sx + dirX * 0.5, sy + 0.1, sz + dirZ * 0.5, 2);
      this.spawnBurst(sx + dirX * 0.6, sy, sz + dirZ * 0.6, ammo === 'fire' ? '#ff9d2e' : '#ffe38f', 3, 7);
    }

    this.shakeAmount = Math.max(this.shakeAmount, 0.35);
    sound.playCannon(1.0);
  }

  spawnProjectile(x, y, z, vx, vy, vz, ammo, damage, shooterId, fromPlayer) {
    const mesh = createProjectileMesh(ammo);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.projectiles.push({
      x, y, z, vx, vy, vz,
      ammo, damage, shooterId, fromPlayer,
      mesh,
      life: 3.2
    });
  }

  spawnSmoke(x, y, z, count = 2) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 140) return;
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.particleTex,
          color: '#f2f6f8',
          transparent: true,
          opacity: 0.72,
          depthWrite: false
        })
      );
      sp.position.set(x + (Math.random() - 0.5) * 0.6, y + (Math.random() - 0.5) * 0.4, z + (Math.random() - 0.5) * 0.6);
      sp.scale.setScalar(1.3);
      this.scene.add(sp);
      this.particles.push({
        obj: sp, kind: 'smoke',
        vx: (Math.random() - 0.5) * 2.5,
        vy: 1.8 + Math.random() * 2.0,
        vz: (Math.random() - 0.5) * 2.5,
        age: 0, maxAge: 0.75 + Math.random() * 0.4,
        scaleGrow: 2.2
      });
    }
  }

  spawnSplash(x, z, scale = 1.0) {
    for (let i = 0; i < 6; i++) {
      if (this.particles.length > 140) break;
      const m = new THREE.Mesh(
        this.sharedDropGeo,
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? '#eefcff' : '#80e5fa', transparent: true, opacity: 0.9 })
      );
      m.position.set(x, 0.25, z);
      m.scale.setScalar(scale * (0.8 + Math.random() * 0.6));
      this.scene.add(m);
      const a = (i / 6) * Math.PI * 2 + Math.random() * 0.5;
      const spd = (2.8 + Math.random() * 3.5) * scale;
      this.particles.push({
        obj: m, kind: 'splash',
        vx: Math.cos(a) * spd,
        vy: (6.5 + Math.random() * 4.5) * scale,
        vz: Math.sin(a) * spd,
        age: 0, maxAge: 0.65
      });
    }
  }

  spawnSplinters(x, y, z) {
    for (let i = 0; i < 7; i++) {
      if (this.particles.length > 140) break;
      const m = new THREE.Mesh(
        this.sharedBoxGeo,
        new THREE.MeshLambertMaterial({ color: i % 2 === 0 ? '#8c5a32' : '#d6a44e' })
      );
      m.position.set(x, y, z);
      this.scene.add(m);
      this.particles.push({
        obj: m, kind: 'splinter',
        vx: (Math.random() - 0.5) * 14,
        vy: 5 + Math.random() * 7,
        vz: (Math.random() - 0.5) * 14,
        rx: Math.random() * 8,
        ry: Math.random() * 8,
        age: 0, maxAge: 0.85
      });
    }
  }

  spawnBurst(x, y, z, colorHex, count = 8, speed = 6) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 140) break;
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.particleTex,
          color: colorHex,
          transparent: true,
          opacity: 0.95,
          depthWrite: false
        })
      );
      sp.position.set(x, y, z);
      sp.scale.setScalar(0.95);
      this.scene.add(sp);
      const a = Math.random() * Math.PI * 2;
      const r = (0.35 + Math.random() * 0.65) * speed;
      this.particles.push({
        obj: sp, kind: 'spark',
        vx: Math.cos(a) * r,
        vy: 2 + Math.random() * speed * 0.7,
        vz: Math.sin(a) * r,
        age: 0, maxAge: 0.55 + Math.random() * 0.35
      });
    }
  }

  pushFloatingNumber(wx, wy, wz, text, color = '#fff2c2') {
    this.floatingTexts.push({ wx, wy, wz, text, color, age: 0, maxAge: 1.05 });
  }

  damagePlayerShip(amount, ammo = 'round', attackerName = '') {
    if (this.ship.sunk || this.safePortName) return;
    this.ship.hp = Math.max(0, this.ship.hp - amount);
    this.shakeAmount = Math.max(this.shakeAmount, 0.5);
    this.spawnSplinters(this.ship.x, 2.2, this.ship.z);
    this.pushFloatingNumber(this.ship.x, 4.5, this.ship.z, `-${Math.round(amount)}`, '#ff7461');
    sound.playWoodHit(0.9);
    if (ammo === 'chain') {
      this.ship.slowedTimer = AMMO_TYPES.chain.slowDuration;
      this.ui.toast('Sails snagged by Chainshot!', 'warn');
    } else if (ammo === 'fire') {
      this.ship.burningTimer = AMMO_TYPES.fire.burnDuration;
      this.ui.toast('Hull set ablaze by Firebomb!', 'warn');
    }
    if (this.ship.hp <= 0) {
      this.ship.sunk = true;
      this.ship.sunkTimer = 3.2;
      this.ship.sinkDepth = 0;
      this.state.data.cargo = Math.floor(this.state.data.cargo * 0.5);
      this.state.data.cargoValue = Math.floor(this.state.data.cargoValue * 0.5);
      this.state.data.bounty = Math.max(0, this.state.data.bounty - 1);
      this.state.save();
      sound.playSink();
      this.net.emitSunk();
      this.ui.toast(attackerName ? `Sunk by ${attackerName}! Respawning at Port...` : 'Shipwrecked! Respawning at Port Tortuga...', 'warn');
    }
  }

  damageAIShip(ai, amount, ammo = 'round', byPlayer = false) {
    if (ai.sunk) return;
    ai.hp -= amount;
    this.spawnSplinters(ai.x, 2.5, ai.z);
    this.pushFloatingNumber(ai.x, 5.0, ai.z, `-${Math.round(amount)}`, ammo === 'fire' ? '#ff9436' : '#ffe378');
    sound.playWoodHit(0.75);

    if (ammo === 'chain') ai.slowedTimer = AMMO_TYPES.chain.slowDuration;
    if (ammo === 'fire') ai.burningTimer = AMMO_TYPES.fire.burnDuration;

    if (byPlayer && ai.faction !== 'pirate') {
      // Attacking Merchants / Royal Navy raises Wanted stars!
      if (ai.state !== 'combat') {
        this.state.data.bounty = Math.min(5, this.state.data.bounty + 1);
        this.state.save();
        this.ui.toast(`Wanted Level raised! (${this.state.data.bounty}★)`, 'warn');
      }
    }
    if (ai.faction === 'merchant' || ai.faction === 'pirate' || ai.faction === 'navy' || ai.faction === 'rival') {
      ai.state = ai.hp < ai.maxHp * 0.22 && ai.faction === 'pirate' ? 'flee' : 'combat';
    }

    if (ai.hp <= 0) {
      ai.sunk = true;
      ai.sunkTimer = 3.6;
      ai.sinkDepth = 0;
      sound.playSink();
      this.spawnSplash(ai.x, ai.z, 1.8);
      this.spawnSmoke(ai.x, 3.0, ai.z, 6);

      // Drop floating loot crates/chests
      const lootCount = ai.faction === 'merchant' ? 3 : ai.tierIndex >= 2 ? 3 : 2;
      for (let i = 0; i < lootCount; i++) {
        const lx = ai.x + (Math.random() - 0.5) * 9;
        const lz = ai.z + (Math.random() - 0.5) * 9;
        const val = (ai.faction === 'merchant' ? 90 : 65) + ai.tierIndex * 45 + Math.round(Math.random() * 40);
        const kind = i === 0 ? 'chest' : 'barrel';
        if (this.net.mode === 'multi') {
          this.net.emitLootSpawn({ x: lx, z: lz, value: val, kind });
        } else {
          this.spawnLootLocal(`loc_${this.localLootSeq++}`, lx, lz, val, kind);
        }
      }

      if (byPlayer) {
        this.state.data.sinks += 1;
        const xpGain = ai.tier.xpReward + (ai.faction === 'navy' ? 40 : 0);
        const bonusGold = 35 + ai.tierIndex * 25;
        this.state.addGold(bonusGold);
        const lvl = this.state.addXp(xpGain);
        this.ui.toast(`Sank ${ai.name}! +${bonusGold}g & +${xpGain} XP`, 'gold');
        this.ui.pushFeed(`${this.state.data.name} sank ${ai.name}!`, 'combat');
        sound.playGold();
        if (ai.faction === 'navy' || ai.faction === 'merchant') {
          this.state.data.bounty = Math.min(5, this.state.data.bounty + 1);
          this.state.save();
          // Spawn Royal Navy hunter when wanted gets high!
          if (this.state.data.bounty >= 2 && this.aiShips.filter((s) => s.isHunter && !s.sunk).length < 2) {
            const ang = Math.random() * Math.PI * 2;
            const hunterTier = Math.min(3, Math.floor(this.state.data.bounty / 2));
            this.spawnAIShip('navy', this.ship.x + Math.cos(ang) * 140, this.ship.z + Math.sin(ang) * 140, hunterTier, {
              name: 'Navy Hunter',
              isHunter: true
            });
            this.ui.toast('Royal Navy Hunter dispatched after you!', 'warn');
          }
        }
        if (lvl) this.onLevelUp();
      }
    }
  }

  awardLoot(value, kind) {
    if (kind === 'chest') {
      const cap = this.state.getTierSpec().cargoCap;
      if (this.state.data.cargo < cap) {
        this.state.data.cargo += 1;
        this.state.data.cargoValue += value;
        this.ui.toast(`Recovered Chest (~${value}g) into Cargo!`, 'gold');
      } else {
        this.state.addGold(value);
        this.ui.toast(`Salvaged Chest for +${value}g!`, 'gold');
      }
      this.state.addXp(32);
    } else {
      this.state.addGold(value);
      const bonusAmmo = Math.random() > 0.5 ? 'chain' : 'fire';
      this.state.data.ammo[bonusAmmo] = (this.state.data.ammo[bonusAmmo] || 0) + 2;
      this.ui.toast(`Looted Barrel: +${value}g & +2 ${AMMO_TYPES[bonusAmmo].short}!`, 'gold');
      this.state.addXp(20);
    }
    this.state.save();
    sound.playGold();
  }

  onLevelUp() {
    sound.playLevelUp();
    const unlocked = SHIP_TIERS.find((t) => t.unlockLevel === this.state.data.level);
    if (unlocked) {
      this.ui.toast(`LEVEL ${this.state.data.level}! Unlocked ${unlocked.name} in Shipyard!`, 'gold');
    } else {
      this.ui.toast(`LEVEL UP! You are now Level ${this.state.data.level}!`, 'gold');
    }
    this.spawnBurst(this.ship.x, 4.5, this.ship.z, '#ffe066', 18, 9);
  }

  refreshLeaderboard() {
    if (this.net.mode === 'multi') return;
    const rows = [
      {
        id: 'self',
        name: this.state.data.name,
        clan: this.state.data.clan,
        level: this.state.data.level,
        gold: this.state.data.gold,
        sinks: this.state.data.sinks,
        bounty: this.state.data.bounty,
        tier: this.state.data.activeTier,
        isAI: false
      }
    ];
    const clanMap = new Map();
    if (this.state.data.clan) {
      clanMap.set(this.state.data.clan, { tag: this.state.data.clan, members: 1, goldTotal: this.state.data.gold, sinksTotal: this.state.data.sinks });
    }
    for (const ai of this.aiShips) {
      if (ai.faction !== 'rival') continue;
      rows.push({
        id: ai.id,
        name: ai.name,
        clan: ai.clan,
        level: ai.level,
        gold: ai.gold,
        sinks: ai.sinks,
        bounty: ai.bounty,
        tier: ai.tierIndex,
        isAI: true
      });
      if (ai.clan) {
        if (!clanMap.has(ai.clan)) clanMap.set(ai.clan, { tag: ai.clan, members: 0, goldTotal: 0, sinksTotal: 0 });
        const c = clanMap.get(ai.clan);
        c.members += 1;
        c.goldTotal += ai.gold;
        c.sinksTotal += ai.sinks;
      }
    }
    rows.sort((a, b) => (b.gold + b.level * 120 + b.sinks * 90) - (a.gold + a.level * 120 + a.sinks * 90));
    this.leaderboard = rows;
    this.clans = Array.from(clanMap.values()).sort((a, b) => b.goldTotal - a.goldTotal);
    this.ui.setLeaderboard(this.leaderboard, this.clans);
  }

  // Main Simulation Step
  updatePlayerShip(dt) {
    const s = this.ship;
    if (s.reloadL > 0) s.reloadL = Math.max(0, s.reloadL - dt);
    if (s.reloadR > 0) s.reloadR = Math.max(0, s.reloadR - dt);
    if (s.repairCd > 0) s.repairCd = Math.max(0, s.repairCd - dt);
    if (s.slowedTimer > 0) s.slowedTimer = Math.max(0, s.slowedTimer - dt);

    if (s.burningTimer > 0 && !s.sunk) {
      s.burningTimer = Math.max(0, s.burningTimer - dt);
      s.hp = Math.max(1, s.hp - AMMO_TYPES.fire.burnDps * dt);
    }

    // Carpenter AI crew passive gentle repair out of combat
    if (!s.sunk && this.state.data.crew.includes('carpenter') && s.hp < s.maxHp) {
      s.hp = Math.min(s.maxHp, s.hp + 2.2 * dt);
    }

    if (s.sunk) {
      s.sunkTimer -= dt;
      s.sinkDepth += dt * 2.2;
      s.model.root.position.set(s.x, getWaveHeight(s.x, s.z, this.time) - s.sinkDepth, s.z);
      s.model.body.rotation.z = Math.min(0.65, s.sinkDepth * 0.14);
      if (s.sunkTimer <= 0) {
        s.sunk = false;
        s.sinkDepth = 0;
        s.hp = s.maxHp;
        s.x = DEFAULT_SPAWN.x;
        s.z = DEFAULT_SPAWN.z;
        s.yaw = DEFAULT_SPAWN.yaw;
        s.speed = 0;
        s.anchored = false;
        s.model.body.rotation.z = 0;
        if (this.mode === 'foot') this.boardShip();
      }
      return;
    }

    let steer = 0;
    let thrust = 0;
    if (this.started && this.mode === 'ship' && !this.ui.isModalOpen()) {
      if (this.keys.has('a') || this.keys.has('arrowleft')) steer += 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) steer -= 1;
      if (this.keys.has('w') || this.keys.has('arrowup')) thrust += 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) thrust -= 1;

      if (Math.abs(this.touchMove.x) > 0.08) steer -= this.touchMove.x;
      if (Math.abs(this.touchMove.y) > 0.08) thrust -= this.touchMove.y;
    }
    steer = clamp(steer, -1, 1);
    thrust = clamp(thrust, -1, 1);

    // Smooth sail throttle setting (hold W/S to adjust)
    if (s.anchored) {
      s.throttle = THREE.MathUtils.lerp(s.throttle, 0, Math.min(1, dt * 3));
      s.speed *= Math.max(0, 1 - dt * 2.8);
    } else if (Math.abs(thrust) > 0.05) {
      s.throttle = clamp(s.throttle + thrust * dt * 0.9, -0.35, 1.0);
    }

    // Wind alignment factor
    const fwdX = Math.sin(s.yaw);
    const fwdZ = Math.cos(s.yaw);
    const windX = Math.cos(this.windAngle);
    const windZ = Math.sin(this.windAngle);
    const dot = fwdX * windX + fwdZ * windZ; // -1 into wind, +1 downwind
    const navBonus = this.state.data.crew.includes('navigator') ? 0.15 : 0;
    const windFactor = clamp(0.62 + (dot + 1) * 0.36 + navBonus * (dot < 0 ? 1 : 0.3), 0.58, 1.42) * (0.85 + this.windSpeed * 0.2);

    const slowMul = s.slowedTimer > 0 ? 0.48 : 1.0;
    const maxSpeed = this.state.getSpeedStat() * windFactor * slowMul;
    const targetSpeed = s.anchored ? 0 : s.throttle * maxSpeed;
    s.speed = THREE.MathUtils.lerp(s.speed, targetSpeed, Math.min(1, dt * 1.9));

    // Steering responsiveness (pivots smoothly even at slow speeds)
    const turnRate = this.state.getTurnStat();
    const speedTurnScale = 0.55 + Math.min(1, Math.abs(s.speed) / 8) * 0.6;
    const targetTurn = steer * turnRate * speedTurnScale;
    s.turnVel = THREE.MathUtils.lerp(s.turnVel, targetTurn, Math.min(1, dt * 4.8));
    s.yaw += s.turnVel * dt;

    s.vx = Math.sin(s.yaw) * s.speed;
    s.vz = Math.cos(s.yaw) * s.speed;
    s.x += s.vx * dt;
    s.z += s.vz * dt;

    // World soft boundary turn-back
    if (Math.abs(s.x) > WORLD_SOFT_LIMIT) {
      s.x = clamp(s.x, -WORLD_SOFT_LIMIT, WORLD_SOFT_LIMIT);
      s.speed *= 0.8;
    }
    if (Math.abs(s.z) > WORLD_SOFT_LIMIT) {
      s.z = clamp(s.z, -WORLD_SOFT_LIMIT, WORLD_SOFT_LIMIT);
      s.speed *= 0.8;
    }

    // Island shoreline bounce & ramming prevention
    const myR = this.state.getTierSpec().collisionRadius;
    for (const isl of this.islands) {
      const def = isl.def;
      const dx = s.x - def.x;
      const dz = s.z - def.z;
      const dist = Math.hypot(dx, dz);
      const minD = getShoreRadius(def, Math.atan2(dz, dx)) + myR + 0.8;
      if (dist < minD) {
        const nx = dx / Math.max(0.01, dist);
        const nz = dz / Math.max(0.01, dist);
        s.x = def.x + nx * minD;
        s.z = def.z + nz * minD;
        if (Math.abs(s.speed) > 9 && this.hitCooldown <= 0) {
          this.damagePlayerShip(8, 'round', 'Reef');
          this.hitCooldown = 0.8;
        }
        s.speed *= -0.25;
      }
    }

    // Safe Outpost Port check
    let inPort = '';
    for (const isl of this.islands) {
      if (isl.def.type !== 'port') continue;
      if (Math.hypot(s.x - isl.def.x, s.z - isl.def.z) < SAFE_PORT_RADIUS + isl.def.radius * 0.4) {
        inPort = isl.def.name;
        break;
      }
    }
    this.safePortName = inPort;

    // Gentle buoyancy sampled at 4 corners of the hull
    const hw = this.state.getTierSpec().hullWidth * 0.45;
    const hl = this.state.getTierSpec().hullLength * 0.45;
    const yBow = getWaveHeight(s.x + fwdX * hl, s.z + fwdZ * hl, this.time);
    const yStern = getWaveHeight(s.x - fwdX * hl, s.z - fwdZ * hl, this.time);
    const yPort = getWaveHeight(s.x + Math.cos(s.yaw) * hw, s.z - Math.sin(s.yaw) * hw, this.time);
    const yStar = getWaveHeight(s.x - Math.cos(s.yaw) * hw, s.z + Math.sin(s.yaw) * hw, this.time);
    const yAvg = (yBow + yStern + yPort + yStar) * 0.25;

    s.deckTiltX = THREE.MathUtils.lerp(s.deckTiltX, (yStern - yBow) * 0.085, Math.min(1, dt * 6));
    s.deckTiltZ = THREE.MathUtils.lerp(s.deckTiltZ, (yPort - yStar) * 0.1 + s.turnVel * 0.08, Math.min(1, dt * 6));

    s.model.root.position.set(s.x, yAvg - 0.12, s.z);
    s.model.root.rotation.y = s.yaw;
    s.model.body.rotation.x = s.deckTiltX;
    s.model.body.rotation.z = s.deckTiltZ;

    updateShipAnimation(s.model, this.time, dt, {
      speedRatio: s.speed / Math.max(1, maxSpeed),
      steer,
      burning: s.burningTimer > 0,
      windAlign: (dot + 1) * 0.5
    });

    // Floating loot magnetic pickup by ship
    const pickupR = myR + 4.8;
    for (const [id, item] of Array.from(this.lootItems.entries())) {
      if (Math.hypot(s.x - item.x, s.z - item.z) < pickupR) {
        if (this.net.mode === 'multi') {
          this.net.emitLootPickup(id);
          this.removeLootLocal(id);
        } else {
          this.removeLootLocal(id);
          this.awardLoot(item.value, item.kind);
        }
      }
    }

    // Also update wind info cache for HUD
    this.windAlign = (dot + 1) * 0.5;
  }

  updateFootPlayer(dt) {
    if (this.mode !== 'foot') return;
    const f = this.foot;

    // Handle active treasure digging animation
    if (f.diggingTimer > 0) {
      f.diggingTimer -= dt;
      animatePirateCharacter(f.model, this.time, { digging: true, carrying: false });
      f.model.root.position.set(f.x, f.y, f.z);
      f.model.root.rotation.y = f.yaw;
      if (f.diggingTimer <= 0 && f.digTarget) {
        const spot = f.digTarget;
        f.digTarget = null;
        this.completeDig(spot);
      }
      return;
    }

    let inX = 0;
    let inY = 0;
    if (!this.ui.isModalOpen()) {
      if (this.keys.has('w') || this.keys.has('arrowup')) inY += 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) inY -= 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) inX -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) inX += 1;
      if (Math.abs(this.touchMove.x) > 0.08) inX += this.touchMove.x;
      if (Math.abs(this.touchMove.y) > 0.08) inY -= this.touchMove.y;
    }

    const moveLen = Math.hypot(inX, inY);
    const moving = moveLen > 0.1;
    if (moving) {
      const nX = inX / Math.max(1, moveLen);
      const nY = inY / Math.max(1, moveLen);
      // Camera forward vector in XZ plane: (sin(camYaw), cos(camYaw))
      const cfx = Math.sin(this.camYaw);
      const cfz = Math.cos(this.camYaw);
      // Right = (-cfz, cfx)
      const rX = -cfz;
      const rZ = cfx;
      const dirX = cfx * nY + rX * nX;
      const dirZ = cfz * nY + rZ * nX;
      const spd = (f.swimming ? 6.2 : 9.4) * (this.state.data.carrying ? 0.85 : 1.0);
      f.x += dirX * spd * dt;
      f.z += dirZ * spd * dt;
      const targetYaw = Math.atan2(dirX, dirZ);
      f.yaw = f.yaw + wrapAngle(targetYaw - f.yaw) * Math.min(1, dt * 12);
    }

    // Check ground info: terrain/dock OR ship deck!
    const ground = getGroundInfo(f.x, f.z);
    let supportY = ground.height;
    let onDeck = false;
    let onWood = ground.onDock;

    // Transform foot position into own ship local coords to check deck walking
    const dx = f.x - this.ship.x;
    const dz = f.z - this.ship.z;
    const cosY = Math.cos(-this.ship.yaw);
    const sinY = Math.sin(-this.ship.yaw);
    const lx = dx * cosY + dz * sinY;
    const lz = -dx * sinY + dz * cosY;
    const tier = this.state.getTierSpec();
    if (
      !this.ship.sunk &&
      Math.abs(lx) < tier.deckWidth * 0.56 &&
      Math.abs(lz) < tier.deckLength * 0.48
    ) {
      const deckY = getWaveHeight(this.ship.x, this.ship.z, this.time) + tier.deckHeight + 0.08;
      if (deckY > supportY) {
        supportY = deckY;
        onDeck = true;
        onWood = true;
      }
    }

    // Swimming buoyancy vs gravity
    const waveY = getWaveHeight(f.x, f.z, this.time);
    if (supportY < waveY - 0.55 && f.y <= waveY - 0.45) {
      f.swimming = true;
      f.grounded = false;
      f.y = THREE.MathUtils.lerp(f.y, waveY - 0.55, Math.min(1, dt * 7));
      f.vy = Math.max(0, f.vy - 12 * dt);
    } else {
      f.swimming = false;
      f.vy -= 22 * dt;
      f.y += f.vy * dt;
      if (f.y <= supportY) {
        f.y = supportY;
        f.vy = 0;
        f.grounded = true;
      } else {
        f.grounded = false;
      }
    }

    f.onDeck = onDeck;
    f.model.root.position.set(f.x, f.y, f.z);
    f.model.root.rotation.y = f.yaw;
    animatePirateCharacter(f.model, this.time, {
      moving,
      carrying: this.state.data.carrying,
      swimming: f.swimming,
      digging: false
    });

    if (moving && f.grounded) {
      f.stepTimer -= dt;
      if (f.stepTimer <= 0) {
        f.stepTimer = 0.34;
        sound.playFootstep(onWood);
      }
    }

    // Keep player inside world bounds
    f.x = clamp(f.x, -WORLD_SOFT_LIMIT, WORLD_SOFT_LIMIT);
    f.z = clamp(f.z, -WORLD_SOFT_LIMIT, WORLD_SOFT_LIMIT);

    // Floating loot pickup while swimming on foot too!
    for (const [id, item] of Array.from(this.lootItems.entries())) {
      if (Math.hypot(f.x - item.x, f.z - item.z) < 4.0) {
        if (this.net.mode === 'multi') {
          this.net.emitLootPickup(id);
          this.removeLootLocal(id);
        } else {
          this.removeLootLocal(id);
          this.awardLoot(item.value, item.kind);
        }
      }
    }
  }

  computeContextAction() {
    if (!this.started) {
      this.contextAction = null;
      return;
    }

    if (this.mode === 'ship') {
      const { island, edgeDist } = getNearestIsland(this.ship.x, this.ship.z);
      if (island && edgeDist < 34) {
        this.contextAction = {
          type: 'disembark',
          label: `Disembark at ${island.name}`,
          key: 'F'
        };
      } else {
        this.contextAction = {
          type: 'disembark',
          label: 'Walk on Ship Deck',
          key: 'F'
        };
      }
      return;
    }

    // On foot: prioritize Merchant sell -> NPC -> Stow Chest -> Dig Spot -> Board Ship
    const f = this.foot;
    for (const npc of this.npcs) {
      if (Math.hypot(f.x - npc.x, f.z - npc.z) < 6.5) {
        if (npc.id === 'merchant' && (this.state.data.carrying || this.state.data.cargo > 0)) {
          this.contextAction = {
            type: 'sell_npc',
            npc,
            label: this.state.data.carrying ? 'Sell Chest (+15% Bonus!)' : 'Sell Ship Cargo',
            key: 'F'
          };
          return;
        }
        this.contextAction = {
          type: 'npc',
          npc,
          label: `Talk to ${npc.role}`,
          key: 'F'
        };
        return;
      }
    }

    const shipDist = Math.hypot(f.x - this.ship.x, f.z - this.ship.z);
    if (this.state.data.carrying && shipDist < this.state.getTierSpec().collisionRadius + 6.5) {
      this.contextAction = {
        type: 'stow',
        label: 'Stow Chest on Ship',
        key: 'F'
      };
      return;
    }

    for (const spot of this.treasureSpots) {
      if (!spot.active) continue;
      if (Math.hypot(f.x - spot.x, f.z - spot.z) < 4.8) {
        this.contextAction = {
          type: 'dig',
          spot,
          label: 'Dig Treasure Chest',
          key: 'F'
        };
        return;
      }
    }

    if (shipDist < this.state.getTierSpec().collisionRadius + 7.5) {
      this.contextAction = {
        type: 'board',
        label: `Board ${this.state.getTierSpec().name}`,
        key: 'F'
      };
      return;
    }

    this.contextAction = null;
  }

  updateAIShips(dt) {
    const px = this.ship.x;
    const pz = this.ship.z;
    const nowTime = this.time;

    for (const ai of this.aiShips) {
      if (ai.faction === 'rival' && this.net.mode === 'multi') {
        ai.model.root.visible = false;
        continue;
      }

      if (ai.sunk) {
        ai.sunkTimer -= dt;
        ai.sinkDepth += dt * 2.0;
        ai.model.root.position.y = getWaveHeight(ai.x, ai.z, nowTime) - ai.sinkDepth;
        ai.model.body.rotation.z = Math.min(0.65, ai.sinkDepth * 0.14);
        if (ai.sunkTimer <= 0) {
          // Respawn AI cleanly out of view so the sea stays lively forever
          ai.sunk = false;
          ai.sinkDepth = 0;
          ai.hp = ai.maxHp;
          ai.burningTimer = 0;
          ai.slowedTimer = 0;
          ai.model.body.rotation.z = 0;
          if (ai.faction === 'merchant') {
            const wp = TRADE_ROUTE[Math.floor(Math.random() * TRADE_ROUTE.length)];
            ai.x = wp.x + 16;
            ai.z = wp.z + 16;
            ai.state = 'trade';
          } else if (ai.faction === 'navy' && ai.homeFort) {
            ai.x = ai.homeFort.x + 56;
            ai.z = ai.homeFort.z + 40;
            ai.state = 'patrol';
          } else {
            const a = Math.random() * Math.PI * 2;
            ai.x = Math.cos(a) * 190;
            ai.z = Math.sin(a) * 190;
            ai.state = 'patrol';
          }
          if (ai.faction === 'rival') ai.gold += 80;
        }
        continue;
      }

      ai.model.root.visible = true;
      if (ai.reload > 0) ai.reload -= dt;
      if (ai.slowedTimer > 0) ai.slowedTimer -= dt;
      if (ai.burningTimer > 0) {
        ai.burningTimer -= dt;
        ai.hp -= AMMO_TYPES.fire.burnDps * 0.7 * dt;
        if (ai.hp <= 0) this.damageAIShip(ai, 1, 'round', false);
      }

      const distToPlayer = Math.hypot(px - ai.x, pz - ai.z);
      let desiredYaw = ai.yaw;
      let targetSpeed = ai.tier.speed * 0.52;

      // Determine AI behavior
      const playerHostile = !this.ship.sunk && !this.safePortName && this.started;
      if (playerHostile && ai.faction === 'navy' && (this.state.data.bounty >= 2 || ai.isHunter) && distToPlayer < 130) {
        ai.state = 'combat';
      } else if (playerHostile && ai.faction === 'pirate' && distToPlayer < 75 && ai.hp > ai.maxHp * 0.25) {
        ai.state = 'combat';
      } else if (ai.state === 'combat' && (distToPlayer > 115 || !playerHostile)) {
        ai.state = ai.faction === 'merchant' ? 'trade' : 'patrol';
      }

      if (ai.state === 'flee') {
        desiredYaw = Math.atan2(ai.x - px, ai.z - pz);
        targetSpeed = ai.tier.speed * 0.78;
      } else if (ai.state === 'combat' && playerHostile) {
        const angToPlayer = Math.atan2(px - ai.x, pz - ai.z);
        // Broadside orbit tactic!
        if (distToPlayer > 36) desiredYaw = angToPlayer;
        else if (distToPlayer < 22) desiredYaw = angToPlayer + Math.PI * 0.65;
        else desiredYaw = angToPlayer + Math.PI * 0.5;
        targetSpeed = ai.tier.speed * 0.6;

        // Fire broadside if side faces player
        const sideDot = Math.abs(Math.cos(ai.yaw) * (px - ai.x) - Math.sin(ai.yaw) * (pz - ai.z)) / Math.max(1, distToPlayer);
        if (ai.reload <= 0 && distToPlayer < 56 && sideDot > 0.68) {
          this.fireAIBroadside(ai, px, pz);
          ai.reload = 2.6 + Math.random() * 1.4;
        }
      } else if (ai.faction === 'merchant') {
        const wp = TRADE_ROUTE[ai.routeIndex];
        if (Math.hypot(wp.x - ai.x, wp.z - ai.z) < 20) {
          ai.routeIndex = (ai.routeIndex + 1) % TRADE_ROUTE.length;
        }
        desiredYaw = Math.atan2(wp.x - ai.x, wp.z - ai.z);
        targetSpeed = ai.tier.speed * 0.48;
      } else {
        ai.wanderTimer -= dt;
        if (ai.wanderTimer <= 0 || Math.hypot(ai.targetX - ai.x, ai.targetZ - ai.z) < 22) {
          ai.wanderTimer = 8 + Math.random() * 8;
          if (ai.faction === 'navy' && ai.homeFort) {
            const a = Math.random() * Math.PI * 2;
            ai.targetX = ai.homeFort.x + Math.cos(a) * 62;
            ai.targetZ = ai.homeFort.z + Math.sin(a) * 62;
          } else {
            const a = Math.random() * Math.PI * 2;
            const r = 65 + Math.random() * 185;
            ai.targetX = Math.cos(a) * r;
            ai.targetZ = Math.sin(a) * r;
          }
          // Simulated rival captain progression
          if (ai.faction === 'rival' && Math.random() > 0.6) {
            ai.gold += 35 + Math.round(Math.random() * 65);
            if (Math.random() > 0.72) ai.sinks += 1;
          }
        }
        desiredYaw = Math.atan2(ai.targetX - ai.x, ai.targetZ - ai.z);
      }

      // Obstacle avoidance steering away from islands
      for (const isl of this.islands) {
        const d = Math.hypot(ai.x - isl.def.x, ai.z - isl.def.z);
        const avoidR = isl.def.radius + ai.tier.collisionRadius + 16;
        if (d < avoidR) {
          desiredYaw = Math.atan2(ai.x - isl.def.x, ai.z - isl.def.z);
          if (d < isl.def.radius + ai.tier.collisionRadius + 2) {
            const nx = (ai.x - isl.def.x) / Math.max(1, d);
            const nz = (ai.z - isl.def.z) / Math.max(1, d);
            ai.x = isl.def.x + nx * (isl.def.radius + ai.tier.collisionRadius + 2);
            ai.z = isl.def.z + nz * (isl.def.radius + ai.tier.collisionRadius + 2);
          }
        }
      }

      const slowMul = ai.slowedTimer > 0 ? 0.45 : 1.0;
      const diff = wrapAngle(desiredYaw - ai.yaw);
      const steer = clamp(diff * 1.4, -1, 1);
      ai.yaw += steer * ai.tier.turnRate * 0.75 * dt;
      ai.speed = THREE.MathUtils.lerp(ai.speed, targetSpeed * slowMul, Math.min(1, dt * 1.5));
      ai.x = clamp(ai.x + Math.sin(ai.yaw) * ai.speed * dt, -WORLD_SOFT_LIMIT, WORLD_SOFT_LIMIT);
      ai.z = clamp(ai.z + Math.cos(ai.yaw) * ai.speed * dt, -WORLD_SOFT_LIMIT, WORLD_SOFT_LIMIT);

      // Ship-to-player ramming collision + damage
      if (!this.ship.sunk && distToPlayer < ai.tier.collisionRadius + this.state.getTierSpec().collisionRadius) {
        const nx = (px - ai.x) / Math.max(0.1, distToPlayer);
        const nz = (pz - ai.z) / Math.max(0.1, distToPlayer);
        const overlap = (ai.tier.collisionRadius + this.state.getTierSpec().collisionRadius) - distToPlayer;
        this.ship.x += nx * overlap * 0.55;
        this.ship.z += nz * overlap * 0.55;
        ai.x -= nx * overlap * 0.45;
        ai.z -= nz * overlap * 0.45;
        if (this.hitCooldown <= 0 && (Math.abs(this.ship.speed) > 6 || ai.speed > 6)) {
          this.damageAIShip(ai, 16, 'round', true);
          this.damagePlayerShip(11, 'round', ai.name);
          this.hitCooldown = 0.9;
        }
      }

      const wy = getWaveHeight(ai.x, ai.z, nowTime);
      ai.model.root.position.set(ai.x, wy - 0.12, ai.z);
      ai.model.root.rotation.y = ai.yaw;
      ai.model.body.rotation.z = steer * 0.08;
      updateShipAnimation(ai.model, nowTime, dt, {
        speedRatio: ai.speed / Math.max(1, ai.tier.speed),
        steer,
        burning: ai.burningTimer > 0
      });

      // Live overhead HP bar shown when ship has taken damage
      if (ai.model.hpBarGroup) {
        const damaged = ai.hp < ai.maxHp - 0.5;
        ai.model.hpBarGroup.visible = damaged;
        if (damaged) {
          const pct = clamp(ai.hp / Math.max(1, ai.maxHp), 0.02, 1);
          ai.model.hpFill.scale.x = pct;
          ai.model.hpFillMat.color.set(pct > 0.5 ? '#45e08d' : pct > 0.25 ? '#f7cf54' : '#ff5e4d');
          ai.model.hpBarGroup.lookAt(this.camera.position);
        }
      }
    }
  }

  fireAIBroadside(ai, targetX, targetZ) {
    const leftX = Math.cos(ai.yaw);
    const leftZ = -Math.sin(ai.yaw);
    const toX = targetX - ai.x;
    const toZ = targetZ - ai.z;
    const isLeft = toX * leftX + toZ * leftZ >= 0;
    const dirX = isLeft ? leftX : -leftX;
    const dirZ = isLeft ? leftZ : -leftZ;
    const count = Math.min(3, ai.tier.cannonsPerSide);
    const fwdX = Math.sin(ai.yaw);
    const fwdZ = Math.cos(ai.yaw);
    if (isLeft) ai.model.recoilRight = 1.0;
    else ai.model.recoilLeft = 1.0;

    const dmg = Math.round(ai.tier.cannonDamage * (ai.faction === 'navy' ? 0.52 : 0.34));
    for (let i = 0; i < count; i++) {
      const zOff = ((i / Math.max(1, count - 1)) - 0.5) * 4.5;
      const sx = ai.x + fwdX * zOff + dirX * (ai.tier.deckWidth * 0.65);
      const sz = ai.z + fwdZ * zOff + dirZ * (ai.tier.deckWidth * 0.65);
      const dist = Math.hypot(targetX - sx, targetZ - sz);
      const speed = 44;
      const tFlight = dist / speed;
      const vx = ((targetX - sx) / Math.max(0.2, tFlight)) + (Math.random() - 0.5) * 3.0;
      const vz = ((targetZ - sz) / Math.max(0.2, tFlight)) + (Math.random() - 0.5) * 3.0;
      const vy = 0.5 * 14 * tFlight * 0.9;
      this.spawnProjectile(sx, ai.tier.deckHeight + 0.8, sz, vx, Math.min(11, vy), vz, 'round', dmg, ai.id, false);
      this.spawnSmoke(sx, 2.2, sz, 1);
    }
    const d = Math.hypot(ai.x - this.ship.x, ai.z - this.ship.z);
    if (d < 110) sound.playCannon(Math.max(0.08, (1 - d / 110) * 0.72));
  }

  updateFortCannons(dt) {
    if (!this.started || this.ship.sunk || this.state.data.bounty <= 0) return;
    for (const isl of this.islands) {
      if (!isl.def.hasFort) continue;
      for (const fc of isl.visual.fortCannons) {
        const dx = this.ship.x - fc.x;
        const dz = this.ship.z - fc.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 85) {
          fc.group.rotation.y = Math.atan2(dx, dz);
          fc.cooldown -= dt;
          if (fc.cooldown <= 0) {
            fc.cooldown = 3.2 + Math.random() * 1.5;
            const speed = 45;
            const tf = dist / speed;
            this.spawnProjectile(
              fc.x, fc.y, fc.z,
              (dx / Math.max(0.3, tf)) + (Math.random() - 0.5) * 3.5,
              clamp(tf * 6.5, 4, 12),
              (dz / Math.max(0.3, tf)) + (Math.random() - 0.5) * 3.5,
              'round', 14, 'fort', false
            );
            this.spawnSmoke(fc.x, fc.y + 0.4, fc.z, 2);
            sound.playCannon(0.55);
          }
        }
      }
    }
  }

  updateRemotePlayers(dt) {
    for (const rp of this.remotePlayers.values()) {
      const t = rp.target;
      const lerp = Math.min(1, dt * 10);
      rp.x = THREE.MathUtils.lerp(rp.x, t.x, lerp);
      rp.z = THREE.MathUtils.lerp(rp.z, t.z, lerp);
      rp.yaw += wrapAngle(t.yaw - rp.yaw) * lerp;
      const wy = getWaveHeight(rp.x, rp.z, this.time);
      rp.model.root.position.set(rp.x, t.sunk ? wy - 2.5 : wy - 0.12, rp.z);
      rp.model.root.rotation.y = rp.yaw;
      updateShipAnimation(rp.model, this.time, dt, {
        speedRatio: Math.hypot(t.vx || 0, t.vz || 0) / 16,
        burning: t.burning
      });
      if (t.mode === 'foot') {
        rp.footModel.root.visible = true;
        rp.footX = THREE.MathUtils.lerp(rp.footX, t.footX, lerp);
        rp.footY = THREE.MathUtils.lerp(rp.footY, t.footY, lerp);
        rp.footZ = THREE.MathUtils.lerp(rp.footZ, t.footZ, lerp);
        rp.footYaw += wrapAngle((t.footYaw || 0) - rp.footYaw) * lerp;
        rp.footModel.root.position.set(rp.footX, rp.footY, rp.footZ);
        rp.footModel.root.rotation.y = rp.footYaw;
        animatePirateCharacter(rp.footModel, this.time, { moving: true, carrying: t.carrying });
      } else {
        rp.footModel.root.visible = false;
      }
    }
  }

  updateProjectiles(dt) {
    const gravity = 14.0;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.vy -= gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);
      if (p.ammo === 'chain') p.mesh.rotation.y += dt * 16;

      let hit = false;

      // Check AI ships
      if (p.fromPlayer || p.shooterId === 'fort') {
        for (const ai of this.aiShips) {
          if (ai.sunk || ai.id === p.shooterId) continue;
          const dist = Math.hypot(p.x - ai.x, p.z - ai.z);
          if (dist < ai.tier.collisionRadius + 0.6 && p.y < 5.5 && p.y > -0.5) {
            this.damageAIShip(ai, p.damage, p.ammo, p.fromPlayer);
            hit = true;
            break;
          }
        }
      }

      // Check Remote multiplayer players
      if (!hit && p.fromPlayer) {
        for (const rp of this.remotePlayers.values()) {
          if (rp.target.sunk) continue;
          if (Math.hypot(p.x - rp.x, p.z - rp.z) < 5.2 && p.y < 5.5 && p.y > -0.5) {
            this.net.emitHit(rp.id, p.damage, p.ammo);
            this.spawnSplinters(p.x, p.y, p.z);
            this.pushFloatingNumber(rp.x, 5, rp.z, `-${Math.round(p.damage)}`, '#ffe378');
            sound.playWoodHit(0.8);
            hit = true;
            break;
          }
        }
      }

      // Check Player ship
      if (!hit && !p.fromPlayer && p.shooterId !== 'player' && !this.ship.sunk) {
        const myR = this.state.getTierSpec().collisionRadius;
        if (Math.hypot(p.x - this.ship.x, p.z - this.ship.z) < myR + 0.5 && p.y < 5.0 && p.y > -0.5) {
          this.damagePlayerShip(p.damage, p.ammo, p.shooterId === 'fort' ? 'Fort Cannon' : 'Enemy Ship');
          hit = true;
        }
      }

      // Ocean splash impact
      if (!hit && p.y <= getWaveHeight(p.x, p.z, this.time)) {
        this.spawnSplash(p.x, p.z, p.ammo === 'fire' ? 1.15 : 0.9);
        const d = Math.hypot(p.x - this.ship.x, p.z - this.ship.z);
        if (d < 95) sound.playSplash(Math.max(0.1, 0.72 - d / 130));
        hit = true;
      }

      if (hit || p.life <= 0) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  updateParticlesAndProps(dt) {
    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        this.scene.remove(pt.obj);
        if (pt.obj.material && pt.obj.material.dispose && pt.kind !== 'smoke') {
          pt.obj.material.dispose();
        }
        this.particles.splice(i, 1);
        continue;
      }
      const k = 1 - pt.age / pt.maxAge;
      if (pt.kind === 'splash' || pt.kind === 'splinter') {
        pt.vy -= 18 * dt;
      }
      pt.obj.position.x += pt.vx * dt;
      pt.obj.position.y += pt.vy * dt;
      pt.obj.position.z += pt.vz * dt;
      if (pt.kind === 'smoke') {
        pt.obj.scale.setScalar(1.3 + (1 - k) * pt.scaleGrow);
        pt.obj.material.opacity = k * 0.65;
      } else if (pt.kind === 'spark') {
        pt.obj.material.opacity = k;
        pt.obj.scale.setScalar(0.5 + k * 0.7);
      } else if (pt.kind === 'splinter') {
        pt.obj.rotation.x += pt.rx * dt;
        pt.obj.rotation.y += pt.ry * dt;
      }
    }

    // Floating loot bobbing
    for (const item of this.lootItems.values()) {
      item.mesh.position.y = getWaveHeight(item.x, item.z, this.time) - 0.05;
      item.mesh.rotation.y += dt * 0.6;
      item.mesh.rotation.z = Math.sin(this.time * 2.1 + item.phase) * 0.1;
    }

    // Island palms swaying, campfires flickering, shoreline foam pulsing
    for (const isl of this.islands) {
      const sPulse = 1 + Math.sin(this.time * 1.6 + isl.def.seed) * 0.025;
      isl.visual.foam.scale.set(sPulse, 1, sPulse);
      for (const palm of isl.visual.palms) {
        palm.crown.rotation.z = Math.sin(this.time * 1.7 + palm.phase) * 0.08;
      }
      for (const cf of isl.visual.campfires) {
        const fs = 0.85 + Math.sin(this.time * 11 + isl.def.seed) * 0.18;
        cf.flame.scale.set(1, fs, 1);
      }
    }

    // Treasure X-spots availability shimmer
    const nowTs = Date.now();
    for (const spot of this.treasureSpots) {
      spot.active = nowTs >= spot.respawnAt;
      spot.visual.root.visible = spot.active;
      if (spot.active) {
        spot.visual.shimmer.rotation.y += dt * 1.2;
        spot.visual.shimmer.material.opacity = 0.18 + Math.sin(this.time * 3.0 + spot.x) * 0.1;
      }
    }

    // Floating 3D damage numbers projected onto screen
    const proj = [];
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      ft.wy += dt * 2.6;
      if (ft.age >= ft.maxAge) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      const v = new THREE.Vector3(ft.wx, ft.wy, ft.wz).project(this.camera);
      if (v.z < 1) {
        proj.push({
          x: (v.x * 0.5 + 0.5) * window.innerWidth,
          y: (-v.y * 0.5 + 0.5) * window.innerHeight,
          text: ft.text,
          color: ft.color,
          opacity: 1 - ft.age / ft.maxAge
        });
      }
    }
    this.ui.renderFloatingTexts(proj);
  }

  updateCamera(dt) {
    if (!this.started) {
      // Majestic sunlit orbit around moored Sloop & Port Tortuga on the title screen!
      const orbitA = this.time * 0.14 + 2.3;
      const dist = 25;
      const tx = this.ship.x + Math.cos(orbitA) * dist;
      const tz = this.ship.z + Math.sin(orbitA) * dist;
      this.camera.position.set(tx, 10.5 + Math.sin(this.time * 0.5) * 0.8, tz);
      this.camera.lookAt(this.ship.x - 4, 3.2, this.ship.z - 2);
      return;
    }

    const tgtX = this.mode === 'foot' ? this.foot.x : this.ship.x;
    const tgtY = this.mode === 'foot' ? this.foot.y + 2.0 : getWaveHeight(this.ship.x, this.ship.z, this.time) + this.state.getTierSpec().deckHeight + 2.0;
    const tgtZ = this.mode === 'foot' ? this.foot.z : this.ship.z;

    this.camTarget.lerp(new THREE.Vector3(tgtX, tgtY, tgtZ), Math.min(1, dt * 8));

    const horizDist = Math.cos(this.camPitch) * this.camDist;
    const desiredX = this.camTarget.x - Math.sin(this.camYaw) * horizDist;
    const desiredZ = this.camTarget.z - Math.cos(this.camYaw) * horizDist;
    const groundAtCam = Math.max(getWaveHeight(desiredX, desiredZ, this.time), getGroundInfo(desiredX, desiredZ).height);
    const desiredY = Math.max(groundAtCam + 2.4, this.camTarget.y + Math.sin(this.camPitch) * this.camDist);

    this.camCurrentPos.lerp(new THREE.Vector3(desiredX, desiredY, desiredZ), Math.min(1, dt * 7.5));

    if (this.shakeAmount > 0.01) {
      this.camera.position.set(
        this.camCurrentPos.x + (Math.random() - 0.5) * this.shakeAmount,
        this.camCurrentPos.y + (Math.random() - 0.5) * this.shakeAmount * 0.7,
        this.camCurrentPos.z + (Math.random() - 0.5) * this.shakeAmount
      );
      this.shakeAmount = Math.max(0, this.shakeAmount - dt * 1.8);
    } else {
      this.camera.position.copy(this.camCurrentPos);
    }
    this.camera.lookAt(this.camTarget);
  }

  loop(nowMs) {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.time += dt;
    if (this.hitCooldown > 0) this.hitCooldown -= dt;

    // Local wind & day/night drift when running single-player
    if (this.net.mode !== 'multi') {
      this.timeOfDay = (this.timeOfDay + dt / DAY_CYCLE_SECONDS) % 1;
      this.windAngle = (this.windAngle + dt * 0.011) % (Math.PI * 2);
      this.windSpeed = 0.72 + 0.3 * (0.5 + 0.5 * Math.sin(this.time * 0.08));
    }

    const focusX = this.mode === 'foot' ? this.foot.x : this.ship.x;
    const focusZ = this.mode === 'foot' ? this.foot.z : this.ship.z;

    this.env.update(dt, focusX, focusZ, this.timeOfDay, this.windAngle, this.windSpeed);
    this.updatePlayerShip(dt);
    this.updateFootPlayer(dt);
    this.computeContextAction();
    this.updateAIShips(dt);
    this.updateFortCannons(dt);
    this.updateRemotePlayers(dt);
    this.updateProjectiles(dt);
    this.updateParticlesAndProps(dt);
    this.updateCamera(dt);

    // Sync state to multiplayer server
    if (this.started && this.net.mode === 'multi') {
      const c = this.state.getCosmeticColors();
      this.net.sendState({
        name: this.state.data.name,
        clan: this.state.data.clan,
        x: this.ship.x,
        z: this.ship.z,
        yaw: this.ship.yaw,
        vx: this.ship.vx,
        vz: this.ship.vz,
        hp: this.ship.hp,
        maxHp: this.ship.maxHp,
        tier: this.state.data.activeTier,
        mode: this.mode,
        footX: this.foot.x,
        footY: this.foot.y,
        footZ: this.foot.z,
        footYaw: this.foot.yaw,
        carrying: this.state.data.carrying,
        sunk: this.ship.sunk,
        burning: this.ship.burningTimer > 0,
        slowed: this.ship.slowedTimer > 0,
        level: this.state.data.level,
        gold: this.state.data.gold,
        sinks: this.state.data.sinks,
        bounty: this.state.data.bounty,
        ...c
      });
    }

    // Throttled HUD updates (~14 Hz) for silky 60 FPS
    if (nowMs - this.lastHudUpdate > 70) {
      this.lastHudUpdate = nowMs;
      this.ui.updateHud({
        started: this.started,
        mode: this.mode,
        hp: this.ship.hp,
        maxHp: this.ship.maxHp,
        throttle: this.ship.throttle,
        speed: Math.abs(this.ship.speed),
        anchored: this.ship.anchored,
        reloadL: this.ship.reloadL,
        reloadR: this.ship.reloadR,
        reloadMax: this.state.getReloadTime(),
        repairCd: this.ship.repairCd,
        repairMax: REPAIR_COOLDOWN,
        selectedAmmo: this.ship.selectedAmmo,
        ammo: this.state.data.ammo,
        windAngle: this.windAngle,
        windAlign: this.windAlign || 0.7,
        shipYaw: this.ship.yaw,
        focusX,
        focusZ,
        gold: this.state.data.gold,
        level: this.state.data.level,
        xp: this.state.data.xp,
        xpNext: xpForLevel(this.state.data.level),
        bounty: this.state.data.bounty,
        cargo: this.state.data.cargo,
        cargoCap: this.state.getTierSpec().cargoCap,
        carrying: this.state.data.carrying,
        safePortName: this.safePortName,
        contextAction: this.contextAction,
        playerCount: this.net.mode === 'multi' ? this.remotePlayers.size + 1 : 6,
        netMode: this.net.mode,
        minimap: {
          islands: ISLAND_DEFS,
          playerX: focusX,
          playerZ: focusZ,
          playerYaw: this.mode === 'foot' ? this.foot.yaw : this.ship.yaw,
          shipX: this.ship.x,
          shipZ: this.ship.z,
          windAngle: this.windAngle,
          aiShips: this.aiShips.filter((a) => !a.sunk && a.model.root.visible),
          remotePlayers: Array.from(this.remotePlayers.values()),
          loot: Array.from(this.lootItems.values()),
          treasures: this.treasureSpots.filter((t) => t.active),
          treasureRange: this.state.data.crew.includes('navigator') ? 260 : 145
        }
      });
    }

    if (this.net.mode !== 'multi' && nowMs - this.lastLbUpdate > 2500) {
      this.lastLbUpdate = nowMs;
      this.refreshLeaderboard();
    }

    this.renderer.render(this.scene, this.camera);
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__saltyGame = new SaltyHorizonGame();
});
