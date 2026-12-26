// Deterministic procedural world layout & terrain heightfield shared between visuals and physics.

export const ISLAND_DEFS = [
  {
    id: 'port_tortuga',
    name: 'Port Tortuga',
    type: 'port',
    x: -92,
    z: 32,
    radius: 28,
    height: 8.2,
    dockAngle: 0.14,
    dockLength: 19,
    seed: 11,
    hasFort: false,
    biome: 'tropical',
    palms: 11,
    campfires: 1,
    treasureSpots: []
  },
  {
    id: 'coral_haven',
    name: 'Coral Haven',
    type: 'port',
    x: 122,
    z: -138,
    radius: 27,
    height: 7.5,
    dockAngle: 2.38,
    dockLength: 18,
    seed: 23,
    hasFort: false,
    biome: 'coral',
    palms: 12,
    campfires: 1,
    treasureSpots: []
  },
  {
    id: 'emerald_cay',
    name: 'Emerald Cay',
    type: 'port',
    x: 132,
    z: 146,
    radius: 29,
    height: 8.6,
    dockAngle: -2.25,
    dockLength: 19,
    seed: 37,
    hasFort: false,
    biome: 'emerald',
    palms: 14,
    campfires: 1,
    treasureSpots: []
  },
  {
    id: 'fort_ironclad',
    name: 'Fort Ironclad',
    type: 'fort',
    x: -162,
    z: -148,
    radius: 31,
    height: 11.2,
    dockAngle: 0.72,
    dockLength: 17,
    seed: 51,
    hasFort: true,
    biome: 'rocky',
    palms: 5,
    campfires: 2,
    treasureSpots: [
      { id: 'fi_1', lx: 0, lz: -5 },
      { id: 'fi_2', lx: 11, lz: 9 }
    ]
  },
  {
    id: 'bastion_reef',
    name: 'Bastion Reef',
    type: 'fort',
    x: -164,
    z: 168,
    radius: 30,
    height: 10.6,
    dockAngle: -0.68,
    dockLength: 17,
    seed: 67,
    hasFort: true,
    biome: 'rocky',
    palms: 6,
    campfires: 2,
    treasureSpots: [
      { id: 'br_1', lx: -4, lz: 4 },
      { id: 'br_2', lx: 10, lz: -9 }
    ]
  },
  {
    id: 'skull_atoll',
    name: 'Skull Atoll',
    type: 'adventure',
    x: 16,
    z: -82,
    radius: 24,
    height: 11.8,
    dockAngle: 1.95,
    dockLength: 13,
    seed: 83,
    hasFort: false,
    biome: 'volcanic',
    palms: 9,
    campfires: 1,
    treasureSpots: [
      { id: 'sa_1', lx: -8, lz: 8 },
      { id: 'sa_2', lx: 9, lz: -4 }
    ]
  },
  {
    id: 'palmspire_isle',
    name: 'Palmspire Isle',
    type: 'adventure',
    x: -8,
    z: 118,
    radius: 26,
    height: 10.2,
    dockAngle: -1.52,
    dockLength: 13,
    seed: 97,
    hasFort: false,
    biome: 'tropical',
    palms: 15,
    campfires: 1,
    treasureSpots: [
      { id: 'ps_1', lx: 9, lz: -9 },
      { id: 'ps_2', lx: -10, lz: 6 }
    ]
  },
  {
    id: 'sunken_crown',
    name: 'Sunken Crown',
    type: 'adventure',
    x: 218,
    z: 6,
    radius: 32,
    height: 13.6,
    dockAngle: 3.12,
    dockLength: 15,
    seed: 121,
    hasFort: false,
    biome: 'ancient',
    palms: 12,
    campfires: 2,
    treasureSpots: [
      { id: 'sc_1', lx: -12, lz: 10 },
      { id: 'sc_2', lx: 5, lz: -14 },
      { id: 'sc_3', lx: 12, lz: 8 }
    ]
  }
];

