// The curvy road: a path sampled every half meter (position + direction vectors),
// generated ahead of the player and trimmed behind, plus the road meshes built along it.

import * as THREE from 'three';
import { CONFIG, ROAD_HALF_WIDTH } from '../config';
import { Noise1D, Rng } from '../game/rng';

export interface Frame {
  pos: THREE.Vector3;
  forward: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
}

export function newFrame(): Frame {
  return { pos: new THREE.Vector3(), forward: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() };
}

interface Sample {
  pos: THREE.Vector3;
  forward: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
}

const T = CONFIG.track;

export class TrackPath {
  readonly step = T.sampleStep;
  private samples: Sample[] = [];
  /** Global sample index of samples[0]. */
  private base = 0;
  private curveNoise: Noise1D;
  private slopeNoise: Noise1D;
  private bumpNoise: Noise1D;
  private heading = 0;
  private pos = new THREE.Vector3();
  /** Distance where the current run started. Bends get sharper with distance from here. */
  difficultyFrom = 0;

  constructor(seed: number) {
    const rng = new Rng(seed ^ 0x51ed);
    this.curveNoise = new Noise1D(rng);
    this.slopeNoise = new Noise1D(new Rng(seed ^ 0xa11));
    this.bumpNoise = new Noise1D(new Rng(seed ^ 0xb0b));
    this.push(0, 0, 0);
  }

  /** Distance of the farthest generated sample. */
  get end(): number {
    return (this.base + this.samples.length - 1) * this.step;
  }

  get start(): number {
    return this.base * this.step;
  }

  ensure(d: number): void {
    while (this.end < d) {
      const i = this.base + this.samples.length;
      const dist = i * this.step;
      const ramp = Math.min(1, Math.max(0, (dist - T.straightStart) / 80));
      const runDist = Math.max(0, dist - this.difficultyFrom);
      const amp = T.curvatureStart + (T.curvatureMax - T.curvatureStart) * Math.min(1, runDist / T.curvatureFullAt);
      let n = this.curveNoise.at(dist / T.curvatureWavelength);
      // Flatten small values so there are some straight-ish stretches between bends.
      n = Math.sign(n) * Math.max(0, Math.abs(n) - 0.12) / 0.88;
      const curvature = n * amp * ramp;
      const slope = (this.slopeNoise.at(dist / T.slopeWavelength) * T.slopeMax + this.bumpNoise.at(dist / T.bumpWavelength) * T.bumpMax) * ramp;
      this.heading += curvature * this.step;
      const pitch = Math.atan(slope);
      this.pos.x += Math.sin(this.heading) * Math.cos(pitch) * this.step;
      this.pos.y += Math.sin(pitch) * this.step;
      this.pos.z += -Math.cos(this.heading) * Math.cos(pitch) * this.step;
      this.push(curvature, pitch, this.heading);
    }
  }

  private push(curvature: number, pitch: number, heading: number): void {
    const cp = Math.cos(pitch);
    const forward = new THREE.Vector3(Math.sin(heading) * cp, Math.sin(pitch), -Math.cos(heading) * cp);
    const right0 = new THREE.Vector3(Math.cos(heading), 0, Math.sin(heading));
    const up0 = new THREE.Vector3().crossVectors(right0, forward);
    // Bank into turns: on a right turn the right edge dips and "up" leans right.
    const bank = THREE.MathUtils.clamp(curvature * T.bankPerCurvature, -T.maxBank, T.maxBank);
    const cb = Math.cos(bank);
    const sb = Math.sin(bank);
    const right = right0.clone().multiplyScalar(cb).addScaledVector(up0, -sb);
    const up = up0.clone().multiplyScalar(cb).addScaledVector(right0, sb);
    this.samples.push({ pos: this.pos.clone(), forward, right, up });
  }

  /** Drops samples more than `keepBehind` meters behind `d`. */
  trim(d: number, keepBehind = 60): void {
    const drop = Math.floor((d - keepBehind) / this.step) - this.base;
    if (drop > 400) {
      this.samples.splice(0, drop);
      this.base += drop;
    }
  }

