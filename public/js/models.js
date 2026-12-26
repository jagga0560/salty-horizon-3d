import * as THREE from 'three';
import { getShipTier } from './config.js';
import {
  getIslandHeight,
  getShoreRadius,
  getDockTransform,
  getWorldNpcLocations,
  mulberry32
} from './worldData.js';
import {
  getSailTexture,
  getWoodPlankTexture,
  getFoamRingTexture,
  getParticleTexture,
  createNameplateSprite
} from './textures.js';

// Shared low-poly materials helpers
function flatMat(color, roughness = 0.78, metalness = 0.04, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness,
    metalness,
    ...opts
  });
}

// Build a curved low-poly ship hull mesh pointing along +Z (bow at +halfLen, stern at -halfLen)
function buildCurvedHullGeometry(length, width, height) {
  const halfL = length * 0.5;
  const halfW = width * 0.5;
  const shape = new THREE.Shape();
  // Cross-section in XZ (bow +Y in shape -> rotated to +Z in world)
  shape.moveTo(-halfW * 0.72, -halfL);
  shape.lineTo(halfW * 0.72, -halfL);
  shape.quadraticCurveTo(halfW * 1.06, -halfL * 0.45, halfW * 1.02, halfL * 0.16);
  shape.quadraticCurveTo(halfW * 0.9, halfL * 0.7, 0, halfL * 1.08);
  shape.quadraticCurveTo(-halfW * 0.9, halfL * 0.7, -halfW * 1.02, halfL * 0.16);
  shape.quadraticCurveTo(-halfW * 1.06, -halfL * 0.45, -halfW * 0.72, -halfL);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.25,
    bevelSize: 0.18,
    bevelSegments: 2,
    curveSegments: 8
  });
  // Rotate so shape X->X, shape Y->Z (bow points +Z), extrude depth goes upward +Y
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(Math.PI);
  // Slight keel taper for lower vertices so hull slices gracefully into the sea
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const x = pos.getX(i);
    const ny = Math.max(0, Math.min(1, y / Math.max(0.1, height)));
    const taper = 0.68 + 0.34 * ny;
    pos.setX(i, x * taper);
    // Curve bow slightly upward (sheer!)
    const sheer = Math.pow(Math.abs(z / halfL), 2.1) * 0.42;
    pos.setY(i, y - height * 0.42 + sheer);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildBillowingSailGeometry(w, h) {
  const geo = new THREE.PlaneGeometry(w, h, 4, 4);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (w * 0.5);
    const ny = y / (h * 0.5);
    // Belly curves forward toward +Z
    const bulge = (1 - ny * ny * 0.75) * (1 - nx * nx * 0.38) * (w * 0.22);
    pos.setZ(i, bulge);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createShipModel({
  tierIndex = 0,
  sailColor = '#f4ecd6',
  sailPattern = 'solid',
  hullColor = '#7a4b2a',
  trimColor = '#c79a4b',
  flagColor = '#d13a34',
  faction = 'player',
  name = '',
  clan = ''
} = {}) {
  const tier = getShipTier(tierIndex);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const hullMat = flatMat(hullColor, 0.78);
  const trimMat = flatMat(trimColor, 0.55, 0.22);
  const woodDarkMat = flatMat('#4a2d18', 0.85);
  const deckTex = getWoodPlankTexture('#a47144');
  const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, roughness: 0.85, metalness: 0.02 });
  const sailTex = getSailTexture(sailColor, sailPattern, faction);
  const sailMat = new THREE.MeshStandardMaterial({
    map: sailTex,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0.02
  });
  const ironMat = flatMat('#2a2f36', 0.42, 0.65);
  const lanternMat = new THREE.MeshBasicMaterial({ color: '#ffd978' });
  const flagMat = new THREE.MeshStandardMaterial({
    color: flagColor,
    side: THREE.DoubleSide,
    roughness: 0.6
  });

  // Foam ring hugging waterline
  const foamGeo = new THREE.PlaneGeometry(tier.hullWidth * 2.15, tier.hullLength * 1.48);
  foamGeo.rotateX(-Math.PI / 2);
  const foamMat = new THREE.MeshBasicMaterial({
    map: getFoamRingTexture(),
    transparent: true,
    opacity: 0.68,
    depthWrite: false
  });
  const foam = new THREE.Mesh(foamGeo, foamMat);
  foam.position.y = 0.08;
  root.add(foam);

  // Curved hull
  const hullHeight = tier.deckHeight + 0.95;
  const hullGeo = buildCurvedHullGeometry(tier.hullLength, tier.hullWidth, hullHeight);
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  body.add(hullMesh);

  // Contrasting upper gunwale trim band
  const bandGeo = new THREE.BoxGeometry(tier.hullWidth * 0.92, 0.22, tier.hullLength * 0.66);
  const bandMesh = new THREE.Mesh(bandGeo, trimMat);
  bandMesh.position.set(0, tier.deckHeight - 0.12, -0.35);
  body.add(bandMesh);

  // Walkable wooden deck surface
  const deckGeo = new THREE.BoxGeometry(tier.deckWidth * 0.96, 0.18, tier.deckLength * 0.86);
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.position.set(0, tier.deckHeight, -0.15);
  body.add(deckMesh);

  // Raised stern quarterdeck + ornate cabin for larger tiers
  const qLen = tier.hullLength * (tierIndex >= 2 ? 0.34 : 0.24);
  const qHeight = tierIndex >= 2 ? 1.35 : 0.68;
  const qDeck = new THREE.Mesh(new THREE.BoxGeometry(tier.deckWidth * 0.9, qHeight, qLen), hullMat);
  qDeck.position.set(0, tier.deckHeight + qHeight * 0.45, -tier.hullLength * 0.3);
  body.add(qDeck);

  const qTop = new THREE.Mesh(new THREE.BoxGeometry(tier.deckWidth * 0.96, 0.18, qLen + 0.2), deckMat);
  qTop.position.set(0, tier.deckHeight + qHeight + 0.02, -tier.hullLength * 0.3);
  body.add(qTop);

  // Glowing stern cabin windows on Galleon & Man-o'-War
  if (tierIndex >= 2) {
    const winCount = tierIndex === 3 ? 4 : 3;
    for (let w = 0; w < winCount; w++) {
      const wx = ((w / (winCount - 1)) - 0.5) * (tier.deckWidth * 0.58);
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.14), lanternMat);
      win.position.set(wx, tier.deckHeight + qHeight * 0.55, -tier.hullLength * 0.3 - qLen * 0.51);
      body.add(win);
    }
  }

  // Side railings/gunwales
  const railGeo = new THREE.BoxGeometry(0.24, 0.45, tier.deckLength * 0.8);
  const leftRail = new THREE.Mesh(railGeo, woodDarkMat);
  leftRail.position.set(-tier.deckWidth * 0.52, tier.deckHeight + 0.32, -0.05);
  const rightRail = leftRail.clone();
  rightRail.position.x = tier.deckWidth * 0.52;
  body.add(leftRail, rightRail);

  // Bowsprit + golden figurehead
  const bowLen = tier.hullLength * 0.36;
  const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, bowLen, 6), woodDarkMat);
  bowsprit.rotation.x = Math.PI * 0.42;
  bowsprit.position.set(0, tier.deckHeight + 1.05, tier.hullLength * 0.58);
  body.add(bowsprit);

  if (tierIndex >= 1) {
    const figHead = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.15, 6), trimMat);
    figHead.rotation.x = Math.PI * 0.38;
    figHead.position.set(0, tier.deckHeight + 0.42, tier.hullLength * 0.56);
    body.add(figHead);
  }

  // Triangular jib sail attached to bowsprit
  const jibShape = new THREE.Shape();
  jibShape.moveTo(0, 0);
  jibShape.lineTo(bowLen * 0.88, -0.4);
  jibShape.lineTo(0, 3.6 + tierIndex * 0.8);
  jibShape.closePath();
  const jibGeo = new THREE.ShapeGeometry(jibShape);
  jibGeo.rotateY(-Math.PI / 2);
  const jib = new THREE.Mesh(jibGeo, sailMat);
  jib.position.set(0, tier.deckHeight + 1.35, tier.hullLength * 0.34);
  body.add(jib);

  // Ship wheel / helm on quarterdeck
  const helmPedestal = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.85, 0.34), woodDarkMat);
  helmPedestal.position.set(0, tier.deckHeight + qHeight + 0.45, -tier.hullLength * 0.24);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 6, 10), trimMat);
  wheel.position.set(0, tier.deckHeight + qHeight + 0.82, -tier.hullLength * 0.22);
  body.add(helmPedestal, wheel);

  // Animated stern rudder
  const rudderPivot = new THREE.Group();
  rudderPivot.position.set(0, 0.2, -tier.hullLength * 0.52);
  const rudderBlade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.85, 1.1), woodDarkMat);
  rudderBlade.position.set(0, 0.1, -0.5);
  rudderPivot.add(rudderBlade);
  body.add(rudderPivot);

  // Glowing stern lantern(s) + bow lantern
  const lanterns = [];
  const lOffsets = tierIndex >= 3 ? [-1.05, 0, 1.05] : tierIndex >= 1 ? [-0.7, 0.7] : [0];
  for (const lx of lOffsets) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 5), ironMat);
    post.position.set(lx, tier.deckHeight + qHeight + 0.45, -tier.hullLength * 0.46);
    const bulb = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), lanternMat);
    bulb.position.set(lx, tier.deckHeight + qHeight + 0.95, -tier.hullLength * 0.46);
    body.add(post, bulb);
    lanterns.push(bulb);
  }

  // Masts, billowing sails, crow's nest, and waving clan flag
  const sailGroups = [];
  const mastConfigs = [];
  if (tier.mastCount === 1) {
    mastConfigs.push({ z: 0.45, h: 7.4, sw: 4.8, sh: 4.2, crow: false, layers: 1 });
  } else if (tier.mastCount === 2) {
    mastConfigs.push({ z: 2.3, h: 8.6, sw: 5.2, sh: 4.5, crow: false, layers: 1 });
    mastConfigs.push({ z: -1.8, h: 10.2, sw: 6.2, sh: 5.2, crow: true, layers: 2 });
  } else {
    const scaleH = tierIndex === 3 ? 1.18 : 1.0;
    mastConfigs.push({ z: tier.hullLength * 0.24, h: 9.8 * scaleH, sw: 5.8, sh: 4.5, crow: false, layers: 2 });
    mastConfigs.push({ z: -0.2, h: 12.6 * scaleH, sw: 7.2 * scaleH, sh: 5.6 * scaleH, crow: true, layers: 2 });
    mastConfigs.push({ z: -tier.hullLength * 0.28, h: 9.4 * scaleH, sw: 5.0, sh: 4.2, crow: false, layers: 1 });
  }

  let flagMesh = null;
  for (let mIdx = 0; mIdx < mastConfigs.length; mIdx++) {
    const mc = mastConfigs[mIdx];
    const mastPivot = new THREE.Group();
    mastPivot.position.set(0, tier.deckHeight, mc.z);
    body.add(mastPivot);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.25, mc.h, 7), woodDarkMat);
    pole.position.y = mc.h * 0.5;
    mastPivot.add(pole);

    // Lower main sail + optional upper topsail
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, mc.sw + 0.9, 6), woodDarkMat);
    yard.rotation.z = Math.PI / 2;
    yard.position.y = mc.h * 0.58;
    mastPivot.add(yard);

    const sailMesh = new THREE.Mesh(buildBillowingSailGeometry(mc.sw, mc.sh), sailMat);
    sailMesh.position.set(0, mc.h * 0.58 - mc.sh * 0.5, 0.22);
    mastPivot.add(sailMesh);
    sailGroups.push(sailMesh);

    if (mc.layers >= 2) {
      const tw = mc.sw * 0.72;
      const th = mc.sh * 0.56;
      const topYard = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, tw + 0.6, 5), woodDarkMat);
      topYard.rotation.z = Math.PI / 2;
      topYard.position.y = mc.h * 0.87;
      mastPivot.add(topYard);

      const topSail = new THREE.Mesh(buildBillowingSailGeometry(tw, th), sailMat);
      topSail.position.set(0, mc.h * 0.87 - th * 0.5, 0.2);
      mastPivot.add(topSail);
      sailGroups.push(topSail);
    }

    if (mc.crow) {
      const nest = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.5, 0.72, 7), woodDarkMat);
      nest.position.y = mc.h * 0.72;
      mastPivot.add(nest);

      // Clan pennant / flag on main mast
      const fGeo = new THREE.PlaneGeometry(2.2, 0.95, 4, 1);
      fGeo.translate(-1.1, 0, 0);
      flagMesh = new THREE.Mesh(fGeo, flagMat);
      flagMesh.position.set(0, mc.h - 0.15, 0);
      mastPivot.add(flagMesh);
    }
  }
  // If single mast (no crow's nest), put waving flag on top of main mast
  if (!flagMesh) {
    const fGeo = new THREE.PlaneGeometry(2.0, 0.85, 4, 1);
    fGeo.translate(-1.0, 0, 0);
    flagMesh = new THREE.Mesh(fGeo, flagMat);
    flagMesh.position.set(0, tier.deckHeight + mastConfigs[0].h - 0.1, mastConfigs[0].z);
    body.add(flagMesh);
  }

  // Broadside cannons along port (-X) and starboard (+X)
  const portCannons = [];
  const starboardCannons = [];
  const cannonGeo = new THREE.CylinderGeometry(0.14, 0.22, 1.35, 6);
  cannonGeo.rotateZ(Math.PI / 2);
  const cCount = tier.cannonsPerSide;
  const span = tier.deckLength * 0.58;
  for (let i = 0; i < cCount; i++) {
    const z = cCount === 1 ? 0 : ((i / (cCount - 1)) - 0.5) * span + 0.15;
    const lc = new THREE.Mesh(cannonGeo, ironMat);
    lc.position.set(-tier.deckWidth * 0.54, tier.deckHeight + 0.34, z);
    body.add(lc);
    portCannons.push({ mesh: lc, baseX: lc.position.x });

    const rc = new THREE.Mesh(cannonGeo, ironMat);
    rc.position.set(tier.deckWidth * 0.54, tier.deckHeight + 0.34, z);
    body.add(rc);
    starboardCannons.push({ mesh: rc, baseX: rc.position.x });
  }

  // Firebomb flames overlay group (hidden unless burning)
  const fireGroup = new THREE.Group();
  fireGroup.visible = false;
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ff701f', transparent: true, opacity: 0.88 });
  const flameCoreMat = new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.9 });
  for (let i = 0; i < 4; i++) {
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.9, 5), flameMat);
    outer.position.set((i % 2 === 0 ? -0.8 : 0.8), tier.deckHeight + 1.0, (i - 1.5) * 1.4);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.1, 5), flameCoreMat);
    inner.position.set(0, -0.2, 0);
    outer.add(inner);
    fireGroup.add(outer);
  }
  body.add(fireGroup);

  // Crew figures visible on deck (toggled by player crew state)
  const crewGroup = new THREE.Group();
  const crewMeshes = {};
  const crewDefs = [
    { role: 'gunner', x: -tier.deckWidth * 0.28, z: 0.8, color: '#d9534f' },
    { role: 'carpenter', x: tier.deckWidth * 0.24, z: -0.9, color: '#e69f2d' },
    { role: 'navigator', x: 0, z: tier.deckLength * 0.26, color: '#28a99e' }
  ];
  for (const cd of crewDefs) {
    const p = createPirateCharacter(cd.color, 'bandana');
    p.root.scale.setScalar(0.84);
    p.root.position.set(cd.x, tier.deckHeight + 0.08, cd.z);
    p.root.visible = false;
    crewGroup.add(p.root);
    crewMeshes[cd.role] = p.root;
  }
  body.add(crewGroup);

  // Optional floating nameplate (for multiplayer players & named rivals/factions)
  let nameplate = null;
  if (name) {
    const accent =
      faction === 'pirate' ? '#ff5f52' :
      faction === 'merchant' ? '#f5c04e' :
      faction === 'navy' ? '#58a6ff' : '#3ee0cf';
    const label = clan ? `[${clan}] ${name}` : name;
    const sub =
      faction === 'merchant' ? 'Merchant Cargo' :
      faction === 'navy' ? 'Royal Navy' :
      faction === 'pirate' ? 'Pirate Raider' : tier.name;
    nameplate = createNameplateSprite(label, sub, accent);
    nameplate.position.set(0, tier.deckHeight + mastConfigs[0].h + 3.2, 0);
    root.add(nameplate);
  }

  // Compact 3D overhead HP bar (shown dynamically when damaged)
  const hpBarGroup = new THREE.Group();
  hpBarGroup.visible = false;
  hpBarGroup.position.set(0, tier.deckHeight + mastConfigs[0].h + (nameplate ? 1.5 : 1.8), 0);
  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 0.52),
    new THREE.MeshBasicMaterial({ color: '#0b1824', transparent: true, opacity: 0.78, side: THREE.DoubleSide })
  );
  const hpFillGeo = new THREE.PlaneGeometry(4.1, 0.3);
  hpFillGeo.translate(2.05, 0, 0);
  const hpFillMat = new THREE.MeshBasicMaterial({ color: '#45e08d', side: THREE.DoubleSide });
  const hpFill = new THREE.Mesh(hpFillGeo, hpFillMat);
  hpFill.position.set(-2.05, 0, 0.02);
  hpBarGroup.add(hpBg, hpFill);
  root.add(hpBarGroup);

  return {
    root,
    body,
    foam,
    hullMat,
    trimMat,
    sailMat,
    flagMat,
    flagMesh,
    jib,
    rudderPivot,
    wheel,
    sailGroups,
    portCannons,
    starboardCannons,
    lanterns,
    fireGroup,
    crewMeshes,
    nameplate,
    hpBarGroup,
    hpFill,
    hpFillMat,
    tier,
    faction,
    recoilLeft: 0,
    recoilRight: 0
  };
}

