import type { ModelContext, Point } from "./scene-primitives";

import * as THREE from "three";
import { MarchingCubes } from "three/addons/objects/MarchingCubes.js";
import { createHairModel } from "./avatar-hair";
import { smoothstep } from "./scene-primitives";

/** Scene units per head height; the head is authored chin -0.5 to crown 0.5. */
export const HEAD_SIZE = 0.43;

/** Skull rings from chin to crown: y, half width, front depth, back depth, centre z. */
const SKULL: [number, number, number, number, number][] = [
  [-0.475, 0.0, 0.0, 0.0, 0.15],
  [-0.467, 0.09, 0.09, 0.06, 0.15],
  [-0.44, 0.172, 0.18, 0.12, 0.13],
  [-0.382, 0.238, 0.252, 0.19, 0.095],
  [-0.3, 0.282, 0.305, 0.27, 0.055],
  [-0.18, 0.312, 0.345, 0.34, 0.025],
  [-0.04, 0.326, 0.365, 0.395, 0.005],
  [0.1, 0.336, 0.365, 0.425, -0.005],
  [0.24, 0.322, 0.34, 0.415, -0.015],
  [0.36, 0.275, 0.285, 0.36, -0.025],
  [0.445, 0.195, 0.2, 0.26, -0.03],
  [0.49, 0.095, 0.1, 0.13, -0.03],
  [0.5, 0.0, 0.0, 0.0, -0.03],
];
const SQUARENESS = 0.86;
const frontCurve = new THREE.CatmullRomCurve3(
  SKULL.map(([y, width, front]) => new THREE.Vector3(width, y, front)),
);
const backCurve = new THREE.CatmullRomCurve3(
  SKULL.map(([y, , , back, centre]) => new THREE.Vector3(back, y, centre)),
);
const bump = (
  x: number,
  y: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
) => Math.exp(-(((x - cx) / rx) ** 2) - ((y - cy) / ry) ** 2);
/** 1 below `low`, easing to 0 at `high`. */
const fade = (low: number, high: number, value: number) =>
  1 - smoothstep(low, high, value);
/** The mouth seam lifts toward the corners: a calm, closed smile. */
const mouthLine = (x: number) => -0.318 + 1.25 * x * x;

/** Forward relief of the face over the bare skull, in head units. */
function faceRelief(x: number, y: number) {
  const side = Math.abs(x);
  let relief = 0.014 * bump(side, y, 0.13, 0.098, 0.11, 0.034);
  relief += 0.006 * bump(x, y, 0, 0.09, 0.05, 0.04);
  relief -= 0.036 * bump(side, y, 0.135, 0.012, 0.076, 0.05);
  // Nose: a ridge that widens and rises to the tip, then the wings.
  const along = THREE.MathUtils.clamp((0.06 - y) / 0.23, 0, 1);
  const ridge =
    (0.007 + 0.07 * along ** 1.5) *
    Math.exp(-((x / (0.02 + 0.017 * along)) ** 2));
  relief += ridge * fade(0.03, 0.1, y) * smoothstep(-0.212, -0.182, y);
  relief += 0.022 * bump(x, y, 0, -0.166, 0.036, 0.032);
  relief += 0.026 * bump(side, y, 0.046, -0.186, 0.024, 0.023);
  // Muzzle, philtrum and lips.
  relief += 0.006 * bump(x, y, 0, -0.275, 0.1, 0.06);
  relief -= 0.004 * bump(x, y, 0, -0.25, 0.011, 0.028);
  const seam = mouthLine(x);
  const upper =
    fade(0.045, 0.098, side) * (1 - 0.22 * bump(x, 0, 0, 0, 0.014, 1));
  relief += 0.011 * upper * Math.exp(-(((y - seam - 0.019) / 0.015) ** 2));
  relief +=
    0.014 *
    fade(0.035, 0.085, side) *
    Math.exp(-(((y - seam + 0.024) / 0.019) ** 2));
  relief -=
    0.009 * fade(0.075, 0.108, side) * Math.exp(-(((y - seam) / 0.0075) ** 2));
  relief -= 0.006 * bump(side, y, 0.1, mouthLine(0.1) + 0.004, 0.015, 0.016);
  relief -= 0.008 * bump(x, y, 0, -0.378, 0.075, 0.02);
  relief += 0.014 * bump(x, y, 0, -0.43, 0.075, 0.036);
  relief += 0.012 * bump(side, y, 0.175, -0.165, 0.09, 0.08);
  return relief;
}

