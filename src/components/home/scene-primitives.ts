import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { createSceneMaterials } from "./scene-materials";
export type Point = [number, number, number];
type ProfileRing = [number, number, number, number?];
const TUBE_SEGMENTS = 56;
const TUBE_SIDES = 24;
export const UP = new THREE.Vector3(0, 1, 0);
export const smoothstep = (start: number, end: number, value: number) =>
  THREE.MathUtils.smoothstep(value, start, end);
export function sample(values: number[], t: number) {
  const point = t * (values.length - 1);
  const index = Math.min(values.length - 2, Math.floor(point));
  return THREE.MathUtils.lerp(
    values[index],
    values[index + 1],
    smoothstep(0, 1, point - index),
  );
}

export function createScenePrimitives() {
  const geometries = new Map<string, THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const skeletons = new Set<THREE.Skeleton>();
  function geometry(key: string, make: () => THREE.BufferGeometry) {
    const cached = geometries.get(key);
    if (cached) return cached;
    const result = make();
    geometries.set(key, result);
    return result;
  }

  function material(
    color: string,
    options: THREE.MeshPhysicalMaterialParameters = {},
  ) {
    const result = new THREE.MeshPhysicalMaterial({
      clearcoat: 0.12,
      clearcoatRoughness: 0.65,
      color,
      metalness: 0,
      roughness: 0.57,
      ...options,
    });
    materials.add(result);
    return result;
  }

  const sphere = geometry("sphere", () => new THREE.SphereGeometry(1, 32, 24));
  const cylinder = geometry(
    "cylinder",
    () => new THREE.CylinderGeometry(1, 1, 1, 40),
  );

  function mesh(
    parent: THREE.Object3D,
    shape: THREE.BufferGeometry,
    surface: THREE.Material,
    position: Point = [0, 0, 0],
    scale: Point = [1, 1, 1],
  ) {
    const result = new THREE.Mesh(shape, surface);
    result.position.set(...position);
    result.scale.set(...scale);
    result.castShadow = true;
    result.receiveShadow = true;
    parent.add(result);
    return result;
  }

  /**
   * A box at its true size with a true edge radius, so a key and a desk leg
   * do not share one stretched bevel.
   */
  function rounded(
    parent: THREE.Object3D,
    surface: THREE.Material,
    position: Point,
    size: Point,
    radius = Math.min(0.006, Math.min(...size) * 0.3),
  ) {
    const small = Math.max(...size) < 0.09;
    const shape = geometry(
      `box-${size.join("x")}-${radius}`,
      () => new RoundedBoxGeometry(...size, small ? 1 : 3, radius),
    );
    const result = mesh(parent, shape, surface, position);
    // Subpixel hardware still receives light without another shadow-map draw.
    result.castShadow = !small;
    return result;
  }

  /**
   * A plate lying flat: rounded in plan, with a small bevel on its edges.
   * Its uv runs in scene units across the top face.
   */
  function slab(
    key: string,
    width: number,
    depth: number,
    thickness: number,
    corner: number,
    bevel = Math.min(0.004, thickness * 0.3),
  ) {
    return geometry(key, () => {
      const w = width / 2 - bevel;
      const d = depth / 2 - bevel;
      const r = Math.max(0.001, corner - bevel);
      const outline = new THREE.Shape();
      outline.moveTo(-w + r, -d);
      outline.lineTo(w - r, -d);
      outline.absarc(w - r, -d + r, r, -Math.PI / 2, 0, false);
      outline.lineTo(w, d - r);
      outline.absarc(w - r, d - r, r, 0, Math.PI / 2, false);
      outline.lineTo(-w + r, d);
      outline.absarc(-w + r, d - r, r, Math.PI / 2, Math.PI, false);
      outline.lineTo(-w, -d + r);
      outline.absarc(-w + r, -d + r, r, Math.PI, Math.PI * 1.5, false);
      const result = new THREE.ExtrudeGeometry(outline, {
        bevelEnabled: true,
        bevelSegments: 3,
        bevelSize: bevel,
        bevelThickness: bevel,
        curveSegments: 10,
        depth: thickness - bevel * 2,
        steps: 1,
      });
      result.translate(0, 0, -(thickness - bevel * 2) / 2);
      result.rotateX(-Math.PI / 2);
      return result;
    });
  }

  function ellipsoid(
    parent: THREE.Object3D,
    surface: THREE.Material,
    position: Point,
    scale: Point,
  ) {
    return mesh(parent, sphere, surface, position, scale);
  }

  function rod(
    parent: THREE.Object3D,
    surface: THREE.Material,
    from: Point,
    to: Point,
    radius: number,
  ) {
    const start = new THREE.Vector3(...from);
    const end = new THREE.Vector3(...to);
    const direction = end.clone().sub(start);
    const result = mesh(
      parent,
      cylinder,
      surface,
      [0, 0, 0],
      [radius, direction.length(), radius],
    );
    result.position.copy(start.add(end).multiplyScalar(0.5));
    result.quaternion.setFromUnitVectors(UP, direction.normalize());
    return result;
  }

  function curve(
    parent: THREE.Object3D,
    surface: THREE.Material,
    points: Point[],
    radius: number,
  ) {
    const path = new THREE.CatmullRomCurve3(
      points.map((point) => new THREE.Vector3(...point)),
    );
    const shape = geometry(
      `curve-${geometries.size}`,
      () => new THREE.TubeGeometry(path, 28, radius, 8, false),
    );
    return mesh(parent, shape, surface);
  }

  function ring(
    parent: THREE.Object3D,
    surface: THREE.Material,
    radius: number,
    thickness: number,
    position: Point,
  ) {
    const shape = geometry(
      `ring-${radius}-${thickness}`,
      () => new THREE.TorusGeometry(radius, thickness, 10, 64),
    );
    return mesh(parent, shape, surface, position);
  }

  // Continuous, tapered surfaces keep knees and elbows part of one silhouette.
  function taperedTube(
    key: string,
    points: Point[],
    radii: number[],
    depth = 1,
    segments = TUBE_SEGMENTS,
    sides = TUBE_SIDES,
  ) {
    return geometry(key, () => {
      const path = new THREE.CatmullRomCurve3(
        points.map((point) => new THREE.Vector3(...point)),
        false,
        "catmullrom",
        0.3,
      );
      const frames = path.computeFrenetFrames(segments, false);
      const vertices: number[] = [];
      const indices: number[] = [];
      const uvs: number[] = [];
      const offset = new THREE.Vector3();
      for (let section = 0; section <= segments; section += 1) {
        const t = section / segments;
        const center = path.getPointAt(t);
        const radius = sample(radii, t);
        for (let side = 0; side <= sides; side += 1) {
          const angle = (side / sides) * Math.PI * 2;
          offset
            .copy(frames.normals[section])
            .multiplyScalar(Math.cos(angle) * radius);
          offset.addScaledVector(
            frames.binormals[section],
            Math.sin(angle) * radius * depth,
          );
          vertices.push(
            center.x + offset.x,
            center.y + offset.y,
            center.z + offset.z,
          );
          uvs.push(side / sides, t);
          if (section < segments && side < sides) {
            const a = section * (sides + 1) + side;
            const b = a + sides + 1;
            indices.push(a, a + 1, b, b, a + 1, b + 1);
          }
        }
      }
      const result = new THREE.BufferGeometry();
      result.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(vertices, 3),
      );
      result.setIndex(indices);
      result.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      result.computeVertexNormals();
      return result;
    });
  }

  function loft(key: string, rings: ProfileRing[], roundness = 1) {
    return geometry(key, () => {
      const vertices: number[] = [];
      const indices: number[] = [];
      const uvs: number[] = [];
      const count = 48;
      const steps = 48;
      const profile = new THREE.CatmullRomCurve3(
        rings.map(([y, width, depth]) => new THREE.Vector3(width, y, depth)),
        false,
        "centripetal",
      );
      const offsets = rings.map((item) => item[3] ?? 0);
      for (let level = 0; level <= steps; level += 1) {
        const t = level / steps;
        const section = profile.getPoint(t);
        for (let side = 0; side <= count; side += 1) {
          const angle = (side / count) * Math.PI * 2;
          const cosine = Math.cos(angle);
          const sine = Math.sin(angle);
          vertices.push(
            Math.sign(cosine) *
              Math.abs(cosine) ** roundness *
              Math.max(0.001, section.x),
            section.y,
            Math.sign(sine) *
              Math.abs(sine) ** roundness *
              Math.max(0.001, section.z) +
              sample(offsets, t),
          );
          uvs.push(side / count, t);
          if (level < steps && side < count) {
            const a = level * (count + 1) + side;
            const b = a + count + 1;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
          }
        }
      }
      const result = new THREE.BufferGeometry();
      result.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(vertices, 3),
      );
      result.setIndex(indices);
      result.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      result.computeVertexNormals();
      return result;
    });
  }

  const surfaces = createSceneMaterials(material, textures);
  return {
    curve,
    cylinder,
    ellipsoid,
    geometries,
    geometry,
    loft,
    material,
    materials,
    mesh,
    ring,
    rod,
    rounded,
    skeletons,
    slab,
    sphere,
    surfaces,
    taperedTube,
    textures,
  };
}
export type ModelContext = ReturnType<typeof createScenePrimitives>;
