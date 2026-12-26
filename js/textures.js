import * as THREE from 'three';

const sailCache = new Map();
const woodCache = new Map();
let cachedFoamTex = null;
let cachedParticleTex = null;

function adjustHex(hex, amount) {
  const c = new THREE.Color(hex || '#f4ecd6');
  c.r = Math.max(0, Math.min(1, c.r + amount));
  c.g = Math.max(0, Math.min(1, c.g + amount));
  c.b = Math.max(0, Math.min(1, c.b + amount));
  return `#${c.getHexString()}`;
}

export function getSailTexture(colorHex = '#f4ecd6', pattern = 'solid', faction = '') {
  const key = `${colorHex}|${pattern}|${faction}`;
  if (sailCache.has(key)) return sailCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  // Base cloth
  ctx.fillStyle = colorHex;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle vertical cloth stitching & warm shading
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let x = 0; x < 128; x += 16) {
    ctx.fillRect(x, 0, 2, 128);
  }
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.12)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const lum = new THREE.Color(colorHex);
  const bright = (lum.r * 0.299 + lum.g * 0.587 + lum.b * 0.114) > 0.52;
  const accent = bright ? adjustHex(colorHex, -0.35) : '#f6e7c1';

  if (pattern === 'hstripes') {
    ctx.fillStyle = accent;
    ctx.fillRect(0, 20, 128, 22);
    ctx.fillRect(0, 62, 128, 22);
    ctx.fillRect(0, 102, 128, 12);
  } else if (pattern === 'vstripes') {
    ctx.fillStyle = accent;
    for (let x = 14; x < 128; x += 32) {
      ctx.fillRect(x, 0, 14, 128);
    }
  } else if (pattern === 'skull' || faction === 'pirate') {
    ctx.save();
    ctx.translate(64, 62);
    ctx.strokeStyle = bright ? '#1f1c18' : '#f4ecd6';
    ctx.fillStyle = bright ? '#1f1c18' : '#f4ecd6';
    // Crossbones
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-28, 18);
    ctx.lineTo(28, 42);
    ctx.moveTo(28, 18);
    ctx.lineTo(-28, 42);
    ctx.stroke();
    // Skull dome
    ctx.beginPath();
    ctx.arc(0, -8, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-13, 6, 26, 16);
    // Eyes
    ctx.fillStyle = colorHex;
    ctx.beginPath();
    ctx.arc(-8, -6, 6, 0, Math.PI * 2);
    ctx.arc(8, -6, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-2, 4, 4, 6);
    ctx.restore();
  } else if (pattern === 'sun' || faction === 'merchant') {
    ctx.save();
    ctx.translate(64, 64);
    ctx.fillStyle = bright ? '#d98a1c' : '#f5c04e';
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(0, -38);
      ctx.lineTo(8, -14);
      ctx.lineTo(-8, -14);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (faction === 'navy') {
    ctx.fillStyle = '#f2d374';
    ctx.fillRect(0, 52, 128, 24);
    ctx.fillRect(52, 0, 24, 128);
  }

  // Subtle stitched hem
  ctx.strokeStyle = 'rgba(60,38,20,0.35)';
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, 123, 123);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  sailCache.set(key, tex);
  return tex;
}

export function getWoodPlankTexture(colorHex = '#8c5a34') {
  if (woodCache.has(colorHex)) return woodCache.get(colorHex);
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = colorHex;
  ctx.fillRect(0, 0, 128, 128);

  const rows = 8;
  const h = 128 / rows;
  for (let i = 0; i < rows; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.065)';
    ctx.fillRect(0, i * h, 128, h);
    ctx.fillStyle = 'rgba(24,12,4,0.38)';
    ctx.fillRect(0, i * h, 128, 2);
    // Plank joint
    const joint = ((i * 47 + 23) % 100) + 12;
    ctx.fillRect(joint, i * h, 2, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  woodCache.set(colorHex, tex);
  return tex;
}

export function getFoamRingTexture() {
  if (cachedFoamTex) return cachedFoamTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  // Scalloped sea-foam ring
  ctx.save();
  ctx.translate(64, 64);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r = 46 + Math.sin(i * 3) * 4;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    const g = ctx.createRadialGradient(x, y, 2, x, y, 12);
    g.addColorStop(0, 'rgba(240, 252, 255, 0.85)');
    g.addColorStop(0.6, 'rgba(205, 245, 255, 0.4)');
    g.addColorStop(1, 'rgba(205, 245, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  cachedFoamTex = new THREE.CanvasTexture(canvas);
  cachedFoamTex.colorSpace = THREE.SRGBColorSpace;
  return cachedFoamTex;
}

export function getParticleTexture() {
  if (cachedParticleTex) return cachedParticleTex;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  cachedParticleTex = new THREE.CanvasTexture(canvas);
  return cachedParticleTex;
}

export function createNameplateSprite(title, subText = '', accent = '#f0b429') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, 256, 72);
  // Pill backdrop
  ctx.fillStyle = 'rgba(10, 22, 34, 0.68)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  const rx = 18, ry = 12, rw = 220, rh = subText ? 50 : 38, rad = 14;
  ctx.beginPath();
  ctx.roundRect(rx, ry, rw, rh, rad);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff9ec';
  ctx.font = 'bold 21px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(title.slice(0, 18), 128, subText ? 29 : 31);

  if (subText) {
    ctx.fillStyle = accent;
    ctx.font = 'bold 14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(subText.slice(0, 20), 128, 49);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(7.5, 2.1, 1);
  return sprite;
}
