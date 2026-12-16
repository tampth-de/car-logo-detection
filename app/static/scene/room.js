import * as THREE from 'three';

export const RADIUS = 12;
export const CEILING = 7.6;
export const WALL_FOOT = 0.62;
export const TILE_HEIGHT = 1.2;
export const ROWS = 5;
export const COLUMNS = 41;
export const FULL_TURN = Math.PI * 2;
export const TILE_ANGLE = FULL_TURN / COLUMNS;

export const shared = {
  uAtlas: { value: null },
  uGrid: { value: new THREE.Vector2(16, 13) },
  uHeat: { value: null },
  uSpin: { value: 0 },
  uLit: { value: 0 },
  uReveal: { value: 0 },
  uRing: { value: 1 },
  uBlur: { value: 0 },
  uHalf: { value: new THREE.Vector2(0.86, 2) },
  uCar: { value: 1 },
};

const GLSL = `
uniform sampler2D uAtlas, uHeat;
uniform vec2 uGrid, uHalf;
uniform float uSpin, uLit, uReveal, uRing, uBlur, uCar;
const float RADIUS = ${RADIUS.toFixed(1)};
const float CEILING = ${CEILING.toFixed(1)};
const float WALL_FOOT = ${WALL_FOOT.toFixed(2)};
const float TILE_HEIGHT = ${TILE_HEIGHT.toFixed(2)};
const float TILE_ANGLE = ${TILE_ANGLE.toFixed(6)};
const float TAU = 6.2831853;

vec3 tilePhoto(vec2 slot, vec2 q, float lod) {
  return textureLod(uAtlas, (slot + 1. - q) / uGrid, lod).rgb;
}

vec3 wall(vec3 p, float soft) {
  float u = (atan(p.x, p.z) + uSpin) / TILE_ANGLE, v = (p.y - WALL_FOOT) / TILE_HEIGHT;
  vec3 back = vec3(.010, .0105, .012);
  float s = soft + .02, lo = abs(p.y - .30), hi = abs(p.y - (WALL_FOOT + TILE_HEIGHT * 5. + .28));
  float foot = .030 / (s + .03) * exp(-lo * lo / (2. * s * s)) * 1.3 + .045 * exp(-lo * 4.5);
  float top = .03 / (s + .03) * exp(-hi * hi / (2. * s * s)) * 2.2 + .12 * exp(-hi * 2.4);
  vec3 cove = vec3(1., .60, .06) * foot + vec3(1., .96, .90) * top;
  back += cove * uLit;
  if (v < 0. || v >= 5.) return back;
  vec2 cell = floor(vec2(u, v)), f = fract(vec2(u, v));
  int col = int(mod(cell.x + .5, 41.)), row = 4 - int(cell.y);
  vec4 heat = texelFetch(uHeat, ivec2(col, row), 0);
  vec2 size = vec2(TILE_ANGLE * RADIUS, TILE_HEIGHT), d2 = abs(f - .5) * size - size * .5 + .075;
  float d = length(max(d2, 0.)) + min(max(d2.x, d2.y), 0.) - .04, aa = .006 + soft;
  float inside = 1. - smoothstep(-aa, aa, d);
  float lod = log2(max((soft + .0015) * 150., .7)) + uBlur * 2.5;
  vec2 q = clamp((f - .5) * 1.10 + .5, .012, .988);
  float id = heat.a;
  vec2 slot = vec2(mod(id, uGrid.x), floor(id / uGrid.x));
  vec3 t = tilePhoto(slot, q, min(lod, 4.5));
  if (uBlur > .02) {
    vec3 trail = t;
    for (float k = -1.; k < 2.; k++) {
      trail += tilePhoto(slot, vec2(clamp(q.x + k * uBlur * .22, .01, .99), q.y), min(lod, 5.));
    }
    t = mix(t, trail * .25, min(1., uBlur * 3.));
  }
  t *= heat.b;
  float gray = dot(t, vec3(.25, .62, .13));
  vec3 c = mix(vec3(gray) * vec3(.94, .98, 1.06) * .17, t * 1.02, heat.r);
  float far = abs(mod(atan(p.x, -p.z) + 3.14159, TAU) - 3.14159), on = smoothstep(0., .5, uReveal - far);
  c *= on;
  float frame = (1. - smoothstep(.014 + aa, .034 + aa * 1.5, abs(d + .004))) * heat.g;
  vec3 res = mix(back, c, inside) + vec3(1., .66, .07) * frame * 2.4 * on;
  res += vec3(1., .62, .08) * heat.g * exp(-max(d, 0.) * 9.) * (1. - inside) * .35;
  return res;
}

vec3 ceiling(vec2 p, float soft) {
  float r = length(p), s = soft + .045;
  float a = exp(-pow((r - 2.7) / s, 2.)) * .085 / s, b = exp(-pow((r - 5.4) / s, 2.)) * .05 / s;
  float center = (1. - smoothstep(.9 - s, .9 + s, r)) * 2.;
  return vec3(1., .97, .93) * (a * 7. + b * 3.2 + center) * uLit * uRing + vec3(.012);
}

vec3 room(vec3 o, vec3 d, float soft) {
  float a = max(dot(d.xz, d.xz), 1e-4), b = dot(o.xz, d.xz), c = dot(o.xz, o.xz) - RADIUS * RADIUS;
  float t = (-b + sqrt(max(b * b - a * c, 0.))) / a;
  vec3 p = o + d * t;
  if (p.y > CEILING) {
    t = (CEILING - o.y) / d.y;
    p = o + d * t;
    return ceiling(p.xz, soft + t * .004);
  }
  if (p.y < 0.) return vec3(.012, .012, .014);
  return wall(p, soft + t * .002);
}
`;

