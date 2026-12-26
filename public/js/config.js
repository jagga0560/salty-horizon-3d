// Shared constants & balance tables for Salty Horizon (used by both client & server)

export const WORLD_SIZE = 720;
export const WORLD_HALF = WORLD_SIZE / 2;
export const WORLD_SOFT_LIMIT = WORLD_HALF - 38;
export const SAFE_PORT_RADIUS = 56;
export const DAY_CYCLE_SECONDS = 320; // Full calm day/night cycle

export const SHIP_TIERS = [
  {
    id: 'sloop',
    tier: 0,
    name: 'Sloop',
    desc: 'Nimble coastal raider. Fast rudder, easy to handle solo.',
    unlockLevel: 1,
    cost: 0,
    hp: 165,
    speed: 16.0,
    turnRate: 1.62,
    cannonsPerSide: 2,
    cannonDamage: 18,
    reload: 1.25,
    deckLength: 9.0,
    deckWidth: 3.4,
    hullLength: 10.6,
    hullWidth: 3.9,
    deckHeight: 1.15,
    mastCount: 1,
    cargoCap: 6,
    crewSlots: 1,
    collisionRadius: 4.1,
    xpReward: 55
  },
  {
    id: 'brigantine',
    tier: 1,
    name: 'Brigantine',
    desc: 'Twin-masted pirate favorite with punchy broadsides and good pace.',
    unlockLevel: 4,
    cost: 420,
    hp: 300,
    speed: 18.0,
    turnRate: 1.32,
    cannonsPerSide: 3,
    cannonDamage: 23,
    reload: 1.32,
    deckLength: 12.6,
    deckWidth: 4.4,
    hullLength: 14.4,
    hullWidth: 4.9,
    deckHeight: 1.35,
    mastCount: 2,
    cargoCap: 10,
    crewSlots: 2,
    collisionRadius: 5.3,
    xpReward: 105
  },
  {
    id: 'galleon',
    tier: 2,
    name: 'Galleon',
    desc: 'Towering three-master armed for fort sieges and heavy cargo.',
    unlockLevel: 8,
    cost: 1100,
    hp: 500,
    speed: 16.8,
    turnRate: 1.04,
    cannonsPerSide: 4,
    cannonDamage: 27,
    reload: 1.45,
    deckLength: 16.0,
    deckWidth: 5.4,
    hullLength: 18.0,
    hullWidth: 6.0,
    deckHeight: 1.65,
    mastCount: 3,
    cargoCap: 16,
    crewSlots: 3,
    collisionRadius: 6.7,
    xpReward: 180
  },
  {
    id: 'manowar',
    tier: 3,
    name: "Man-o'-War",
    desc: 'Legendary flagship dreadnought with devastating six-gun broadsides.',
    unlockLevel: 13,
    cost: 2250,
    hp: 760,
    speed: 16.0,
    turnRate: 0.88,
    cannonsPerSide: 6,
    cannonDamage: 32,
    reload: 1.6,
    deckLength: 19.6,
    deckWidth: 6.4,
    hullLength: 21.8,
    hullWidth: 7.1,
    deckHeight: 1.95,
    mastCount: 3,
    cargoCap: 24,
    crewSlots: 3,
    collisionRadius: 8.0,
    xpReward: 320
  }
];

export function getShipTier(idOrIndex) {
  if (typeof idOrIndex === 'number') {
    return SHIP_TIERS[Math.max(0, Math.min(SHIP_TIERS.length - 1, idOrIndex))];
  }
  return SHIP_TIERS.find((t) => t.id === idOrIndex) || SHIP_TIERS[0];
}

export const UPGRADES = {
  speed: {
    id: 'speed',
    name: 'Sail Rigging',
    desc: '+10% top sailing speed per rank',
    maxLevel: 5,
    baseCost: 90,
    costScale: 1.65,
    bonusPerLevel: 0.1
  },
  cannon: {
    id: 'cannon',
    name: 'Iron Cannons',
    desc: '+16% broadside damage per rank',
    maxLevel: 5,
    baseCost: 110,
    costScale: 1.7,
    bonusPerLevel: 0.16
  },
  hull: {
    id: 'hull',
    name: 'Oak Planking',
    desc: '+20% max hull HP per rank',
    maxLevel: 5,
    baseCost: 100,
    costScale: 1.68,
    bonusPerLevel: 0.2
  },
  turn: {
    id: 'turn',
    name: 'Brass Rudder',
    desc: '+11% turning agility per rank',
    maxLevel: 5,
    baseCost: 80,
    costScale: 1.6,
    bonusPerLevel: 0.11
  }
};

export function getUpgradeCost(upgradeId, currentLevel) {
  const u = UPGRADES[upgradeId];
  if (!u || currentLevel >= u.maxLevel) return null;
  return Math.round(u.baseCost * Math.pow(u.costScale, currentLevel));
}