/** A point on the head: `turn` runs around it, 0.25 is the face's midline. */
export function headPoint(height: number, turn: number, target: THREE.Vector3) {
  const front = frontCurve.getPoint(height);
  const back = backCurve.getPoint(height);
  const angle = turn * Math.PI * 2;
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const x = Math.sign(cosine) * Math.abs(cosine) ** SQUARENESS * front.x;
  const depth = sine >= 0 ? front.z : back.x;
  const z = back.z + Math.sign(sine) * Math.abs(sine) ** SQUARENESS * depth;
  const facing = smoothstep(0.02, 0.5, sine);
  return target.set(x, front.y, z + faceRelief(x, front.y) * facing);
}

const probe = new THREE.Vector3();
const HEIGHTS = Array.from(
  { length: 1025 },
  (_, index) => frontCurve.getPoint(index / 1024).y,
);
/** Skull parameter whose ring sits at head-space `y`. */
export function heightAt(y: number) {
  let low = 0;
  let high = 1024;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (HEIGHTS[middle] < y) low = middle;
    else high = middle;
  }
  const span = HEIGHTS[high] - HEIGHTS[low];
  return (low + (span > 0 ? (y - HEIGHTS[low]) / span : 0)) / 1024;
}
/** Half width of the bare skull at head-space `y`. */
export const skullWidth = (y: number) => frontCurve.getPoint(heightAt(y)).x;
/** Depth of the face surface in front of head-space (x, y). */
export function faceZ(x: number, y: number) {
  const height = heightAt(y);
  const front = frontCurve.getPoint(height);
  const ratio = THREE.MathUtils.clamp(Math.abs(x) / front.x, 0, 0.999);
  const cosine = ratio ** (1 / SQUARENESS);
  const turn = Math.acos(Math.sign(x || 1) * cosine) / (Math.PI * 2);
  return headPoint(height, turn, probe).z;
}

/** Polar reach of the open upper lid; the blink swings it further down. */
const LID_OPEN = 1.1;
const SKIN = new THREE.Color("#dfab8c");
const LIP = new THREE.Color("#c2776a");
/** Multiplied into the skin: lips, warm cheeks and the creases light misses. */
function faceTint(x: number, y: number, z: number, target: THREE.Color) {
  const side = Math.abs(x);
  const front = smoothstep(0.05, 0.2, z);
  const seam = mouthLine(x);
  const lipSpan = fade(0.06, 0.098, side);
  const lips =
    lipSpan *
    front *
    smoothstep(seam - 0.05, seam - 0.03, y) *
    (1 - smoothstep(seam + 0.026, seam + 0.04, y));
  const blush = bump(side, y, 0.18, -0.14, 0.085, 0.065) * front;
  const noseTip = bump(x, y, 0, -0.165, 0.045, 0.04) * front;
  const shade =
    0.16 * bump(side, y, 0.135, 0.03, 0.085, 0.045) +
    0.34 * bump(x, y, 0, -0.222, 0.06, 0.012) +
    0.5 * bump(side, y, 0.034, -0.209, 0.017, 0.009) +
    0.45 * lipSpan * Math.exp(-(((y - seam) / 0.006) ** 2)) +
    0.12 * bump(x, y, 0, -0.385, 0.08, 0.018) +
    0.1 * bump(side, y, 0.085, -0.2, 0.02, 0.06);
  const under = fade(-0.5, -0.4, y) * 0.16;
  target.setRGB(
    1,
    1 - blush * 0.1 - noseTip * 0.05,
    1 - blush * 0.12 - noseTip * 0.06,
  );
  target.lerp(
    LIP.clone().multiply(new THREE.Color(1 / SKIN.r, 1 / SKIN.g, 1 / SKIN.b)),
    lips * 0.7,
  );
  return target.multiplyScalar(1 - Math.min(0.6, shade * front) - under);
}

