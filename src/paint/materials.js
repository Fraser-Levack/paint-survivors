import { THEIRS, YOURS } from '../paintColor.js';

// Paint is stored the same way everywhere (texture texel or mesh vertex):
//   x = wet volume (still flowing)   y = dried thickness
//   z = wet paint team (0 player, 1 enemy)   w = dried paint team
// The shaders below threshold the total thickness into a crisp, blobby edge,
// shade wet paint glossy, and bump the surface normal by the paint's height.

export const PAINT_MAX = 2.0; // largest thickness stored (mesh attribute is normalised by this)

const COMMON = /* glsl */ `
#define PAINT_EDGE 0.14
uniform vec3 uPaintA;
uniform vec3 uPaintB;
float pHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float pNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(pHash(i), pHash(i + vec3(1, 0, 0)), f.x), mix(pHash(i + vec3(0, 1, 0)), pHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(pHash(i + vec3(0, 0, 1)), pHash(i + vec3(1, 0, 1)), f.x), mix(pHash(i + vec3(0, 1, 1)), pHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
vec3 paintColour(float team, float h) {
  // Thick pools read a touch deeper.
  return mix(uPaintA, uPaintB, team) * (0.86 + 0.14 * smoothstep(1.3, 0.3, h));
}
`;

const ROUGHNESS = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, mix(0.5, 0.07, pWet), pCover);
`;

/** Floors and walls: paint lives in a render target sampled at the base map's UVs. */
export function applySurfacePaint(material, uniforms) {
  material.customProgramCacheKey = () => 'paint-surface';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uPaintA: { value: YOURS }, uPaintB: { value: THEIRS } });
    // The base map repeats, so paint gets its own (0..1 across the face) UVs.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPaintUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaintUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
#define PAINT_HEIGHT 0.012
uniform sampler2D uPaint;
uniform vec2 uPaintTexel;
uniform vec2 uPaintSize;
uniform vec3 uPaintAxisV;
varying vec2 vPaintUv;
float paintH(vec2 uv) { vec4 s = texture2D(uPaint, uv); return s.r + s.g; }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
vec4 pS = texture2D(uPaint, vPaintUv);
float pH = pS.r + pS.g;
float pWet = smoothstep(0.0, 0.2, pS.r);
float pTeam = mix(pS.a, pS.b, smoothstep(0.01, 0.1, pS.r));
float pAA = fwidth(pH) + 1e-3;
float pCover = smoothstep(PAINT_EDGE - pAA, PAINT_EDGE + pAA, pH);
diffuseColor.rgb = mix(diffuseColor.rgb, paintColour(pTeam, pH), pCover);`,
      )
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
#ifdef PAINT_GLASS
  // Glass shows the room behind it, more of a sheen at a glancing angle, and paint.
  float pRimlight = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
  diffuseColor.a = mix(min(0.75, diffuseColor.a + 0.45 * pRimlight), 1.0, pCover);
#endif
{
  vec2 t = uPaintTexel;
  float hL = paintH(vPaintUv - vec2(t.x, 0.0));
  float hR = paintH(vPaintUv + vec2(t.x, 0.0));
  float hD = paintH(vPaintUv - vec2(0.0, t.y));
  float hU = paintH(vPaintUv + vec2(0.0, t.y));
  vec2 slope = vec2(hR - hL, hU - hD) / (2.0 * t * uPaintSize) * PAINT_HEIGHT;
  vec3 tV = normalize((viewMatrix * vec4(uPaintAxisV, 0.0)).xyz);
  vec3 tU = cross(tV, normal); // (turns with the wall on curved ones)
  normal = normalize(normal - tU * slope.x - tV * slope.y);
}`,
      );
  };
}

/**
 * Props, enemies and pickups: paint lives in a per-vertex 'paint' attribute.
 * `glow` is how brightly neon parts (the 'glow' attribute) shine, 0 for not at all.
 */
export function applyMeshPaint(material, glow = 0) {
  material.customProgramCacheKey = () => `paint-mesh-${glow}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPaintA = { value: YOURS };
    shader.uniforms.uPaintB = { value: THEIRS };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 paint;
varying vec4 vPaint;
varying vec3 vPaintPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vPaint = paint;
vPaintPos = position;`,
      );
    if (glow) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vGlow;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
// (Models' colours aren't converted from sRGB, which washes lights out, so convert here.)
float lit = vGlow * (1.0 - pCover);
totalEmissiveRadiance += pow(vColor.rgb, vec3(2.2)) * (${glow.toFixed(2)} * lit);
diffuseColor.rgb *= 1.0 - 0.85 * lit;`,
        );
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${COMMON}
#define PAINT_HEIGHT 0.005
#define PAINT_MAX ${PAINT_MAX.toFixed(1)}
varying vec4 vPaint;
varying vec3 vPaintPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float pWetV = vPaint.r * PAINT_MAX;
float pH = (vPaint.r + vPaint.g) * PAINT_MAX;
// Object-space noise roughens the edge so it doesn't follow the triangles.
float pN = pNoise(vPaintPos * 2.6);
float pHn = pH + (pN - 0.5) * 0.45 * smoothstep(0.0, 0.2, pH);
float pWet = smoothstep(0.0, 0.2, pWetV);
float pTeam = mix(vPaint.a, vPaint.b, smoothstep(0.01, 0.1, pWetV));
float pAA = fwidth(pHn) + 1e-3;
float pCover = smoothstep(PAINT_EDGE - pAA, PAINT_EDGE + pAA, pHn);
// A slightly darker rim reads as the edge of a thick film.
float pRim = mix(0.78, 1.0, smoothstep(PAINT_EDGE, PAINT_EDGE + 0.2, pHn));
diffuseColor.rgb = mix(diffuseColor.rgb, paintColour(pTeam, pH) * pRim, pCover);`,
      )
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  // Gentle ripples in wet paint, bumped from the (smooth) noise. Paint height
  // itself is only linear per triangle, so bumping by it would show facets.
  float hb = (pNoise(vPaintPos * 9.0) + pN * 2.0) * pCover * (0.4 + pWet);
  vec3 sx = dFdx(-vViewPosition);
  vec3 sy = dFdy(-vViewPosition);
  vec3 R1 = cross(sy, normal);
  vec3 R2 = cross(normal, sx);
  float det = dot(sx, R1);
  if (abs(det) > 1e-12) {
    vec3 grad = (dFdx(hb) * R1 + dFdy(hb) * R2) / det;
    normal = normalize(normal - grad * PAINT_HEIGHT);
  }
}`,
      );
  };
}
