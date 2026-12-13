import type { ModelContext, Point } from "./scene-primitives";

import * as THREE from "three";
import { headPoint, heightAt } from "./avatar-skull";
import { smoothstep } from "./scene-primitives";

/** Hairline height by angular distance from the face's midline (in turns). */
const HAIRLINE: [number, number][] = [
  [0, 0.302],
  [0.08, 0.297],
  [0.125, 0.268],
  [0.165, 0.14],
  [0.195, 0.0],
  [0.215, -0.045],
  [0.235, 0.0],
  [0.262, 0.075],
  [0.295, 0.04],
  [0.33, -0.08],
  [0.4, -0.2],
  [0.5, -0.215],
];
function hairline(turn: number) {
  const distance = Math.abs(((((turn - 0.25 + 0.5) % 1) + 1) % 1) - 0.5);
  let index = 1;
  while (index < HAIRLINE.length - 1 && HAIRLINE[index][0] < distance)
    index += 1;
  const [from, low] = HAIRLINE[index - 1];
  const [to, high] = HAIRLINE[index];
  return THREE.MathUtils.lerp(low, high, smoothstep(from, to, distance));
}

const CENTRE = new THREE.Vector3(0, 0.02, -0.02);
const COMB = 0.38;
const base = new THREE.Vector3();
const outward = new THREE.Vector3();

/**
 * Swept-up top with shorter, faded sides. `turn` runs around the head and
 * `fall` from the crown (0) down to the hairline (1).
 */
function hairPoint(
  turn: number,
  fall: number,
  target: THREE.Vector3,
  lift = 0,
) {
  const edge = hairline(turn);
  const y = THREE.MathUtils.lerp(0.5, edge, fall ** 0.92);
  headPoint(heightAt(y), turn, base);
  outward.copy(base).sub(CENTRE).normalize();
  const above = base.y - edge;
  const rise = smoothstep(0, 0.03, above) ** 0.7;
  const top = smoothstep(0.19, 0.36, base.y);
  const forward = smoothstep(-0.3, 0.3, base.z);
  const part =
    Math.exp(-(((base.x - 0.2) / 0.02) ** 2)) * smoothstep(-0.25, 0.1, base.z);
  const short = 0.017 * rise * (0.45 + 0.55 * smoothstep(0, 0.13, above));
  const volume =
    top *
    rise *
    (0.02 + 0.085 * forward) *
    (1 + THREE.MathUtils.clamp(base.x, -0.3, 0.2) * 0.9) *
    (1 - 0.3 * part);
  // Comb lines run front to back, swung a little toward the far side.
  const across = base.x * Math.cos(COMB) - base.z * Math.sin(COMB);
  const strands =
    (1.4 +
      Math.sin(across * 150 + 2.4 * Math.sin(base.z * 7 + across * 11)) * 0.45 +
      Math.sin(across * 61 + 0.8 + Math.sin(base.z * 5)) * 0.5 +
      Math.sin(across * 23 + 2) * 0.45) *
    0.0058 *
    top *
    rise;
  const ridge = strands + lift;
  target
    .copy(base)
    .addScaledVector(outward, short + volume * 0.55 + ridge)
    .add(base.set(0, volume * 0.62, volume * 0.3 * forward));
  return { above, across, strands, top };
}

