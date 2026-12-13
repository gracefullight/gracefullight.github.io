import type { ModelContext, Point } from "./scene-primitives";

import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { sample, smoothstep } from "./scene-primitives";
export function createClothingModel(context: ModelContext) {
  const { geometry, material, mesh, rounded, curve, ring, loft } = context;
  const { shirt, shirtRib, denim, wool, shoeSole, shoeLace, shoeTrim } =
    context.surfaces;
  const denimThread = material("#718b9b", { clearcoat: 0, roughness: 1 });
  const shoeThread = material("#686c6c", { clearcoat: 0, roughness: 1 });

  function seam(
    parent: THREE.Group,
    surface: THREE.Material,
    points: Point[],
    radius = 0.001,
  ) {
    const result = curve(parent, surface, points, radius);
    result.castShadow = false;
    return result;
  }
  function buildLaces(shoe: THREE.Group, upper: THREE.BufferGeometry) {
    const surface = new THREE.Mesh(upper, wool);
    surface.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const point = (x: number, z: number, lift = 0.004): Point => {
      ray.set(new THREE.Vector3(x, 0.5, z), down);
      const hit = ray.intersectObject(surface, false)[0];
      return [x, (hit?.point.y ?? 0.18) + lift, z];
    };
    for (let row = 0; row < 3; row += 1) {
      const z = -0.045 + row * 0.045;
      for (const direction of [-1, 1]) {
        curve(
          shoe,
          shoeLace,
          [
            point(-0.048 * direction, z),
            point(0, z + 0.0225, 0.006),
            point(0.048 * direction, z + 0.045),
          ],
          0.004,
        );
      }
    }
    for (const side of [-1, 1]) {
      curve(
        shoe,
        shoeLace,
        [
          point(0, -0.035, 0.009),
          point(side * 0.028, -0.06, 0.014),
          point(side * 0.042, -0.035, 0.014),
          point(0, -0.035, 0.009),
        ],
        0.0035,
      );
    }
  }

  function buildShoes(parent: THREE.Group, side: number) {
    const shoe = new THREE.Group();
    shoe.position.set(side * 0.19, 0.032, 0.09);
    shoe.rotation.y = side * 0.06;
    // A real last is about two and a half times longer than it is wide.
    shoe.scale.set(0.7, 0.84, 0.9);
    parent.add(shoe);
    const sole = loft(
      "shoe-sole",
      [
        [0, 0.001, 0.001],
        [0.005, 0.116, 0.21],
        [0.022, 0.128, 0.22],
        [0.045, 0.128, 0.22],
        [0.052, 0.12, 0.212],
        [0.053, 0.001, 0.001],
      ],
      0.7,
    );
    mesh(shoe, sole, shoeSole);
    const upper = loft(
      "shoe-upper",
      [
        [0.05, 0.001, 0.001],
        [0.055, 0.125, 0.215],
        [0.105, 0.126, 0.216],
        [0.16, 0.103, 0.169, -0.021],
        [0.208, 0.073, 0.095, -0.073],
        [0.215, 0.001, 0.001, -0.073],
      ],
      0.82,
    );
    if (!upper.hasAttribute("uv")) {
      const positions = upper.getAttribute("position");
      const uv: number[] = [];
      for (let i = 0; i < positions.count; i += 1) {
        uv.push(
          Math.atan2(positions.getZ(i), positions.getX(i)) / (Math.PI * 2) +
            0.5,
          positions.getY(i) / 0.22,
        );
      }
      upper.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    }
    mesh(shoe, upper, wool);
    buildLaces(shoe, upper);
    rounded(shoe, shoeTrim, [0, 0.153, -0.185], [0.045, 0.04, 0.01]);
    for (const y of [0.021, 0.044]) {
      const welt: Point[] = [];
      for (let step = 0; step <= 64; step += 1) {
        const angle = (step / 64) * Math.PI * 2;
        welt.push([
          Math.sign(Math.cos(angle)) *
            Math.abs(Math.cos(angle)) ** 0.7 *
            0.1285,
          y,
          Math.sign(Math.sin(angle)) *
            Math.abs(Math.sin(angle)) ** 0.7 *
            0.2205,
        ]);
      }
      seam(shoe, shoeTrim, welt, 0.0015);
    }
    const surface = new THREE.Mesh(upper, wool);
    surface.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const top = (x: number, z: number): Point => {
      ray.set(new THREE.Vector3(x, 0.5, z), new THREE.Vector3(0, -1, 0));
      return [x, (ray.intersectObject(surface)[0]?.point.y ?? 0.1) + 0.0015, z];
    };
    for (const direction of [-1, 1]) {
      seam(shoe, shoeThread, [
        top(direction * 0.063, -0.11),
        top(direction * 0.064, -0.035),
        top(direction * 0.071, 0.04),
        top(direction * 0.075, 0.12),
        top(direction * 0.036, 0.173),
        top(0, 0.18),
      ]);
    }
    const collar = ring(shoe, shoeTrim, 0.061, 0.004, [0, 0.205, -0.075]);
    collar.rotation.x = Math.PI / 2;
    collar.scale.y = 1.2;
    collar.castShadow = false;
    rounded(shoe, shoeTrim, [0, 0.201, -0.163], [0.026, 0.052, 0.01]);
    for (const x of [-0.007, 0.007]) {
      seam(
        shoe,
        shoeThread,
        [
          [x, 0.18, -0.169],
          [x, 0.222, -0.169],
        ],
        0.0008,
      );
    }
  }

  function trouserPoint(side: number, t: number, angle: number): Point {
    const cosine = Math.cos(angle);
    const center = 0.19 - 0.02 * smoothstep(0.15, 0.7, t);
    const width = sample([0.095, 0.104, 0.122, 0.14, 0.128], t);
    const depth = sample([0.088, 0.097, 0.114, 0.13, 0.125], t);
    const knee = Math.exp(-((t - 0.46) ** 2) / 0.009);
    const ankle = Math.exp(-((t - 0.075) ** 2) / 0.004);
    const fold =
      (Math.sin(t * 72 + angle * 2) * knee * 0.003 +
        Math.sin(t * 108 - angle * 2) * ankle * 0.0035) *
      (1 - smoothstep(0.65, 0.9, t));
    // At the top, each leg opens into half of the waist. The inside edge
    // drops into a curved crotch and is welded to the opposite leg below.
    const join = Math.max(0, (t - 0.62) / 0.38) ** 1.2;
    const waistX = 0.25 * Math.max(cosine, 0);
    const hip = smoothstep(0.62, 0.82, t) * (1 - smoothstep(0.9, 1, t));
    return [
      side *
        (THREE.MathUtils.lerp(center + (width + fold) * cosine, waistX, join) +
          0.028 * hip * Math.max(cosine, 0)),
      0.22 + 1.18 * t - 0.35 * join * Math.max(-cosine, 0) ** 1.6,
      Math.sin(angle) * (depth + fold) -
        0.065 * smoothstep(0, 1, t) -
        0.05 * hip * (0.5 - 0.5 * Math.sin(angle)),
    ];
  }

  function appendTrouserLeg(
    vertices: number[],
    indices: number[],
    side: number,
  ) {
    const levels = 64;
    const sides = 64;
    const start = vertices.length / 3;
    for (let level = 0; level <= levels; level += 1) {
      for (let ring = 0; ring <= sides; ring += 1) {
        vertices.push(
          ...trouserPoint(side, level / levels, (ring / sides) * Math.PI * 2),
        );
      }
    }
    for (let level = 0; level < levels; level += 1) {
      for (let ring = 0; ring < sides; ring += 1) {
        const a = start + level * (sides + 1) + ring;
        const b = a + sides + 1;
        const faces = [a, b, a + 1, b, b + 1, a + 1];
        // Mirroring the left leg reverses its surface orientation.
        indices.push(...(side < 0 ? faces.reverse() : faces));
      }
    }
  }

  function buildTrouserGeometry() {
    const vertices: number[] = [];
    const indices: number[] = [];
    for (const side of [-1, 1]) appendTrouserLeg(vertices, indices, side);
    const raw = new THREE.BufferGeometry();
    raw.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    raw.setIndex(indices);
    const joined = mergeVertices(raw, 0.000_01);
    raw.dispose();
    joined.computeVertexNormals();
    const positions = joined.getAttribute("position");
    const uv: number[] = [];
    for (let vertex = 0; vertex < positions.count; vertex += 1) {
      uv.push(
        Math.atan2(positions.getZ(vertex) + 0.04, positions.getX(vertex)) /
          (Math.PI * 2) +
          0.5,
        positions.getY(vertex) / 1.4,
      );
    }
    joined.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    return joined;
  }

  function buildDenimSeams(parent: THREE.Group, shape: THREE.BufferGeometry) {
    const surface = new THREE.Mesh(shape, denim);
    surface.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const point = (x: number, y: number, front = 1): Point => {
      ray.set(new THREE.Vector3(x, y, front), new THREE.Vector3(0, 0, -front));
      const hit = ray.intersectObject(surface)[0];
      return [x, y, (hit?.point.z ?? 0) + front * 0.0015];
    };
    for (const side of [-1, 1]) {
      const outside: Point[] = [];
      const cuff: Point[] = [];
      for (let step = 0; step <= 48; step += 1) {
        const edge = trouserPoint(side, 0.015 + (step / 48) * 0.86, 0);
        edge[0] += side * 0.0015;
        outside.push(edge);
        const hem = trouserPoint(side, 0.015, (step / 48) * Math.PI * 2);
        hem[0] += (hem[0] - side * 0.19) * 0.012;
        hem[2] *= 1.012;
        cuff.push(hem);
      }
      seam(parent, denimThread, outside, 0.0009);
      seam(parent, denimThread, cuff, 0.0012);
      seam(
        parent,
        denimThread,
        [
          point(side * 0.09, 1.27),
          point(side * 0.115, 1.215),
          point(side * 0.175, 1.175),
          point(side * 0.235, 1.195),
        ],
        0.0013,
      );
      seam(
        parent,
        denimThread,
        [
          point(side * 0.095, 1.235, -1),
          point(side * 0.105, 1.125, -1),
          point(side * 0.165, 1.09, -1),
          point(side * 0.225, 1.13, -1),
          point(side * 0.23, 1.235, -1),
          point(side * 0.095, 1.235, -1),
        ],
        0.0012,
      );
      for (const x of [0.106, 0.218]) {
        seam(
          parent,
          denimThread,
          [point(side * x, 1.242, -1), point(side * x, 1.291, -1)],
          0.003,
        );
      }
    }
  }

  function buildDenimWear(parent: THREE.Group, shape: THREE.BufferGeometry) {
    const threads = material("#c8ccc6", { clearcoat: 0, roughness: 1 });
    const surface = new THREE.Mesh(shape, denim);
    surface.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const patches = [
      [-0.18, 0.79, 0.055],
      [0.17, 1.04, 0.042],
    ];
    for (const [x, y, width] of patches) {
      for (let row = 0; row < 3; row += 1) {
        const points: Point[] = [];
        for (let step = 0; step <= 4; step += 1) {
          const px = x + (step / 4 - 0.5) * width * (1 - row * 0.13);
          const py = y + row * 0.005 + Math.sin(step * 2 + row) * 0.001;
          ray.set(new THREE.Vector3(px, py, 0.5), new THREE.Vector3(0, 0, -1));
          const hit = ray.intersectObject(surface, false)[0];
          points.push([px, py, (hit?.point.z ?? 0.05) + 0.0015]);
        }
        curve(parent, threads, points, 0.0009);
      }
    }
  }

  function buildLegs(parent: THREE.Group) {
    const jeans = geometry("continuous-jeans", buildTrouserGeometry);
    mesh(parent, jeans, denim);
    buildDenimWear(parent, jeans);
    buildDenimSeams(parent, jeans);
    for (const side of [-1, 1]) {
      buildShoes(parent, side);
    }
  }

  /** Shirt rings from hem to collar: y, half width, half depth, centre z. */
  const SHIRT: [number, number, number, number][] = [
    [-0.43, 0.262, 0.166, 0.004],
    [-0.4, 0.262, 0.165, 0.004],
    [-0.27, 0.256, 0.158, 0.002],
    [-0.1, 0.268, 0.158, 0],
    [0.06, 0.292, 0.166, 0.004],
    [0.17, 0.3, 0.162, 0.002],
    [0.25, 0.298, 0.142, -0.004],
    [0.305, 0.25, 0.126, -0.006],
    [0.35, 0.172, 0.116, -0.004],
    [0.385, 0.128, 0.112, -0.002],
    [0.402, 0.114, 0.108, 0.002],
  ];

  function buildShirtGeometry() {
    const levels = 120;
    const sides = 112;
    const outline = new THREE.CatmullRomCurve3(
      SHIRT.map(([y, width, depth]) => new THREE.Vector3(width, y, depth)),
      false,
      "centripetal",
    );
    const centres = SHIRT.map((ring) => ring[3]);
    const vertices: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let level = 0; level <= levels; level += 1) {
      const t = level / levels;
      const ring = outline.getPoint(t);
      const y = ring.y;
      for (let side = 0; side < sides; side += 1) {
        const angle = (side / sides) * Math.PI * 2;
        const cosine = Math.cos(angle);
        const sine = Math.sin(angle);
        const x = Math.sign(cosine) * Math.abs(cosine) ** 0.78 * ring.x;
        const front = Math.max(sine, 0);
        const back = Math.max(-sine, 0);
        // The body underneath: chest in front, shoulder blades behind.
        const body =
          0.012 *
            front *
            Math.exp(
              -(((Math.abs(x) - 0.115) / 0.09) ** 2) - ((y - 0.1) / 0.1) ** 2,
            ) +
          0.008 *
            back *
            Math.exp(
              -(((Math.abs(x) - 0.13) / 0.08) ** 2) - ((y - 0.14) / 0.11) ** 2,
            ) -
          0.007 *
            back *
            Math.exp(-((x / 0.035) ** 2)) *
            smoothstep(-0.3, 0.1, y);
        // Cloth: pulls from the armpits, bunches at the waist, hangs at the hem.
        const pull =
          Math.sin(Math.abs(x) * 44 - y * 30) *
          0.0065 *
          Math.exp(
            -(((Math.abs(x) - 0.2) / 0.09) ** 2) - ((y - 0.07) / 0.11) ** 2,
          );
        const bunch =
          Math.sin(y * 78 + Math.sin(x * 11 + back * 2) * 1.7) *
          0.006 *
          smoothstep(-0.42, -0.34, y) *
          (1 - smoothstep(-0.26, -0.12, y));
        const drape =
          Math.sin(angle * 7 + 0.6) * 0.007 * (1 - smoothstep(-0.43, -0.3, y));
        const swell =
          1 + (body + pull + bunch + drape) / Math.max(ring.z, 0.05);
        vertices.push(
          x * (1 + (pull + bunch + drape) / Math.max(ring.x, 0.05)),
          y,
          Math.sign(sine) * Math.abs(sine) ** 0.78 * ring.z * swell +
            sample(centres, t),
        );
        uvs.push((side / sides) * 2, t * 2);
        if (level < levels) {
          const next = (side + 1) % sides;
          const a = level * sides + side;
          const b = level * sides + next;
          indices.push(a, a + sides, b, b, a + sides, b + sides);
        }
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
  }

  function buildTorso(parent: THREE.Group) {
    const torso = new THREE.Group();
    torso.position.set(0, 1.67, -0.075);
    torso.rotation.x = 0.035;
    parent.add(torso);
    const body = geometry("crew-neck-tshirt", buildShirtGeometry);
    mesh(torso, body, shirt);
    const surface = new THREE.Mesh(body, shirt);
    surface.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const shirtPoint = (x: number, y: number, front = 1): Point => {
      ray.set(new THREE.Vector3(x, y, front), new THREE.Vector3(0, 0, -front));
      return [
        x,
        y,
        (ray.intersectObject(surface)[0]?.point.z ?? front * 0.15) +
          front * 0.0012,
      ];
    };
    for (const front of [-1, 1]) {
      // Twin-needle hem.
      for (const y of [-0.405, -0.394]) {
        const hem: Point[] = [];
        for (let step = 0; step <= 28; step += 1) {
          hem.push(shirtPoint(-0.24 + (step / 28) * 0.48, y, front));
        }
        seam(torso, shirtRib, hem, 0.0009);
      }
      // Shoulder seams, set slightly forward of the ridge.
      for (const side of [-1, 1]) {
        seam(
          torso,
          shirtRib,
          [0.112, 0.17, 0.23, 0.285].map(
            (x, index): Point =>
              shirtPoint(side * x, [0.372, 0.345, 0.312, 0.268][index], front),
          ),
          0.001,
        );
      }
    }
    // Ribbed crew collar with its cover-stitch.
    const collar = geometry("shirt-collar", () => {
      const band = new THREE.TorusGeometry(0.117, 0.0105, 12, 72);
      const positions = band.getAttribute("position");
      for (let i = 0; i < positions.count; i += 1) {
        const angle = Math.atan2(positions.getY(i), positions.getX(i));
        const rib = 1 + Math.sin(angle * 64) * 0.012;
        positions.setXYZ(
          i,
          positions.getX(i) * rib,
          positions.getY(i) * rib * 0.95,
          positions.getZ(i),
        );
      }
      band.rotateX(Math.PI / 2);
      band.computeVertexNormals();
      return band;
    });
    // The neckline dips at the throat and rides up at the nape.
    const neckline = mesh(torso, collar, shirtRib, [0, 0.398, 0.004]);
    neckline.rotation.x = 0.16;
    const collarStitch = ring(torso, shirtRib, 0.133, 0.001, [0, 0.39, 0.004]);
    collarStitch.rotation.x = Math.PI / 2 + 0.16;
    collarStitch.scale.y = 0.95;
    collarStitch.castShadow = false;
    return torso;
  }

  return { buildLegs, buildTorso };
}
