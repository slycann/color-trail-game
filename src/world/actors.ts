// Everything that sits on the road: the player's ball, rows of balls, color pads, power-ups and effects.

import * as THREE from 'three';
import { COLORS, CONFIG, ROAD_HALF_WIDTH, type ColorId, type PowerKind } from '../config';
import { newFrame, orientToFrame, type TrackPath } from './track';

// ---------------------------------------------------------------------------------------------
// Shared materials and geometry

const ballGeo = new THREE.SphereGeometry(CONFIG.ballRadius, 32, 20);
export const ballMaterials = COLORS.map(
  (c) =>
    new THREE.MeshStandardMaterial({
      color: c.hex,
      roughness: 0.16,
      metalness: 0.05,
      emissive: c.hex,
      emissiveIntensity: 0.14,
    }),
);

function radialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.45, inner.replace(/[\d.]+\)$/, '0.45)'));
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const glowTex = radialTexture();

function beachBallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    g.fillStyle = i % 2 ? '#ffffff' : '#b9b6cc';
    g.fillRect((i * 512) / segs, 0, 512 / segs + 1, 256);
  }
  g.fillStyle = '#ffffff';
  g.fillRect(0, 122, 512, 12);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------------------------
// The player's ball

export class PlayerBall {
  readonly group = new THREE.Group();
  private roll = new THREE.Group();
  private mesh: THREE.Mesh;
  private mat: THREE.MeshStandardMaterial;
  private aura: THREE.Mesh;
  private auraMat: THREE.MeshBasicMaterial;
  private shieldMesh: THREE.Mesh;
  private f = newFrame();
  private pulseT = 0;
  private hue = 0;
  private paintFrom = new THREE.Color();
  private paintTo = new THREE.Color();
  private paintT = 1;
  private splash: THREE.Mesh;
  private splashMat: THREE.MeshBasicMaterial;
  private splashT = 1;
  rainbow = false;
  colorId: ColorId = 0;

  constructor() {
    const r = CONFIG.playerRadius;
    this.mat = new THREE.MeshStandardMaterial({ map: beachBallTexture(), roughness: 0.22, metalness: 0.05, emissiveIntensity: 0.18 });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 24), this.mat);
    this.mesh.castShadow = true;
    this.roll.add(this.mesh);
    this.roll.position.y = r;

    this.auraMat = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 });
    this.aura = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), this.auraMat);
    this.aura.rotation.x = -Math.PI / 2;
    this.aura.position.y = 0.03;

    this.shieldMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(r * 1.45, 2),
      new THREE.MeshStandardMaterial({ color: 0x9ff6ff, emissive: 0x4fd8ff, emissiveIntensity: 0.6, transparent: true, opacity: 0.28, roughness: 0.1, flatShading: true, depthWrite: false }),
    );
    this.shieldMesh.position.y = r;
    this.shieldMesh.visible = false;

    this.splashMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.splash = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 48), this.splashMat);
    this.splash.rotation.x = -Math.PI / 2;
    this.splash.position.y = 0.05;
    this.splash.visible = false;

    this.group.add(this.roll, this.aura, this.shieldMesh, this.splash);
    this.setColor(0);
  }

  /** Repaints the ball with a short blend and a ring splash on the road (used at color pads). */
  paint(id: ColorId): void {
    this.colorId = id;
    this.paintFrom.copy(this.mat.color);
    this.paintTo.setHex(COLORS[id].hex);
    this.paintT = 0;
    this.splashT = 0;
    this.splashMat.color.setHex(COLORS[id].hex);
    this.splash.visible = true;
  }

  setColor(id: ColorId): void {
    this.colorId = id;
    this.paintT = 1;
    const hex = COLORS[id].hex;
    this.mat.color.setHex(hex);
    this.mat.emissive.setHex(hex);
    this.auraMat.color.setHex(hex);
  }

  setShield(on: boolean): void {
    this.shieldMesh.visible = on;
  }

  pulse(): void {
    this.pulseT = 1;
  }

  /**
   * Places the ball on the road. `rolled` is total meters traveled (for the spin), `lean` tilts it
   * while changing lanes, `lift` raises it off the road during a jump.
   */
  update(path: TrackPath, d: number, lateral: number, lean: number, rolled: number, dt: number, lift = 0): void {
    const f = path.frameAt(d, this.f);
    this.group.position.copy(f.pos).addScaledVector(f.right, lateral);
    orientToFrame(this.group, f);
    this.group.rotateZ(-lean);
    this.roll.rotation.x = -rolled / CONFIG.playerRadius;
    const r = CONFIG.playerRadius;
    this.roll.position.y = r + lift;
    this.shieldMesh.position.y = r + lift;
    this.aura.scale.setScalar(1 / (1 + lift * 0.35));
    this.auraMat.opacity = 0.9 / (1 + lift * 0.6);

    if (this.pulseT > 0) this.pulseT = Math.max(0, this.pulseT - dt * 5);
    const s = 1 + Math.sin(this.pulseT * Math.PI) * 0.22;
    this.roll.scale.setScalar(s);

    if (this.paintT < 1 && !this.rainbow) {
      this.paintT = Math.min(1, this.paintT + dt / 0.4);
      const k = this.paintT * this.paintT * (3 - 2 * this.paintT);
      this.mat.color.copy(this.paintFrom).lerpHSL(this.paintTo, k);
      this.mat.emissive.copy(this.mat.color);
      this.auraMat.color.copy(this.mat.color);
    }
    if (this.splashT < 1) {
      this.splashT = Math.min(1, this.splashT + dt / 0.6);
      this.splash.scale.setScalar(1 + this.splashT * 5);
      this.splashMat.opacity = (1 - this.splashT) * 0.9;
      if (this.splashT >= 1) this.splash.visible = false;
    }
    if (this.rainbow) {
      this.hue = (this.hue + dt * 0.9) % 1;
      this.mat.color.setHSL(this.hue, 0.95, 0.55);
      this.mat.emissive.copy(this.mat.color);
      this.auraMat.color.copy(this.mat.color);
    }
    if (this.shieldMesh.visible) {
      this.shieldMesh.rotation.y += dt * 1.5;
      this.shieldMesh.rotation.x += dt * 0.7;
    }
  }

  endRainbow(): void {
    this.rainbow = false;
    this.setColor(this.colorId);
  }
}