export const AMMO_TYPES = {
  round: {
    id: 'round',
    name: 'Round Shot',
    short: 'Round',
    key: '1',
    damageMult: 1.0,
    speed: 52,
    unlimited: true,
    color: '#22262b'
  },
  chain: {
    id: 'chain',
    name: 'Chainshot',
    short: 'Chain',
    key: '2',
    damageMult: 0.65,
    speed: 48,
    slowDuration: 6.5,
    packSize: 6,
    packCost: 65,
    color: '#4e5d6c'
  },
  fire: {
    id: 'fire',
    name: 'Firebomb',
    short: 'Fire',
    key: '3',
    damageMult: 0.85,
    speed: 46,
    burnDuration: 5.5,
    burnDps: 9,
    packSize: 4,
    packCost: 85,
    color: '#ff6f20'
  }
};

export const CREW_ROLES = [
  {
    id: 'gunner',
    name: 'Master Gunner',
    cost: 220,
    desc: '-18% cannon reload & +10% broadside damage.',
    accent: '#d9534f'
  },
  {
    id: 'carpenter',
    name: 'Ship Carpenter',
    cost: 200,
    desc: 'Slowly patches hull out of combat & +35% repair amount.',
    accent: '#e69f2d'
  },
  {
    id: 'navigator',
    name: 'Wind Navigator',
    cost: 240,
    desc: '+15% headwind efficiency & longer treasure radar ping.',
    accent: '#28a99e'
  }
];

export const SAIL_COLORS = [
  { id: 'cream', name: 'Canvas Cream', hex: '#f4ecd6', cost: 0 },
  { id: 'crimson', name: 'Crimson Tide', hex: '#c83e37', cost: 90 },
  { id: 'emerald', name: 'Emerald Wave', hex: '#2b8a6b', cost: 90 },
  { id: 'navy', name: 'Royal Navy', hex: '#244775', cost: 110 },
  { id: 'obsidian', name: 'Kraken Black', hex: '#272c36', cost: 150 },
  { id: 'gold', name: 'Sunset Gold', hex: '#e2a336', cost: 160 },
  { id: 'coral', name: 'Coral Rose', hex: '#e36e5b', cost: 120 },
  { id: 'teal', name: 'Lagoon Teal', hex: '#2396a8', cost: 120 }
];

export const SAIL_PATTERNS = [
  { id: 'solid', name: 'Solid', cost: 0 },
  { id: 'hstripes', name: 'Bands', cost: 60 },
  { id: 'vstripes', name: 'Pinstripes', cost: 60 },
  { id: 'skull', name: 'Skull', cost: 140 },
  { id: 'sun', name: 'Compass Sun', cost: 120 }
];

export const HULL_COLORS = [
  { id: 'oak', name: 'Warm Oak', hex: '#7a4b2a', trim: '#c79a4b', cost: 0 },
  { id: 'mahogany', name: 'Mahogany', hex: '#5c2b21', trim: '#d4a64e', cost: 80 },
  { id: 'teak', name: 'Weathered Teak', hex: '#8b6a4b', trim: '#d9c6a3', cost: 70 },
  { id: 'charcoal', name: 'Charred Hull', hex: '#34363b', trim: '#c9883a', cost: 130 },
  { id: 'ivory', name: 'Royal Ivory', hex: '#dfd7c5', trim: '#2b5080', cost: 140 }
];

export const FLAG_COLORS = [
  { id: 'crimson', name: 'Scarlet', hex: '#d13a34' },
  { id: 'gold', name: 'Gold', hex: '#f0b429' },
  { id: 'teal', name: 'Seafoam', hex: '#1ec8b8' },
  { id: 'black', name: 'Obsidian', hex: '#1d2228' },
  { id: 'cobalt', name: 'Cobalt', hex: '#2b6cb0' },
  { id: 'emerald', name: 'Emerald', hex: '#2f9e62' }
];

export const REPAIR_COST = 12;
export const REPAIR_COOLDOWN = 6.5;
export const REPAIR_AMOUNT_RATIO = 0.28;
export const FULL_REPAIR_PORT_COST = 35;

export function xpForLevel(level) {
  return Math.round(110 * Math.pow(level, 1.38));
}

export const AI_RIVAL_PROFILES = [
  { name: 'Blacktide', clan: 'KRKN', sailColor: '#272c36', sailPattern: 'skull', hullColor: '#34363b', flagColor: '#d13a34' },
  { name: 'Redbeard', clan: 'GOLD', sailColor: '#c83e37', sailPattern: 'hstripes', hullColor: '#5c2b21', flagColor: '#f0b429' },
  { name: 'SeaVixen', clan: 'WAVE', sailColor: '#2396a8', sailPattern: 'sun', hullColor: '#8b6a4b', flagColor: '#1ec8b8' },
  { name: 'Capt. Flint', clan: 'IRON', sailColor: '#244775', sailPattern: 'vstripes', hullColor: '#7a4b2a', flagColor: '#2b6cb0' },
  { name: 'Stormborn', clan: 'REEF', sailColor: '#2b8a6b', sailPattern: 'hstripes', hullColor: '#dfd7c5', flagColor: '#2f9e62' }
];

export function sanitizeText(value, maxLen = 16, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[^\w\s\-.'!]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

export function sanitizeClan(value) {
  if (typeof value !== 'string') return '';
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}