export function applyShipCosmetics(shipModel, { sailColor, sailPattern, hullColor, trimColor, flagColor, faction = 'player' }) {
  if (hullColor) shipModel.hullMat.color.set(hullColor);
  if (trimColor) shipModel.trimMat.color.set(trimColor);
  if (flagColor) shipModel.flagMat.color.set(flagColor);
  if (sailColor || sailPattern) {
    shipModel.sailMat.map = getSailTexture(sailColor || '#f4ecd6', sailPattern || 'solid', faction);
    shipModel.sailMat.needsUpdate = true;
  }
}

export function updateShipAnimation(shipModel, time, dt, { speedRatio = 0.5, steer = 0, burning = false, windAlign = 1 } = {}) {
  // Billow sails smoothly
  const puff = 0.45 + Math.abs(speedRatio) * 0.72 * (0.7 + windAlign * 0.45);
  for (const s of shipModel.sailGroups) {
    s.scale.z = puff + Math.sin(time * 2.4 + s.position.y) * 0.08;
  }
  // Wave flag pennant
  if (shipModel.flagMesh) {
    const pos = shipModel.flagMesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const dist = Math.abs(x);
      pos.setZ(i, Math.sin(time * 6.5 - dist * 2.4) * (dist * 0.14));
    }
    pos.needsUpdate = true;
  }
  // Rudder & wheel response
  shipModel.rudderPivot.rotation.y = THREE.MathUtils.lerp(shipModel.rudderPivot.rotation.y, -steer * 0.55, Math.min(1, dt * 8));
  shipModel.wheel.rotation.z += -steer * dt * 2.6;

  // Cannon recoil recovery
  if (shipModel.recoilLeft > 0) {
    shipModel.recoilLeft = Math.max(0, shipModel.recoilLeft - dt * 3.8);
    for (const c of shipModel.portCannons) c.mesh.position.x = c.baseX + shipModel.recoilLeft * 0.42;
  }
  if (shipModel.recoilRight > 0) {
    shipModel.recoilRight = Math.max(0, shipModel.recoilRight - dt * 3.8);
    for (const c of shipModel.starboardCannons) c.mesh.position.x = c.baseX - shipModel.recoilRight * 0.42;
  }

  // Pulse water foam ring softly
  const fPulse = 1.0 + Math.sin(time * 2.5) * 0.035;
  shipModel.foam.scale.set(fPulse, 1, fPulse);

  // Firebomb flames
  shipModel.fireGroup.visible = burning;
  if (burning) {
    shipModel.fireGroup.children.forEach((f, idx) => {
      const s = 0.8 + Math.sin(time * 13 + idx * 2.1) * 0.25;
      f.scale.set(1, s, 1);
    });
  }
}