// ---------------------------------------------------------------------------------------------
// Balls on the road

export class BallPool {
  readonly group = new THREE.Group();
  private free: THREE.Mesh[] = [];

  get(color: ColorId): THREE.Mesh {
    let m = this.free.pop();
    if (!m) {
      m = new THREE.Mesh(ballGeo, ballMaterials[color]);
      m.castShadow = true;
      this.group.add(m);
    }
    m.material = ballMaterials[color];
    m.visible = true;
    m.scale.setScalar(1);
    return m;
  }

  release(m: THREE.Mesh): void {
    m.visible = false;
    this.free.push(m);
  }
}

// ---------------------------------------------------------------------------------------------
// Color pads: a glowing strip across all three lanes, under an arch. Rolling over it repaints you.

const archR = ROAD_HALF_WIDTH + 0.35;
const archGeo = new THREE.TorusGeometry(archR, 0.2, 12, 64, Math.PI);
const filmGeo = new THREE.CircleGeometry(archR, 48, 0, Math.PI);
const PAD_LENGTH = 4.5;

function chevronTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillRect(0, 0, 256, 256);
  // Chevrons pointing forward (canvas top = far end of the pad).
  g.strokeStyle = 'rgba(255,255,255,1)';
  g.lineWidth = 26;
  g.lineJoin = 'round';
  for (const y of [70, 198]) {
    g.beginPath();
    g.moveTo(40, y + 40);
    g.lineTo(128, y - 30);
    g.lineTo(216, y + 40);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}
const chevronTex = chevronTexture();

