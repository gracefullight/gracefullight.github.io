import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createAvatarAnimation } from "./avatar-animation";
import { createArmModel } from "./avatar-arms";
import { createClothingModel } from "./avatar-clothing";
import { createHeadModel } from "./avatar-head";
import { batchSceneDetails } from "./scene-batching";
import { createScenePrimitives } from "./scene-primitives";
import { createPropModels, createSetDressing } from "./scene-props";
import { createMouseModel } from "./vertical-mouse";
import { createWorkstationModel } from "./workstation-model";

export type HeroSceneState = {
  /** The page's colour theme; the ground shadow is tinted to match. */
  dark: boolean;
  pointerX: number;
  pointerY: number;
  typing: number;
  reducedMotion: boolean;
};

export type HeroSceneOptions = {
  /** Fires as set dressing arrives, so a paused owner can redraw. */
  onAssetLoaded?: () => void;
};

const RISER_SCALE = 0.78;
/** Seconds between shadow redraws while the scene is otherwise still. */
const SHADOW_REFRESH = 0.5;

/** Ground shadow strength per theme, and where it fades out (plane units). */
const GROUND_SHADOW = {
  centre: [-0.35, 0.1],
  dark: 0.55,
  gone: 2.25,
  light: 0.1,
  solid: 1.1,
} as const;