export const PORT_ISLANDS = ISLAND_DEFS.filter((i) => i.type === 'port');
export const FORT_ISLANDS = ISLAND_DEFS.filter((i) => i.type === 'fort');
export const DEFAULT_SPAWN = {
  x: -30,
  z: 44,
  yaw: 1.42 // facing East-Northeast toward open water & Skull Atoll
};

// Trade loop waypoints for merchant ships
export const TRADE_ROUTE = PORT_ISLANDS.map((p) => {
  const dist = p.radius + p.dockLength + 18;
  return {
    portId: p.id,
    x: p.x + Math.cos(p.dockAngle) * dist,
    z: p.z + Math.sin(p.dockAngle) * dist
  };
});

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Compute organic island shoreline radius distortion at angle theta
export function getShoreRadius(island, theta) {
  const s = island.seed;
  const wobble =
    Math.sin(theta * 2 + s * 0.4) * 0.08 +
    Math.cos(theta * 3 - s * 0.7) * 0.07 +
    Math.sin(theta * 5 + s * 1.3) * 0.04;
  return island.radius * (1 + wobble);
}

// Exact shared heightfield for an island at world coordinates (wx, wz).
// Returns negative values underwater down to -3.6.
export function getIslandHeight(island, wx, wz) {
  const dx = wx - island.x;
  const dz = wz - island.z;
  const dist = Math.hypot(dx, dz);
  const theta = Math.atan2(dz, dx);
  const shoreR = getShoreRadius(island, theta);
  const n = dist / shoreR;

  if (n > 1.35) return -3.6;

  // Smooth sandy slope into deep water
  const falloff = Math.max(0, 1 - n);
  let h = -3.4 + Math.pow(falloff, 0.72) * 5.6;

  if (n < 1.0) {
    const inner = 1 - n;
    const s = island.seed;
    const ridge =
      0.5 +
      0.28 * Math.sin(dx * 0.14 + s) * Math.cos(dz * 0.13 - s * 0.6) +
      0.22 * Math.cos((dx - dz) * 0.11 + s * 0.4);

    if (island.type === 'port') {
      // Gentle beach rising to a flat usable harbor village terrace
      const plateau = Math.min(1, inner * 2.2);
      h = Math.max(h, -0.3 + plateau * 2.55 + Math.pow(Math.max(0, inner - 0.55), 1.4) * (island.height * 0.55) * ridge);
      // Flatten town clearing slightly toward dock side
      const dockDirX = Math.cos(island.dockAngle);
      const dockDirZ = Math.sin(island.dockAngle);
      const dot = (dx * dockDirX + dz * dockDirZ) / Math.max(1, dist);
      if (dot > 0.35 && n > 0.25 && n < 0.85) {
        h = h * 0.62 + 1.45 * 0.38;
      }
    } else if (island.type === 'fort') {
      // Flat elevated stone courtyard plateau in center
      if (n < 0.52) {
        h = 3.8;
      } else {
        const edge = Math.max(0, 1 - (n - 0.52) / 0.48);
        h = -0.6 + Math.pow(edge, 1.15) * 4.4 + edge * ridge * 0.85;
      }
    } else {
      // Adventure islands: sandy perimeter with dramatic rocky peak
      const hill = Math.pow(inner, 1.45) * island.height * (0.65 + 0.62 * ridge);
      h = Math.max(h, -0.5 + inner * 3.1 + hill);
      // Carve a slight gentle slope on dock approach
      const dockDirX = Math.cos(island.dockAngle);
      const dockDirZ = Math.sin(island.dockAngle);
      const dot = (dx * dockDirX + dz * dockDirZ) / Math.max(1, dist);
      if (dot > 0.62 && n > 0.45) {
        h = Math.min(h, 2.2);
      }
    }
  }

  return h;
}

