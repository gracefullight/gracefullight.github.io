/* Adapted from React Bits SideRays (TS + CSS variant).
   https://github.com/DavidHDev/react-bits - Copyright (c) 2026 David Haz.
   MIT + Commons Clause License Condition v1.0; see ./LICENSE.md.
   Changes: the render loop is split into helpers (same shaders and maths);
   the canvas is decorative only. Raw WebGL2, no dependencies. */

import type { CSSProperties } from "react";

import { useEffect, useRef, useState } from "react";
import "./side-rays.css";

type Origin =
  | "top-right"
  | "top-left"
  | "bottom-right"
  | "bottom-left"
  | "right"
  | "left";

export interface SideRaysProps {
  blend?: number;
  className?: string;
  density?: number;
  dust?: number;
  falloff?: number;
  followMouse?: boolean;
  glow?: number;
  intensity?: number;
  intro?: boolean;
  lightMode?: boolean;
  maxDevicePixelRatio?: number;
  mouseInfluence?: number;
  opacity?: number;
  origin?: Origin;
  rayColor1?: string;
  rayColor2?: string;
  saturation?: number;
  sharpness?: number;
  speed?: number;
  spread?: number;
  style?: CSSProperties;
  tilt?: number;
}

interface Frame {
  flipX: number;
  flipY: number;
  side: number;
}

interface Settings {
  blend: number;
  colorA: number[];
  colorB: number[];
  density: number;
  dust: number;
  falloff: number;
  followMouse: boolean;
  frame: Frame;
  glow: number;
  intensity: number;
  intro: boolean;
  light: boolean;
  maxRatio: number;
  mouseInfluence: number;
  opacity: number;
  saturation: number;
  sharpness: number;
  speed: number;
  spread: number;
  tilt: number;
}

