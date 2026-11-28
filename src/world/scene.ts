// Renderer, lights, sky, fog, roadside scenery and the chase camera.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CONFIG, ROAD_HALF_WIDTH } from '../config';
import { Rng } from '../game/rng';
import { newFrame, type TrackPath } from './track';

const SKY = {
  top: new THREE.Color('#141846'),
  horizon: new THREE.Color('#e7b8e2'),
  bottom: new THREE.Color('#5a4c97'),
  sun: new THREE.Color('#ffd6a8'),
};
export const FOG_COLOR = new THREE.Color('#cfa9dc');

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1200);
  private sky: THREE.Mesh;
  private sun: THREE.DirectionalLight;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camUp = new THREE.Vector3(0, 1, 0);
  private camInit = false;
  private shake = 0;
  private f = newFrame();
  private tmp = new THREE.Vector3();
  private scenery: Scenery;

  constructor(canvas: HTMLCanvasElement, private path: TrackPath) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.scene.fog = new THREE.Fog(FOG_COLOR, CONFIG.fog.near, CONFIG.fog.far);
    this.scene.background = FOG_COLOR;

    this.scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x4a3a78, 1.1));
    this.sun = new THREE.DirectionalLight(0xfff0dd, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -14;
    sc.right = 14;
    sc.top = 14;
    sc.bottom = -14;
    sc.near = 1;
    sc.far = 80;
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.sun, this.sun.target);

    this.sky = makeSky();
    this.scene.add(this.sky);

    this.scenery = new Scenery(path);
    this.scene.add(this.scenery.mesh);

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Keep at least a minimum horizontal view so all 3 lanes fit on a portrait phone.
    const minH = THREE.MathUtils.degToRad(CONFIG.camera.minHorizontalFov);
    const vForH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(minH / 2) / aspect));
    this.baseFov = THREE.MathUtils.clamp(Math.max(CONFIG.camera.fovLandscape, vForH), 30, CONFIG.camera.maxFov);
    this.applyFov();
  }

  private baseFov: number = CONFIG.camera.fovLandscape;
  private fovKick = 0;

  /** Widens the view a little (0..1) for a sense of speed, e.g. during Turbo. */
  setFovKick(target: number, dt: number): void {
    const k = this.fovKick + (target - this.fovKick) * (1 - Math.exp(-dt * 4));
    if (Math.abs(k - this.fovKick) < 1e-4) return;
    this.fovKick = k;
    this.applyFov();
  }

  private applyFov(): void {
    this.camera.fov = Math.min(CONFIG.camera.maxFov + 8, this.baseFov * (1 + this.fovKick * 0.14));
    this.camera.updateProjectionMatrix();
  }

  addShake(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  /** Moves the chase camera behind the player. `lateral` is the player's offset from the road center. */
  updateCamera(playerD: number, lateral: number, dt: number, snap = false): void {
    const C = CONFIG.camera;
    const p = this.path;
    // On tall (portrait) screens, sit higher and look further down so the road fills the screen.
    const tall = THREE.MathUtils.clamp((1 - this.camera.aspect) / 0.55, 0, 1);
    const back = C.back - tall * 0.8;
    const height = C.height + tall * 2.6;
    const lookAhead = C.lookAhead - tall * 3;
    const lookHeight = C.lookHeight - tall * 1.6;
    const f = p.frameAt(playerD - back, this.f);
    const want = this.tmp.copy(f.pos).addScaledVector(f.up, height).addScaledVector(f.right, lateral * C.followLateral);
    const upWant = f.up.clone().lerp(new THREE.Vector3(0, 1, 0), 0.45).normalize();
    const la = p.frameAt(playerD + lookAhead, newFrame());
    const lookWant = la.pos.clone().addScaledVector(la.up, lookHeight).addScaledVector(la.right, lateral * C.followLateral * 0.5);

    if (!this.camInit || snap) {
      this.camPos.copy(want);
      this.camLook.copy(lookWant);
      this.camUp.copy(upWant);
      this.camInit = true;
    } else {
      const k = 1 - Math.exp(-dt * 9);
      this.camPos.lerp(want, k);
      this.camLook.lerp(lookWant, 1 - Math.exp(-dt * 7));
      this.camUp.lerp(upWant, 1 - Math.exp(-dt * 4)).normalize();
    }
    this.camera.position.copy(this.camPos);
    if (this.shake > 0.001) {
      const s = this.shake;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-dt * 10);
    }
    this.camera.up.copy(this.camUp);
    this.camera.lookAt(this.camLook);

    // Sky and sun follow the player so shadows stay sharp near the ball.
    this.sky.position.copy(this.camera.position);
    const player = p.frameAt(playerD, this.f).pos;
    this.sun.target.position.copy(player);
    this.sun.position.copy(player).add(new THREE.Vector3(10, 26, 8));

    this.scenery.update(playerD);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  resetScenery(): void {
    this.scenery.reset();
  }
}

function makeSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: SKY.top },
      horizon: { value: SKY.horizon },
      bottom: { value: SKY.bottom },
      sun: { value: SKY.sun },
      sunDir: { value: new THREE.Vector3(0.3, 0.12, -1).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom; uniform vec3 sun; uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 c = h > 0.0 ? mix(horizon, top, pow(min(1.0, h * 1.6), 0.7)) : mix(horizon, bottom, pow(min(1.0, -h * 2.2), 0.6));
        float s = max(0.0, dot(normalize(vDir), sunDir));
        c += sun * (pow(s, 40.0) * 0.9 + pow(s, 6.0) * 0.25);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

/** Floating crystals along both sides of the road. They give a sense of speed and depth. */
class Scenery {
  readonly mesh: THREE.InstancedMesh;
  private items: { d: number; lateral: number; height: number; scale: number; rot: THREE.Euler; spin: number }[] = [];
  private rng = new Rng(1234);
  private spacing = 5;
  private count = 70;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private time = 0;

  constructor(private path: TrackPath) {
    const geo = new THREE.OctahedronGeometry(1, 0);
    const mat = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.35, metalness: 0.1, emissive: 0x2a1f55, emissiveIntensity: 0.6 });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.count);
    this.mesh.frustumCulled = false;
    const palette = ['#ffffff', '#efe6ff', '#d9ccff', '#c6e8ff', '#ffe3f1'].map((c) => new THREE.Color(c));
    for (let i = 0; i < this.count; i++) this.mesh.setColorAt(i, palette[i % palette.length]);
    this.reset();
  }

  reset(): void {
    this.items = [];
    for (let i = 0; i < this.count; i++) this.items.push(this.spawn(-20 + i * this.spacing));
  }

  private spawn(d: number) {
    const r = this.rng;
    const side = r.chance(0.5) ? -1 : 1;
    const far = r.chance(0.5);
    return {
      d,
      lateral: side * (ROAD_HALF_WIDTH + (far ? 20 + r.next() * 40 : 4 + r.next() * 10)),
      height: far ? -22 + r.next() * 34 : -7 + r.next() * 5,
      scale: far ? 2 + r.next() * 5 : 0.3 + r.next() * 0.8,
      rot: new THREE.Euler(r.next() * 3, r.next() * 3, r.next() * 3),
      spin: (r.next() - 0.5) * 1.2,
    };
  }

  update(playerD: number): void {
    this.time += 1 / 60;
    const span = this.count * this.spacing;
    for (let i = 0; i < this.count; i++) {
      let it = this.items[i];
      if (it.d < playerD - 20) {
        it = this.items[i] = this.spawn(it.d + span);
      }
      this.path.pointAt(it.d, it.lateral, it.height, this.v);
      this.q.setFromEuler(new THREE.Euler(it.rot.x + this.time * it.spin, it.rot.y + this.time * it.spin * 0.7, it.rot.z));
      this.s.setScalar(it.scale);
      this.m.compose(this.v, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