// Procedural articulated low-poly pirate character
export function createPirateCharacter(coatColor = '#c83e37', hatStyle = 'tricorn') {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const skinMat = flatMat('#efc29a', 0.78);
  const coatMat = flatMat(coatColor, 0.75);
  const pantsMat = flatMat('#2a303c', 0.85);
  const bootMat = flatMat('#3b2416', 0.85);
  const hatMat = flatMat(hatStyle === 'tricorn' ? '#1f2329' : '#d63e36', 0.8);
  const goldMat = flatMat('#f0b429', 0.42, 0.55);

  // Legs
  const legGeo = new THREE.BoxGeometry(0.24, 0.56, 0.24);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.15, 0.48, 0);
  const bootL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.32), bootMat);
  bootL.position.set(0, -0.26, 0.04);
  leftLeg.add(bootL);

  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.15, 0.48, 0);
  const bootR = bootL.clone();
  rightLeg.add(bootR);
  body.add(leftLeg, rightLeg);

  // Torso coat + sash
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.38), coatMat);
  torso.position.y = 1.06;
  body.add(torso);
  const sash = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.14, 0.42), goldMat);
  sash.position.y = 0.82;
  body.add(sash);

  // Head + beard + eye patch
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.44), skinMat);
  head.position.y = 1.66;
  body.add(head);

  const patch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.04), hatMat);
  patch.position.set(0.11, 1.7, 0.22);
  body.add(patch);

  if (hatStyle === 'tricorn') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.1, 3), hatMat);
    brim.position.y = 1.92;
    brim.rotation.y = Math.PI / 6;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.24, 6), hatMat);
    crown.position.y = 2.02;
    const feather = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.36, 4), flatMat('#f5e6c8'));
    feather.position.set(-0.26, 2.08, -0.05);
    feather.rotation.z = 0.55;
    body.add(brim, crown, feather);
  } else {
    const bandana = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.16, 0.47), hatMat);
    bandana.position.y = 1.84;
    body.add(bandana);
  }

  // Arms
  const armGeo = new THREE.BoxGeometry(0.2, 0.58, 0.2);
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.42, 1.32, 0);
  const lArm = new THREE.Mesh(armGeo, coatMat);
  lArm.position.y = -0.22;
  const lHand = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.16, 0.17), skinMat);
  lHand.position.y = -0.52;
  leftArmPivot.add(lArm, lHand);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.42, 1.32, 0);
  const rArm = new THREE.Mesh(armGeo, coatMat);
  rArm.position.y = -0.22;
  const rHand = lHand.clone();
  rightArmPivot.add(rArm, rHand);

  // Shovel held in right hand (shown briefly when digging!)
  const shovel = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.35, 5), flatMat('#7a502d'));
  handle.position.y = -0.25;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.05), flatMat('#8e9aa6', 0.4, 0.7));
  blade.position.y = -0.95;
  shovel.add(handle, blade);
  shovel.rotation.x = Math.PI * 0.42;
  shovel.position.set(0, -0.45, 0.18);
  shovel.visible = false;
  rightArmPivot.add(shovel);

  body.add(leftArmPivot, rightArmPivot);

  // Carried treasure chest (hidden unless holding a chest!)
  const carriedChest = createTreasureChestMesh(0.75);
  carriedChest.position.set(0, 1.48, 0.54);
  carriedChest.visible = false;
  body.add(carriedChest);

  return {
    root,
    body,
    leftLeg,
    rightLeg,
    leftArmPivot,
    rightArmPivot,
    shovel,
    carriedChest
  };
}