  sample(globalIndex: number): Sample {
    const i = THREE.MathUtils.clamp(globalIndex - this.base, 0, this.samples.length - 1);
    return this.samples[i];
  }

  frameAt(d: number, out: Frame): Frame {
    this.ensure(d + this.step * 2);
    const x = Math.max(d, this.start) / this.step;
    const i = Math.floor(x);
    const t = x - i;
    const a = this.sample(i);
    const b = this.sample(i + 1);
    out.pos.lerpVectors(a.pos, b.pos, t);
    out.forward.lerpVectors(a.forward, b.forward, t).normalize();
    out.right.lerpVectors(a.right, b.right, t).normalize();
    out.up.lerpVectors(a.up, b.up, t).normalize();
    return out;
  }

  /** World point at distance d, `lateral` meters right of center and `height` above the road. */
  pointAt(d: number, lateral: number, height: number, out: THREE.Vector3, frame = scratch): THREE.Vector3 {
    this.frameAt(d, frame);
    return out.copy(frame.pos).addScaledVector(frame.right, lateral).addScaledVector(frame.up, height);
  }
}

const scratch = newFrame();

/** Orients an object to the road at a frame: local -Z forward, +Y up, +X right. */
export function orientToFrame(obj: THREE.Object3D, f: Frame): void {
  const back = tmpV.copy(f.forward).negate();
  tmpM.makeBasis(f.right, f.up, back);
  obj.quaternion.setFromRotationMatrix(tmpM);
}
const tmpV = new THREE.Vector3();
const tmpM = new THREE.Matrix4();

// ---------------------------------------------------------------------------------------------
// Road meshes

const CHUNK = 80; // samples per chunk (40 m)

function makeRoadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2a2648';
  g.fillRect(0, 0, 512, 512);
  // Subtle speckle so the surface reads as moving.
  for (let k = 0; k < 2600; k++) {
    const v = 40 + Math.random() * 30;
    g.fillStyle = `rgba(${v + 30},${v + 20},${v + 60},${0.25 + Math.random() * 0.25})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  // Soft lane tint bands.
  const hw = ROAD_HALF_WIDTH;
  const u = (lateral: number) => ((lateral + hw) / (2 * hw)) * 512;
  for (let lane = 0; lane < 3; lane++) {
    const cx = u((lane - 1) * CONFIG.laneWidth);
    const grad = g.createLinearGradient(cx - 60, 0, cx + 60, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.045)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(cx - 60, 0, 120, 512);
  }
  // Dashed lane dividers.
  g.fillStyle = 'rgba(235,240,255,0.75)';
  for (const lat of [-0.5 * CONFIG.laneWidth, 0.5 * CONFIG.laneWidth]) {
    g.fillRect(u(lat) - 4, 0, 8, 256);
  }
  // Solid edge lines.
  g.fillStyle = 'rgba(160,240,255,0.9)';
  g.fillRect(u(-hw + 0.18) - 5, 0, 10, 512);
  g.fillRect(u(hw - 0.18) - 5, 0, 10, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export class RoadMeshes {
  readonly group = new THREE.Group();
  private chunks = new Map<number, THREE.Group>();
  private roadMat: THREE.MeshStandardMaterial;
  private railMat = new THREE.MeshBasicMaterial({ color: 0x8ff3ff, side: THREE.DoubleSide });
  private skirtMat = new THREE.MeshStandardMaterial({ color: 0x1a1733, roughness: 0.9, side: THREE.DoubleSide });

  constructor(private path: TrackPath) {
    this.roadMat = new THREE.MeshStandardMaterial({ map: makeRoadTexture(), roughness: 0.75, metalness: 0.05 });
  }

  setRailColor(hex: number): void {
    this.railMat.color.setHex(hex);
  }

  /** Builds chunks covering [from, to] and removes chunks outside it. */
  update(from: number, to: number): void {
    const first = Math.floor(from / this.path.step / CHUNK);
    const last = Math.floor(to / this.path.step / CHUNK);
    for (const [k, g] of this.chunks) {
      if (k < first || k > last) {
        this.group.remove(g);
        g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        this.chunks.delete(k);
      }
    }
    for (let k = first; k <= last; k++) if (!this.chunks.has(k)) this.build(k);
  }

  clear(): void {
    this.update(-1e9, -1e9);
  }

  private build(k: number): void {
    const p = this.path;
    const i0 = k * CHUNK;
    p.ensure((i0 + CHUNK + 2) * p.step);
    const n = CHUNK + 1;
    const hw = ROAD_HALF_WIDTH;

    const road = new Float32Array(n * 2 * 3);
    const roadN = new Float32Array(n * 2 * 3);
    const roadUv = new Float32Array(n * 2 * 2);
    // Rails: a glowing strip on each edge (inner-top, outer-top) and a dark skirt below.
    const rail = new Float32Array(n * 4 * 3);
    const skirt = new Float32Array(n * 4 * 3);
    const v = new THREE.Vector3();
    for (let j = 0; j < n; j++) {
      const s = p.sample(i0 + j);
      const d = (i0 + j) * p.step;
      for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? -1 : 1;
        v.copy(s.pos).addScaledVector(s.right, sign * hw);
        road.set([v.x, v.y, v.z], (j * 2 + side) * 3);
        roadN.set([s.up.x, s.up.y, s.up.z], (j * 2 + side) * 3);
        roadUv.set([side, d / T.textureRepeat], (j * 2 + side) * 2);

        const inner = v.clone().addScaledVector(s.up, 0.16);
        const outer = v.clone().addScaledVector(s.right, sign * 0.28).addScaledVector(s.up, 0.16);
        rail.set([inner.x, inner.y, inner.z], (j * 4 + side * 2) * 3);
        rail.set([outer.x, outer.y, outer.z], (j * 4 + side * 2 + 1) * 3);
        const bottom = outer.clone().addScaledVector(s.up, -1.6).addScaledVector(s.right, -sign * 0.35);
        skirt.set([outer.x, outer.y, outer.z], (j * 4 + side * 2) * 3);
        skirt.set([bottom.x, bottom.y, bottom.z], (j * 4 + side * 2 + 1) * 3);
      }
    }
    const strip = (cols: number, pairs: [number, number][]) => {
      const idx: number[] = [];
      for (let j = 0; j < n - 1; j++) {
        for (const [a, b] of pairs) {
          const a0 = j * cols + a;
          const b0 = j * cols + b;
          const a1 = a0 + cols;
          const b1 = b0 + cols;
          idx.push(a0, a1, b0, b0, a1, b1);
        }
      }
      return idx;
    };

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.BufferAttribute(road, 3));
    roadGeo.setAttribute('normal', new THREE.BufferAttribute(roadN, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUv, 2));
    roadGeo.setIndex(strip(2, [[1, 0]]));

    const railGeo = new THREE.BufferGeometry();
    railGeo.setAttribute('position', new THREE.BufferAttribute(rail, 3));
    railGeo.setIndex(strip(4, [[1, 0], [2, 3]]));

    const skirtGeo = new THREE.BufferGeometry();
    skirtGeo.setAttribute('position', new THREE.BufferAttribute(skirt, 3));
    skirtGeo.setIndex(strip(4, [[0, 1], [2, 3]]));
    skirtGeo.computeVertexNormals();

    const g = new THREE.Group();
    const roadMesh = new THREE.Mesh(roadGeo, this.roadMat);
    roadMesh.receiveShadow = true;
    g.add(roadMesh, new THREE.Mesh(railGeo, this.railMat), new THREE.Mesh(skirtGeo, this.skirtMat));
    this.chunks.set(k, g);
    this.group.add(g);
  }
}