const VERTEX_SHADER = `
varying vec3 vP;
void main() {
  vP = (modelMatrix * vec4(position, 1.)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}`;

const roomMaterial = (fragmentMain, options) =>
  new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: VERTEX_SHADER,
    fragmentShader: `${GLSL}
varying vec3 vP;
${fragmentMain}`,
    ...options,
  });

const FINISH = `
#include <tonemapping_fragment>
#include <colorspace_fragment>`;

const WALL = `
void main() {
  gl_FragColor = vec4(wall(vP, length(fwidth(vP)) * .45), 1.);
  ${FINISH}
}`;

const CEILING_LIGHTS = `
void main() {
  gl_FragColor = vec4(ceiling(vP.xz, length(fwidth(vP)) * .4), 1.);
  ${FINISH}
}`;

const FLOOR = `
float ring(float r, float at, float w, float aa) {
  return 1. - smoothstep(w, w + aa, abs(r - at));
}

void main() {
  vec3 p = vP;
  float r = length(p.xz), px = length(fwidth(p)) * .5, ang = atan(p.x, p.z);
  float disc = 1. - smoothstep(2.90, 2.90 + px + .004, r);
  vec3 c = mix(vec3(.019, .020, .023), vec3(.034, .035, .039), disc);
  c *= .92 + .08 * sin(r * 210.) * disc * (1. - smoothstep(.002, .012, px));
  float pool = exp(-r * r / 11.);
  c += vec3(.050, .048, .045) * pool * (.7 + .3 * disc);
  c *= uLit;
  vec2 d = abs(p.xz) - uHalf;
  float box = length(max(d, 0.)) + min(max(d.x, d.y), 0.), shade = mix(1., smoothstep(-.34, .80, box), uCar);
  c *= mix(.05, 1., shade);
  vec3 v = normalize(p - cameraPosition), rf = reflect(v, vec3(0., 1., 0.));
  float fr = .045 + .955 * pow(1. - max(-v.y, 0.), 5.);
  c += min(room(p, rf, .05 + (1. - disc) * .03 + px), vec3(4.)) * fr * mix(1.25, .85, disc) * mix(.25, 1., shade);
  float led = ring(r, 2.975, .016, px + .004), run = .75 + .25 * sin(ang * 2. - uSpin * 14.);
  c += vec3(1., .64, .07) * (led * 3.0 + .085 * exp(-abs(r - 2.975) * 5.5)) * uRing * uLit * mix(1., run, clamp(uBlur * 4., 0., 1.));
  c += vec3(.5) * ring(r, 2.90, .006, px) * .10 * uLit;
  float edge = smoothstep(RADIUS - 1.6, RADIUS, r);
  c *= 1. - edge * .4;
  float mirror = clamp(fr * 1.7 + .13, 0., .78);
  gl_FragColor = vec4(c, 1. - mirror);
  ${FINISH}
}`;