const padMats = COLORS.map((c) => ({
  arch: new THREE.MeshBasicMaterial({ color: c.hex, toneMapped: false }),
  film: new THREE.MeshBasicMaterial({ color: c.hex, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }),
  pad: new THREE.MeshBasicMaterial({ map: chevronTex, color: c.hex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
}));

/** Builds a color pad centered at distance `d`. The group sits at the origin; its parts are in world space. */
export function makeColorPad(path: TrackPath, d: number, color: ColorId): THREE.Group {
  const g = new THREE.Group();
  // Strip that follows the road's curve and bank.
  const n = Math.ceil(PAD_LENGTH / 0.5) + 1;
  const pos = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const idx: number[] = [];
  const f = newFrame();
  const v = new THREE.Vector3();
  const hw = ROAD_HALF_WIDTH - 0.1;
  for (let j = 0; j < n; j++) {
    const t = j / (n - 1);
    path.frameAt(d - PAD_LENGTH / 2 + t * PAD_LENGTH, f);
    for (let side = 0; side < 2; side++) {
      v.copy(f.pos).addScaledVector(f.right, side ? hw : -hw).addScaledVector(f.up, 0.04);
      pos.set([v.x, v.y, v.z], (j * 2 + side) * 3);
      uv.set([side, t * 1.5], (j * 2 + side) * 2);
    }
    if (j < n - 1) idx.push(j * 2 + 1, j * 2 + 3, j * 2, j * 2, j * 2 + 3, j * 2 + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const pad = new THREE.Mesh(geo, padMats[color].pad);
  pad.name = 'pad';
  pad.renderOrder = 1;

  const arch = new THREE.Group();
  arch.name = 'arch';
  path.frameAt(d, f);
  arch.position.copy(f.pos);
  orientToFrame(arch, f);
  const film = new THREE.Mesh(filmGeo, padMats[color].film);
  film.name = 'film';
  arch.add(new THREE.Mesh(archGeo, padMats[color].arch), film);
  g.add(pad, arch);
  return g;
}

/** Scrolls the chevrons forward on every pad. */
export function animateColorPads(time: number): void {
  chevronTex.offset.y = -time * 0.9;
}

// ---------------------------------------------------------------------------------------------
// Power-ups

const sparkGeo = new THREE.OctahedronGeometry(1, 0);

function heartGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.bezierCurveTo(-0.15, -0.35, -0.6, -0.1, -0.6, 0.2);
  s.bezierCurveTo(-0.6, 0.5, -0.25, 0.62, 0, 0.35);
  s.bezierCurveTo(0.25, 0.62, 0.6, 0.5, 0.6, 0.2);
  s.bezierCurveTo(0.6, -0.1, 0.15, -0.35, 0, -0.5);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 3 });
  geo.center();
  return geo;
}

function hourglassGeometry(): THREE.BufferGeometry {
  const pts = [
    [0.0, -0.55],
    [0.4, -0.55],
    [0.38, -0.4],
    [0.08, -0.03],
    [0.08, 0.03],
    [0.38, 0.4],
    [0.4, 0.55],
    [0.0, 0.55],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 24);
}

function rainbowGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.48, 1);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    c.setHSL((a / (Math.PI * 2) + 1) % 1, 0.95, 0.58);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function chevronsGeometry(): THREE.BufferGeometry {
  // Two stacked "^" chevrons: jump up.
  const shapes = [0, 0.36].map((y) => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.25 + y);
    s.lineTo(0.5, -0.25 + y);
    s.lineTo(0.5, -0.5 + y);
    s.lineTo(0, 0 + y);
    s.lineTo(-0.5, -0.5 + y);
    s.lineTo(-0.5, -0.25 + y);
    s.closePath();
    return s;
  });
  const geo = new THREE.ExtrudeGeometry(shapes, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2 });
  geo.center();
  return geo;
}

function boltGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const pts: [number, number][] = [
    [0.14, 0.62],
    [-0.34, 0.0],
    [-0.04, 0.0],
    [-0.18, -0.62],
    [0.34, 0.08],
    [0.04, 0.08],
  ];
  s.moveTo(...pts[0]);
  for (const p of pts.slice(1)) s.lineTo(...p);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2 });
  geo.center();
  return geo;
}

const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd25a, emissive: 0xffa200, emissiveIntensity: 0.45, metalness: 0.7, roughness: 0.25 });
const magnetRed = new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xc0102a, emissiveIntensity: 0.4, roughness: 0.3 });
const magnetTip = new THREE.MeshStandardMaterial({ color: 0xeef0ff, emissive: 0x8890b0, emissiveIntensity: 0.3, metalness: 0.6, roughness: 0.2 });

