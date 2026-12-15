import * as THREE from 'three';

// Modelled scopes. Each scoped gun has a glass lens disc in its eyepiece. While
// you look through it, the world is rendered again into a small texture at the
// scope's magnification and drawn on the lens with that scope's reticle, so the
// gun and the room stay visible around it (no black ring).

const RETICLES = { duplex: 0, post: 1, chevron: 2, circle: 3, pinpoint: 4 };

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// p runs -1..1 across the lens. Each reticle builds an "ink" mask (black lines)
// and a "glow" mask (illuminated parts), anti-aliased with fwidth.
const fragmentShader = /* glsl */ `
uniform sampler2D map;
uniform float live;
uniform int reticle;
uniform vec3 tint;
varying vec2 vUv;

float aa;
// 1 inside a band of half-width w around 0.
float band(float d, float w) { return 1.0 - smoothstep(w - aa, w + aa, d); }
// 1 where a >= from (and <= to).
float range(float a, float from, float to) {
  return smoothstep(from - aa, from + aa, a) * (1.0 - smoothstep(to - aa, to + aa, a));
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  aa = fwidth(r) * 0.9;
  vec3 c;
  if (live > 0.5) {
    c = texture2D(map, vUv).rgb * tint;
  } else {
    // Unlit glass: dark blue with a soft highlight.
    c = mix(vec3(0.02, 0.05, 0.09), vec3(0.18, 0.32, 0.45), smoothstep(0.9, -0.6, p.x + p.y) * 0.6);
  }

  float ink = 0.0;
  float glow = 0.0;
  vec3 glowColor = vec3(1.0);
  if (live > 0.5) {
    float ax = abs(p.x), ay = abs(p.y);
    if (reticle == 0) {
      // Duplex: thick outer posts, thin centre cross, mil-dots.
      ink = max(ink, band(ax, 0.0035) * range(ay, 0.0, 0.42));
      ink = max(ink, band(ay, 0.0035) * range(ax, 0.0, 0.42));
      ink = max(ink, band(ax, 0.022) * range(ay, 0.42, 2.0));
      ink = max(ink, band(ay, 0.022) * range(ax, 0.42, 2.0));
      vec2 qx = vec2(p.x - floor(p.x / 0.1 + 0.5) * 0.1, p.y);
      vec2 qy = vec2(p.x, p.y - floor(p.y / 0.1 + 0.5) * 0.1);
      ink = max(ink, band(length(qx), 0.011) * range(ax, 0.05, 0.36));
      ink = max(ink, band(length(qy), 0.011) * range(ay, 0.05, 0.36));
    } else if (reticle == 1) {
      // Post: heavy side posts and a pointed bottom post up to the aim point.
      ink = max(ink, band(ay, 0.024) * range(ax, 0.11, 2.0));
      float w = min(0.032, max(0.0, -p.y) * 0.16);
      ink = max(ink, band(ax, w) * step(p.y, 0.0));
    } else if (reticle == 2) {
      // Chevron: an illuminated red ^ with its tip on the aim point, and
      // drop marks below for longer shots.
      glowColor = vec3(2.2, 0.25, 0.15);
      float d = abs(p.y + ax * 1.1) * 0.67;
      glow = max(glow, band(d, 0.009) * range(ax, 0.0, 0.085));
      glow = max(glow, band(ax, 0.0035) * range(-p.y, 0.16, 0.5));
      glow = max(glow, band(abs(p.y + 0.24), 0.0035) * range(ax, 0.0, 0.06));
      glow = max(glow, band(abs(p.y + 0.34), 0.0035) * range(ax, 0.0, 0.045));
      glow = max(glow, band(abs(p.y + 0.44), 0.0035) * range(ax, 0.0, 0.03));
    } else if (reticle == 4) {
      // Pinpoint: hairlines that stop short of a tiny red dot.
      glowColor = vec3(2.4, 0.2, 0.2);
      glow = max(glow, band(r, 0.009));
      ink = max(ink, band(ax, 0.0025) * range(ay, 0.05, 2.0));
      ink = max(ink, band(ay, 0.0025) * range(ax, 0.05, 2.0));
      ink = max(ink, band(abs(r - 0.3), 0.0025));
    } else {
      // Circle-dot: a cyan ring and dot, paint-drop ticks, and fine black
      // lines out to the edge.
      glowColor = vec3(0.3, 1.9, 2.1);
      glow = max(glow, band(abs(r - 0.2), 0.005));
      glow = max(glow, band(r, 0.016));
      glow = max(glow, band(abs(p.y + 0.08), 0.004) * range(ax, 0.0, 0.03));
      glow = max(glow, band(abs(p.y + 0.13), 0.004) * range(ax, 0.0, 0.022));
      ink = max(ink, band(ax, 0.003) * range(ay, 0.27, 2.0));
      ink = max(ink, band(ay, 0.003) * range(ax, 0.27, 2.0));
    }
  }
  c = mix(c, vec3(0.01), ink);
  c = mix(c, glowColor, glow);
  // The scope's edge shadow, and a thin bright rim where the glass meets it.
  c *= 1.0 - smoothstep(0.8, 1.0, r) * 0.92;
  c += vec3(0.25, 0.35, 0.45) * band(abs(r - 0.965), 0.012) * 0.5;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const brass = new THREE.MeshStandardMaterial({ color: '#b08a3c', roughness: 0.35, side: THREE.DoubleSide });
const rubber = new THREE.MeshStandardMaterial({ color: '#303139', roughness: 0.75, side: THREE.DoubleSide });

/**
 * The eyepiece for a scope, in model units, facing -X (the eye): the lens
 * disc, the cup it sits in, a rubber eyecup and the housing behind it. Made
 * here rather than in the model because it's seen from a few centimetres
 * away, where the exported mesh is too coarse.
 */
export function makeEyepiece(radius, { reticle, tint = [0.93, 0.98, 1], brass: old = false }, map) {
  const group = new THREE.Group();
  const lens = makeLens(radius, reticle, tint, map);
  const casing = old ? brass : rubber;
  group.add(lens);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.14, 48, 1, true), rubber);
  cup.rotation.z = Math.PI / 2;
  cup.position.x = -0.07;
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.075, radius + 0.075, 0.44, 48, 1, true), casing);
  housing.rotation.z = Math.PI / 2;
  housing.position.x = 0.08;
  const eyecup = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.03, 0.045, 12, 48), casing);
  eyecup.rotation.y = Math.PI / 2;
  eyecup.position.x = -0.14;
  group.add(cup, housing, eyecup);
  group.userData.lens = lens;
  return group;
}

/** The lens disc: radius in model units, facing -X (the eye). */
function makeLens(radius, reticle, tint, map) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: map },
      live: { value: 0 },
      reticle: { value: RETICLES[reticle] ?? 0 },
      tint: { value: new THREE.Vector3(...tint) },
    },
    vertexShader,
    fragmentShader,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), material);
  mesh.rotation.y = -Math.PI / 2;
  return mesh;
}

/** Renders the world through a scope: a square view at a narrow field of view. */
export class ScopeView {
  constructor() {
    this.target = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType });
    this.camera = new THREE.PerspectiveCamera(10, 1, 0.1, 400);
  }

  /**
   * lensTan: the lens's radius as tan(angle) from the main camera; mag: the
   * magnification; px: the lens's size on screen in pixels (sets the texture size).
   */
  render(renderer, scene, mainCam, lensTan, mag, px) {
    const size = THREE.MathUtils.clamp(Math.ceil(px / 64) * 64, 256, 1024);
    if (size !== this.target.width) this.target.setSize(size, size);
    const cam = this.camera;
    cam.position.copy(mainCam.position);
    cam.quaternion.copy(mainCam.quaternion);
    cam.near = mainCam.near;
    cam.far = mainCam.far;
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(lensTan / mag));
    cam.updateProjectionMatrix();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
  }
}
