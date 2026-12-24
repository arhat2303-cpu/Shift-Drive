// Sky, lighting, time of day, weather, clouds, rain and ambient particles.
import * as THREE from 'three';
import { REGIONS, type RegionId } from '../world/worldConfig';
import type { WorldSettings, RealityId } from '../world/worldSettings';
import { clamp, createRng, damp, lerp, smoothstep, TAU } from '../utilities/math';
import type { QualitySettings } from './quality';

export interface EnvContext {
  region: RegionId;
  skyReality: RealityId;
  lightingReality: RealityId;
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 topColor;
uniform vec3 horizonColor;
uniform vec3 sunColor;
uniform vec3 sunDir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y * 1.1 + 0.06, 0.0, 1.0);
  vec3 col = mix(horizonColor, topColor, pow(h, 0.55));
  float sd = max(dot(d, normalize(sunDir)), 0.0);
  col += sunColor * (pow(sd, 380.0) * 1.8 + pow(sd, 10.0) * 0.2);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

function makeCloudTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);
  const rng = createRng(9182);
  for (let i = 0; i < 26; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const r = 22 + rng() * 46;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(255,255,255,0.5)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  return tex;
}

export class Environment {
  settings: WorldSettings;
  readonly group = new THREE.Group();
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  ambient: THREE.AmbientLight;
  private skyMat: THREE.ShaderMaterial;
  private skySphere: THREE.Mesh;
  private skyGroup = new THREE.Group();
  private stars: THREE.Points;
  private cloudDeck: THREE.Mesh;
  private cloudMat: THREE.MeshBasicMaterial;
  private rain: THREE.LineSegments;
  private rainPos: Float32Array;
  private rainCount: number;
  private dust: THREE.Points;
  private dustPos: Float32Array;
  private dustCount: number;
  private scene: THREE.Scene;
  private dayFactor = 1;
  private nightFactor = 0;
  exposureValue = 1;
  private topColor = new THREE.Color();
  private horizonColor = new THREE.Color();
  private fogColor = new THREE.Color();
  private sunColor = new THREE.Color();
  private tmpColor = new THREE.Color();
  private tmpColor2 = new THREE.Color();
  private sunDir = new THREE.Vector3(0.4, 0.8, 0.3);
  private quality: QualitySettings | null = null;
  private elapsed = 0;

