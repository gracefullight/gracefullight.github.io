import type { ModelContext, Point } from "./scene-primitives";

import * as THREE from "three";
import { MarchingCubes } from "three/addons/objects/MarchingCubes.js";
import { sample } from "./scene-primitives";

/** Shoulder, elbow and wrist of the typing pose, in the arm's own space. */
const ARM_PATH: Point[] = [
  [-0.07, -0.01, 0],
  [0.004, -0.034, 0],
  [0.036, -0.16, 0],
  [0.046, -0.3, 0.018],
  [0.004, -0.328, 0.125],
  [-0.066, -0.31, 0.242],
  [-0.158, -0.285, 0.352],
];
const ARM_RADII = [
  0.05, 0.07, 0.074, 0.069, 0.062, 0.055, 0.057, 0.06, 0.053, 0.044, 0.037,
  0.034,
];
const WRIST = ARM_PATH[ARM_PATH.length - 1];
/** Knuckle positions and the three bone lengths of each finger. */
const FINGERS: {
  root: Point;
  bones: [number, number, number];
  girth: number;
}[] = [
  { bones: [0.056, 0.033, 0.026], girth: 1, root: [-0.036, 0.004, 0.092] },
  { bones: [0.062, 0.038, 0.027], girth: 1.03, root: [-0.012, 0.005, 0.099] },
  { bones: [0.057, 0.036, 0.027], girth: 0.97, root: [0.012, 0.004, 0.095] },
  { bones: [0.045, 0.026, 0.024], girth: 0.86, root: [0.034, 0.002, 0.083] },
];
/** How far each joint is bent while the fingers rest on the keys. */
const CURL = [0.26, 0.5, 0.36];

/** How far down the arm the short sleeve reaches, as a share of its length. */
const SLEEVE_LENGTH = 0.37;
/** Looser than the arm, creased under it, with a turned hem that closes in. */
function sleeveRadius(t: number, angle: number, closing: boolean) {
  const hem = Math.exp(-(((t - 0.352) / 0.012) ** 2)) * 0.0035;
  const fold =
    Math.sin(angle * 3 + t * 34) * 0.0024 * Math.min(1, t / 0.12) +
    Math.max(0, -Math.sin(angle)) * 0.004 * Math.min(1, t / 0.2);
  return sample(ARM_RADII, t) + 0.006 + fold + hem - (closing ? 0.012 : 0);
}

