import type { ModelContext, Point } from "./scene-primitives";

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** The workstation is modelled about 1.45x real-world metres. */
const SCENE_SCALE = 1.45;
const DESK_TOP = 1.528;
const GROW_SECONDS = 0.7;

// Integer seeds keep every leaf and thread where it was on the last visit.
function random(seed: number) {
  const value = Math.sin(seed * 127.1 + 311.7) * 43_758.5453;
  return value - Math.floor(value);
}

const easeOutBack = (value: number) => {
  const overshoot = 1.4;
  const shifted = value - 1;
  return 1 + (overshoot + 1) * shifted ** 3 + overshoot * shifted ** 2;
};

/** The rug's pattern: sage borders around a field of cream and wheat checks. */
function drawRug(drawing: CanvasRenderingContext2D) {
  drawing.fillStyle = "#b3bca6";
  drawing.fillRect(0, 0, 1024, 752);
  drawing.fillStyle = "#8a9a80";
  drawing.fillRect(26, 26, 972, 700);
  drawing.fillStyle = "#b3bca6";
  drawing.fillRect(38, 38, 948, 676);
  drawing.fillStyle = "#ebe5d6";
  drawing.fillRect(92, 92, 840, 568);
  // The field keeps the rug's cream and wheat checks.
  const cell = 84;
  for (let row = 0; row < 7; row += 1) {
    for (let column = 0; column < 10; column += 1) {
      const pick = random(row * 31 + column * 7);
      if ((row + column) % 2 === 0 && pick > 0.28) {
        drawing.fillStyle = pick > 0.75 ? "#d3ba8c" : "#e0cfa6";
        drawing.fillRect(
          92 + column * cell,
          92 + row * cell,
          cell,
          row === 6 ? 64 : cell,
        );
      }
    }
  }
  drawing.strokeStyle = "#8a9a80";
  drawing.lineWidth = 3;
  drawing.strokeRect(92, 92, 840, 568);
  drawWeave(drawing);
}

/** Warp and weft: fine lines so the weave reads up close. */
function drawWeave(drawing: CanvasRenderingContext2D) {
  for (let y = 0; y < 752; y += 3) {
    drawing.fillStyle = `rgba(60, 52, 40, ${0.035 + random(y) * 0.05})`;
    drawing.fillRect(0, y, 1024, 1);
  }
  for (let x = 0; x < 1024; x += 4) {
    drawing.fillStyle = `rgba(255, 250, 240, ${0.03 + random(x + 9) * 0.05})`;
    drawing.fillRect(x, 0, 1, 752);
  }
}