interface Program {
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

interface Motion {
  aim: { value: number; velocity: number };
  focus: { angle: number; strength: number };
  reveal: number;
  time: number;
}

interface Pointer {
  inside: boolean;
  x: number;
  y: number;
}

const PIXEL_BUDGET = 2.4e6;
const TAU = Math.PI * 2;

const ORIGINS: Record<Origin, Frame> = {
  "bottom-left": { flipX: 1, flipY: 1, side: 0 },
  "bottom-right": { flipX: 0, flipY: 1, side: 0 },
  left: { flipX: 1, flipY: 0, side: 1 },
  right: { flipX: 0, flipY: 0, side: 1 },
  "top-left": { flipX: 1, flipY: 0, side: 0 },
  "top-right": { flipX: 0, flipY: 0, side: 0 },
};

const VERTEX = `#version 300 es
const vec2 corners[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(corners[gl_VertexID], 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uBlend;
uniform float uIntensity;
uniform float uSpread;
uniform float uDensity;
uniform float uSharpness;
uniform float uFalloff;
uniform float uGlow;
uniform float uSaturation;
uniform float uDust;
uniform float uOpacity;
uniform float uReveal;
uniform float uLight;
uniform vec3 uFrame;
uniform float uAim;
uniform vec3 uFocus;
uniform float uSway;
out vec4 fragColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}

float shafts(float u, float t, float seed, float aa) {
  float sway = (0.4 * sin(t * 0.31 + seed) + 0.24 * sin(t * 0.17 + seed * 2.3)) * uSway;
  float n = 0.7 * noise(vec2(u + sway + seed, t * 0.3)) + 0.3 * noise(vec2(u * 2.4 + sway * 1.5 + seed * 1.7, t * 0.45 + 3.0));
  float width = mix(0.5, 0.1, uSharpness);
  float s = mix(smoothstep(0.5 - width, 0.5 + width, n), 0.5, aa);
  return mix(0.05, 1.0, s);
}

float motes(vec2 p, float cell, float t, float seed) {
  p += vec2(t * 0.021, -t * 0.013) + seed * 7.31;
  vec2 grid = p / cell;
  vec2 id = floor(grid);
  vec2 f = grid - id;
  float h = hash(id + seed);
  if (h > 0.5) return 0.0;
  vec2 center = 0.25 + 0.5 * vec2(hash(id + 1.7 + seed), hash(id + 3.1 + seed));
  center += 0.1 * vec2(sin(t * 0.7 + h * 31.0), cos(t * 0.6 + h * 23.0));
  float size = mix(0.035, 0.09, hash(id + 5.3 + seed));
  float edge = length(fwidth(grid)) * 0.7;
  float twinkle = 0.55 + 0.45 * sin(t * 1.9 + h * 41.0);
  return (1.0 - smoothstep(size - edge, size + edge, length(f - center))) * twinkle;
}

void main() {
  float aspect = uResolution.x / uResolution.y;
  vec2 q = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  if (uFrame.x > 0.5) q.x = -q.x;
  if (uFrame.y > 0.5) q.y = -q.y;
  vec2 source = uFrame.z > 0.5 ? vec2(aspect * 0.5 + 0.42, 0.3) : vec2(aspect * 0.5 + 0.1, 0.62);
  float heading = (uFrame.z > 0.5 ? 3.42 : -2.48) + uAim + 0.035 * sin(uTime * 0.21) * uSway;
  vec2 v = q - source;
  float r = length(v);
  float angle = mod(atan(v.y, v.x) - heading + 3.14159265, 6.28318531) - 3.14159265;
  float t = uTime;
  float u = angle * uDensity;
  float aa = smoothstep(0.12, 0.45, fwidth(u));
  float offset = uSpread * 0.22;
  float fanA = exp(-pow((angle + offset) / uSpread, 2.0) * 1.4);
  float fanB = exp(-pow((angle - offset) / (uSpread * 1.15), 2.0) * 1.4);
  float focus = 1.0 + uFocus.z * exp(-pow((angle - uFocus.x) / uFocus.y, 2.0));
  float lightA = fanA * shafts(u, t, 0.0, aa) * focus;
  float lightB = fanB * shafts(u * 0.83, t * 0.6, 17.0, aa) * focus;
  float reach = 1.0 / (1.0 + pow(r / 0.4, uFalloff));
  vec3 glowColor = mix(uColorA, uColorB, uBlend);
  vec3 light = (uColorA * lightA * (1.0 - uBlend) + uColorB * lightB * uBlend) * 2.0 * reach;
  light += glowColor * uGlow * exp(-pow(r / 0.4, 2.0));
  if (uDust > 0.0) {
    float sparkle = motes(q, 0.06, t, 0.0) + 0.7 * motes(q, 0.038, t * 0.8, 9.0);
    light += mix(glowColor, vec3(1.0), 0.6) * sparkle * (lightA + lightB) * reach * uDust * 2.5;
  }
  light *= uIntensity * (1.0 - smoothstep(uReveal * 2.6 - 0.45, uReveal * 2.6, r)) * smoothstep(0.0, 0.35, uReveal);
  float gray = dot(light, vec3(0.2126, 0.7152, 0.0722));
  light = max(mix(vec3(gray), light, uSaturation), 0.0);
  float peak = max(light.r, max(light.g, light.b));
  float grain = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  if (uLight > 0.5) {
    vec3 ink = pow(light / max(peak, 1e-4), vec3(2.0)) * 0.75;
    float alpha = clamp(pow(1.0 - exp(-peak * 2.6), 2.5) * 0.9 * uOpacity + grain, 0.0, 1.0);
    fragColor = vec4(pow(ink, vec3(1.0 / 2.2)) * alpha, alpha);
    return;
  }
  float mapped = 1.0 - exp(-peak);
  vec3 tone = light * (mapped / max(peak, 1e-4));
  tone = mix(tone, vec3(mapped), smoothstep(0.7, 1.0, mapped) * 0.55);
  vec3 shown = clamp(tone * uOpacity, 0.0, 1.0);
  float alpha = max(shown.r, max(shown.g, shown.b));
  vec3 color = clamp(shown * alpha + grain, 0.0, 1.0);
  fragColor = vec4(min(color, vec3(alpha)), alpha);
}`;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const wrapAngle = (angle: number) =>
  ((((angle + Math.PI) % TAU) + TAU) % TAU) - Math.PI;

const parseColor = (value: string): number[] => {
  const text = String(value || "").trim();
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const full =
      hex[1].length === 3
        ? hex[1].replace(/./g, (digit) => digit + digit)
        : hex[1];
    return [0, 2, 4].map(
      (index) => Number.parseInt(full.slice(index, index + 2), 16) / 255,
    );
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
  if (rgb) {
    return [rgb[1], rgb[2], rgb[3]].map((channel) =>
      clamp(Number.parseFloat(channel) / 255, 0, 1),
    );
  }
  return [1, 1, 1];
};

const geometryFor = (frame: Frame, aspect: number) => ({
  heading: frame.side ? 3.42 : -2.48,
  source: frame.side ? [aspect * 0.5 + 0.42, 0.3] : [aspect * 0.5 + 0.1, 0.62],
});

const compile = (gl: WebGL2RenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error(gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
};

const collectUniforms = (gl: WebGL2RenderingContext, program: WebGLProgram) => {
  const uniforms: Program["uniforms"] = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let index = 0; index < count; index++) {
    const info = gl.getActiveUniform(program, index);
    if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
  }
  return uniforms;
};

const link = (gl: WebGL2RenderingContext): Program | null => {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = vertex && fragment ? gl.createProgram() : null;
  if (!(vertex && fragment && program)) {
    if (vertex) gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
    return null;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return { program, uniforms: collectUniforms(gl, program) };
};

const toSettings = (
  props: Required<Omit<SideRaysProps, "className" | "style">>,
): Settings => ({
  blend: clamp(props.blend, 0, 1),
  colorA: parseColor(props.rayColor1),
  colorB: parseColor(props.rayColor2),
  density: clamp(props.density, 1, 40),
  dust: clamp(props.dust, 0, 1),
  falloff: clamp(props.falloff, 0.2, 6),
  followMouse: props.followMouse,
  frame: ORIGINS[props.origin] ?? ORIGINS["top-right"],
  glow: Math.max(0, props.glow) * 1.2,
  intensity: Math.max(0, props.intensity) * 0.75,
  intro: props.intro,
  light: props.lightMode,
  maxRatio: clamp(props.maxDevicePixelRatio, 0.5, 3),
  mouseInfluence: clamp(props.mouseInfluence, 0, 1),
  opacity: clamp(props.opacity, 0, 1),
  saturation: Math.max(0, props.saturation),
  sharpness: clamp(props.sharpness, 0, 1),
  speed: Math.max(0, props.speed) * 0.4,
  spread: clamp(props.spread, 0.1, 8) * 0.225,
  tilt: (clamp(props.tilt, -180, 180) * Math.PI) / 180,
});

const pointerAngle = (
  s: Settings,
  pointer: Pointer,
  size: { height: number; width: number },
) => {
  const x = (pointer.x - size.width / 2) / size.height;
  const y = (size.height / 2 - pointer.y) / size.height;
  const fx = s.frame.flipX ? -x : x;
  const fy = s.frame.flipY ? -y : y;
  const { source, heading } = geometryFor(s.frame, size.width / size.height);
  return wrapAngle(
    Math.atan2(fy - source[1], fx - source[0]) - heading - s.tilt,
  );
};

/** Advances time, intro reveal and the pointer-follow spring by dt seconds.
    Returns true while the aim/focus spring is still settling. */
const stepMotion = (
  motion: Motion,
  s: Settings,
  dt: number,
  pointed: number | null,
  reduced: boolean,
) => {
  motion.time += dt * s.speed * (reduced ? 0.3 : 1);
  if (motion.reveal < 1) motion.reveal = Math.min(1, motion.reveal + dt / 1.6);

  const tracking = pointed !== null;
  const target = tracking
    ? clamp(pointed, -s.spread, s.spread) * s.mouseInfluence
    : 0;
  const focusTarget = tracking ? s.mouseInfluence : 0;
  const ease = 1 - Math.exp(-dt * 6);
  const { aim, focus } = motion;
  if (tracking) {
    const limit = s.spread * 1.5;
    focus.angle +=
      (clamp(pointed - aim.value, -limit, limit) - focus.angle) * ease;
  }
  focus.strength += (focusTarget - focus.strength) * ease;
  const stiffness = 18;
  const damping = 2 * Math.sqrt(stiffness);
  aim.velocity +=
    ((target - aim.value) * stiffness - aim.velocity * damping) * dt;
  aim.value += aim.velocity * dt;

  return (
    Math.abs(target - aim.value) > 1e-4 ||
    Math.abs(aim.velocity) > 1e-4 ||
    Math.abs(focusTarget - focus.strength) > 1e-3
  );
};

const draw = (
  gl: WebGL2RenderingContext,
  shader: Program,
  vao: WebGLVertexArrayObject | null,
  s: Settings,
  motion: Motion,
  reduced: boolean,
) => {
  const { width, height } = gl.canvas;
  gl.viewport(0, 0, width, height);
  // biome-ignore lint/correctness/useHookAtTopLevel: WebGL API, not a React hook.
  gl.useProgram(shader.program);
  gl.bindVertexArray(vao);
  const u = shader.uniforms;
  gl.uniform2f(u.uResolution, width, height);
  gl.uniform1f(u.uTime, motion.time);
  gl.uniform3f(u.uColorA, s.colorA[0], s.colorA[1], s.colorA[2]);
  gl.uniform3f(u.uColorB, s.colorB[0], s.colorB[1], s.colorB[2]);
  gl.uniform1f(u.uBlend, s.blend);
  gl.uniform1f(u.uIntensity, s.intensity);
  gl.uniform1f(u.uSpread, s.spread);
  gl.uniform1f(u.uDensity, s.density);
  gl.uniform1f(u.uSharpness, s.sharpness);
  gl.uniform1f(u.uFalloff, s.falloff);
  gl.uniform1f(u.uGlow, s.glow);
  gl.uniform1f(u.uSaturation, s.saturation);
  gl.uniform1f(u.uDust, s.dust);
  gl.uniform1f(u.uOpacity, s.opacity);
  gl.uniform1f(u.uReveal, 1 - (1 - motion.reveal) ** 3);
  gl.uniform1f(u.uLight, s.light ? 1 : 0);
  gl.uniform3f(u.uFrame, s.frame.flipX, s.frame.flipY, s.frame.side);
  gl.uniform1f(u.uAim, s.tilt + motion.aim.value);
  gl.uniform3f(
    u.uFocus,
    motion.focus.angle,
    Math.max(0.06, s.spread * 0.25),
    motion.focus.strength * 1.4,
  );
  gl.uniform1f(u.uSway, reduced ? 0 : 1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};

const resizeCanvas = (
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  maxRatio: number,
) => {
  const rect = container.getBoundingClientRect();
  const cssWidth = Math.max(1, rect.width);
  const cssHeight = Math.max(1, rect.height);
  const ratio = Math.min(
    window.devicePixelRatio || 1,
    maxRatio,
    Math.sqrt(PIXEL_BUDGET / (cssWidth * cssHeight)),
  );
  const width = Math.max(1, Math.round(cssWidth * ratio));
  const height = Math.max(1, Math.round(cssHeight * ratio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return { height: cssHeight, width: cssWidth };
};

interface RendererOptions {
  canvas: HTMLCanvasElement;
  container: HTMLElement;
  firstRun: boolean;
  onRestored: () => void;
  settingsRef: { current: Settings };
  wakeRef: { current: (() => void) | null };
}

/** Starts the render loop; returns a cleanup function. */
const startRenderer = ({
  canvas,
  container,
  firstRun,
  onRestored,
  settingsRef,
  wakeRef,
}: RendererOptions) => {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: "high-performance",
    premultipliedAlpha: true,
    stencil: false,
  });
  const shader = gl ? link(gl) : null;
  if (!(gl && shader)) return () => undefined;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const vao = gl.createVertexArray();
  let size = { height: 1, width: 1 };
  const pointer: Pointer = { inside: false, x: 0, y: 0 };
  const motion: Motion = {
    aim: { value: 0, velocity: 0 },
    focus: { angle: 0, strength: 0 },
    reveal: settingsRef.current.intro && !reduced && firstRun ? 0 : 1,
    time: Math.random() * 100,
  };
  let raf = 0;
  let last = 0;
  let visible = true;
  let pageVisible = document.visibilityState !== "hidden";
  let lost = false;
  let resizePending = false;

  const frame = (now: number) => {
    raf = 0;
    if (resizePending) {
      resizePending = false;
      size = resizeCanvas(container, canvas, settingsRef.current.maxRatio);
    }
    if (lost) return;
    const s = settingsRef.current;
    const dt = clamp((now - last) / 1000 || 0, 0, 0.05);
    last = Math.max(last, now);
    const tracking = s.followMouse && pointer.inside && !reduced;
    const settling = stepMotion(
      motion,
      s,
      dt,
      tracking ? pointerAngle(s, pointer, size) : null,
      reduced,
    );
    draw(gl, shader, vao, s, motion, reduced);

    const busy = (s.speed > 0 && !reduced) || motion.reveal < 1 || settling;
    if (busy && visible && pageVisible) raf = requestAnimationFrame(frame);
  };

  const wake = () => {
    if (raf || lost || !visible || !pageVisible) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const resize = () => {
    resizePending = true;
    wake();
  };
  wakeRef.current = resize;

  const onPointerMove = (event: PointerEvent) => {
    const rect = container.getBoundingClientRect();
    pointer.x = event.clientX - rect.left;
    pointer.y = event.clientY - rect.top;
    pointer.inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    wake();
  };
  const onLeave = () => {
    pointer.inside = false;
    wake();
  };
  const onPointerUp = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") onLeave();
  };
  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const onVisibility = () => {
    pageVisible = document.visibilityState !== "hidden";
    wake();
  };

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerup", onPointerUp, { passive: true });
  window.addEventListener("pointercancel", onPointerUp, { passive: true });
  document.documentElement.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  document.addEventListener("visibilitychange", onVisibility);

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  const intersection = new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting);
    wake();
  });
  intersection.observe(container);

