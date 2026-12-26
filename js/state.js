import {
  SHIP_TIERS,
  SAIL_COLORS,
  SAIL_PATTERNS,
  HULL_COLORS,
  FLAG_COLORS,
  UPGRADES,
  xpForLevel,
  sanitizeText,
  sanitizeClan
} from './config.js';

const STORAGE_KEY = 'salty_horizon_profile_v1';

const DEFAULT_NAMES = [
  'Saltbeard', 'Stormcrest', 'SeaHawk', 'CoralFang', 'TideRunner',
  'Driftwood', 'BrassHook', 'GullWing', 'WaveRider', 'GoldTooth'
];

function createDefaultState() {
  const rndName = DEFAULT_NAMES[Math.floor(Math.random() * DEFAULT_NAMES.length)];
  return {
    name: rndName,
    clan: '',
    level: 1,
    xp: 0,
    gold: 160,
    sinks: 0,
    treasuresDug: 0,
    chestsSold: 0,
    bounty: 0,
    activeTier: 0,
    ownedTiers: [0],
    upgrades: { speed: 0, cannon: 0, hull: 0, turn: 0 },
    ammo: { chain: 10, fire: 6 },
    crew: [], // ['gunner', 'carpenter', 'navigator']
    cargo: 0, // chests stowed on ship
    cargoValue: 0,
    carrying: false,
    carryingValue: 0,
    cosmetics: {
      sailColorId: 'cream',
      sailPatternId: 'solid',
      hullColorId: 'oak',
      flagColorId: 'crimson'
    },
    ownedCosmetics: {
      sails: ['cream'],
      patterns: ['solid'],
      hulls: ['oak']
    },
    settings: {
      muted: false,
      quality: 'auto', // auto | high | eco
      touchMode: 'auto' // auto | on | off
    }
  };
}

export class GameState {
  constructor() {
    this.data = this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      const base = createDefaultState();
      return {
        ...base,
        ...parsed,
        name: sanitizeText(parsed.name, 16, base.name),
        clan: sanitizeClan(parsed.clan),
        upgrades: { ...base.upgrades, ...(parsed.upgrades || {}) },
        ammo: { ...base.ammo, ...(parsed.ammo || {}) },
        cosmetics: { ...base.cosmetics, ...(parsed.cosmetics || {}) },
        ownedCosmetics: {
          sails: Array.isArray(parsed.ownedCosmetics?.sails) ? parsed.ownedCosmetics.sails : ['cream'],
          patterns: Array.isArray(parsed.ownedCosmetics?.patterns) ? parsed.ownedCosmetics.patterns : ['solid'],
          hulls: Array.isArray(parsed.ownedCosmetics?.hulls) ? parsed.ownedCosmetics.hulls : ['oak']
        },
        ownedTiers: Array.isArray(parsed.ownedTiers) && parsed.ownedTiers.length ? parsed.ownedTiers : [0],
        crew: Array.isArray(parsed.crew) ? parsed.crew : [],
        settings: { ...base.settings, ...(parsed.settings || {}) },
        carrying: false,
        carryingValue: 0
      };
    } catch {
      return createDefaultState();
    }
  }

  save() {
    try {
      const toSave = { ...this.data, carrying: false, carryingValue: 0 };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch {
      // Ignore storage quota errors
    }
  }

  reset() {
    this.data = createDefaultState();
    this.save();
  }

  getTierSpec() {
    return SHIP_TIERS[Math.max(0, Math.min(SHIP_TIERS.length - 1, this.data.activeTier))];
  }

  getCosmeticColors() {
    const sc = SAIL_COLORS.find((c) => c.id === this.data.cosmetics.sailColorId) || SAIL_COLORS[0];
    const sp = SAIL_PATTERNS.find((p) => p.id === this.data.cosmetics.sailPatternId) || SAIL_PATTERNS[0];
    const hc = HULL_COLORS.find((h) => h.id === this.data.cosmetics.hullColorId) || HULL_COLORS[0];
    const fc = FLAG_COLORS.find((f) => f.id === this.data.cosmetics.flagColorId) || FLAG_COLORS[0];
    return {
      sailColor: sc.hex,
      sailPattern: sp.id,
      hullColor: hc.hex,
      trimColor: hc.trim,
      flagColor: fc.hex
    };
  }

  getMaxHp() {
    const t = this.getTierSpec();
    return Math.round(t.hp * (1 + this.data.upgrades.hull * UPGRADES.hull.bonusPerLevel));
  }

  getSpeedStat() {
    const t = this.getTierSpec();
    return t.speed * (1 + this.data.upgrades.speed * UPGRADES.speed.bonusPerLevel);
  }

  getTurnStat() {
    const t = this.getTierSpec();
    return t.turnRate * (1 + this.data.upgrades.turn * UPGRADES.turn.bonusPerLevel);
  }

  getCannonDamage() {
    const t = this.getTierSpec();
    const crewBonus = this.data.crew.includes('gunner') ? 1.1 : 1.0;
    return Math.round(
      t.cannonDamage *
      (1 + this.data.upgrades.cannon * UPGRADES.cannon.bonusPerLevel) *
      crewBonus
    );
  }

  getReloadTime() {
    const t = this.getTierSpec();
    return t.reload * (this.data.crew.includes('gunner') ? 0.82 : 1.0);
  }

  addXp(amount) {
    this.data.xp += Math.round(amount);
    let leveledUp = false;
    while (this.data.xp >= xpForLevel(this.data.level)) {
      this.data.xp -= xpForLevel(this.data.level);
      this.data.level += 1;
      leveledUp = true;
    }
    this.save();
    return leveledUp;
  }

  addGold(amount) {
    this.data.gold = Math.max(0, Math.round(this.data.gold + amount));
    this.save();
  }

  spendGold(amount) {
    if (this.data.gold < amount) return false;
    this.data.gold -= Math.round(amount);
    this.save();
    return true;
  }
}