export function createHeadModel(context: ModelContext) {
  const { geometry, material, mesh, ellipsoid, rod, curve, taperedTube, loft } =
    context;
  const { hair, earbudWhite, earbudVent, glasses } = context.surfaces;
  const blinkingEyes: { lid: THREE.Object3D }[] = [];
  const skin = material(`#${SKIN.getHexString()}`, {
    bumpMap: context.surfaces.skin.bumpMap,
    bumpScale: 0.0006,
    clearcoat: 0,
    roughness: 0.62,
    sheen: 0.25,
    sheenColor: "#ffb199",
    sheenRoughness: 0.6,
    vertexColors: true,
  });
  const plainSkin = context.surfaces.skin;
  const lidEdge = material("#3a2a25", { clearcoat: 0, roughness: 0.8 });

  function buildFace() {
    const rows = 160;
    const turns = 184;
    const vertices: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const point = new THREE.Vector3();
    const tint = new THREE.Color();
    for (let row = 0; row <= rows; row += 1) {
      // Denser rings through the face than over the crown.
      const height = row / rows;
      for (let turn = 0; turn < turns; turn += 1) {
        headPoint(height, turn / turns, point);
        vertices.push(point.x, point.y, point.z);
        faceTint(point.x, point.y, point.z, tint);
        colors.push(tint.r, tint.g, tint.b);
        uvs.push((turn / turns) * 6, height * 5);
        if (row < rows) {
          const next = (turn + 1) % turns;
          const a = row * turns + turn;
          const b = row * turns + next;
          indices.push(a, a + turns, b, b, a + turns, b + turns);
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
    return shape;
  }

  /** An ear grown from a distance field: rim, inner fold, bowl and lobe. */
  function buildEar() {
    const resolution = 44;
    const field = new MarchingCubes(resolution, skin, false, false, 30_000);
    field.isolation = 0;
    const size: Point = [0.06, 0.15, 0.1];
    const tubes: { from: THREE.Vector3; to: THREE.Vector3; radius: number }[] =
      [];
    const sweep = (points: Point[], radius: number[], steps: number) => {
      const path = new THREE.CatmullRomCurve3(
        points.map((item) => new THREE.Vector3(...item)),
      );
      for (let step = 0; step < steps; step += 1) {
        const t = step / steps;
        const at = t * (radius.length - 1);
        const index = Math.min(radius.length - 2, Math.floor(at));
        tubes.push({
          from: path.getPoint(t),
          radius: THREE.MathUtils.lerp(
            radius[index],
            radius[index + 1],
            at - index,
          ),
          to: path.getPoint((step + 1) / steps),
        });
      }
    };
    // Helix: up the front, over the top and down the back into the lobe.
    sweep(
      [
        [0.012, -0.012, 0.05],
        [0.02, 0.06, 0.052],
        [0.03, 0.118, 0.02],
        [0.036, 0.128, -0.03],
        [0.036, 0.085, -0.07],
        [0.03, 0.01, -0.078],
        [0.022, -0.06, -0.058],
        [0.014, -0.105, -0.025],
      ],
      [0.011, 0.012, 0.0125, 0.013, 0.013, 0.0125, 0.012, 0.013],
      26,
    );
    // Antihelix: the inner Y-shaped fold.
    sweep(
      [
        [0.02, -0.055, -0.022],
        [0.03, 0.0, -0.04],
        [0.032, 0.05, -0.03],
        [0.028, 0.088, -0.005],
      ],
      [0.011, 0.012, 0.011, 0.008],
      10,
    );
    sweep(
      [
        [0.008, -0.03, 0.045],
        [0.014, -0.045, 0.03],
      ],
      [0.014, 0.012],
      2,
    );
    const union = (a: number, b: number, blend: number) => {
      const h = Math.max(blend - Math.abs(a - b), 0) / blend;
      return Math.min(a, b) - h * h * blend * 0.25;
    };
    const point = new THREE.Vector3();
    const closest = new THREE.Vector3();
    const line = new THREE.Line3();
    for (let index = 0; index < field.field.length; index += 1) {
      point.set(
        ((index % resolution) / resolution) * 2 - 1,
        ((Math.floor(index / resolution) % resolution) / resolution) * 2 - 1,
        (Math.floor(index / (resolution * resolution)) / resolution) * 2 - 1,
      );
      point.set(
        point.x * size[0] + 0.015,
        point.y * size[1],
        point.z * size[2] - 0.012,
      );
      // Back plate with a hollow bowl, plus a soft lobe.
      let distance =
        (Math.hypot(
          (point.x - 0.008 - Math.max(0, -point.z) * 0.22) / 0.011,
          (point.y - 0.005) / 0.12,
          (point.z + 0.012) / 0.07,
        ) -
          1) *
        0.011;
      distance = union(
        distance,
        (Math.hypot(
          (point.x - 0.012) / 0.012,
          (point.y + 0.105) / 0.032,
          (point.z + 0.018) / 0.03,
        ) -
          1) *
          0.012,
        0.012,
      );
      for (const tube of tubes) {
        line.set(tube.from, tube.to).closestPointToPoint(point, true, closest);
        distance = union(
          distance,
          closest.distanceTo(point) - tube.radius,
          0.012,
        );
      }
      field.field[index] = -distance;
    }
    field.update();
    const shape = new THREE.BufferGeometry();
    shape.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        field.positionArray.slice(0, field.count * 3),
        3,
      ),
    );
    shape.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(
        field.normalArray.slice(0, field.count * 3),
        3,
      ),
    );
    shape.scale(...size);
    shape.translate(0.015, 0, -0.012);
    field.geometry.dispose();
    return shape;
  }

  function buildEars(head: THREE.Group) {
    const shape = geometry("ear", buildEar);
    const earSkin = material("#d99a7c", {
      clearcoat: 0,
      roughness: 0.6,
      sheen: 0.3,
      sheenColor: "#ff9d86",
      sheenRoughness: 0.5,
    });
    for (const side of [-1, 1]) {
      const ear = new THREE.Group();
      ear.position.set(side * (skullWidth(-0.05) - 0.012), -0.052, -0.035);
      ear.rotation.set(-0.16, side * -0.38, 0);
      ear.scale.x = side;
      head.add(ear);
      mesh(ear, shape, earSkin);
    }
  }

  function buildEyes(head: THREE.Group) {
    const eyeWhite = material("#e4dbd0", {
      clearcoat: 0.5,
      clearcoatRoughness: 0.15,
      roughness: 0.4,
    });
    const irisTexture = (() => {
      const canvas = document.createElement("canvas");
      canvas.width = 128;
      canvas.height = 128;
      const drawing = canvas.getContext("2d");
      if (drawing) {
        const glow = drawing.createRadialGradient(64, 64, 8, 64, 64, 64);
        glow.addColorStop(0, "#0b0908");
        glow.addColorStop(0.36, "#0b0908");
        glow.addColorStop(0.42, "#4a3121");
        glow.addColorStop(0.8, "#34221a");
        glow.addColorStop(0.93, "#17100d");
        glow.addColorStop(1, "#17100d");
        drawing.fillStyle = glow;
        drawing.fillRect(0, 0, 128, 128);
        drawing.strokeStyle = "rgba(120, 86, 60, 0.5)";
        for (let ray = 0; ray < 48; ray += 1) {
          const angle = (ray / 48) * Math.PI * 2 + Math.sin(ray * 7.3) * 0.05;
          drawing.lineWidth = 0.6 + (ray % 3) * 0.4;
          drawing.beginPath();
          drawing.moveTo(64 + Math.cos(angle) * 27, 64 + Math.sin(angle) * 27);
          drawing.lineTo(64 + Math.cos(angle) * 54, 64 + Math.sin(angle) * 54);
          drawing.stroke();
        }
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      context.textures.add(texture);
      return texture;
    })();
    const iris = material("#ffffff", {
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      map: irisTexture,
      roughness: 0.35,
    });
    const radius = 0.06;
    const ball = geometry(
      "eyeball",
      () => new THREE.SphereGeometry(radius, 32, 24),
    );
    const disc = geometry("iris", () => {
      const reach = 0.037;
      const shape = new THREE.SphereGeometry(
        radius + 0.0006,
        40,
        8,
        0,
        Math.PI * 2,
        0,
        Math.asin(reach / radius),
      );
      shape.rotateX(Math.PI / 2);
      const positions = shape.getAttribute("position");
      const uv = shape.getAttribute("uv");
      for (let i = 0; i < positions.count; i += 1) {
        uv.setXY(
          i,
          0.5 + positions.getX(i) / (reach * 2),
          0.5 + positions.getY(i) / (reach * 2),
        );
      }
      return shape;
    });
    // Lids are shells of a slightly larger sphere, hinged at the eye's centre.
    const lidRadius = radius + 0.0045;
    const upperLid = geometry(
      "upper-lid",
      () =>
        new THREE.SphereGeometry(
          lidRadius,
          32,
          14,
          Math.PI / 2 - 1.45,
          2.9,
          0,
          LID_OPEN,
        ),
    );
    const lowerLid = geometry(
      "lower-lid",
      () =>
        new THREE.SphereGeometry(
          lidRadius,
          32,
          10,
          Math.PI / 2 - 1.45,
          2.9,
          Math.PI - 1.2,
          1.2,
        ),
    );
    const lashLine = geometry("lash-line", () => {
      const points: THREE.Vector3[] = [];
      for (let step = 0; step <= 24; step += 1) {
        const phi = Math.PI / 2 - 1.2 + (step / 24) * 2.4;
        points.push(
          new THREE.Vector3(
            -Math.cos(phi) * Math.sin(LID_OPEN),
            Math.cos(LID_OPEN),
            Math.sin(phi) * Math.sin(LID_OPEN),
          ).multiplyScalar(lidRadius + 0.0008),
        );
      }
      return new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(points),
        24,
        0.0028,
        6,
      );
    });
    for (const side of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(side * 0.135, 0.012, faceZ(side * 0.135, 0.012) - 0.034);
      eye.rotation.y = side * 0.1;
      head.add(eye);
      mesh(eye, ball, eyeWhite).castShadow = false;
      // The gaze drops to the screen in front of him.
      const gaze = new THREE.Group();
      gaze.rotation.set(0.1, side * -0.1, 0);
      eye.add(gaze);
      mesh(gaze, disc, iris).castShadow = false;
      const lid = new THREE.Group();
      eye.add(lid);
      mesh(lid, upperLid, plainSkin).castShadow = false;
      mesh(lid, lashLine, lidEdge).castShadow = false;
      mesh(eye, lowerLid, plainSkin).castShadow = false;
      blinkingEyes.push({ lid });
      const brow = taperedTube(
        `brow-${side}`,
        [0.05, 0.1, 0.16, 0.208, 0.235].map((x, index): Point => {
          const y = [0.086, 0.1, 0.104, 0.094, 0.074][index];
          return [side * x, y, faceZ(side * x, y) + 0.002];
        }),
        [0.009, 0.024, 0.025, 0.018, 0.005],
        0.32,
        20,
        12,
      );
      mesh(head, brow, hair).castShadow = false;
    }
  }

  function buildGlasses(head: THREE.Group) {
    const lens = material("#dbe8ed", {
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      depthWrite: false,
      opacity: 0.1,
      roughness: 0.1,
      side: THREE.DoubleSide,
      transparent: true,
    });
    const pad = material("#e6e2d8", {
      clearcoat: 0.6,
      opacity: 0.85,
      roughness: 0.25,
      transparent: true,
    });
    const tip = material("#2a2d30", { clearcoat: 0.3, roughness: 0.45 });
    const outline = () => {
      const point = (x: number, y: number) => new THREE.Vector3(x, y, 0);
      const path = new THREE.CurvePath<THREE.Vector3>();
      path.add(new THREE.LineCurve3(point(-0.06, 0.07), point(0.06, 0.07)));
      path.add(
        new THREE.QuadraticBezierCurve3(
          point(0.06, 0.07),
          point(0.092, 0.07),
          point(0.097, 0.04),
        ),
      );
      path.add(
        new THREE.CubicBezierCurve3(
          point(0.097, 0.04),
          point(0.108, -0.03),
          point(0.08, -0.088),
          point(0, -0.088),
        ),
      );
      path.add(
        new THREE.CubicBezierCurve3(
          point(0, -0.088),
          point(-0.08, -0.088),
          point(-0.108, -0.03),
          point(-0.097, 0.04),
        ),
      );
      path.add(
        new THREE.QuadraticBezierCurve3(
          point(-0.097, 0.04),
          point(-0.092, 0.07),
          point(-0.06, 0.07),
        ),
      );
      return path;
    };
    const frameShape = geometry(
      "spectacle-rim",
      () => new THREE.TubeGeometry(outline(), 120, 0.0042, 8, true),
    );
    const lensShape = geometry("spectacle-lens", () => {
      const shape = new THREE.Shape(
        outline()
          .getPoints(40)
          .map((item) => new THREE.Vector2(item.x, item.y)),
      );
      return new THREE.ShapeGeometry(shape, 8);
    });
    const plane = faceZ(0.135, 0.1) + 0.036;
    for (const side of [-1, 1]) {
      for (const [shape, surface] of [
        [frameShape, glasses],
        [lensShape, lens],
      ] as const) {
        const part = mesh(head, shape, surface, [side * 0.137, 0.014, plane]);
        part.rotation.set(-0.1, side * 0.09, 0);
        if (surface === lens) {
          part.castShadow = false;
          part.receiveShadow = false;
        }
      }
      // Pad arm and pad resting on the side of the nose.
      curve(
        head,
        glasses,
        [
          [side * 0.043, -0.012, plane - 0.002],
          [side * 0.04, -0.03, plane - 0.02],
          [side * 0.034, -0.035, faceZ(side * 0.034, -0.035) + 0.008],
        ],
        0.0028,
      ).castShadow = false;
      const nosePad = ellipsoid(
        head,
        pad,
        [side * 0.036, -0.04, faceZ(side * 0.036, -0.04) + 0.006],
        [0.006, 0.016, 0.01],
      );
      nosePad.rotation.set(0, side * 0.9, side * -0.2);
      nosePad.castShadow = false;
      // End piece, hinge barrel and temple hooked over the ear.
      const earTop: Point = [side * (skullWidth(0.03) + 0.012), 0.045, -0.03];
      curve(
        head,
        glasses,
        [
          [side * 0.228, 0.072, plane + 0.004],
          [side * 0.25, 0.07, plane - 0.004],
          [side * 0.262, 0.066, plane - 0.03],
        ],
        0.0042,
      ).castShadow = false;
      rod(
        head,
        glasses,
        [side * 0.262, 0.056, plane - 0.03],
        [side * 0.262, 0.076, plane - 0.03],
        0.0055,
      );
      curve(
        head,
        glasses,
        [
          [side * 0.264, 0.066, plane - 0.034],
          [side * 0.3, 0.06, 0.2],
          [earTop[0] + side * 0.004, 0.052, 0.05],
          earTop,
        ],
        0.0036,
      );
      curve(
        head,
        tip,
        [
          earTop,
          [earTop[0] - side * 0.004, 0.03, -0.075],
          [earTop[0] - side * 0.016, -0.03, -0.1],
          [earTop[0] - side * 0.028, -0.085, -0.105],
        ],
        0.0052,
      ).castShadow = false;
    }
    curve(
      head,
      glasses,
      [
        [-0.04, 0.05, plane - 0.001],
        [-0.018, 0.064, plane + 0.006],
        [0.018, 0.064, plane + 0.006],
        [0.04, 0.05, plane - 0.001],
      ],
      0.0042,
    ).castShadow = false;
  }

  function buildEarbuds(head: THREE.Group) {
    for (const side of [-1, 1]) {
      const bud = new THREE.Group();
      bud.position.set(side * (skullWidth(-0.06) + 0.012), -0.07, 0.0);
      bud.rotation.set(0.2, 0, side * -0.12);
      head.add(bud);
      ellipsoid(bud, earbudWhite, [0, 0, 0], [0.026, 0.03, 0.03]);
      ellipsoid(
        bud,
        earbudVent,
        [side * 0.02, 0.006, -0.004],
        [0.008, 0.011, 0.013],
      ).castShadow = false;
      const stem = mesh(
        bud,
        geometry(
          "earbud-stem",
          () => new THREE.CapsuleGeometry(0.0105, 0.085, 6, 16),
        ),
        earbudWhite,
        [side * 0.008, -0.058, 0.012],
      );
      stem.rotation.x = -0.12;
      const sensor = ellipsoid(
        bud,
        earbudVent,
        [side * 0.0185, -0.05, 0.013],
        [0.0015, 0.016, 0.004],
      );
      sensor.castShadow = false;
      const contact = mesh(
        bud,
        context.cylinder,
        glasses,
        [side * 0.008, -0.111, 0.0185],
        [0.008, 0.003, 0.008],
      );
      contact.rotation.x = -0.12;
      contact.castShadow = false;
    }
  }

  function buildNeck(parent: THREE.Group) {
    const neck = loft("neck", [
      [1.95, 0.118, 0.088, -0.078],
      [2.01, 0.108, 0.092, -0.072],
      [2.07, 0.101, 0.097, -0.062],
      [2.13, 0.098, 0.096, -0.052],
      [2.19, 0.1, 0.098, -0.04],
    ]);
    const positions = neck.getAttribute("position");
    for (let i = 0; i < positions.count; i += 1) {
      const x = positions.getX(i);
      const y = positions.getY(i);
      const z = positions.getZ(i);
      // The two muscles that run from behind the ears to the collarbones.
      const band = (y - 1.98) / 0.24;
      const muscle =
        z > -0.06
          ? 0.003 *
            bump(Math.abs(x), 0, 0.03 + 0.04 * band, 0, 0.016, 1) *
            smoothstep(1.96, 2.04, y)
          : 0;
      const apple = 0.004 * bump(x, y, 0, 2.08, 0.02, 0.025) * (z > 0 ? 1 : 0);
      positions.setZ(i, z + muscle + apple);
    }
    neck.computeVertexNormals();
    mesh(parent, neck, plainSkin);
  }

  function buildHead(parent: THREE.Group) {
    buildNeck(parent);
    // Pivot at the base of the skull, so a turn of the head hinges on the neck.
    const pivot = new THREE.Group();
    pivot.position.set(0, 2.185, -0.06);
    parent.add(pivot);
    const head = new THREE.Group();
    head.position.set(0, 0.132, 0.03);
    head.rotation.x = 0.07;
    head.scale.setScalar(HEAD_SIZE);
    pivot.add(head);
    mesh(head, geometry("face", buildFace), skin);
    // A thin dark seam keeps the closed mouth crisp at any distance.
    const seam: Point[] = [];
    for (let step = 0; step <= 16; step += 1) {
      const x = -0.094 + (step / 16) * 0.188;
      seam.push([x, mouthLine(x), faceZ(x, mouthLine(x)) + 0.0015]);
    }
    const mouth = mesh(
      head,
      taperedTube(
        "mouth-seam",
        seam,
        [0.0005, 0.003, 0.0034, 0.003, 0.0005],
        0.5,
        24,
        8,
      ),
      material("#7b4238", { clearcoat: 0, roughness: 0.8 }),
    );
    mouth.castShadow = false;
    buildEars(head);
    buildEyes(head);
    buildGlasses(head);
    createHairModel(context).buildHair(head);
    buildEarbuds(head);
    return pivot;
  }

  return { blinkingEyes, buildHead };
}