export function createArmModel(context: ModelContext) {
  const {
    geometry,
    material,
    mesh,
    rounded,
    curve,
    ring,
    cylinder,
    taperedTube,
  } = context;
  const { skin, cream, shirt } = context.surfaces;

  function smoothUnion(a: number, b: number, blend: number) {
    const h = Math.max(blend - Math.abs(a - b), 0) / blend;
    return Math.min(a, b) - h * h * blend * 0.25;
  }

  const offset = new THREE.Vector3();
  const along = new THREE.Vector3();
  function capsule(
    point: THREE.Vector3,
    from: Point,
    to: Point,
    radius: number,
    endRadius = radius,
  ) {
    along.set(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    offset.set(point.x - from[0], point.y - from[1], point.z - from[2]);
    const t = THREE.MathUtils.clamp(offset.dot(along) / along.lengthSq(), 0, 1);
    return (
      offset.addScaledVector(along, -t).length() -
      THREE.MathUtils.lerp(radius, endRadius, t)
    );
  }

  /** Palm, heel, wrist and thumb as one surface; the fingers hinge on it. */
  function palmDistance(point: THREE.Vector3) {
    const qx = Math.abs(point.x) - 0.034;
    const qy = Math.abs(point.y - 0.002) - 0.003;
    const qz = Math.abs(point.z - 0.048) - 0.037;
    let distance =
      Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
      Math.min(Math.max(qx, qy, qz), 0) -
      0.0145;
    distance = smoothUnion(
      distance,
      (Math.hypot(
        (point.x + 0.034) / 0.024,
        (point.y + 0.004) / 0.019,
        (point.z - 0.032) / 0.036,
      ) -
        1) *
        0.019,
      0.012,
    );
    distance = smoothUnion(
      distance,
      (Math.hypot(
        (point.x - 0.03) / 0.02,
        (point.y + 0.003) / 0.017,
        (point.z - 0.03) / 0.034,
      ) -
        1) *
        0.017,
      0.01,
    );
    // Wrist: wider than it is deep, running back into the forearm.
    offset.set(
      point.x,
      (point.y - 0.002) / 0.78,
      Math.min(point.z + 0.01, 0) + Math.max(point.z - 0.012, 0),
    );
    const stretch = Math.max(-0.05 - point.z, 0);
    distance = smoothUnion(
      distance,
      Math.hypot(offset.x, offset.y, offset.z, stretch) - 0.033,
      0.014,
    );
    for (const finger of FINGERS) {
      distance = smoothUnion(
        distance,
        Math.hypot(
          point.x - finger.root[0],
          point.y - finger.root[1] - 0.004,
          point.z - finger.root[2] + 0.004,
        ) -
          0.0138 * finger.girth,
        0.008,
      );
    }
    // Thumb, reaching forward to the space bar.
    distance = smoothUnion(
      distance,
      capsule(
        point,
        [-0.04, -0.002, 0.022],
        [-0.068, -0.007, 0.06],
        0.0165,
        0.0145,
      ),
      0.012,
    );
    distance = smoothUnion(
      distance,
      capsule(
        point,
        [-0.068, -0.007, 0.06],
        [-0.079, -0.015, 0.094],
        0.0145,
        0.0128,
      ),
      0.006,
    );
    return smoothUnion(
      distance,
      capsule(
        point,
        [-0.079, -0.015, 0.094],
        [-0.08, -0.026, 0.118],
        0.0128,
        0.0102,
      ),
      0.005,
    );
  }

  function buildPalmGeometry() {
    const resolution = 46;
    const field = new MarchingCubes(resolution, skin, false, false, 60_000);
    field.isolation = 0;
    const half: Point = [0.085, 0.04, 0.095];
    const centre: Point = [-0.02, -0.004, 0.035];
    const point = new THREE.Vector3();
    for (let index = 0; index < field.field.length; index += 1) {
      point.set(
        (((index % resolution) / resolution) * 2 - 1) * half[0] + centre[0],
        (((Math.floor(index / resolution) % resolution) / resolution) * 2 - 1) *
          half[1] +
          centre[1],
        ((Math.floor(index / (resolution * resolution)) / resolution) * 2 - 1) *
          half[2] +
          centre[2],
      );
      field.field[index] = -palmDistance(point);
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
    shape.scale(...half);
    shape.translate(...centre);
    const positions = shape.getAttribute("position");
    const uvs: number[] = [];
    for (let i = 0; i < positions.count; i += 1) {
      uvs.push(positions.getX(i) * 6, positions.getZ(i) * 6);
    }
    shape.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    field.geometry.dispose();
    return shape;
  }

  /** A jointed finger in its resting curl, hinged at the knuckle (origin). */
  function fingerGeometry(index: number) {
    const { bones, girth } = FINGERS[index];
    const points: Point[] = [[0, 0.002, -0.014]];
    let y = 0;
    let z = 0;
    let pitch = 0;
    points.push([0, 0, 0]);
    for (const [joint, length] of bones.entries()) {
      pitch += CURL[joint] * (index === 3 ? 1.1 : 1);
      // Two points per bone keep the knuckles as bends, not arcs.
      for (const part of [0.5, 1]) {
        points.push([
          0,
          y - Math.sin(pitch) * length * part,
          z + Math.cos(pitch) * length * part,
        ]);
      }
      y -= Math.sin(pitch) * length;
      z += Math.cos(pitch) * length;
    }
    const tip: Point = [0, y, z];
    const radii = [
      0.0118, 0.0132, 0.0122, 0.0128, 0.0112, 0.0118, 0.0102, 0.0092, 0.004,
    ].map((radius) => radius * girth);
    return {
      pitch,
      shape: taperedTube(`finger-${index}`, points, radii, 0.9, 32, 16),
      tip,
    };
  }

  function buildHand(pivot: THREE.Object3D) {
    mesh(pivot, geometry("palm", buildPalmGeometry), skin);
    const nail = material("#ecc0ae", {
      clearcoat: 0.7,
      clearcoatRoughness: 0.25,
      roughness: 0.4,
    });
    const nailShape = geometry("fingernail", () => {
      const shape = new THREE.SphereGeometry(1, 16, 10);
      shape.scale(0.0068, 0.0022, 0.0088);
      return shape;
    });
    const fingers: THREE.Object3D[] = [];
    for (const [index, { root, girth }] of FINGERS.entries()) {
      const finger = new THREE.Group();
      finger.position.set(...root);
      finger.rotation.y = (index - 1.5) * 0.045;
      pivot.add(finger);
      const hinge = new THREE.Group();
      finger.add(hinge);
      const { pitch, shape, tip } = fingerGeometry(index);
      mesh(hinge, shape, skin);
      const plate = mesh(hinge, nailShape, nail, [
        0,
        tip[1] + Math.cos(pitch) * 0.0088 * girth + Math.sin(pitch) * 0.009,
        tip[2] + Math.sin(pitch) * 0.0088 * girth - Math.cos(pitch) * 0.009,
      ]);
      plate.rotation.x = pitch;
      plate.scale.setScalar(girth);
      plate.castShadow = false;
      fingers.push(hinge);
    }
    const thumbNail = mesh(pivot, nailShape, nail, [-0.0845, -0.012, 0.109]);
    thumbNail.rotation.set(0.42, 0, 0.9);
    thumbNail.scale.setScalar(1.15);
    thumbNail.castShadow = false;
    return fingers;
  }

  /** Upper arm and forearm as one tapered sweep, ending inside the wrist. */
  function buildLimb(arm: THREE.Group) {
    mesh(arm, taperedTube("arm", ARM_PATH, ARM_RADII, 0.94), skin);
    const sleeve = geometry("sleeve", () => {
      const path = new THREE.CatmullRomCurve3(
        ARM_PATH.map((item) => new THREE.Vector3(...item)),
        false,
        "catmullrom",
        0.3,
      );
      const rings = 30;
      const sides = 40;
      const frames = path.computeFrenetFrames(rings, false);
      const vertices: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      const centre = new THREE.Vector3();
      const spoke = new THREE.Vector3();
      for (let row = 0; row <= rings; row += 1) {
        const t = (row / rings) * SLEEVE_LENGTH;
        path.getPointAt(t, centre);
        const frame = Math.round(t * rings);
        for (let side = 0; side <= sides; side += 1) {
          const angle = (side / sides) * Math.PI * 2;
          spoke
            .copy(frames.normals[frame])
            .multiplyScalar(Math.cos(angle))
            .addScaledVector(frames.binormals[frame], Math.sin(angle))
            .multiplyScalar(sleeveRadius(t, angle, row === rings))
            .add(centre);
          vertices.push(spoke.x, spoke.y, spoke.z);
          uvs.push((side / sides) * 2, t * 3);
        }
      }
      for (let row = 0; row < rings; row += 1) {
        for (let side = 0; side < sides; side += 1) {
          const a = row * (sides + 1) + side;
          const b = a + sides + 1;
          indices.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
      const shape = new THREE.BufferGeometry();
      shape.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(vertices, 3),
      );
      shape.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      shape.setIndex(indices);
      shape.computeVertexNormals();
      return shape;
    });
    mesh(arm, sleeve, shirt);
  }

  function buildWatch(wrist: THREE.Object3D) {
    const watch = new THREE.Group();
    watch.position.z = -0.016;
    wrist.add(watch);
    const silver = material("#b9c1c6", { metalness: 0.9, roughness: 0.3 });
    const weave = material("#798389", { metalness: 0.8, roughness: 0.55 });
    const glass = material("#10191e", { clearcoat: 1, roughness: 0.15 });
    const band = ring(watch, silver, 0.034, 0.004, [0, 0, 0]);
    band.scale.set(1.12, 0.77, 3.5);
    for (let row = 0; row < 11; row += 1) {
      const wire = ring(watch, weave, 0.038, 0.0005, [
        0,
        0,
        (row - 5) * 0.0024,
      ]);
      wire.scale.y = 0.69;
    }
    rounded(watch, silver, [0, 0.029, 0], [0.057, 0.014, 0.048]);
    rounded(watch, glass, [0, 0.0365, 0], [0.049, 0.0025, 0.04]);
    const crown = mesh(
      watch,
      cylinder,
      silver,
      [0.031, 0.029, 0.009],
      [0.005, 0.006, 0.005],
    );
    crown.rotation.z = Math.PI / 2;
    rounded(watch, silver, [0.029, 0.028, -0.012], [0.004, 0.005, 0.012]);
    for (let hour = 0; hour < 12; hour += 1) {
      const angle = (hour * Math.PI) / 6;
      const tick = rounded(
        watch,
        cream,
        [Math.sin(angle) * 0.018, 0.038, Math.cos(angle) * 0.014],
        [0.0012, 0.0006, 0.003],
      );
      tick.rotation.y = angle;
    }
    curve(
      watch,
      cream,
      [
        [-0.009, 0.039, -0.006],
        [0, 0.039, 0],
        [0.008, 0.039, -0.011],
      ],
      0.0009,
    );
  }

  function buildArm(parent: THREE.Group, side: number) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.283, 1.925, -0.065);
    arm.scale.x = side;
    parent.add(arm);
    buildLimb(arm);
    // The pose is fixed here; the animation only tilts the hand and fingers.
    const wrist = new THREE.Group();
    wrist.position.set(...WRIST);
    wrist.rotation.set(0.14, -0.3, 0.05, "YXZ");
    arm.add(wrist);
    const hand = new THREE.Group();
    wrist.add(hand);
    return { fingers: buildHand(hand), hand };
  }

  return { buildArm, buildWatch };
}
