import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import {
  WORLD_HALF,
  DAY_CYCLE_SECONDS,
  getShipTier,
  sanitizeText,
  sanitizeClan
} from './public/js/config.js';
import { DEFAULT_SPAWN, getAllTreasureSpots } from './public/js/worldData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 10000,
  pingTimeout: 8000
});

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

// Serve static assets and fallback to Three.js in node_modules if needed
app.use(express.static(PUBLIC_DIR));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules/three/build')));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    players: players.size,
    uptime: Math.round(process.uptime())
  });
});

// Shared real-time world state
const players = new Map();
const clans = new Map(); // tag -> { tag, members: Set<socketId>, goldTotal }
const lootMap = new Map();
const treasureCooldowns = new Map(); // spotId -> respawnTimestamp
const startTimeMs = Date.now();
let windAngle = 0.65;
let windSpeed = 0.85;
let lootSeq = 1;

function clamp(v, min, max) {
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min;
}

function getWorldClock() {
  const elapsed = (Date.now() - startTimeMs) / 1000;
  // Start in crisp bright morning (0.28 of full cycle)
  const timeOfDay = (0.28 + elapsed / DAY_CYCLE_SECONDS) % 1;
  return { timeOfDay, windAngle, windSpeed, now: Date.now() };
}

function rebuildClansAndLeaderboard() {
  clans.clear();
  const list = [];
  for (const p of players.values()) {
    list.push({
      id: p.id,
      name: p.name,
      clan: p.clan,
      level: p.level,
      gold: p.gold,
      sinks: p.sinks,
      bounty: p.bounty,
      tier: p.tier,
      isAI: false
    });
    if (p.clan) {
      if (!clans.has(p.clan)) {
        clans.set(p.clan, { tag: p.clan, members: 0, goldTotal: 0, sinksTotal: 0 });
      }
      const c = clans.get(p.clan);
      c.members += 1;
      c.goldTotal += p.gold;
      c.sinksTotal += p.sinks;
    }
  }
  list.sort((a, b) => b.gold + b.level * 120 + b.sinks * 90 - (a.gold + a.level * 120 + a.sinks * 90));
  return {
    leaderboard: list.slice(0, 12),
    clans: Array.from(clans.values()).sort((a, b) => b.goldTotal - a.goldTotal).slice(0, 12)
  };
}

function serializePlayer(p) {
  return {
    id: p.id,
    name: p.name,
    clan: p.clan,
    x: p.x,
    z: p.z,
    yaw: p.yaw,
    vx: p.vx,
    vz: p.vz,
    hp: p.hp,
    maxHp: p.maxHp,
    tier: p.tier,
    mode: p.mode,
    footX: p.footX,
    footY: p.footY,
    footZ: p.footZ,
    footYaw: p.footYaw,
    carrying: p.carrying,
    sunk: p.sunk,
    sailColor: p.sailColor,
    sailPattern: p.sailPattern,
    hullColor: p.hullColor,
    flagColor: p.flagColor,
    level: p.level,
    gold: p.gold,
    sinks: p.sinks,
    bounty: p.bounty,
    burning: p.burning,
    slowed: p.slowed
  };
}

function spawnLootItem(x, z, value = 75, kind = 'chest') {
  const id = `srv_loot_${lootSeq++}`;
  const item = {
    id,
    x: clamp(x, -WORLD_HALF + 20, WORLD_HALF - 20),
    z: clamp(z, -WORLD_HALF + 20, WORLD_HALF - 20),
    value: Math.round(clamp(value, 15, 600)),
    kind: kind === 'barrel' ? 'barrel' : 'chest',
    createdAt: Date.now()
  };
  lootMap.set(id, item);
  if (lootMap.size > 60) {
    const oldest = lootMap.keys().next().value;
    lootMap.delete(oldest);
  }
  io.emit('loot:spawn', item);
  return item;
}

// Seed a few inviting floating loot barrels in the world on startup
const initialSpots = [
  { x: 52, z: -26, value: 45, kind: 'barrel' },
  { x: -12, z: 22, value: 55, kind: 'barrel' },
  { x: 96, z: 64, value: 90, kind: 'chest' },
  { x: -78, z: -76, value: 85, kind: 'chest' },
  { x: 145, z: -48, value: 95, kind: 'chest' }
];
for (const s of initialSpots) {
  spawnLootItem(s.x, s.z, s.value, s.kind);
}

