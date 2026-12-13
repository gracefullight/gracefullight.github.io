import * as THREE from "three";
import { smoothstep } from "./scene-primitives";

/** Skull rings from chin to crown: y, half width, front depth, back depth, centre z. */
const SKULL: [number, number, number, number, number][] = [
  [-0.475, 0.0, 0.0, 0.0, 0.15],
  [-0.467, 0.09, 0.09, 0.06, 0.15],
  [-0.44, 0.16, 0.18, 0.12, 0.13],
  [-0.382, 0.224, 0.252, 0.19, 0.095],
  [-0.3, 0.272, 0.305, 0.27, 0.055],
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
export const bump = (
  x: number,
  y: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
) => Math.exp(-(((x - cx) / rx) ** 2) - ((y - cy) / ry) ** 2);
/** 1 below `low`, easing to 0 at `high`. */
export const fade = (low: number, high: number, value: number) =>
  1 - smoothstep(low, high, value);
/** The mouth seam lifts toward the corners: a calm, closed smile. */
export const mouthLine = (x: number) => -0.318 + 1.25 * x * x;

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