export function animatePirateCharacter(pirate, time, { moving = false, carrying = false, digging = false, swimming = false } = {}) {
  pirate.carriedChest.visible = carrying;
  pirate.shovel.visible = digging;

  if (digging) {
    pirate.leftLeg.rotation.x = -0.18;
    pirate.rightLeg.rotation.x = 0.2;
    const chop = Math.sin(time * 14);
    pirate.rightArmPivot.rotation.x = -1.1 + chop * 0.65;
    pirate.leftArmPivot.rotation.x = -0.95 + chop * 0.5;
    pirate.body.position.y = Math.abs(chop) * 0.06;
    return;
  }

  if (carrying) {
    pirate.leftArmPivot.rotation.x = -1.3;
    pirate.rightArmPivot.rotation.x = -1.3;
  }

  if (swimming) {
    pirate.body.rotation.x = 0.45;
    pirate.leftLeg.rotation.x = Math.sin(time * 8) * 0.5;
    pirate.rightLeg.rotation.x = -Math.sin(time * 8) * 0.5;
    if (!carrying) {
      pirate.leftArmPivot.rotation.x = -Math.sin(time * 7) * 0.85 - 0.5;
      pirate.rightArmPivot.rotation.x = Math.sin(time * 7) * 0.85 - 0.5;
    }
    return;
  } else {
    pirate.body.rotation.x = 0;
  }

  if (moving) {
    const swing = Math.sin(time * 11) * 0.62;
    pirate.leftLeg.rotation.x = swing;
    pirate.rightLeg.rotation.x = -swing;
    if (!carrying) {
      pirate.leftArmPivot.rotation.x = -swing * 0.8;
      pirate.rightArmPivot.rotation.x = swing * 0.8;
    }
    pirate.body.position.y = Math.abs(Math.sin(time * 11)) * 0.09;
  } else {
    pirate.leftLeg.rotation.x = 0;
    pirate.rightLeg.rotation.x = 0;
    if (!carrying) {
      pirate.leftArmPivot.rotation.x = Math.sin(time * 2) * 0.05;
      pirate.rightArmPivot.rotation.x = -Math.sin(time * 2) * 0.05;
    }
    pirate.body.position.y = Math.sin(time * 2.2) * 0.03;
  }
}