io.on('connection', (socket) => {
  const defaultTier = getShipTier(0);
  const player = {
    id: socket.id,
    name: 'Sailor',
    clan: '',
    x: DEFAULT_SPAWN.x + (Math.random() - 0.5) * 20,
    z: DEFAULT_SPAWN.z + (Math.random() - 0.5) * 20,
    yaw: DEFAULT_SPAWN.yaw,
    vx: 0,
    vz: 0,
    hp: defaultTier.hp,
    maxHp: defaultTier.hp,
    tier: 0,
    mode: 'ship',
    footX: DEFAULT_SPAWN.x,
    footY: 1.5,
    footZ: DEFAULT_SPAWN.z,
    footYaw: 0,
    carrying: false,
    sunk: false,
    sailColor: '#f4ecd6',
    sailPattern: 'solid',
    hullColor: '#7a4b2a',
    flagColor: '#d13a34',
    level: 1,
    gold: 120,
    sinks: 0,
    bounty: 0,
    burning: false,
    slowed: false,
    lastHitBy: null,
    lastUpdate: Date.now()
  };
  players.set(socket.id, player);

  // Send initial world snapshot to connecting client
  const activeCooldowns = {};
  const now = Date.now();
  for (const [spotId, until] of treasureCooldowns.entries()) {
    if (until > now) activeCooldowns[spotId] = until;
    else treasureCooldowns.delete(spotId);
  }

  socket.emit('world:init', {
    selfId: socket.id,
    ...getWorldClock(),
    players: Array.from(players.values()).map(serializePlayer),
    loot: Array.from(lootMap.values()),
    treasureCooldowns: activeCooldowns,
    ...rebuildClansAndLeaderboard()
  });

  socket.on('player:join', (data = {}) => {
    player.name = sanitizeText(data.name, 16, 'Corsair');
    player.clan = sanitizeClan(data.clan);
    player.tier = Math.round(clamp(Number(data.tier) || 0, 0, 3));
    player.level = Math.round(clamp(Number(data.level) || 1, 1, 99));
    player.gold = Math.round(clamp(Number(data.gold) || 0, 0, 9999999));
    player.sinks = Math.round(clamp(Number(data.sinks) || 0, 0, 99999));
    player.bounty = Math.round(clamp(Number(data.bounty) || 0, 0, 5));
    player.sailColor = /^#[0-9a-fA-F]{6}$/.test(data.sailColor) ? data.sailColor : player.sailColor;
    player.sailPattern = sanitizeText(data.sailPattern, 12, 'solid');
    player.hullColor = /^#[0-9a-fA-F]{6}$/.test(data.hullColor) ? data.hullColor : player.hullColor;
    player.flagColor = /^#[0-9a-fA-F]{6}$/.test(data.flagColor) ? data.flagColor : player.flagColor;
    player.maxHp = Math.round(clamp(Number(data.maxHp) || getShipTier(player.tier).hp, 100, 3000));
    player.hp = Math.round(clamp(Number(data.hp) || player.maxHp, 0, player.maxHp));

    socket.broadcast.emit('player:joined', serializePlayer(player));
    if (!player.announced) {
      player.announced = true;
      io.emit('feed:event', {
        text: `${player.clan ? `[${player.clan}] ` : ''}${player.name} set sail!`,
        kind: 'info'
      });
    }
    io.emit('leaderboard:update', rebuildClansAndLeaderboard());
  });

  socket.on('player:state', (data = {}) => {
    player.x = clamp(Number(data.x), -WORLD_HALF, WORLD_HALF);
    player.z = clamp(Number(data.z), -WORLD_HALF, WORLD_HALF);
    player.yaw = Number.isFinite(data.yaw) ? data.yaw : player.yaw;
    player.vx = clamp(Number(data.vx) || 0, -45, 45);
    player.vz = clamp(Number(data.vz) || 0, -45, 45);
    player.mode = data.mode === 'foot' ? 'foot' : 'ship';
    player.footX = clamp(Number(data.footX) || player.x, -WORLD_HALF, WORLD_HALF);
    player.footY = clamp(Number(data.footY) || 1.2, -5, 40);
    player.footZ = clamp(Number(data.footZ) || player.z, -WORLD_HALF, WORLD_HALF);
    player.footYaw = Number.isFinite(data.footYaw) ? data.footYaw : 0;
    player.carrying = Boolean(data.carrying);
    player.sunk = Boolean(data.sunk);
    player.burning = Boolean(data.burning);
    player.slowed = Boolean(data.slowed);
    if (Number.isFinite(data.hp)) player.hp = clamp(data.hp, 0, 3000);
    if (Number.isFinite(data.maxHp)) player.maxHp = clamp(data.maxHp, 100, 3000);
    if (Number.isFinite(data.tier)) player.tier = Math.round(clamp(data.tier, 0, 3));
    if (Number.isFinite(data.level)) player.level = Math.round(clamp(data.level, 1, 99));
    if (Number.isFinite(data.gold)) player.gold = Math.round(clamp(data.gold, 0, 9999999));
    if (Number.isFinite(data.sinks)) player.sinks = Math.round(clamp(data.sinks, 0, 99999));
    if (Number.isFinite(data.bounty)) player.bounty = Math.round(clamp(data.bounty, 0, 5));
    if (typeof data.name === 'string') player.name = sanitizeText(data.name, 16, player.name);
    if (typeof data.clan === 'string') player.clan = sanitizeClan(data.clan);
    if (typeof data.sailColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(data.sailColor)) {
      player.sailColor = data.sailColor;
    }
    if (typeof data.sailPattern === 'string') player.sailPattern = sanitizeText(data.sailPattern, 12, 'solid');
    if (typeof data.hullColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(data.hullColor)) {
      player.hullColor = data.hullColor;
    }
    if (typeof data.flagColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(data.flagColor)) {
      player.flagColor = data.flagColor;
    }
    player.lastUpdate = Date.now();
  });

  socket.on('cannon:fire', (data = {}) => {
    const payload = {
      shooterId: socket.id,
      x: clamp(Number(data.x) || player.x, -WORLD_HALF, WORLD_HALF),
      y: clamp(Number(data.y) || 2.0, -2, 30),
      z: clamp(Number(data.z) || player.z, -WORLD_HALF, WORLD_HALF),
      vx: clamp(Number(data.vx) || 0, -90, 90),
      vy: clamp(Number(data.vy) || 6, -30, 50),
      vz: clamp(Number(data.vz) || 0, -90, 90),
      ammo: data.ammo === 'chain' || data.ammo === 'fire' ? data.ammo : 'round',
      damage: clamp(Number(data.damage) || 18, 5, 160)
    };
    socket.broadcast.emit('cannon:fired', payload);
  });

  socket.on('ship:hit', (data = {}) => {
    const target = players.get(data.targetId);
    if (!target || target.sunk) return;
    const dmg = clamp(Number(data.damage) || 15, 1, 180);
    target.lastHitBy = socket.id;
    io.to(target.id).emit('ship:damaged', {
      attackerId: socket.id,
      attackerName: player.name,
      damage: dmg,
      ammo: data.ammo === 'chain' || data.ammo === 'fire' ? data.ammo : 'round'
    });
  });

  socket.on('ship:sunk', () => {
    const killer = player.lastHitBy ? players.get(player.lastHitBy) : null;
    if (killer && killer.id !== socket.id) {
      io.to(killer.id).emit('kill:credit', {
        victimName: player.name,
        victimTier: player.tier
      });
      io.emit('feed:event', {
        text: `${killer.clan ? `[${killer.clan}] ` : ''}${killer.name} sank ${player.name}!`,
        kind: 'combat'
      });
    }
    spawnLootItem(player.x + (Math.random() - 0.5) * 6, player.z + (Math.random() - 0.5) * 6, 85 + player.tier * 45, 'chest');
    spawnLootItem(player.x + (Math.random() - 0.5) * 9, player.z + (Math.random() - 0.5) * 9, 45, 'barrel');
    player.lastHitBy = null;
  });

  socket.on('loot:spawn', (data = {}) => {
    spawnLootItem(Number(data.x) || 0, Number(data.z) || 0, Number(data.value) || 65, data.kind);
  });

  socket.on('loot:pickup', (data = {}) => {
    const id = String(data.id || '');
    if (lootMap.has(id)) {
      const item = lootMap.get(id);
      lootMap.delete(id);
      io.emit('loot:removed', { id, by: socket.id });
      socket.emit('loot:award', { value: item.value, kind: item.kind });
    }
  });

  socket.on('treasure:dig', (data = {}) => {
    const spotId = String(data.spotId || '');
    const allSpots = getAllTreasureSpots();
    if (!allSpots.some((s) => s.id === spotId)) return;
    const nowTs = Date.now();
    const until = treasureCooldowns.get(spotId) || 0;
    if (until > nowTs) {
      socket.emit('treasure:denied', { spotId, remainingMs: until - nowTs });
      return;
    }
    const respawnAt = nowTs + 95000;
    treasureCooldowns.set(spotId, respawnAt);
    io.emit('treasure:dug', { spotId, respawnAt, by: player.name });
  });

  socket.on('chat:clan', (msg) => {
    const text = sanitizeText(msg, 80, '');
    if (!text) return;
    io.emit('feed:event', {
      text: `${player.clan ? `[${player.clan}] ` : ''}${player.name}: ${text}`,
      kind: 'chat'
    });
  });

  socket.on('disconnect', () => {
    players.delete(socket.id);
    io.emit('player:left', { id: socket.id });
    io.emit('leaderboard:update', rebuildClansAndLeaderboard());
  });
});

// Slowly drift wind direction & broadcast state snapshots at ~15 Hz
setInterval(() => {
  windAngle = (windAngle + 0.00075 + Math.sin(Date.now() * 0.00008) * 0.0003) % (Math.PI * 2);
  windSpeed = 0.72 + 0.32 * (0.5 + 0.5 * Math.sin(Date.now() * 0.00012));

  if (players.size === 0) return;
  io.emit('world:tick', {
    ...getWorldClock(),
    players: Array.from(players.values()).map(serializePlayer)
  });
}, 66);

// Refresh leaderboard every 2.5 seconds and prune stale floating loot
setInterval(() => {
  const now = Date.now();
  for (const [id, item] of lootMap.entries()) {
    if (now - item.createdAt > 180000) {
      lootMap.delete(id);
      io.emit('loot:removed', { id, by: null });
    }
  }
  if (players.size > 0) {
    io.emit('leaderboard:update', rebuildClansAndLeaderboard());
  }
}, 2500);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  Salty Horizon 3D server running!`);
  console.log(`  Local:   http://localhost:${PORT}`);
  console.log(`  Network: http://0.0.0.0:${PORT} (open your PC's LAN IP on Chromebook/Mobile)\n`);
});