export function addRoom(scene) {
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(RADIUS, RADIUS, CEILING, 128, 1, true).translate(0, CEILING / 2, 0),
    roomMaterial(WALL, { side: THREE.BackSide }),
  );
  const ceiling = new THREE.Mesh(
    new THREE.CircleGeometry(RADIUS, 64).rotateX(Math.PI / 2).translate(0, CEILING, 0),
    roomMaterial(CEILING_LIGHTS, { side: THREE.DoubleSide }),
  );
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(RADIUS, 96).rotateX(-Math.PI / 2),
    roomMaterial(FLOOR, {
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  floor.renderOrder = 1;
  scene.add(wall, ceiling, floor);
}

export function reflectRoom(material, { gain, soft, f0 = 0.04 }) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoom;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvRoom = (modelMatrix * vec4(transformed, 1.)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL}\nvarying vec3 vRoom;`)
      .replace(
        '#include <opaque_fragment>',
        `
      {
        vec3 o = vRoom, look = normalize(vRoom - cameraPosition);
        vec3 nn = inverseTransformDirection(normalize(nonPerturbedNormal), viewMatrix);
        if (o.y < 0.) {
          o.y = -o.y;
          nn.y = -nn.y;
          look.y = -look.y;
        }
        vec3 bounce = reflect(look, nn);
        float fr = ${f0.toFixed(3)} + ${(1 - f0).toFixed(3)} * pow(1. - clamp(dot(-look, nn), 0., 1.), 5.);
        float spread = ${soft.toFixed(3)} + min(length(fwidth(bounce)) * RADIUS * .5, 1.2);
        vec3 seen = min(room(o, bounce, spread), vec3(5.));
        outgoingLight += seen * fr * ${gain.toFixed(2)};
        #ifdef CLEAR_GLASS
          diffuseColor.a = clamp(diffuseColor.a + dot(seen, vec3(.3)) * fr, 0., 1.);
        #endif
      }
      #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `room${gain}${soft}${f0}`;
}

export function studioLight(renderer) {
  const studio = new THREE.Scene();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const addPanel = (color, strength, position, size) => {
    const glow = new THREE.Color(color).multiplyScalar(strength);
    const panel = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: glow, side: THREE.DoubleSide }));
    panel.position.set(...position);
    panel.scale.set(...size);
    studio.add(panel);
  };
  addPanel('#0f1013', 1, [0, 0, 0], [40, 24, 40]);
  addPanel('#141416', 1, [0, -3, 0], [40, 0.1, 40]);
  addPanel('#fff8ee', 3, [0, 9, 0], [11, 0.1, 11]);
  addPanel('#dfe6f2', 0.55, [-13, 3.5, 0], [0.1, 5, 24]);
  addPanel('#dfe6f2', 0.55, [13, 3.5, 0], [0.1, 5, 24]);
  addPanel('#eef2fb', 0.8, [0, 3.5, 15], [18, 5, 0.1]);
  addPanel('#eef2fb', 0.45, [0, 3.5, -15], [18, 5, 0.1]);

  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(studio, 0.03);
  generator.dispose();
  box.dispose();
  for (const panel of studio.children) panel.material.dispose();
  return texture;
}

export function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const pen = canvas.getContext('2d');
  const halo = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
  halo.addColorStop(0, 'rgba(255,255,255,1)');
  halo.addColorStop(0.12, 'rgba(255,255,255,.55)');
  halo.addColorStop(0.4, 'rgba(255,255,255,.12)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  pen.fillStyle = halo;
  pen.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}