export function createTreasureChestMesh(scale = 1) {
  const g = new THREE.Group();
  const wood = flatMat('#7c461e', 0.72);
  const gold = flatMat('#f2bd36', 0.35, 0.72);
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.58, 0.76), wood);
  base.position.y = 0.29;
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.1, 6, 1, false, 0, Math.PI), wood);
  lid.rotation.z = Math.PI / 2;
  lid.rotation.y = Math.PI / 2;
  lid.position.y = 0.58;
  const strap1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.72, 0.82), gold);
  strap1.position.set(-0.34, 0.42, 0);
  const strap2 = strap1.clone();
  strap2.position.x = 0.34;
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.14), gold);
  lock.position.set(0, 0.52, 0.4);
  g.add(base, lid, strap1, strap2, lock);
  g.scale.setScalar(scale);
  return g;
}

export function createFloatingLootModel(kind = 'chest') {
  const root = new THREE.Group();
  const ringGeo = new THREE.PlaneGeometry(3.2, 3.2);
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      map: getFoamRingTexture(),
      color: kind === 'chest' ? '#ffe078' : '#d6f8ff',
      transparent: true,
      opacity: 0.75,
      depthWrite: false
    })
  );
  ring.position.y = 0.08;
  root.add(ring);

  if (kind === 'chest') {
    const chest = createTreasureChestMesh(1.15);
    chest.position.y = 0.05;
    root.add(chest);
    // Subtle shimmering vertical beacon so chests stand out clearly on the bright sea
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.55, 7.5, 6, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#ffe066',
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    beam.position.y = 3.8;
    root.add(beam);
  } else {
    const barrelMat = flatMat('#8b572e', 0.82);
    const hoopMat = flatMat('#3c4147', 0.5, 0.55);
    for (let i = 0; i < 2; i++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.4, 1.05, 8), barrelMat);
      b.position.set(i === 0 ? -0.34 : 0.42, 0.25, i === 0 ? 0.1 : -0.2);
      b.rotation.z = i === 0 ? 0.28 : -0.4;
      const h = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.05, 5, 8), hoopMat);
      h.rotation.x = Math.PI / 2;
      b.add(h);
      root.add(b);
    }
  }
  return root;
}

export function createTreasureSpotVisual(spot) {
  const root = new THREE.Group();
  root.position.set(spot.x, spot.y, spot.z);

  const mound = new THREE.Mesh(
    new THREE.ConeGeometry(1.4, 0.52, 7),
    flatMat('#ebd18e', 0.9)
  );
  mound.position.y = 0.15;
  root.add(mound);

  // Classic pirate crimson "X" planks laid across the sand mound
  const xMat = flatMat('#d93f32', 0.65);
  const bar1 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 0.28), xMat);
  bar1.position.y = 0.34;
  bar1.rotation.y = Math.PI / 4;
  const bar2 = bar1.clone();
  bar2.rotation.y = -Math.PI / 4;
  root.add(bar1, bar2);

  // Golden glint beam visible when exploring
  const shimmer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.6, 5.2, 6, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#ffd954',
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  shimmer.position.y = 2.6;
  root.add(shimmer);

  return { root, shimmer, mound, bar1, bar2 };
}

