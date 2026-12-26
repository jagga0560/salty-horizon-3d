import * as THREE from 'three';
import { ISLAND_DEFS } from './worldData.js';

// Shared deterministic wave height function used by BOTH the ocean mesh AND ship/loot floating physics!
export function getWaveHeight(x, z, time) {
  return (
    Math.sin(x * 0.055 + time * 1.15) * 0.44 +
    Math.cos(z * 0.048 + time * 0.92) * 0.36 +
    Math.sin((x * 0.032 - z * 0.041) + time * 1.48) * 0.25 +
    Math.cos((x + z) * 0.095 - time * 1.75) * 0.11
  );
}

export class OceanAndSky {
  constructor(scene, isLowPower = false) {
    this.scene = scene;
    this.isLowPower = isLowPower;
    this.time = 0;

    // Atmosphere & lighting
    this.fog = new THREE.FogExp2('#9fe3f5', 0.0036);
    scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight('#c4f1ff', '#0b5c78', 0.95);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff2d2', 1.85);
    this.sunLight.position.set(110, 140, 80);
    scene.add(this.sunLight);

    this.ambientLight = new THREE.AmbientLight('#7cbcd4', 0.32);
    scene.add(this.ambientLight);

    // Pre-cache island shoreline bounds for fast shallow-turquoise vertex tinting
    this.islandsLite = ISLAND_DEFS.map((i) => ({ x: i.x, z: i.z, r: i.radius * 1.72 }));

    // Sky dome with smooth gradient zenith -> horizon
    this.skyUniforms = {
      topColor: { value: new THREE.Color('#2d93d6') },
      horizonColor: { value: new THREE.Color('#a8eaf8') },
      sunDir: { value: new THREE.Vector3(0.5, 0.55, 0.4).normalize() },
      sunColor: { value: new THREE.Color('#fff5c4') }
    };
    const skyGeo = new THREE.SphereGeometry(520, 20, 12);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        varying vec3 vWorldPos;
        void main() {
          float h = clamp(vWorldPos.y * 1.45, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.62));
          float sunDot = max(dot(normalize(vWorldPos), sunDir), 0.0);
          col += sunColor * (pow(sunDot, 28.0) * 0.42 + pow(sunDot, 220.0) * 0.9);
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(this.skyDome);

    // Moon sprite/sphere for nighttime atmosphere
    const moonGeo = new THREE.IcosahedronGeometry(12, 1);
    const moonMat = new THREE.MeshBasicMaterial({ color: '#eef4ff' });
    this.moon = new THREE.Mesh(moonGeo, moonMat);
    scene.add(this.moon);

    // Low-poly drifting clouds
    this.clouds = [];
    this.cloudGroup = new THREE.Group();
    const cloudMat = new THREE.MeshLambertMaterial({ color: '#fffdf7', flatShading: true, transparent: true, opacity: 0.88 });
    const cloudCount = isLowPower ? 14 : 24;
    for (let i = 0; i < cloudCount; i++) {
      const c = new THREE.Group();
      const puffs = 3 + (i % 3);
      for (let p = 0; p < puffs; p++) {
        const g = new THREE.DodecahedronGeometry(4.5 + (p === 1 ? 3.5 : 1.5), 0);
        const m = new THREE.Mesh(g, cloudMat);
        m.position.set((p - 1) * 6.5, (p === 1 ? 2.1 : 0), (p % 2 - 0.5) * 3.0);
        m.scale.set(1.4, 0.68, 1.05);
        c.add(m);
      }
      c.position.set((Math.random() - 0.5) * 580, 62 + Math.random() * 28, (Math.random() - 0.5) * 580);
      c.rotation.y = Math.random() * Math.PI * 2;
      c.userData.speed = 1.6 + Math.random() * 2.2;
      this.cloudGroup.add(c);
      this.clouds.push(c);
    }
    scene.add(this.cloudGroup);

    // Deep seabed plane so horizon never shows gaps underneath
    const bedGeo = new THREE.PlaneGeometry(1100, 1100);
    bedGeo.rotateX(-Math.PI / 2);
    const bedMat = new THREE.MeshBasicMaterial({ color: '#0b4b69' });
    this.deepPlane = new THREE.Mesh(bedGeo, bedMat);
    this.deepPlane.position.y = -3.8;
    scene.add(this.deepPlane);

    // Animated vertex-wave low-poly ocean surface (follows player seamlessly!)
    this.oceanSize = 380;
    this.segments = isLowPower ? 34 : 46;
    const oceanGeo = new THREE.PlaneGeometry(this.oceanSize, this.oceanSize, this.segments, this.segments);
    oceanGeo.rotateX(-Math.PI / 2);
    const count = oceanGeo.attributes.position.count;
    this.baseX = new Float32Array(count);
    this.baseZ = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const pos = oceanGeo.attributes.position;
    for (let i = 0; i < count; i++) {
      this.baseX[i] = pos.getX(i);
      this.baseZ[i] = pos.getZ(i);
      colors[i * 3] = 0.08;
      colors[i * 3 + 1] = 0.55;
      colors[i * 3 + 2] = 0.72;
    }
    oceanGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const oceanMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.16,
      metalness: 0.24,
      transparent: true,
      opacity: 0.94
    });
    this.oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.oceanMesh.receiveShadow = false;
    scene.add(this.oceanMesh);

    // Subtle crisp wind ribbon streaks drifting across the sky/water
    this.windStreaks = [];
    const streakMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.28,
      depthWrite: false
    });
    const streakGeo = new THREE.BoxGeometry(0.16, 0.08, 7.5);
    const streakCount = isLowPower ? 12 : 20;
    for (let i = 0; i < streakCount; i++) {
      const s = new THREE.Mesh(streakGeo, streakMat);
      s.position.set((Math.random() - 0.5) * 90, 2.5 + Math.random() * 14, (Math.random() - 0.5) * 90);
      s.userData.ox = s.position.x;
      s.userData.oz = s.position.z;
      s.userData.y = s.position.y;
      s.userData.phase = Math.random() * 10;
      scene.add(s);
      this.windStreaks.push(s);
    }

    // Reusable colors to eliminate GC churn every frame
    this._cDeep = new THREE.Color('#0c6990');
    this._cMid = new THREE.Color('#138fb3');
    this._cShallow = new THREE.Color('#2cd4c4');
    this._cCrest = new THREE.Color('#b8f4ff');
    this._cWork = new THREE.Color();

    this._skyDayTop = new THREE.Color('#2284cc');
    this._skyDayHor = new THREE.Color('#a4e8f7');
    this._skySunTop = new THREE.Color('#47477a');
    this._skySunHor = new THREE.Color('#ff9d6e');
    this._skyNightTop = new THREE.Color('#0c1b33');
    this._skyNightHor = new THREE.Color('#1b3556');
    this._sunColDay = new THREE.Color('#fff2cf');
    this._sunColSet = new THREE.Color('#ff9b52');
    this._sunColMoon = new THREE.Color('#a6c5ff');
    this.isNight = false;
    this.nightFactor = 0;
  }

  update(dt, focusX, focusZ, timeOfDay = 0.3, windAngle = 0.5, windSpeed = 0.8) {
    this.time += dt;
    const t = this.time;

    // 1. Update animated ocean grid centered on snapped camera focus
    const step = this.oceanSize / this.segments;
    const snapX = Math.round(focusX / step) * step;
    const snapZ = Math.round(focusZ / step) * step;
    this.oceanMesh.position.set(snapX, 0, snapZ);

    const pos = this.oceanMesh.geometry.attributes.position;
    const col = this.oceanMesh.geometry.attributes.color;
    const len = pos.count;
    const islands = this.islandsLite;
    const ic = islands.length;

    // Dim ocean slightly at night for mood
    const nightMul = 1.0 - this.nightFactor * 0.42;

    for (let i = 0; i < len; i++) {
      const lx = this.baseX[i];
      const lz = this.baseZ[i];
      const wx = lx + snapX;
      const wz = lz + snapZ;
      const h = getWaveHeight(wx, wz, t);
      pos.setY(i, h);

      // Compute shallow proximity to nearest island
      let shallow = 0;
      for (let j = 0; j < ic; j++) {
        const isl = islands[j];
        const dx = wx - isl.x;
        const dz = wz - isl.z;
        const d2 = dx * dx + dz * dz;
        const mr = isl.r;
        if (d2 < mr * mr) {
          const s = 1 - Math.sqrt(d2) / mr;
          if (s > shallow) shallow = s;
        }
      }

      const crest = Math.max(0, Math.min(1, (h + 0.65) / 1.45));
      this._cWork.copy(this._cDeep).lerp(this._cMid, crest * 0.82);
      if (shallow > 0.05) {
        this._cWork.lerp(this._cShallow, Math.min(1, shallow * 1.15));
      }
      if (h > 0.42) {
        this._cWork.lerp(this._cCrest, Math.min(0.65, (h - 0.42) * 1.45));
      }
      col.setXYZ(i, this._cWork.r * nightMul, this._cWork.g * nightMul, this._cWork.b * nightMul);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.oceanMesh.geometry.computeVertexNormals();

    // 2. Day / Night cycle (0.0=midnight, 0.25=sunrise, 0.5=noon, 0.75=sunset)
    const sunAngle = (timeOfDay - 0.25) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle);
    const sunHoriz = Math.cos(sunAngle);
    const sunDir = new THREE.Vector3(sunHoriz * 0.85, sunElev, 0.42).normalize();

    const dayMix = THREE.MathUtils.clamp((sunElev + 0.12) / 0.55, 0, 1);
    const sunsetBand = Math.exp(-Math.pow((sunElev - 0.05) / 0.24, 2));
    this.nightFactor = 1 - dayMix;
    this.isNight = this.nightFactor > 0.58;

    this.skyUniforms.topColor.value
      .copy(this._skyNightTop)
      .lerp(this._skyDayTop, dayMix)
      .lerp(this._skySunTop, sunsetBand * 0.45);
    this.skyUniforms.horizonColor.value
      .copy(this._skyNightHor)
      .lerp(this._skyDayHor, dayMix)
      .lerp(this._skySunHor, sunsetBand * 0.65);

    this.fog.color.copy(this.skyUniforms.horizonColor.value);
    this.skyUniforms.sunDir.value.copy(sunDir);
    this.skyUniforms.sunColor.value
      .copy(this._sunColDay)
      .lerp(this._sunColSet, sunsetBand * 0.7);

    // Position sun light or moonlight cleanly
    if (sunElev > -0.05) {
      this.sunLight.position.set(focusX + sunDir.x * 160, Math.max(30, sunDir.y * 160), focusZ + sunDir.z * 160);
      this.sunLight.color.copy(this.skyUniforms.sunColor.value);
      this.sunLight.intensity = 1.05 + dayMix * 0.85;
    } else {
      this.sunLight.position.set(focusX - sunDir.x * 140, 85, focusZ - sunDir.z * 140);
      this.sunLight.color.copy(this._sunColMoon);
      this.sunLight.intensity = 0.72;
    }

    this.hemiLight.intensity = 0.48 + dayMix * 0.52;
    this.ambientLight.intensity = 0.24 + dayMix * 0.14;

    this.skyDome.position.set(focusX, 0, focusZ);
    this.deepPlane.position.set(focusX, -3.8, focusZ);
    this.moon.position.set(focusX - sunDir.x * 380, -sunDir.y * 340 + 40, focusZ - sunDir.z * 380);
    this.moon.visible = sunElev < 0.2;

    // 3. Drifting fluffy clouds pushed gently by the wind
    const wxDir = Math.cos(windAngle);
    const wzDir = Math.sin(windAngle);
    for (const c of this.clouds) {
      c.position.x += wxDir * c.userData.speed * (0.6 + windSpeed * 0.7) * dt;
      c.position.z += wzDir * c.userData.speed * (0.6 + windSpeed * 0.7) * dt;
      if (c.position.x > 290) c.position.x -= 580;
      if (c.position.x < -290) c.position.x += 580;
      if (c.position.z > 290) c.position.z -= 580;
      if (c.position.z < -290) c.position.z += 580;
    }

    // 4. Crisp ambient wind streaks near the player
    for (const s of this.windStreaks) {
      s.rotation.y = Math.atan2(wxDir, wzDir);
      s.userData.ox += wxDir * (14 + windSpeed * 12) * dt;
      s.userData.oz += wzDir * (14 + windSpeed * 12) * dt;
      if (s.userData.ox > 45) s.userData.ox -= 90;
      if (s.userData.ox < -45) s.userData.ox += 90;
      if (s.userData.oz > 45) s.userData.oz -= 90;
      if (s.userData.oz < -45) s.userData.oz += 90;
      s.position.set(
        focusX + s.userData.ox,
        s.userData.y + Math.sin(t * 2 + s.userData.phase) * 0.5,
        focusZ + s.userData.oz
      );
    }
  }
}