function magnetIcon(): THREE.Object3D {
  // A horseshoe magnet, tips up.
  const g = new THREE.Group();
  const R = 0.3;
  const tube = 0.13;
  const arc = new THREE.Mesh(new THREE.TorusGeometry(R, tube, 12, 24, Math.PI), magnetRed);
  arc.rotation.z = Math.PI; // open side up
  g.add(arc);
  const legGeo = new THREE.CylinderGeometry(tube, tube, 0.26, 16);
  const tipGeo = new THREE.CylinderGeometry(tube, tube, 0.18, 16);
  for (const x of [-R, R]) {
    const leg = new THREE.Mesh(legGeo, magnetRed);
    leg.position.set(x, 0.13, 0);
    const tip = new THREE.Mesh(tipGeo, magnetTip);
    tip.position.set(x, 0.35, 0);
    g.add(leg, tip);
  }
  g.position.y = -0.08;
  const wrap = new THREE.Group();
  wrap.add(g);
  return wrap;
}

const jackpotRingGeo = new THREE.TorusGeometry(0.62, 0.07, 10, 40);
const jackpotBallGeo = new THREE.SphereGeometry(0.4, 28, 18);

function jackpotIcon(color: ColorId): THREE.Object3D {
  // A ball of the Jackpot color inside a spinning gold ring.
  const g = new THREE.Group();
  g.add(new THREE.Mesh(jackpotBallGeo, ballMaterials[color]));
  const ring = new THREE.Mesh(jackpotRingGeo, goldMat);
  ring.rotation.x = Math.PI / 2.6;
  g.add(ring);
  return g;
}

function labelTexture(text: string, fill: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.font = '900 92px system-ui, -apple-system, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 14;
  g.strokeStyle = 'rgba(40, 20, 0, 0.85)';
  g.strokeText(text, 128, 68);
  g.fillStyle = fill;
  g.fillText(text, 128, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const jackpotLabelTex = labelTexture(`${CONFIG.jackpot.pointsMultiplier}×`, '#ffd25a');

const simpleLook = (geo: THREE.BufferGeometry, mat: THREE.Material) => () => new THREE.Mesh(geo, mat);

const pickupIcon: Record<PowerKind, (color: ColorId) => THREE.Object3D> = {
  rainbow: simpleLook(rainbowGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.25, emissive: 0x333333 })),
  shield: simpleLook(
    new THREE.OctahedronGeometry(0.5, 0),
    new THREE.MeshStandardMaterial({ color: 0x8ff3ff, emissive: 0x2fbfff, emissiveIntensity: 0.7, flatShading: true, roughness: 0.1, transparent: true, opacity: 0.9 }),
  ),
  slowmo: simpleLook(hourglassGeometry(), new THREE.MeshStandardMaterial({ color: 0xf4f1ff, emissive: 0x7a6cff, emissiveIntensity: 0.5, roughness: 0.2, metalness: 0.3 })),
  heart: simpleLook(heartGeometry(), new THREE.MeshStandardMaterial({ color: 0xff5a8a, emissive: 0xff2d6a, emissiveIntensity: 0.45, roughness: 0.25 })),
  jump: simpleLook(chevronsGeometry(), new THREE.MeshStandardMaterial({ color: 0xa8ff6a, emissive: 0x4fdc1a, emissiveIntensity: 0.5, roughness: 0.25 })),
  jackpot: jackpotIcon,
  turbo: simpleLook(boltGeometry(), new THREE.MeshStandardMaterial({ color: 0xffb02e, emissive: 0xff7a00, emissiveIntensity: 0.6, roughness: 0.25 })),
  magnet: magnetIcon,
};
const ringGeo = new THREE.RingGeometry(0.75, 1.0, 32);
const BEAM_H = 9;
const beamGeo = (() => {
  // Open cylinder that fades out toward the top (alpha via vertex colors).
  const geo = new THREE.CylinderGeometry(0.22, 0.5, BEAM_H, 20, 6, true);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = 1 - (pos.getY(i) + BEAM_H / 2) / BEAM_H; // 1 at the bottom, 0 at the top
    colors.set([k, k, k], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
})();
/** Each power-up's signature color (light beam, sparkles). */
export const PICKUP_COLORS: Record<PowerKind, number> = {
  rainbow: 0xffffff,
  shield: 0x5fe8ff,
  slowmo: 0xa99cff,
  heart: 0xff5a8a,
  jump: 0x9dff5a,
  jackpot: 0xffd25a,
  turbo: 0xff9a2a,
  magnet: 0xff4d4d,
};
const beamMats = Object.fromEntries(
  (Object.keys(PICKUP_COLORS) as PowerKind[]).map((k) => [
    k,
    new THREE.MeshBasicMaterial({ color: PICKUP_COLORS[k], vertexColors: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
  ]),
) as Record<PowerKind, THREE.MeshBasicMaterial>;
const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });

const FLAT_ICONS = new Set<PowerKind>(['heart', 'jump', 'turbo']);

/** Power-ups float at about ball height so they read as part of the row. */
const PICKUP_Y = 1.0;

/** Builds a power-up. `color` is the Jackpot's color (Jackpot only). */
export function makePickup(kind: PowerKind, color: ColorId = 0): THREE.Group {
  const g = new THREE.Group();
  const icon = pickupIcon[kind](color);
  icon.name = 'icon';
  icon.position.y = PICKUP_Y;
  icon.scale.setScalar(1.6);
  // Flat shapes rock to face the player instead of spinning, so they never show up edge-on.
  icon.userData.flat = FLAT_ICONS.has(kind);
  icon.traverse((o) => {
    if (o instanceof THREE.Mesh) o.castShadow = true;
  });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.position.y = PICKUP_Y;
  glow.scale.setScalar(3.6);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  // A tall light beam so power-ups are easy to spot from far down the road.
  const beam = new THREE.Mesh(beamGeo, beamMats[kind]);
  beam.position.y = BEAM_H / 2;
  beam.renderOrder = 2;
  g.add(icon, glow, ring, beam);
  if (kind === 'jackpot') {
    // "10x" floating above, so it's clear what the Jackpot is worth.
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: jackpotLabelTex, transparent: true, depthWrite: false }));
    label.name = 'label';
    label.position.y = PICKUP_Y + 1.75;
    label.scale.set(1.9, 0.95, 1);
    g.add(label);
  }
  return g;
}