  resize();

  return () => {
    cancelAnimationFrame(raf);
    wakeRef.current = null;
    resizeObserver.disconnect();
    intersection.disconnect();
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    document.documentElement.removeEventListener("pointerleave", onLeave);
    document.removeEventListener("visibilitychange", onVisibility);
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    if (!gl.isContextLost()) {
      gl.deleteVertexArray(vao);
      gl.deleteProgram(shader.program);
    }
  };
};

export default function SideRays({
  rayColor1 = "#FFC46B",
  rayColor2 = "#96c8ff",
  blend = 0.6,
  origin = "top-right",
  speed = 2.5,
  intensity = 2,
  spread = 2,
  density = 5,
  sharpness = 0.5,
  tilt = 0,
  falloff = 1.6,
  glow = 1,
  saturation = 1,
  dust = 0,
  followMouse = true,
  mouseInfluence = 0.5,
  intro = true,
  lightMode = false,
  opacity = 1,
  maxDevicePixelRatio = 2,
  className = "",
  style,
}: SideRaysProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wakeRef = useRef<(() => void) | null>(null);
  const [generation, setGeneration] = useState(0);

  const settingsRef = useRef<Settings | null>(null);
  settingsRef.current = toSettings({
    blend,
    density,
    dust,
    falloff,
    followMouse,
    glow,
    intensity,
    intro,
    lightMode,
    maxDevicePixelRatio,
    mouseInfluence,
    opacity,
    origin,
    rayColor1,
    rayColor2,
    saturation,
    sharpness,
    speed,
    spread,
    tilt,
  });

  // Re-render with new props: redraw (a paused loop needs one frame).
  useEffect(() => {
    wakeRef.current?.();
  });

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!(container && canvas && settingsRef.current)) return;
    return startRenderer({
      canvas,
      container,
      firstRun: generation === 0,
      onRestored: () => setGeneration((value) => value + 1),
      settingsRef: settingsRef as { current: Settings },
      wakeRef,
    });
  }, [generation]);

  return (
    <div
      aria-hidden="true"
      className={`side-rays${className ? ` ${className}` : ""}`}
      ref={containerRef}
      style={style}
    >
      <canvas className="side-rays__canvas" ref={canvasRef} />
    </div>
  );
}