export function createPropModels(context: ModelContext) {
  const { geometry, material, mesh, taperedTube, textures, materials } =
    context;

  function canvasTexture(
    width: number,
    height: number,
    draw: (drawing: CanvasRenderingContext2D) => void,
    color = true,
  ) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const drawing = canvas.getContext("2d");
    if (drawing) draw(drawing);
    const texture = new THREE.CanvasTexture(canvas);
    if (color) texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    textures.add(texture);
    return texture;
  }

  function lathe(key: string, profile: [number, number][], segments = 56) {
    return geometry(key, () => {
      const path = new THREE.SplineCurve(
        profile.map(([radius, y]) => new THREE.Vector2(radius, y)),
      );
      return new THREE.LatheGeometry(
        path.getPoints(profile.length * 6),
        segments,
      );
    });
  }

  /** A soft dark pool where an object meets the surface it stands on. */
  let contactMaterial: THREE.MeshBasicMaterial | undefined;
  function contact(
    parent: THREE.Object3D,
    radius: number,
    position: Point = [0, 0.0012, 0],
  ) {
    if (!contactMaterial) {
      const pool = canvasTexture(
        64,
        64,
        (drawing) => {
          const fall = drawing.createRadialGradient(32, 32, 6, 32, 32, 32);
          fall.addColorStop(0, "rgba(22, 18, 14, 1)");
          fall.addColorStop(0.55, "rgba(22, 18, 14, 0.45)");
          fall.addColorStop(1, "rgba(22, 18, 14, 0)");
          drawing.fillStyle = fall;
          drawing.fillRect(0, 0, 64, 64);
        },
        true,
      );
      contactMaterial = new THREE.MeshBasicMaterial({
        depthWrite: false,
        map: pool,
        opacity: 0.4,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        transparent: true,
      });
      materials.add(contactMaterial);
    }
    const plane = mesh(
      parent,
      geometry("contact-pool", () => new THREE.PlaneGeometry(1, 1)),
      contactMaterial,
      position,
      [radius * 2, radius * 2, 1],
    );
    plane.rotation.x = -Math.PI / 2;
    plane.castShadow = false;
    plane.receiveShadow = false;
    return plane;
  }

  /** Coarse potting mix: a mounded disc with a pebbly surface. */
  function soil(parent: THREE.Object3D, radius: number, y: number) {
    const shape = geometry(`soil-${radius}`, () => {
      const fine = new THREE.RingGeometry(0, radius, 40, 8);
      fine.rotateX(-Math.PI / 2);
      const positions = fine.getAttribute("position");
      for (let i = 0; i < positions.count; i += 1) {
        const x = positions.getX(i);
        const z = positions.getZ(i);
        const reach = Math.hypot(x, z) / radius;
        positions.setY(
          i,
          (1 - reach ** 2) * radius * 0.12 +
            (random(i) - 0.5) * radius * 0.07 * (1 - reach ** 4),
        );
      }
      fine.computeVertexNormals();
      return fine;
    });
    return mesh(
      parent,
      shape,
      material("#3b2a20", { clearcoat: 0, flatShading: true, roughness: 1 }),
      [0, y, 0],
    );
  }

  /** A broad leaf: arched along the midrib, cupped across, creased at the rib. */
  function leafGeometry(key: string, slim: number) {
    return geometry(key, () => {
      const along = 14;
      const across = 8;
      const vertices: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= along; i += 1) {
        const u = i / along;
        const width =
          0.5 * slim * Math.sin(Math.PI * u ** 0.72) ** 0.8 * (1 - 0.25 * u);
        for (let j = 0; j <= across; j += 1) {
          const v = (j / across) * 2 - 1;
          const x = v * width;
          vertices.push(
            x,
            -0.2 * u * u + 1.6 * x * x - 0.012 * Math.exp(-((v / 0.16) ** 2)),
            u,
          );
          uvs.push(j / across, u);
          if (i < along && j < across) {
            const a = i * (across + 1) + j;
            const b = a + across + 1;
            indices.push(a, a + 1, b, b, a + 1, b + 1);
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
    });
  }

  function leafTexture(base: string, vein: string, edge: string) {
    return canvasTexture(128, 256, (drawing) => {
      const wash = drawing.createLinearGradient(0, 0, 128, 0);
      wash.addColorStop(0, edge);
      wash.addColorStop(0.5, base);
      wash.addColorStop(1, edge);
      drawing.fillStyle = wash;
      drawing.fillRect(0, 0, 128, 256);
      drawing.strokeStyle = vein;
      drawing.lineCap = "round";
      drawing.lineWidth = 3;
      drawing.beginPath();
      drawing.moveTo(64, 256);
      drawing.lineTo(64, 0);
      drawing.stroke();
      drawing.lineWidth = 1.2;
      for (let rib = 0; rib < 11; rib += 1) {
        const y = 240 - rib * 21;
        for (const side of [-1, 1]) {
          drawing.beginPath();
          drawing.moveTo(64, y);
          drawing.quadraticCurveTo(
            64 + side * 30,
            y - 10,
            64 + side * 62,
            y - 26,
          );
          drawing.stroke();
        }
      }
    });
  }

  type Leaf = {
    at: THREE.Vector3;
    heading: THREE.Vector3;
    length: number;
    roll: number;
    shade: number;
  };
  function leaves(
    parent: THREE.Object3D,
    shape: THREE.BufferGeometry,
    surface: THREE.Material,
    items: Leaf[],
  ) {
    const batch = new THREE.InstancedMesh(shape, surface, items.length);
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const roll = new THREE.Quaternion();
    const forward = new THREE.Vector3(0, 0, 1);
    const tint = new THREE.Color();
    for (const [index, item] of items.entries()) {
      turn.setFromUnitVectors(forward, item.heading.clone().normalize());
      roll.setFromAxisAngle(forward, item.roll);
      turn.multiply(roll);
      matrix.compose(
        item.at,
        turn,
        new THREE.Vector3(item.length, item.length, item.length),
      );
      batch.setMatrixAt(index, matrix);
      batch.setColorAt(index, tint.setScalar(item.shade));
    }
    batch.instanceMatrix.needsUpdate = true;
    if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    batch.castShadow = true;
    batch.receiveShadow = true;
    batch.computeBoundingSphere();
    parent.add(batch);
    return batch;
  }

  function buildRug() {
    const rug = new THREE.Group();
    rug.position.set(0.05, 0, 0.2);
    const width = 1.82;
    const depth = 1.38;
    const weave = canvasTexture(1024, 752, drawRug);
    const loops = canvasTexture(
      64,
      64,
      (drawing) => {
        drawing.fillStyle = "#808080";
        drawing.fillRect(0, 0, 64, 64);
        for (let y = 0; y < 64; y += 4) {
          for (let x = 0; x < 64; x += 4) {
            const light = 105 + Math.round(random(x * 3 + y * 17) * 110);
            drawing.fillStyle = `rgb(${light}, ${light}, ${light})`;
            drawing.fillRect(x + (y % 8 ? 0 : 2), y, 3, 3);
          }
        }
      },
      false,
    );
    loops.wrapS = THREE.RepeatWrapping;
    loops.wrapT = THREE.RepeatWrapping;
    loops.repeat.set(40, 30);
    const pile = material("#ffffff", {
      bumpMap: loops,
      bumpScale: 0.004,
      clearcoat: 0,
      map: weave,
      roughness: 1,
      sheen: 0.15,
      sheenColor: "#fff6e6",
      sheenRoughness: 0.9,
    });
    const body = geometry("rug-body", () => {
      const shape = new RoundedBoxGeometry(width, 0.022, depth, 3, 0.011);
      const positions = shape.getAttribute("position");
      const uv = shape.getAttribute("uv");
      for (let i = 0; i < positions.count; i += 1) {
        const x = positions.getX(i);
        const z = positions.getZ(i);
        uv.setXY(i, x / width + 0.5, 0.5 - z / depth);
        // Hand-woven edges are never dead straight, and it never lies dead flat.
        positions.setX(i, x + Math.sin(z * 9) * 0.006);
        positions.setZ(i, z + Math.sin(x * 7 + 1) * 0.006);
      }
      shape.computeVertexNormals();
      return shape;
    });
    const sheet = mesh(rug, body, pile, [0, 0.012, 0]);
    sheet.castShadow = false;
    // Knotted fringe on the two short ends.
    const tassel = geometry("rug-tassel", () => {
      const strands: THREE.BufferGeometry[] = [];
      for (let strand = 0; strand < 3; strand += 1) {
        const lean = (strand - 1) * 0.006;
        strands.push(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              new THREE.Vector3(0, 0.012, 0),
              new THREE.Vector3(0.02, 0.008, lean * 0.6),
              new THREE.Vector3(0.05, 0.003, lean),
            ]),
            3,
            0.0026,
            4,
          ),
        );
      }
      const knot = new THREE.SphereGeometry(0.0055, 6, 4);
      knot.translate(0.004, 0.012, 0);
      const merged = mergeGeometries([...strands, knot]);
      for (const strand of strands) strand.dispose();
      knot.dispose();
      return merged;
    });
    const thread = material("#e9e1d0", { clearcoat: 0, roughness: 1 });
    const count = 2 * 58;
    const fringe = new THREE.InstancedMesh(tassel, thread, count);
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let index = 0; index < count; index += 1) {
      const side = index < 58 ? -1 : 1;
      const z = -depth / 2 + 0.02 + ((index % 58) / 57) * (depth - 0.04);
      turn.setFromAxisAngle(
        up,
        (side < 0 ? Math.PI : 0) + (random(index) - 0.5) * 0.5,
      );
      const length = 0.85 + random(index + 77) * 0.4;
      matrix.compose(
        new THREE.Vector3(
          side * (width / 2 - 0.002) + Math.sin(z * 9) * 0.006,
          0,
          z,
        ),
        turn,
        new THREE.Vector3(length, 1, 1),
      );
      fringe.setMatrixAt(index, matrix);
    }
    fringe.instanceMatrix.needsUpdate = true;
    fringe.receiveShadow = true;
    fringe.computeBoundingSphere();
    rug.add(fringe);
    return rug;
  }

  function buildFloorPlant() {
    const plant = new THREE.Group();
    plant.position.set(-1.33, 0, -0.42);
    plant.rotation.y = 0.5;
    contact(plant, 0.34);
    const glaze = material("#5b524b", {
      clearcoat: 0.35,
      clearcoatRoughness: 0.45,
      roughness: 0.62,
    });
    const pot = lathe("planter", [
      [0.001, 0.012],
      [0.13, 0.012],
      [0.15, 0.02],
      [0.168, 0.12],
      [0.196, 0.3],
      [0.208, 0.38],
      [0.214, 0.4],
      [0.214, 0.418],
      [0.204, 0.424],
      [0.192, 0.418],
      [0.186, 0.38],
      [0.176, 0.34],
    ]);
    mesh(plant, pot, glaze);
    const saucer = lathe("planter-saucer", [
      [0.001, 0.004],
      [0.165, 0.004],
      [0.19, 0.012],
      [0.196, 0.03],
      [0.19, 0.034],
      [0.182, 0.024],
      [0.16, 0.016],
      [0.001, 0.016],
    ]);
    mesh(plant, saucer, glaze);
    soil(plant, 0.182, 0.34);

    const bark = material("#6a4a38", { clearcoat: 0, roughness: 0.95 });
    const stem = material("#55683f", { clearcoat: 0, roughness: 0.8 });
    const trunkPath = new THREE.CatmullRomCurve3(
      (
        [
          [0, 0.34, 0],
          [0.012, 0.62, 0.008],
          [-0.012, 0.95, -0.006],
          [0.008, 1.28, 0.01],
          [-0.004, 1.58, 0.002],
          [0.004, 1.8, -0.004],
        ] as Point[]
      ).map((item) => new THREE.Vector3(...item)),
    );
    mesh(
      plant,
      taperedTube(
        "ficus-trunk",
        trunkPath.getPoints(10).map((item) => item.toArray() as Point),
        [0.03, 0.026, 0.021, 0.016, 0.011, 0.006],
        1,
        28,
        12,
      ),
      bark,
    );
    const blade = leafGeometry("ficus-leaf", 0.62);
    const foliage = material("#ffffff", {
      clearcoat: 0.45,
      clearcoatRoughness: 0.35,
      map: leafTexture("#3f6b3d", "#8fae79", "#2f5a34"),
      roughness: 0.5,
      side: THREE.DoubleSide,
    });
    const items: Leaf[] = [];
    const tangent = new THREE.Vector3();
    const tiers = 18;
    for (let tier = 0; tier < tiers; tier += 1) {
      const t = 0.2 + (tier / (tiers - 1)) * 0.8;
      const node = trunkPath.getPoint(t);
      trunkPath.getTangent(t, tangent);
      // Leaves spiral up the stem by the golden angle, as on a rubber plant.
      const angle = tier * 2.399 + 0.6;
      const reach = 0.07 + (1 - t) * 0.1;
      const outward = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const tip = node
        .clone()
        .addScaledVector(outward, reach)
        .add(new THREE.Vector3(0, reach * 0.55, 0));
      mesh(
        plant,
        taperedTube(
          `ficus-petiole-${tier}`,
          [
            node.toArray() as Point,
            node
              .clone()
              .addScaledVector(outward, reach * 0.5)
              .add(new THREE.Vector3(0, reach * 0.35, 0))
              .toArray() as Point,
            tip.toArray() as Point,
          ],
          [0.008, 0.006, 0.0045],
          1,
          6,
          8,
        ),
        stem,
      ).castShadow = false;
      const lift = 0.5 - (1 - t) * 0.55 + (random(tier) - 0.5) * 0.2;
      items.push({
        at: tip,
        heading: outward.clone().add(new THREE.Vector3(0, lift, 0)),
        length:
          (0.26 + (1 - Math.abs(t - 0.55)) * 0.1 + random(tier + 40) * 0.03) *
          (1.08 - 0.3 * t),
        roll: (random(tier + 20) - 0.5) * 0.5,
        shade: 0.82 + random(tier + 60) * 0.3,
      });
    }
    // New growth: a young leaf unfurling upright, and the red sheath beside it.
    const crown = trunkPath.getPoint(1);
    items.push({
      at: crown,
      heading: new THREE.Vector3(0.12, 1, 0.08),
      length: 0.22,
      roll: 0.4,
      shade: 1.25,
    });
    leaves(plant, blade, foliage, items);
    mesh(
      plant,
      taperedTube(
        "ficus-sheath",
        [
          crown.toArray() as Point,
          [crown.x - 0.01, crown.y + 0.06, crown.z + 0.004],
          [crown.x - 0.014, crown.y + 0.12, crown.z + 0.01],
        ],
        [0.007, 0.006, 0.001],
        1,
        6,
        6,
      ),
      material("#9a4b3c", { clearcoat: 0.3, roughness: 0.5 }),
    ).castShadow = false;
    return plant;
  }

  function buildHerbPot() {
    const herb = new THREE.Group();
    herb.position.set(0.52, DESK_TOP, 0.76);
    herb.rotation.y = -0.4;
    herb.scale.setScalar(0.95);
    contact(herb, 0.13);
    const ceramic = material("#e9dfcc", {
      clearcoat: 0.5,
      clearcoatRoughness: 0.3,
      roughness: 0.5,
    });
    const terracotta = material("#b9724f", { clearcoat: 0, roughness: 0.9 });
    mesh(
      herb,
      lathe("herb-pot", [
        [0.001, 0.008],
        [0.05, 0.008],
        [0.056, 0.014],
        [0.064, 0.06],
        [0.074, 0.1],
        [0.079, 0.104],
        [0.08, 0.124],
        [0.076, 0.128],
        [0.071, 0.124],
        [0.069, 0.106],
        [0.064, 0.098],
      ]),
      ceramic,
    );
    mesh(
      herb,
      lathe("herb-saucer", [
        [0.001, 0.002],
        [0.064, 0.002],
        [0.076, 0.008],
        [0.079, 0.018],
        [0.075, 0.02],
        [0.07, 0.012],
        [0.001, 0.01],
      ]),
      terracotta,
    );
    soil(herb, 0.068, 0.1);
    // Basil: square stems with opposite pairs of cupped leaves.
    const stemSurface = material("#6f8a4a", { clearcoat: 0, roughness: 0.8 });
    const blade = leafGeometry("basil-leaf", 0.78);
    const foliage = material("#ffffff", {
      clearcoat: 0.15,
      map: leafTexture("#5d8f45", "#a9c98a", "#4a7a3c"),
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
    const items: Leaf[] = [];
    const stems = 7;
    for (let index = 0; index < stems; index += 1) {
      const angle = index * 2.399;
      const spread = index === 0 ? 0 : 0.022 + random(index) * 0.018;
      const root = new THREE.Vector3(
        Math.cos(angle) * spread,
        0.104,
        Math.sin(angle) * spread,
      );
      const height = 0.075 + random(index + 5) * 0.05;
      const lean = new THREE.Vector3(
        Math.cos(angle),
        0,
        Math.sin(angle),
      ).multiplyScalar(index === 0 ? 0 : 0.035 + random(index + 9) * 0.03);
      const path = new THREE.QuadraticBezierCurve3(
        root,
        root
          .clone()
          .add(new THREE.Vector3(lean.x * 0.3, height * 0.6, lean.z * 0.3)),
        root.clone().add(new THREE.Vector3(lean.x, height, lean.z)),
      );
      mesh(
        herb,
        taperedTube(
          `basil-stem-${index}`,
          path.getPoints(5).map((item) => item.toArray() as Point),
          [0.0032, 0.0026, 0.0016],
          1,
          6,
          6,
        ),
        stemSurface,
      ).castShadow = false;
      const pairs = 3;
      for (let pair = 0; pair < pairs; pair += 1) {
        const t = 0.45 + (pair / (pairs - 1)) * 0.55;
        const node = path.getPoint(t);
        const twist = angle + pair * (Math.PI / 2);
        for (const side of [-1, 1]) {
          const outward = new THREE.Vector3(
            Math.cos(twist) * side,
            0,
            Math.sin(twist) * side,
          );
          items.push({
            at: node,
            heading: outward.add(new THREE.Vector3(0, 0.35 + pair * 0.25, 0)),
            length: 0.058 - pair * 0.012 + random(index * 7 + pair) * 0.01,
            roll: (random(index * 3 + pair + side) - 0.5) * 0.6,
            shade: 0.85 + random(index * 11 + pair * 5 + side) * 0.3,
          });
        }
      }
      items.push({
        at: path.getPoint(1),
        heading: new THREE.Vector3(lean.x * 2, 1, lean.z * 2),
        length: 0.03,
        roll: random(index + 31) * 3,
        shade: 1.15,
      });
    }
    leaves(herb, blade, foliage, items);
    return herb;
  }

  function buildMug() {
    const mug = new THREE.Group();
    mug.position.set(-0.57, DESK_TOP, 0.72);
    mug.rotation.y = 2.3;
    mug.scale.setScalar(SCENE_SCALE);
    contact(mug, 0.062);
    const glaze = material("#f1eee6", {
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
      roughness: 0.32,
    });
    // One wall, turned inside and out, with a foot ring and a rolled lip.
    mesh(
      mug,
      lathe("mug-body", [
        [0.001, 0.004],
        [0.024, 0.004],
        [0.027, 0.0005],
        [0.031, 0.0005],
        [0.0335, 0.004],
        [0.0385, 0.012],
        [0.0405, 0.03],
        [0.0408, 0.082],
        [0.0402, 0.0885],
        [0.0385, 0.0905],
        [0.037, 0.0885],
        [0.0366, 0.08],
        [0.0362, 0.03],
        [0.033, 0.013],
        [0.001, 0.0095],
      ]),
      glaze,
    );
    const handle = geometry("mug-handle", () => {
      const path = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.037, 0.074, 0),
        new THREE.Vector3(0.05, 0.079, 0),
        new THREE.Vector3(0.066, 0.066, 0),
        new THREE.Vector3(0.069, 0.046, 0),
        new THREE.Vector3(0.061, 0.027, 0),
        new THREE.Vector3(0.047, 0.019, 0),
        new THREE.Vector3(0.037, 0.021, 0),
      ]);
      const shape = new THREE.TubeGeometry(path, 40, 0.0046, 12);
      // A strap, not a wire: wider than it is thick.
      shape.scale(1, 1, 1.45);
      return shape;
    });
    mesh(mug, handle, glaze);
    const coffee = material("#2a1710", {
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      roughness: 0.2,
    });
    const surface = mesh(
      mug,
      geometry("mug-coffee", () => new THREE.CircleGeometry(0.0364, 48)),
      coffee,
      [0, 0.076, 0],
    );
    surface.rotation.x = -Math.PI / 2;
    surface.castShadow = false;
    const crema = mesh(
      mug,
      geometry("mug-crema", () => new THREE.RingGeometry(0.0335, 0.0364, 48)),
      material("#8a5a35", { clearcoat: 0.4, roughness: 0.5 }),
      [0, 0.0762, 0],
    );
    crema.rotation.x = -Math.PI / 2;
    crema.castShadow = false;
    return mug;
  }

  function buildNotebook() {
    const notebook = new THREE.Group();
    notebook.position.set(0.47, DESK_TOP, 0.36);
    notebook.rotation.y = 0.22;
    notebook.scale.setScalar(1.2);
    const width = 0.2;
    const depth = 0.28;
    const shadow = contact(notebook, 0.2);
    shadow.scale.set(width * 1.25, depth * 1.2, 1);
    const cloth = canvasTexture(
      64,
      64,
      (drawing) => {
        for (let y = 0; y < 64; y += 1) {
          for (let x = 0; x < 64; x += 1) {
            const light =
              118 +
              Math.round(random(x * 13 + y * 57) * 30) +
              ((x + y) % 2) * 22;
            drawing.fillStyle = `rgb(${light}, ${light}, ${light})`;
            drawing.fillRect(x, y, 1, 1);
          }
        }
      },
      false,
    );
    cloth.wrapS = THREE.RepeatWrapping;
    cloth.wrapT = THREE.RepeatWrapping;
    cloth.repeat.set(10, 14);
    const cover = material("#f3f1ea", {
      bumpMap: cloth,
      bumpScale: 0.0012,
      clearcoat: 0.05,
      roughness: 0.78,
    });
    const board = geometry(
      "notebook-board",
      () => new RoundedBoxGeometry(width, 0.0035, depth, 3, 0.0016),
    );
    mesh(notebook, board, cover, [0, 0.001_75, 0]);
    mesh(notebook, board, cover, [0, 0.025_75, 0]);
    // The spine wraps the block; the boards overhang the pages on three sides.
    mesh(
      notebook,
      geometry("notebook-spine", () => {
        const shape = new THREE.CylinderGeometry(
          0.0138,
          0.0138,
          depth,
          20,
          1,
          false,
          Math.PI,
          Math.PI,
        );
        shape.rotateX(Math.PI / 2);
        shape.scale(0.42, 1, 1);
        return shape;
      }),
      cover,
      [-width / 2 + 0.001, 0.013_75, 0],
    );
    const edges = canvasTexture(8, 64, (drawing) => {
      for (let y = 0; y < 64; y += 1) {
        const light = 226 + Math.round(random(y) * 24);
        drawing.fillStyle = `rgb(${light}, ${light - 4}, ${light - 14})`;
        drawing.fillRect(0, y, 8, 1);
      }
    });
    edges.wrapT = THREE.RepeatWrapping;
    edges.repeat.set(1, 1.6);
    edges.magFilter = THREE.NearestFilter;
    const pages = material("#ffffff", {
      clearcoat: 0,
      map: edges,
      roughness: 0.95,
    });
    mesh(
      notebook,
      geometry(
        "notebook-pages",
        () => new THREE.BoxGeometry(width - 0.008, 0.0205, depth - 0.01),
      ),
      pages,
      [0.002, 0.013_75, 0],
    );
    // Debossed panel and the elastic closure.
    const panel = mesh(
      notebook,
      geometry(
        "notebook-panel",
        () => new RoundedBoxGeometry(0.07, 0.0006, 0.034, 2, 0.0003),
      ),
      material("#e2dfd6", { clearcoat: 0, roughness: 0.9 }),
      [0.01, 0.0275, 0.07],
    );
    panel.castShadow = false;
    const elastic = material("#2f3b52", { clearcoat: 0, roughness: 0.9 });
    mesh(
      notebook,
      geometry(
        "notebook-elastic",
        () => new RoundedBoxGeometry(0.0085, 0.031, depth + 0.004, 2, 0.0012),
      ),
      elastic,
      [width / 2 - 0.026, 0.013_75, 0],
    );
    const ribbon = mesh(
      notebook,
      geometry("notebook-ribbon", () => {
        const path = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.02, 0.014, depth / 2 - 0.004),
          new THREE.Vector3(0.022, 0.011, depth / 2 + 0.012),
          new THREE.Vector3(0.03, 0.002, depth / 2 + 0.03),
          new THREE.Vector3(0.042, 0.0012, depth / 2 + 0.052),
        ]);
        return new THREE.TubeGeometry(path, 16, 0.0045, 6);
      }),
      material("#35518a", { clearcoat: 0, roughness: 0.8, sheen: 0.5 }),
    );
    // Flattened into a woven tape.
    ribbon.scale.y = 0.45;
    ribbon.castShadow = false;

    // The pen he keeps beside it.
    const pen = new THREE.Group();
    pen.position.set(width / 2 + 0.032, 0.0062, 0.02);
    pen.rotation.set(Math.PI / 2, 0, -0.35, "YXZ");
    notebook.add(pen);
    const barrel = material("#2b2f33", { clearcoat: 0.2, roughness: 0.42 });
    const steel = material("#c4c9cd", { metalness: 0.95, roughness: 0.25 });
    mesh(
      pen,
      lathe(
        "pen-body",
        [
          [0.0006, -0.074],
          [0.0012, -0.0725],
          [0.0044, -0.058],
          [0.0052, -0.05],
          [0.0055, 0.02],
          [0.0055, 0.062],
          [0.005, 0.066],
          [0.0001, 0.0665],
        ],
        20,
      ),
      barrel,
    );
    mesh(
      pen,
      lathe(
        "pen-trim",
        [
          [0.0057, -0.051],
          [0.0058, -0.048],
          [0.0057, -0.045],
        ],
        20,
      ),
      steel,
    );
    mesh(
      pen,
      lathe(
        "pen-tip",
        [
          [0.0004, -0.0775],
          [0.0013, -0.072],
        ],
        12,
      ),
      steel,
    );
    const clip = mesh(
      pen,
      geometry(
        "pen-clip",
        () => new RoundedBoxGeometry(0.0026, 0.04, 0.0012, 2, 0.0005),
      ),
      steel,
      [0, 0.043, 0.0063],
    );
    clip.castShadow = false;
    return notebook;
  }

  return {
    buildFloorPlant,
    buildHerbPot,
    buildMug,
    buildNotebook,
    buildRug,
    contact,
  };
}