export function animatePickup(g: THREE.Group, time: number): void {
  const icon = g.getObjectByName('icon');
  if (!icon) return;
  icon.rotation.y = icon.userData.flat ? Math.sin(time * 2.4) * 0.35 : time * 2.2;
  icon.position.y = PICKUP_Y + Math.sin(time * 3) * 0.12;
  const label = g.getObjectByName('label');
  if (label) label.position.y = PICKUP_Y + 1.75 + Math.sin(time * 3 + 1) * 0.08;
}

// ---------------------------------------------------------------------------------------------
// Particles: sparkles for matches, shards for misses

interface Particle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  max: number;
  size: number;
  gravity: number;
  spin: number;
}

export class Particles {
  readonly mesh: THREE.InstancedMesh;
  private ps: Particle[] = [];
  private next = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(private count = 420) {
    this.mesh = new THREE.InstancedMesh(sparkGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), count);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      this.ps.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, max: 1, size: 0, gravity: 0, spin: 0 });
      this.mesh.setColorAt(i, this.c.set(0xffffff));
      this.m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(i, this.m);
    }
  }

  burst(at: THREE.Vector3, hex: number, n: number, opts: { speed?: number; size?: number; gravity?: number; life?: number; carry?: THREE.Vector3 } = {}): void {
    const { speed = 6, size = 0.12, gravity = 9, life = 0.7, carry } = opts;
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.count;
      const p = this.ps[i];
      p.pos.copy(at);
      p.vel.set(Math.random() - 0.5, Math.random() * 0.9 + 0.1, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      if (carry) p.vel.add(carry);
      p.max = p.life = life * (0.6 + Math.random() * 0.6);
      p.size = size * (0.6 + Math.random() * 0.8);
      p.gravity = gravity;
      p.spin = Math.random() * 10;
      this.c.setHex(hex).offsetHSL(0, 0, (Math.random() - 0.3) * 0.25);
      this.mesh.setColorAt(i, this.c);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    for (let i = 0; i < this.count; i++) {
      const p = this.ps[i];
      if (p.life <= 0) {
        if (p.size !== 0) {
          p.size = 0;
          this.m.makeScale(0, 0, 0);
          this.mesh.setMatrixAt(i, this.m);
        }
        continue;
      }
      p.life -= dt;
      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(Math.exp(-dt * 1.5));
      p.pos.addScaledVector(p.vel, dt);
      const k = Math.max(0, p.life / p.max);
      this.e.set(p.spin * k, p.spin * 0.7 * k, 0);
      this.q.setFromEuler(this.e);
      this.s.setScalar(p.size * k);
      this.m.compose(p.pos, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