function createPalmTree(rng, scale = 1) {
  const g = new THREE.Group();
  const trunkMat = flatMat('#8b5c34', 0.9);
  const leafMat = flatMat(rng() > 0.4 ? '#39a34a' : '#4db350', 0.8);

  const leanX = (rng() - 0.5) * 0.42;
  const leanZ = (rng() - 0.5) * 0.42;
  let y = 0;
  let ox = 0;
  let oz = 0;
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const rBot = (0.34 - i * 0.04) * scale;
    const rTop = (0.29 - i * 0.04) * scale;
    const h = 1.15 * scale;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, 6), trunkMat);
    seg.position.set(ox + leanX * i * 0.35, y + h * 0.5, oz + leanZ * i * 0.35);
    seg.rotation.z = -leanX * 0.28;
    seg.rotation.x = leanZ * 0.28;
    g.add(seg);
    y += h * 0.92;
    ox += leanX * 0.55;
    oz += leanZ * 0.55;
  }

  const crown = new THREE.Group();
  crown.position.set(ox + leanX * 0.8, y, oz + leanZ * 0.8);
  const fronds = 6;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + rng() * 0.3;
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.55 * scale, 3.1 * scale, 4), leafMat);
    f.scale.set(1.0, 1.0, 0.28);
    f.rotation.z = Math.PI * 0.42;
    const pivot = new THREE.Group();
    pivot.rotation.y = a;
    f.position.set(1.4 * scale, -0.1 * scale, 0);
    pivot.add(f);
    crown.add(pivot);
  }
  // Coconuts
  for (let c = 0; c < 3; c++) {
    const nut = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2 * scale, 0), flatMat('#59371e'));
    const a = c * 2.1;
    nut.position.set(Math.cos(a) * 0.35 * scale, -0.25 * scale, Math.sin(a) * 0.35 * scale);
    crown.add(nut);
  }
  g.add(crown);
  return { group: g, crown };
}

function createCampfire() {
  const g = new THREE.Group();
  const logMat = flatMat('#5a3921', 0.9);
  for (let i = 0; i < 4; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 1.5, 5), logMat);
    log.rotation.z = Math.PI / 2;
    log.rotation.y = (i / 4) * Math.PI;
    log.position.y = 0.14;
    g.add(log);
  }
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.52, 1.45, 5),
    new THREE.MeshBasicMaterial({ color: '#ff7020', transparent: true, opacity: 0.92 })
  );
  flame.position.y = 0.8;
  const inner = new THREE.Mesh(
    new THREE.ConeGeometry(0.26, 0.85, 5),
    new THREE.MeshBasicMaterial({ color: '#ffe570' })
  );
  inner.position.y = 0.55;
  g.add(flame, inner);

  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getParticleTexture(),
      color: '#ff9436',
      transparent: true,
      opacity: 0.48,
      depthWrite: false
    })
  );
  glow.scale.set(4.5, 4.5, 1);
  glow.position.y = 1.1;
  g.add(glow);

  return { group: g, flame, inner, glow };
}