export function createHairModel(context: ModelContext) {
  const { geometry, material, mesh, taperedTube } = context;

  function strandTexture() {
    const size = 256;
    const pixels = new Uint8Array(size * size * 4);
    for (let x = 0; x < size; x += 1) {
      const seed = Math.sin(x * 127.1) * 43_758.5453;
      const column = seed - Math.floor(seed);
      for (let y = 0; y < size; y += 1) {
        const grain = Math.sin(x * 12.9898 + y * 78.233) * 43_758.5453;
        const value = Math.round(
          (0.45 + column * 0.45 + (grain - Math.floor(grain)) * 0.1) * 255,
        );
        pixels.set([value, value, value, 255], (y * size + x) * 4);
      }
    }
    const texture = new THREE.DataTexture(pixels, size, size);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    context.textures.add(texture);
    return texture;
  }

  function buildShell() {
    const turns = 256;
    const rows = 100;
    const vertices: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const point = new THREE.Vector3();
    const dark = new THREE.Color("#15161a");
    const glint = new THREE.Color("#33302f");
    const faded = new THREE.Color("#a5795f");
    const tint = new THREE.Color();
    for (let row = 0; row <= rows; row += 1) {
      for (let turn = 0; turn <= turns; turn += 1) {
        const info = hairPoint(turn / turns, row / rows, point);
        vertices.push(point.x, point.y, point.z);
        tint
          .copy(dark)
          .lerp(
            glint,
            THREE.MathUtils.clamp(info.strands / 0.016, 0, 1) * info.top * 0.8,
          )
          .lerp(
            faded,
            (1 - smoothstep(0, 0.085, info.above)) ** 1.5 * (1 - info.top),
          );
        colors.push(tint.r, tint.g, tint.b);
        // Streaks follow the comb on top and fall straight down the sides.
        uvs.push(
          THREE.MathUtils.lerp((turn / turns) * 9, info.across * 4.5, info.top),
          (row / rows) * 0.6,
        );
        if (row < rows && turn < turns) {
          const a = row * (turns + 1) + turn;
          const b = a + turns + 1;
          indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    }
    const shape = new THREE.BufferGeometry();
    shape.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(vertices, 3),
    );
    shape.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    shape.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    shape.setIndex(indices);
    shape.computeVertexNormals();
    // Weld the wrap-around seam's normals.
    const normals = shape.getAttribute("normal");
    for (let row = 0; row <= rows; row += 1) {
      const first = row * (turns + 1);
      const last = first + turns;
      const x = normals.getX(first) + normals.getX(last);
      const y = normals.getY(first) + normals.getY(last);
      const z = normals.getZ(first) + normals.getZ(last);
      const length = Math.hypot(x, y, z) || 1;
      normals.setXYZ(first, x / length, y / length, z / length);
      normals.setXYZ(last, x / length, y / length, z / length);
    }
    return shape;
  }

  function buildHair(head: THREE.Group) {
    const streaks = strandTexture();
    const surface = material("#ffffff", {
      bumpMap: streaks,
      bumpScale: 0.003,
      clearcoat: 0,
      roughness: 0.66,
      sheen: 0.25,
      sheenColor: "#6f6a78",
      sheenRoughness: 0.35,
      vertexColors: true,
    });
    mesh(head, geometry("swept-hair", buildShell), surface);
    // Separate locks along the front edge break the silhouette of the shell.
    const lock = material("#1b1b1f", {
      clearcoat: 0,
      roughness: 0.6,
      sheen: 0.3,
      sheenColor: "#7a7482",
      sheenRoughness: 0.3,
    });
    const point = new THREE.Vector3();
    for (let index = 0; index < 26; index += 1) {
      const start = 0.125 + (index / 25) * 0.25 + Math.sin(index * 5.1) * 0.004;
      const drift = (0.25 - start) * 0.25 + Math.sin(index * 2.3) * 0.012;
      const points: Point[] = [];
      for (let step = 0; step <= 9; step += 1) {
        const t = step / 9;
        hairPoint(
          start + drift * t,
          THREE.MathUtils.lerp(0.985, 0.2 + (index % 3) * 0.06, t),
          point,
          0.004 + Math.sin(t * Math.PI) * (0.004 + (index % 4) * 0.0015),
        );
        points.push(point.toArray() as Point);
      }
      const strand = mesh(
        head,
        taperedTube(
          `hair-lock-${index}`,
          points,
          [0.004, 0.0085 + (index % 3) * 0.0015, 0.007, 0.002],
          0.55,
          14,
          8,
        ),
        lock,
      );
      strand.castShadow = false;
    }
  }

  return { buildHair };
}