// Compute dock geometry endpoints in world space
export function getDockTransform(island) {
  const dirX = Math.cos(island.dockAngle);
  const dirZ = Math.sin(island.dockAngle);
  const shoreR = getShoreRadius(island, island.dockAngle);
  const startR = shoreR - 5.5;
  const endR = shoreR + island.dockLength;
  const midR = (startR + endR) * 0.5;
  return {
    startX: island.x + dirX * startR,
    startZ: island.z + dirZ * startR,
    endX: island.x + dirX * endR,
    endZ: island.z + dirZ * endR,
    midX: island.x + dirX * midR,
    midZ: island.z + dirZ * midR,
    dirX,
    dirZ,
    length: endR - startR,
    width: island.type === 'port' ? 4.4 : 3.2,
    height: 1.38,
    angle: island.dockAngle
  };
}

// Check if (wx, wz) is standing on a wooden dock surface
export function getDockHeightAt(wx, wz) {
  for (const island of ISLAND_DEFS) {
    const d = getDockTransform(island);
    const rx = wx - d.startX;
    const rz = wz - d.startZ;
    const along = rx * d.dirX + rz * d.dirZ;
    const across = -rx * d.dirZ + rz * d.dirX;
    if (along >= -1.2 && along <= d.length + 0.6 && Math.abs(across) <= d.width * 0.58) {
      return { height: d.height, island };
    }
  }
  return null;
}

// Combined ground height (terrain or dock) for walking physics
export function getGroundInfo(wx, wz) {
  let maxH = -4.0;
  let onIsland = null;
  let onDock = false;

  const dock = getDockHeightAt(wx, wz);
  if (dock) {
    maxH = dock.height;
    onIsland = dock.island;
    onDock = true;
  }

  for (const island of ISLAND_DEFS) {
    const dist = Math.hypot(wx - island.x, wz - island.z);
    if (dist > island.radius * 1.45) continue;
    const ih = getIslandHeight(island, wx, wz);
    if (ih > maxH) {
      maxH = ih;
      onIsland = island;
      onDock = false;
    }
  }

  return { height: maxH, island: onIsland, onDock };
}

export function getNearestIsland(wx, wz) {
  let best = null;
  let bestDist = Infinity;
  for (const island of ISLAND_DEFS) {
    const d = Math.hypot(wx - island.x, wz - island.z) - island.radius;
    if (d < bestDist) {
      bestDist = d;
      best = island;
    }
  }
  return { island: best, edgeDist: bestDist };
}

export function getWorldNpcLocations(island) {
  if (island.type !== 'port') return [];
  const d = getDockTransform(island);
  const rightX = -d.dirZ;
  const rightZ = d.dirX;
  const baseR = getShoreRadius(island, island.dockAngle) - 8.5;
  const cx = island.x + d.dirX * baseR;
  const cz = island.z + d.dirZ * baseR;

  const spots = [
    { id: 'merchant', role: 'Merchant', x: cx + rightX * 5.2, z: cz + rightZ * 5.2, color: '#f0b429' },
    { id: 'shipwright', role: 'Shipwright', x: cx - rightX * 5.2, z: cz - rightZ * 5.2, color: '#39a0ed' },
    { id: 'tavern', role: 'Clan Master', x: island.x + d.dirX * (baseR - 7.0), z: island.z + d.dirZ * (baseR - 7.0), color: '#e05a47' }
  ];
  return spots.map((s) => ({
    ...s,
    y: Math.max(1.2, getIslandHeight(island, s.x, s.z)),
    islandId: island.id,
    islandName: island.name
  }));
}

export function getAllTreasureSpots() {
  const spots = [];
  for (const island of ISLAND_DEFS) {
    for (const s of island.treasureSpots) {
      const wx = island.x + s.lx;
      const wz = island.z + s.lz;
      const wy = Math.max(0.85, getIslandHeight(island, wx, wz));
      spots.push({
        id: s.id,
        islandId: island.id,
        islandName: island.name,
        x: wx,
        y: wy,
        z: wz
      });
    }
  }
  return spots;
}
