// Real-time Socket.io client with seamless automatic Single-Player fallback

export class NetClient {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.socket = null;
    this.connected = false;
    this.selfId = 'local';
    this.mode = 'single'; // 'multi' | 'single'
    this.lastSendAt = 0;
  }

  async connect(joinPayload) {
    // Only try connecting over HTTP/HTTPS (never crash on file:// or static hosting)
    if (
      (location.protocol !== 'http:' && location.protocol !== 'https:') ||
      /\.(github\.io|netlify\.app|pages\.dev)$/i.test(location.hostname)
    ) {
      this.mode = 'single';
      this.callbacks.onStatus?.('single');
      return false;
    }

    try {
      const ok = await this.loadSocketScript();
      if (!ok || typeof window.io !== 'function') {
        this.mode = 'single';
        this.callbacks.onStatus?.('single');
        return false;
      }

      return await new Promise((resolve) => {
        let settled = false;
        const finish = (isConnected) => {
          if (settled) return;
          settled = true;
          this.connected = isConnected;
          this.mode = isConnected ? 'multi' : 'single';
          this.callbacks.onStatus?.(this.mode);
          resolve(isConnected);
        };

        const timer = setTimeout(() => {
          if (!this.connected && this.socket) {
            try { this.socket.disconnect(); } catch {}
          }
          finish(false);
        }, 2000);

        const socket = window.io({
          reconnection: true,
          reconnectionAttempts: 2,
          timeout: 1800,
          transports: ['websocket', 'polling']
        });
        this.socket = socket;

        socket.on('connect', () => {
          clearTimeout(timer);
          this.selfId = socket.id;
          socket.emit('player:join', joinPayload);
          finish(true);
        });

        socket.on('connect_error', () => {
          clearTimeout(timer);
          finish(false);
        });

        socket.on('disconnect', () => {
          this.connected = false;
          this.mode = 'single';
          this.callbacks.onStatus?.('single');
        });

        socket.on('world:init', (data) => this.callbacks.onWorldInit?.(data));
        socket.on('world:tick', (data) => this.callbacks.onWorldTick?.(data));
        socket.on('player:joined', (p) => this.callbacks.onPlayerJoined?.(p));
        socket.on('player:left', (d) => this.callbacks.onPlayerLeft?.(d));
        socket.on('cannon:fired', (d) => this.callbacks.onCannonFired?.(d));
        socket.on('ship:damaged', (d) => this.callbacks.onShipDamaged?.(d));
        socket.on('kill:credit', (d) => this.callbacks.onKillCredit?.(d));
        socket.on('loot:spawn', (item) => this.callbacks.onLootSpawn?.(item));
        socket.on('loot:removed', (d) => this.callbacks.onLootRemoved?.(d));
        socket.on('loot:award', (d) => this.callbacks.onLootAward?.(d));
        socket.on('treasure:dug', (d) => this.callbacks.onTreasureDug?.(d));
        socket.on('feed:event', (ev) => this.callbacks.onFeedEvent?.(ev));
        socket.on('leaderboard:update', (data) => this.callbacks.onLeaderboard?.(data));
      });
    } catch {
      this.mode = 'single';
      this.callbacks.onStatus?.('single');
      return false;
    }
  }

  loadSocketScript() {
    if (typeof window.io === 'function') return Promise.resolve(true);
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = '/socket.io/socket.io.js';
      script.async = true;
      script.onload = () => resolve(typeof window.io === 'function');
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
  }

  sendState(state) {
    if (!this.connected || !this.socket) return;
    const now = performance.now();
    if (now - this.lastSendAt < 65) return;
    this.lastSendAt = now;
    this.socket.emit('player:state', state);
  }

  sendJoinUpdate(profile) {
    if (!this.connected || !this.socket) return;
    this.socket.emit('player:join', profile);
  }

  emitCannon(shot) {
    if (this.connected && this.socket) this.socket.emit('cannon:fire', shot);
  }

  emitHit(targetId, damage, ammo) {
    if (this.connected && this.socket) this.socket.emit('ship:hit', { targetId, damage, ammo });
  }

  emitSunk() {
    if (this.connected && this.socket) this.socket.emit('ship:sunk');
  }

  emitLootSpawn(item) {
    if (this.connected && this.socket) this.socket.emit('loot:spawn', item);
  }

  emitLootPickup(id) {
    if (this.connected && this.socket) this.socket.emit('loot:pickup', { id });
  }

  emitTreasureDig(spotId) {
    if (this.connected && this.socket) this.socket.emit('treasure:dig', { spotId });
  }

  emitChat(msg) {
    if (this.connected && this.socket) this.socket.emit('chat:clan', msg);
  }
}