export function createIslandModel(island) {
  const root = new THREE.Group();
  const rng = mulberry32(island.seed * 1337);
  const palms = [];
  const campfires = [];
  const fortCannons = [];
  const npcs = [];

  // 1. Exact vertex-colored low-poly terrain mesh derived from getIslandHeight
  const size = island.radius * 2.55;
  const segs = 26;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);

  const sandCol = new THREE.Color(island.biome === 'coral' ? '#f6dfb2' : '#efd28f');
  const grassCol = new THREE.Color(
    island.biome === 'emerald' ? '#369e4f' :
    island.biome === 'volcanic' ? '#5e6b47' :
    island.biome === 'rocky' ? '#6b8c4e' :
    island.biome === 'ancient' ? '#4f9c6d' : '#4db350'
  );
  const rockCol = new THREE.Color(island.biome === 'volcanic' ? '#4c464a' : '#857c70');
  const cWork = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const wx = island.x + lx;
    const wz = island.z + lz;
    const h = getIslandHeight(island, wx, wz);
    pos.setY(i, h);

    if (h < 1.35) {
      cWork.copy(sandCol);
      if (h < -0.5) cWork.multiplyScalar(0.84);
    } else if (h < 4.5 && island.type !== 'fort') {
      cWork.copy(sandCol).lerp(grassCol, THREE.MathUtils.clamp((h - 1.35) / 1.5, 0, 1));
    } else if (h < 6.4) {
      cWork.copy(island.type === 'fort' ? rockCol : grassCol).lerp(rockCol, island.type === 'fort' ? 0.65 : (h - 4.5) / 2.2);
    } else {
      cWork.copy(rockCol);
    }
    col[i * 3] = cWork.r;
    col[i * 3 + 1] = cWork.g;
    col[i * 3 + 2] = cWork.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.92,
    metalness: 0.02
  });
  const terrain = new THREE.Mesh(geo, terrainMat);
  terrain.position.set(island.x, 0, island.z);
  terrain.receiveShadow = true;
  root.add(terrain);

  // 2. Shoreline foam ring around island
  const foamGeo = new THREE.PlaneGeometry(island.radius * 2.42, island.radius * 2.42);
  foamGeo.rotateX(-Math.PI / 2);
  const foamMat = new THREE.MeshBasicMaterial({
    map: getFoamRingTexture(),
    transparent: true,
    opacity: 0.56,
    depthWrite: false
  });
  const foam = new THREE.Mesh(foamGeo, foamMat);
  foam.position.set(island.x, 0.14, island.z);
  root.add(foam);

  // 3. Wooden dock extending out into harbor
  const d = getDockTransform(island);
  const dockGroup = new THREE.Group();
  dockGroup.position.set(d.midX, d.height, d.midZ);
  dockGroup.rotation.y = -d.angle + Math.PI / 2;

  const dockMat = new THREE.MeshStandardMaterial({
    map: getWoodPlankTexture('#8c5f38'),
    roughness: 0.88
  });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(d.width, 0.34, d.length), dockMat);
  dockGroup.add(deck);

  // Dock support pilings & bollards
  const pilingMat = flatMat('#4c321d', 0.92);
  const pCount = Math.max(3, Math.floor(d.length / 4.2));
  for (let i = 0; i <= pCount; i++) {
    const z = ((i / pCount) - 0.5) * (d.length - 1.2);
    for (const sx of [-1, 1]) {
      const px = sx * (d.width * 0.45);
      const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 4.4, 6), pilingMat);
      pile.position.set(px, -1.65, z);
      dockGroup.add(pile);
    }
  }
  // Welcoming harbor beacon lantern at end of dock
  const beaconPost = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.6, 6), pilingMat);
  beaconPost.position.set(d.width * 0.4, 1.8, d.length * 0.45);
  const beaconColor = island.type === 'port' ? '#4cf2c6' : island.type === 'fort' ? '#ff6a4f' : '#ffd863';
  const beaconBulb = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.45, 0),
    new THREE.MeshBasicMaterial({ color: beaconColor })
  );
  beaconBulb.position.set(d.width * 0.4, 3.7, d.length * 0.45);
  const beaconGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getParticleTexture(),
      color: beaconColor,
      transparent: true,
      opacity: 0.34,
      depthWrite: false
    })
  );
  beaconGlow.scale.set(2.9, 2.9, 1);
  beaconGlow.position.copy(beaconBulb.position);
  dockGroup.add(beaconPost, beaconBulb, beaconGlow);
  root.add(dockGroup);

  // 4. Outpost Port buildings & NPCs
  if (island.type === 'port') {
    const npcLocs = getWorldNpcLocations(island);
    for (const n of npcLocs) {
      const stall = new THREE.Group();
      stall.position.set(n.x, n.y, n.z);
      stall.rotation.y = Math.atan2(d.dirX, d.dirZ);

      const baseWood = flatMat('#754a28', 0.88);
      if (n.id === 'merchant') {
        // Striped market stall with golden crates
        const counter = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.0, 1.6), baseWood);
        counter.position.set(0, 0.5, -1.6);
        const roof = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.35, 2.5), flatMat('#d94b3b', 0.78));
        roof.position.set(0, 2.9, -1.4);
        roof.rotation.x = 0.16;
        for (const sx of [-1.8, 1.8]) {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.8, 5), baseWood);
          p.position.set(sx, 1.4, -1.4);
          stall.add(p);
        }
        stall.add(counter, roof);
        const crate = createTreasureChestMesh(0.8);
        crate.position.set(1.2, 1.0, -1.5);
        stall.add(crate);
      } else if (n.id === 'shipwright') {
        // Boatyard shed + wooden crane beam
        const shed = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.0, 3.2), flatMat('#8c623d', 0.88));
        shed.position.set(0, 1.5, -2.4);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(3.3, 1.9, 4), flatMat('#36689e', 0.82));
        roof.rotation.y = Math.PI / 4;
        roof.position.set(0, 3.9, -2.4);
        stall.add(shed, roof);
      } else {
        // Charming Tavern / Clan Hall with glowing warm windows
        const hall = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.8, 4.4), flatMat('#e3d4b8', 0.86));
        hall.position.set(0, 1.9, -3.2);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(4.5, 2.6, 4), flatMat('#a33e32', 0.82));
        roof.rotation.y = Math.PI / 4;
        roof.position.set(0, 5.1, -3.2);
        const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.0, 0.18), baseWood);
        door.position.set(0, 1.0, -1.0);
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.85, 0.18), new THREE.MeshBasicMaterial({ color: '#ffd978' }));
        win.position.set(-1.6, 2.2, -1.0);
        const win2 = win.clone();
        win2.position.x = 1.6;
        stall.add(hall, roof, door, win, win2);
      }

      // Visible NPC figure standing in front
      const npcChar = createPirateCharacter(n.color, n.id === 'tavern' ? 'tricorn' : 'bandana');
      npcChar.root.position.set(0, 0, 0.4);
      stall.add(npcChar.root);

      const marker = createNameplateSprite(n.role, '[F] Interact', n.color);
      marker.scale.set(5.4, 1.5, 1);
      marker.position.set(0, 3.3, 0.4);
      stall.add(marker);
      npcs.push({ ...n, marker, char: npcChar });

      root.add(stall);
    }
  }

  // 5. Royal Navy Stone Fort walls, corner watchtowers & cannons
  if (island.hasFort) {
    const stoneMat = flatMat('#8b8d94', 0.9);
    const darkStone = flatMat('#5c6069', 0.92);
    const navyFlag = flatMat('#225091', 0.6);
    const wallY = 3.8;
    const fSize = 15.5;

    const towerCoords = [
      [-fSize * 0.5, -fSize * 0.5],
      [fSize * 0.5, -fSize * 0.5],
      [-fSize * 0.5, fSize * 0.5],
      [fSize * 0.5, fSize * 0.5]
    ];
    for (let i = 0; i < 4; i++) {
      const [tx, tz] = towerCoords[i];
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.2, 8.2, 8), stoneMat);
      tower.position.set(island.x + tx, wallY + 3.2, island.z + tz);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 1.0, 8), darkStone);
      cap.position.set(island.x + tx, wallY + 7.5, island.z + tz);
      root.add(tower, cap);

      // Navy flag on two opposite towers
      if (i === 0 || i === 3) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 5.2, 5), darkStone);
        pole.position.set(island.x + tx, wallY + 10.2, island.z + tz);
        const banner = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.4, 0.1), navyFlag);
        banner.position.set(island.x + tx + 1.4, wallY + 11.8, island.z + tz);
        root.add(pole, banner);
      }

      // Corner fort cannon turret
      const turret = new THREE.Group();
      turret.position.set(island.x + tx * 1.18, wallY + 7.9, island.z + tz * 1.18);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 2.2, 6), flatMat('#2a2d33', 0.4, 0.7));
      barrel.rotation.x = Math.PI / 2;
      turret.add(barrel);
      root.add(turret);
      fortCannons.push({
        group: turret,
        x: turret.position.x,
        y: turret.position.y,
        z: turret.position.z,
        cooldown: 2 + Math.random() * 2
      });
    }

    // Perimeter stone walls
    const wallSpecs = [
      { x: 0, z: -fSize * 0.5, w: fSize, d: 1.6 },
      { x: 0, z: fSize * 0.5, w: fSize, d: 1.6 },
      { x: -fSize * 0.5, z: 0, w: 1.6, d: fSize },
      { x: fSize * 0.5, z: 0, w: 1.6, d: fSize }
    ];
    for (const ws of wallSpecs) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ws.w, 5.0, ws.d), stoneMat);
      m.position.set(island.x + ws.x, wallY + 1.9, island.z + ws.z);
      root.add(m);
    }
  }

  // 6. Ancient stone arch / ruin on Sunken Crown for dramatic silhouette
  if (island.biome === 'ancient') {
    const ruinMat = flatMat('#8a9188', 0.9);
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 9.5, 2.2), ruinMat);
    p1.position.set(island.x - 4, getIslandHeight(island, island.x - 4, island.z) + 4.2, island.z);
    const p2 = p1.clone();
    p2.position.x = island.x + 4;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(11.6, 2.0, 2.5), ruinMat);
    lintel.position.set(island.x, p1.position.y + 4.9, island.z);
    root.add(p1, p2, lintel);
  }

  // 7. Procedural palm trees & boulders
  for (let i = 0; i < island.palms; i++) {
    const a = rng() * Math.PI * 2;
    const distFrac = island.hasFort ? 0.62 + rng() * 0.25 : 0.25 + rng() * 0.56;
    const sr = getShoreRadius(island, a) * distFrac;
    const px = island.x + Math.cos(a) * sr;
    const pz = island.z + Math.sin(a) * sr;
    const py = getIslandHeight(island, px, pz);
    if (py < 0.85) continue;
    // Avoid blocking the dock entrance
    if (Math.hypot(px - d.startX, pz - d.startZ) < 5.5) continue;

    const palm = createPalmTree(rng, 0.85 + rng() * 0.55);
    palm.group.position.set(px, py - 0.15, pz);
    root.add(palm.group);
    palms.push({ crown: palm.crown, phase: rng() * Math.PI * 2 });
  }

  // Boulders
  const rockMat = flatMat('#75736e', 0.94);
  for (let i = 0; i < 8; i++) {
    const a = rng() * Math.PI * 2;
    const sr = getShoreRadius(island, a) * (0.45 + rng() * 0.48);
    const rx = island.x + Math.cos(a) * sr;
    const rz = island.z + Math.sin(a) * sr;
    const ry = getIslandHeight(island, rx, rz);
    if (ry < 0.1) continue;
    const r = 0.8 + rng() * 1.4;
    const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), rockMat);
    boulder.scale.set(1.2, 0.72, 1.0);
    boulder.position.set(rx, ry + r * 0.1, rz);
    boulder.rotation.set(rng(), rng(), rng());
    root.add(boulder);
  }

  // Campfires
  for (let c = 0; c < island.campfires; c++) {
    const a = island.dockAngle + (c === 0 ? 0.55 : -0.95);
    const sr = getShoreRadius(island, a) * 0.52;
    const cx = island.x + Math.cos(a) * sr;
    const cz = island.z + Math.sin(a) * sr;
    const cy = Math.max(1.0, getIslandHeight(island, cx, cz));
    const cf = createCampfire();
    cf.group.position.set(cx, cy - 0.05, cz);
    root.add(cf.group);
    campfires.push(cf);
  }

  // Floating subtle island label overhead (port/fort only so wilderness feels adventurous)
  const label = island.type === 'port' || island.type === 'fort'
    ? createNameplateSprite(
        island.name,
        island.type === 'port' ? 'Safe Outpost' : 'Royal Navy Fort',
        island.type === 'port' ? '#4cf2c6' : '#ff6f61'
      )
    : null;
  if (label) {
    label.scale.set(14, 3.8, 1);
    label.position.set(island.x, island.height + (island.hasFort ? 13 : 9.5), island.z);
    root.add(label);
  }

  return { root, foam, palms, campfires, fortCannons, npcs, beaconGlow, label };
}

export function createProjectileMesh(ammo = 'round') {
  if (ammo === 'fire') {
    const g = new THREE.Group();
    const ball = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.42, 0),
      new THREE.MeshBasicMaterial({ color: '#ff5e1a' })
    );
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getParticleTexture(),
        color: '#ffae34',
        transparent: true,
        opacity: 0.85,
        depthWrite: false
      })
    );
    glow.scale.set(2.4, 2.4, 1);
    g.add(ball, glow);
    return g;
  }
  if (ammo === 'chain') {
    const g = new THREE.Group();
    const mat = flatMat('#3c4652', 0.38, 0.8);
    const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 5), mat);
    b1.position.x = -0.35;
    const b2 = b1.clone();
    b2.position.x = 0.35;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.72, 4), mat);
    bar.rotation.z = Math.PI / 2;
    g.add(b1, b2, bar);
    return g;
  }
  return new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 7, 5),
    flatMat('#22262b', 0.4, 0.72)
  );
}