/**
 * Set dressing arrives after the workstation is on screen: each piece is built
 * in its own idle slice and grows into place.
 */
export function createSetDressing(
  parent: THREE.Object3D,
  models: ReturnType<typeof createPropModels>,
  onReady: () => void,
) {
  const group = new THREE.Group();
  group.name = "set-dressing";
  parent.add(group);
  const growing: {
    root: THREE.Object3D;
    target: THREE.Vector3;
    age: number;
  }[] = [];
  const queue = [
    models.buildRug,
    models.buildFloorPlant,
    models.buildHerbPot,
    models.buildMug,
    models.buildNotebook,
  ];
  let timer = 0;
  let disposed = false;
  const next = () => {
    const build = queue.shift();
    if (disposed || !build) return;
    const root = build();
    growing.push({ age: 0, root, target: root.scale.clone() });
    root.scale.setScalar(0.0001);
    group.add(root);
    onReady();
    timer = window.setTimeout(next, 60);
  };
  timer = window.setTimeout(next, 120);

  function update(delta: number, motion: number) {
    for (let index = growing.length - 1; index >= 0; index -= 1) {
      const item = growing[index];
      item.age += motion ? delta : GROW_SECONDS;
      const amount = Math.min(1, item.age / GROW_SECONDS);
      item.root.scale
        .copy(item.target)
        .multiplyScalar(Math.max(0.0001, easeOutBack(amount)));
      if (amount >= 1) growing.splice(index, 1);
    }
    // True while a piece is still arriving or growing.
    return growing.length > 0 || queue.length > 0;
  }

  function dispose() {
    disposed = true;
    window.clearTimeout(timer);
    parent.remove(group);
  }

  return { dispose, update };
}