/** Its owner supplies the animation frame and size events. */
export function createHeroScene(
  canvas: HTMLCanvasElement,
  { onAssetLoaded }: HeroSceneOptions,
) {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    canvas,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x00_00_00, 0);
  const pixelRatio = () =>
    Math.min(window.devicePixelRatio || 1, window.innerWidth < 768 ? 1.5 : 2);
  renderer.setPixelRatio(pixelRatio());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Neutral keeps skin, denim and wood at the colours they were given.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Most frames nothing that casts a shadow has moved; the map is redrawn
  // only when something has.
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const context = createScenePrimitives();
  const { geometry, mesh, geometries, materials, textures, skeletons } =
    context;
  const { buildHead, blinkingEyes } = createHeadModel(context);
  const { buildLegs, buildTorso } = createClothingModel(context);
  const { buildArm, buildWatch } = createArmModel(context);
  const {
    buildStandingDesk,
    buildLaptopStand,
    buildLaptop,
    buildMagicKeyboard,
    typingKeys,
  } = createWorkstationModel(context);
  const { buildVerticalMouse } = createMouseModel(context);
  const props = createPropModels(context);

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
  const room = new RoomEnvironment();
  const environmentGenerator = new THREE.PMREMGenerator(renderer);
  const environment = environmentGenerator.fromScene(room, 0.065);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.5;
  room.dispose();
  environmentGenerator.dispose();

  let disposed = false;
  let aspect = 1;
  let frameTime = 0;
  let elapsed = 0;
  let pendingTyping = false;
  let lastTyping = 0;
  let shadowDue = 0;
  let state: HeroSceneState = {
    dark: false,
    pointerX: 0,
    pointerY: 0,
    reducedMotion: false,
    typing: 0,
  };
  const smoothed = { pointerX: 0, pointerY: 0 };

  scene.add(new THREE.HemisphereLight("#fff1e0", "#7f8a88", 0.32));
  // The page's light beam enters from the top right, so the key light sits up
  // and to the right of the camera and throws shadows down and to the left.
  const key = new THREE.DirectionalLight("#ffeeda", 2.9);
  key.position.set(4.3, 9.2, 2.3);
  key.castShadow = true;
  const shadowResolution = window.innerWidth < 768 ? 1024 : 2048;
  key.shadow.mapSize.set(shadowResolution, shadowResolution);
  key.target.position.set(-0.3, 1.25, 0);
  key.shadow.camera.left = -2.3;
  key.shadow.camera.right = 2.1;
  key.shadow.camera.top = 2.2;
  key.shadow.camera.bottom = -2.2;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 18;
  key.shadow.normalBias = 0.008;
  key.shadow.bias = -0.0002;
  key.shadow.radius = 3;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight("#d9e6f7", 1.7);
  rim.position.set(-4, 3, -3.5);
  scene.add(rim);
  const fill = new THREE.DirectionalLight("#f3f6ff", 0.45);
  fill.position.set(-2, 3, 5);
  scene.add(fill);

  const world = new THREE.Group();
  world.position.y = -0.03;
  scene.add(world);

  function buildGround() {
    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const context = shadowCanvas.getContext("2d");
    if (context) {
      const gradient = context.createRadialGradient(64, 64, 4, 64, 64, 64);
      gradient.addColorStop(0, "rgba(16, 20, 17, 0.16)");
      gradient.addColorStop(0.5, "rgba(16, 20, 17, 0.06)");
      gradient.addColorStop(1, "rgba(16, 20, 17, 0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, 128, 128);
      const texture = new THREE.CanvasTexture(shadowCanvas);
      textures.add(texture);
      const surface = new THREE.MeshBasicMaterial({
        depthWrite: false,
        map: texture,
        transparent: true,
      });
      materials.add(surface);
      const contact = mesh(
        world,
        geometry("contact", () => new THREE.PlaneGeometry(4, 3.2)),
        surface,
        [0, 0.005, 0],
      );
      contact.rotation.x = -Math.PI / 2;
      contact.castShadow = false;
      contact.receiveShadow = false;
    }
    // Darker than either page ground, so the shadow never reads as a glow.
    const surface = new THREE.ShadowMaterial({
      color: "#101411",
      opacity: GROUND_SHADOW.light,
    });
    // The cast shadow dissolves with distance from the desk, well before it
    // could reach the intro copy that shares the hero.
    surface.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", "varying vec2 vGround;\nvoid main() {")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvGround = position.xy;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("void main() {", "varying vec2 vGround;\nvoid main() {")
        .replace(
          "opacity * ( 1.0 - getShadowMask() )",
          `opacity * ( 1.0 - getShadowMask() ) * ( 1.0 - smoothstep( ${GROUND_SHADOW.solid.toFixed(2)}, ${GROUND_SHADOW.gone.toFixed(2)}, length( vGround - vec2( ${GROUND_SHADOW.centre[0].toFixed(2)}, ${GROUND_SHADOW.centre[1].toFixed(2)} ) ) ) )`,
        );
    };
    materials.add(surface);
    const ground = mesh(
      world,
      geometry("ground", () => new THREE.PlaneGeometry(15, 15)),
      surface,
      [0, 0.009, 0],
    );
    ground.rotation.x = -Math.PI / 2;
    ground.castShadow = false;
    return surface;
  }
  const groundShadow = buildGround();

  const figure = new THREE.Group();
  world.add(figure);
  buildStandingDesk(figure);
  buildLegs(figure);
  const torso = buildTorso(figure);
  const head = buildHead(figure);
  const rightArm = buildArm(figure, -1);
  buildWatch(rightArm.hand);
  const leftArm = buildArm(figure, 1);
  // The riser and laptop are authored large; this brings them to true scale
  // against the desk they stand on.
  const riser = new THREE.Group();
  riser.scale.setScalar(RISER_SCALE);
  riser.position.set(0, 1.528 * (1 - RISER_SCALE), 0.72 * (1 - RISER_SCALE));
  figure.add(riser);
  buildLaptopStand(riser);
  buildLaptop(riser);
  buildMagicKeyboard(figure);
  buildVerticalMouse(figure);
  const avatarAnimation = createAvatarAnimation({
    blinkingEyes,
    figure,
    head,
    leftArm,
    rightArm,
    torso,
    typingKeys,
  });

  batchSceneDetails(world, new Set(typingKeys.map(({ key }) => key)), (shape) =>
    geometries.set(shape.uuid, shape),
  );
  // Contact shadows where the desk hardware and his shoes meet a surface.
  for (const [x, z, width, depth] of [
    [0, 0.72, 0.5, 0.38],
    [0.022, 0.47, 0.5, 0.22],
    [-0.36, 0.45, 0.2, 0.26],
  ]) {
    props.contact(figure, 0.5, [x, 1.5285, z]).scale.set(width, depth, 1);
  }
  for (const side of [-1, 1]) {
    props
      .contact(figure, 0.5, [side * 0.19, 0.027, 0.1])
      .scale.set(0.4, 0.62, 1);
    props
      .contact(figure, 0.5, [side * 0.61, 0.027, 0.5])
      .scale.set(0.3, 0.95, 1);
  }
  const dressing = createSetDressing(world, props, () => {
    if (!disposed) onAssetLoaded?.();
  });
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  for (const texture of textures) texture.anisotropy = anisotropy;

  // A fixed three-quarter view; the pointer adds a little parallax.
  const CAMERA = { angle: 0.5, distance: 6.25, height: 2.65 };
  const lookAt = new THREE.Vector3(0, 1.43, 0);

  function positionCamera(motion: number) {
    const portraitFit = 1 / Math.min(aspect, 1);
    const distance = CAMERA.distance * portraitFit;
    const angle = CAMERA.angle + smoothed.pointerX * 0.06 * motion;
    camera.position.set(
      Math.sin(angle) * distance,
      CAMERA.height +
        (portraitFit - 1) * 0.1 -
        smoothed.pointerY * 0.06 * motion,
      Math.cos(angle) * distance,
    );
    camera.lookAt(lookAt);
  }

  function resize() {
    if (disposed) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    aspect = width / height;
    renderer.setPixelRatio(pixelRatio());
    renderer.setSize(width, height, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  function update(next: HeroSceneState) {
    if (disposed) return;
    if (next.typing !== lastTyping) {
      pendingTyping = true;
      lastTyping = next.typing;
    }
    state = {
      ...next,
      pointerX: THREE.MathUtils.clamp(next.pointerX, -1, 1),
      pointerY: THREE.MathUtils.clamp(next.pointerY, -1, 1),
    };
  }

  function render(time: number) {
    if (disposed) return;
    const delta = frameTime
      ? THREE.MathUtils.clamp((time - frameTime) / 1000, 0, 0.05)
      : 1 / 60;
    frameTime = time;
    elapsed += delta;
    const ease = state.reducedMotion ? 1 : 1 - Math.exp(-delta * 8);
    smoothed.pointerX = THREE.MathUtils.lerp(
      smoothed.pointerX,
      state.pointerX,
      ease,
    );
    smoothed.pointerY = THREE.MathUtils.lerp(
      smoothed.pointerY,
      state.pointerY,
      ease,
    );
    if (pendingTyping) {
      avatarAnimation.startTyping(elapsed);
      pendingTyping = false;
    }
    const motion = state.reducedMotion ? 0 : 1;
    groundShadow.opacity = state.dark
      ? GROUND_SHADOW.dark
      : GROUND_SHADOW.light;
    const turning =
      Math.abs(state.pointerX - smoothed.pointerX) +
        Math.abs(state.pointerY - smoothed.pointerY) >
      0.002;
    const typing = avatarAnimation.update(
      elapsed,
      motion,
      smoothed.pointerX,
      smoothed.pointerY,
    );
    const arriving = dressing.update(delta, motion);
    if (typing || arriving || turning || elapsed >= shadowDue) {
      renderer.shadowMap.needsUpdate = true;
      shadowDue = elapsed + SHADOW_REFRESH;
    }
    positionCamera(motion);
    renderer.render(scene, camera);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    dressing.dispose();
    scene.traverse((object) => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
    });
    for (const shape of geometries.values()) shape.dispose();
    for (const surface of materials) surface.dispose();
    for (const texture of textures) texture.dispose();
    for (const skeleton of skeletons) skeleton.dispose();
    environment.dispose();
    key.shadow.map?.dispose();
    scene.clear();
    renderer.renderLists.dispose();
    renderer.dispose();
  }

  resize();
  return { dispose, render, resize, update };
}