  constructor(scene: THREE.Scene, settings: WorldSettings) {
    this.scene = scene;
    this.settings = settings;
    this.group.name = 'environment';

    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: {
        topColor: { value: new THREE.Color('#12203f') },
        horizonColor: { value: new THREE.Color('#5f78a8') },
        sunColor: { value: new THREE.Color('#fff0d0') },
        sunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
      },
    });
    this.skySphere = new THREE.Mesh(new THREE.SphereGeometry(2600, 24, 16), this.skyMat);
    this.skySphere.frustumCulled = false;
    this.skySphere.renderOrder = -10;
    this.skyGroup.add(this.skySphere);

    // Stars.
    const starCount = 900;
    const starPos = new Float32Array(starCount * 3);
    const rng = createRng(555);
    for (let i = 0; i < starCount; i++) {
      const a = rng() * TAU;
      const y = 0.08 + rng() * 0.92;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      starPos[i * 3] = Math.cos(a) * r * 2400;
      starPos[i * 3 + 1] = y * 2400;
      starPos[i * 3 + 2] = Math.sin(a) * r * 2400;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: '#dfe9ff', size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.stars.frustumCulled = false;
    this.skyGroup.add(this.stars);
    this.group.add(this.skyGroup);

    this.sun = new THREE.DirectionalLight('#fff2d8', 2.0);
    this.sun.castShadow = true;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 520;
    this.sun.shadow.camera.left = -95;
    this.sun.shadow.camera.right = 95;
    this.sun.shadow.camera.top = 95;
    this.sun.shadow.camera.bottom = -95;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.06;
    this.group.add(this.sun);
    this.group.add(this.sun.target);

    this.hemi = new THREE.HemisphereLight('#a9c4ff', '#3a3326', 0.7);
    this.group.add(this.hemi);
    this.ambient = new THREE.AmbientLight('#8fa3c8', 0.3);
    this.group.add(this.ambient);

    // Cloud deck.
    const cloudGeo = new THREE.PlaneGeometry(5200, 5200, 1, 1);
    cloudGeo.rotateX(-Math.PI / 2);
    this.cloudMat = new THREE.MeshBasicMaterial({ map: makeCloudTexture(), transparent: true, opacity: 0.4, depthWrite: false, color: '#ffffff', fog: true });
    this.cloudDeck = new THREE.Mesh(cloudGeo, this.cloudMat);
    this.cloudDeck.position.y = 165;
    this.cloudDeck.renderOrder = -2;
    this.group.add(this.cloudDeck);

    // Rain.
    this.rainCount = 900;
    this.rainPos = new Float32Array(this.rainCount * 6);
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: '#a9c8ff', transparent: true, opacity: 0.45, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.group.add(this.rain);
    this.resetRain(new THREE.Vector3());

    // Dust / wind particles.
    this.dustCount = 400;
    this.dustPos = new Float32Array(this.dustCount * 3);
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    this.dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: '#f0d29a', size: 0.5, transparent: true, opacity: 0.5, depthWrite: false }));
    this.dust.frustumCulled = false;
    this.dust.visible = false;
    this.group.add(this.dust);
    this.resetDust(new THREE.Vector3());

    this.scene.fog = new THREE.FogExp2('#31406b', 0.0006);
    this.scene.add(this.group);
  }

  applyQuality(q: QualitySettings): void {
    this.quality = q;
    this.sun.castShadow = q.shadows;
    if (this.sun.shadow.mapSize.x !== q.shadowMapSize) {
      this.sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.rain.geometry.setDrawRange(0, q.rainDrops * 2);
    this.rainCount = q.rainDrops;
    this.dust.geometry.setDrawRange(0, q.dustParticles);
    this.dustCount = q.dustParticles;
    this.cloudDeck.visible = q.clouds;
  }

  private resetRain(center: THREE.Vector3): void {
    const rng = createRng(31337);
    for (let i = 0; i < this.rainCount; i++) {
      const x = center.x + (rng() - 0.5) * 60;
      const y = center.y + rng() * 34 - 6;
      const z = center.z + (rng() - 0.5) * 60;
      this.rainPos[i * 6] = x;
      this.rainPos[i * 6 + 1] = y;
      this.rainPos[i * 6 + 2] = z;
      this.rainPos[i * 6 + 3] = x + 0.06;
      this.rainPos[i * 6 + 4] = y - 1.1;
      this.rainPos[i * 6 + 5] = z + 0.04;
    }
  }

  private resetDust(center: THREE.Vector3): void {
    const rng = createRng(8181);
    for (let i = 0; i < this.dustCount; i++) {
      this.dustPos[i * 3] = center.x + (rng() - 0.5) * 110;
      this.dustPos[i * 3 + 1] = center.y + rng() * 16;
      this.dustPos[i * 3 + 2] = center.z + (rng() - 0.5) * 110;
    }
  }

  /** Effective day/night factors after the last update. */
  get day(): number {
    return this.dayFactor;
  }

  get night(): number {
    return this.nightFactor;
  }

  update(dt: number, camera: THREE.Camera, ctx: EnvContext): void {
    this.elapsed += dt;
    const s = this.settings;
    s.timeOfDay = (s.timeOfDay + dt * s.cycleSpeed * (24 / 600)) % 24;
    const angle = ((s.timeOfDay - 6) / 24) * TAU;
    this.sunDir.set(Math.cos(angle) * 0.72, Math.sin(angle), 0.38).normalize();
    const elevation = this.sunDir.y;
    const day = clamp(elevation * 3.2 + 0.28, 0, 1);
    const night = 1 - smoothstep(-0.08, 0.22, elevation);
    this.dayFactor = day;
    this.nightFactor = night;

    // --- Base palette from region ---
    const rp = REGIONS[ctx.region];
    const top = this.topColor.set(rp.skyTop);
    const horizon = this.horizonColor.set(rp.skyHorizon);
    const fog = this.fogColor.set(rp.fog);

    // Night blend.
    top.lerp(this.tmpColor.set('#05070f'), night * 0.88);
    horizon.lerp(this.tmpColor.set('#0d1326'), night * 0.82);
    fog.lerp(this.tmpColor.set('#080d1a'), night * 0.78);

    // Sunset/sunrise tint near the horizon.
    const golden = clamp(1 - Math.abs(elevation) * 4.2, 0, 1) * (1 - night * 0.6);
    horizon.lerp(this.tmpColor.set('#ff8a4c'), golden * 0.55);

    // Weather.
    const weather = s.weather;
    const rainy = weather === 'rain' ? s.rainIntensity : 0;
    const overcast = weather === 'cloudy' ? 0.55 : weather === 'rain' ? 0.5 + rainy * 0.4 : weather === 'fog' ? 0.45 : weather === 'dust' ? 0.5 : 0;
    if (overcast > 0) {
      const gray = this.tmpColor.set('#5d687c').multiplyScalar(0.35 + day * 0.65);
      top.lerp(gray, overcast * 0.65);
      horizon.lerp(gray, overcast * 0.7);
      fog.lerp(gray, overcast * 0.7);
    }

    // --- Reality palette override (sky) ---
    const skyR = ctx.skyReality;
    if (skyR === 'cyber') {
      top.set('#06021c').lerp(this.tmpColor.set('#1b0a4a'), 0.35);
      horizon.set('#3a0f72');
      fog.set('#150a3a');
      if (day > 0.3) horizon.lerp(this.tmpColor.set('#5a2bb0'), day * 0.3);
    } else if (skyR === 'void') {
      top.set('#03010c');
      horizon.set('#230b46');
      fog.set('#0b0420');
    }
    const lightR = ctx.lightingReality;

    // --- Sun light ---
    const sunColor = this.sunColor.set(rp.sun);
    const goldenSun = new THREE.Color('#ff9a5a');
    sunColor.lerp(goldenSun, golden * 0.75);
    if (skyR === 'cyber') sunColor.lerp(new THREE.Color('#9be8ff'), 0.65);
    if (skyR === 'void') sunColor.lerp(new THREE.Color('#c4b5fd'), 0.7);
    if (lightR === 'cyber') sunColor.lerp(new THREE.Color('#7cf5ff'), 0.45);
    if (lightR === 'void') sunColor.lerp(new THREE.Color('#c4b5fd'), 0.5);

    const dayIntensity = (0.35 + day * 1.85) * (0.9 + s.lighting * 0.25);
    const lightMul = (lightR === 'void' ? 0.85 : 1) * (1 - overcast * 0.35);
    this.sun.intensity = lerp(0.22, dayIntensity, smoothstep(0, 0.4, day + 0.2)) * lightMul;
    this.sun.color.copy(sunColor);
    this.sun.position.copy(camera.position).addScaledVector(this.sunDir, 160);
    this.sun.target.position.copy(camera.position);
    this.sun.target.updateMatrixWorld();

    // Hemisphere + ambient.
    const hemiSky = this.tmpColor2.set(rp.skyHorizon).lerp(this.tmpColor.set('#7286b8'), night).lerp(sunColor, 0.25);
    if (lightR === 'cyber') hemiSky.lerp(new THREE.Color('#5b3bd6'), 0.5);
    if (lightR === 'void') hemiSky.lerp(new THREE.Color('#4a2b9c'), 0.55);
    this.hemi.color.copy(hemiSky);
    this.hemi.groundColor.set(ctx.region === 'desert' ? '#6b4d2c' : ctx.region === 'sky' ? '#2a1a55' : '#2c3038');
    this.hemi.intensity = (0.3 + day * 0.65) * (0.8 + s.lighting * 0.3) * (0.75 + 0.25 * (1 - overcast));
    this.ambient.intensity = (0.16 + day * 0.16) * (0.8 + s.lighting * 0.3);
    this.ambient.color.copy(hemiSky);

    // Exposure.
    const baseExposure = (0.92 + day * 0.16) * s.lighting;
    this.exposureValue = damp(this.exposureValue, baseExposure, 4, Math.max(dt, 0.001));

    // --- Sky uniforms ---
    const u = this.skyMat.uniforms;
    (u.topColor.value as THREE.Color).copy(top);
    (u.horizonColor.value as THREE.Color).copy(horizon);
    (u.sunColor.value as THREE.Color).copy(sunColor);
    (u.sunDir.value as THREE.Vector3).copy(this.sunDir);

    this.skyGroup.position.copy(camera.position);
    const starMat = this.stars.material as THREE.PointsMaterial;
    starMat.opacity = skyR === 'void' ? 1 : clamp(night * 1.2 - 0.25, 0, 1) * (1 - overcast * 0.8);
    if (skyR === 'void') starMat.color.set('#e9dcff');

    // --- Fog ---
    const fogD = 0.00038 + s.fogDensity * 0.0024 + (weather === 'fog' ? 0.0018 : 0) + rainy * 0.0009 + (ctx.region === 'sky' ? 0.00025 : 0);
    const sceneryFog = this.scene.fog as THREE.FogExp2;
    sceneryFog.color.copy(fog);
    sceneryFog.density = damp(sceneryFog.density, fogD, 2, Math.max(dt, 0.001));

    // --- Clouds ---
    if (this.quality?.clouds) {
      const showClouds = s.cloudDensity > 0.05 && (ctx.region === 'sky' || weather === 'cloudy' || weather === 'rain' || weather === 'fog' || ctx.region === 'mountain' || s.cloudDensity > 0.6);
      this.cloudDeck.visible = showClouds;
      const tex = this.cloudMat.map!;
      tex.offset.x = (tex.offset.x + dt * 0.004 * (0.3 + s.wind)) % 1;
      tex.offset.y = (tex.offset.y + dt * 0.002 * (0.3 + s.wind)) % 1;
      const cloudTint = this.tmpColor.set('#ffffff').lerp(this.tmpColor2.set('#5a6480'), Math.min(1, night + overcast * 0.6));
      if (skyR === 'cyber') cloudTint.lerp(new THREE.Color('#b07cff'), 0.55);
      if (skyR === 'void') cloudTint.lerp(new THREE.Color('#6e4bd0'), 0.5);
      this.cloudMat.color.copy(cloudTint);
      this.cloudMat.opacity = clamp(0.12 + s.cloudDensity * 0.55 + overcast * 0.2, 0, 0.9);
      this.cloudDeck.position.set(camera.position.x, ctx.region === 'sky' ? 150 : 190, camera.position.z);
    }

    // --- Rain ---
    const effRain = weather === 'rain' ? s.rainIntensity : 0;
    this.rain.visible = effRain > 0.04 && this.quality !== null;
    if (this.rain.visible) {
      const c = camera.position;
      const speed = 34;
      const windX = (this.settings.wind * 9 + 1.5) * dt;
      const active = Math.min(this.rainCount, this.quality?.rainDrops ?? this.rainCount);
      for (let i = 0; i < active; i++) {
        const o = i * 6;
        let x = this.rainPos[o] - (this.rainPos[o] - c.x) * 0;
        x += windX;
        let y = this.rainPos[o + 1] - speed * dt;
        let z = this.rainPos[o + 2];
        if (y < c.y - 8 || Math.abs(x - c.x) > 34 || Math.abs(z - c.z) > 34) {
          x = c.x + (Math.random() - 0.5) * 56;
          z = c.z + (Math.random() - 0.5) * 56;
          y = c.y + 18 + Math.random() * 14;
        }
        this.rainPos[o] = x;
        this.rainPos[o + 1] = y;
        this.rainPos[o + 2] = z;
        this.rainPos[o + 3] = x + 0.05 + s.wind * 0.25;
        this.rainPos[o + 4] = y - 1.3;
        this.rainPos[o + 5] = z + 0.03;
      }
      (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      const rainMat = this.rain.material as THREE.LineBasicMaterial;
      rainMat.opacity = 0.25 + effRain * 0.45;
      this.rain.geometry.setDrawRange(0, active * 2);
    }

    // --- Dust / wind particles ---
    const dustWeather = weather === 'dust' ? 0.9 : 0;
    const dustAmt = clamp(Math.max(dustWeather, (ctx.region === 'desert' ? 0.25 : 0) + s.wind * 0.5 - 0.25), 0, 1);
    this.dust.visible = dustAmt > 0.08 && (this.quality?.clouds ?? true);
    if (this.dust.visible) {
      const c = camera.position;
      const wx = (4 + s.wind * 16) * dt;
      const wz = (1.2 + s.wind * 5) * dt;
      const active = Math.min(this.dustCount, this.quality?.dustParticles ?? this.dustCount);
      for (let i = 0; i < active; i++) {
        const o = i * 3;
        let x = this.dustPos[o] + wx;
        let y = this.dustPos[o + 1] + Math.sin(this.elapsed * 1.3 + i) * 0.6 * dt;
        let z = this.dustPos[o + 2] + wz;
        if (x - c.x > 58) x -= 116;
        if (z - c.z > 58) z -= 116;
        if (Math.abs(y - c.y) > 26) y = c.y + Math.random() * 14 - 2;
        this.dustPos[o] = x;
        this.dustPos[o + 1] = y;
        this.dustPos[o + 2] = z;
      }
      (this.dust.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.dust.material as THREE.PointsMaterial).opacity = 0.15 + dustAmt * 0.45;
      this.dust.geometry.setDrawRange(0, active);
    }

    if (this.scene.fog) {
      (this.scene.fog as THREE.FogExp2).color.copy(fog);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh || (o as THREE.Points).isPoints || (o as THREE.LineSegments).isLineSegments) {
        (m as THREE.Mesh).geometry?.dispose();
      }
    });
    this.skyMat.dispose();
    this.cloudMat.map?.dispose();
    this.cloudMat.dispose();
  }
}
