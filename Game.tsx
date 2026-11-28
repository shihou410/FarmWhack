import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import {
  BallCollider,
  CuboidCollider,
  Physics,
  type RapierRigidBody,
  RigidBody,
} from '@react-three/rapier';
import type { MutableRefObject } from 'react';
import React, {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import {
  getConfig,
  getPaceForProgress,
  HOLE_COORDS,
  THEME,
} from './constants';
import { type Language, TRANSLATIONS } from './i18n';
import { InputAction, InputSnapshot, useInput } from './input';
import { MeadowScenery } from './MeadowEnvironment';
import { FeedbackPopup, MoleType } from './types';
import {
  createSeededRandom,
  gameAudio,
  isBodyAlive,
  randomRange,
  toVec3,
} from './utils';
import { GameState } from './utils/helper';

// Static Canvas camera/scene objects so React re-renders never reset the camera.
const INITIAL_CAMERA_PROPS = {
  fov: getConfig('fov'),
  near: 0.1,
  far: 300,
  position: [
    getConfig('cameraX'),
    getConfig('cameraY'),
    getConfig('cameraZ'),
  ] as [number, number, number],
};

const SCENE_PROPS = {
  background: new THREE.Color(getConfig('backgroundColor')),
};

// Allocation-free scratch vectors & objects for 60fps useFrame loops.
const sunFocus = new THREE.Vector3();
const camTargetPos = new THREE.Vector3();
const camLookTarget = new THREE.Vector3(0, 0.35, 0.2);
const projVec = new THREE.Vector3();
const malletFlightDir = new THREE.Vector3();
const malletFlightTarget = new THREE.Vector3();
const particleDummy = new THREE.Object3D();
const particleColor = new THREE.Color();
const foodDummy = new THREE.Object3D();
const foodLocalMat = new THREE.Matrix4();
const foodChildMat = new THREE.Matrix4();
const foodOffsetVec = new THREE.Vector3();
const foodScaleVec = new THREE.Vector3();
const foodIdentityQuat = new THREE.Quaternion();

const SUN_OFFSET: readonly [number, number, number] = [14, 24, 16];
const SUN_SHADOW_EXTENT = 16;

const START_SHOWCASE_MOLES: readonly MoleType[] = [
  'helmet', // 左上
  'golden', // 上中
  'helmet', // 右上
  'bomb',   // 左中
  'easter', // 中间
  'bomb',   // 右中
  'normal', // 左下
  'golden', // 下中
  'normal', // 右下
];

/**
 * Computes responsive camera position & look target for active gameplay.
 */
function getResponsiveCameraRig(aspect: number): {
  x: number;
  y: number;
  z: number;
  lookY: number;
  lookZ: number;
} {
  if (aspect >= 1.0) {
    return {
      x: getConfig('cameraX'),
      y: getConfig('cameraY'),
      z: getConfig('cameraZ'),
      lookY: 0.35,
      lookZ: 0.2,
    };
  }
  const safeAspect = Math.max(0.42, aspect);
  const pull = 1.0 / safeAspect; // 1.778 at 9:16 (1080x1920)
  const t = THREE.MathUtils.clamp((1.0 - safeAspect) / 0.45, 0, 1);
  return {
    x: getConfig('cameraX'),
    y: getConfig('cameraY') * (1 + (pull - 1) * 1.44),
    z: getConfig('cameraZ') * (1 + (pull - 1) * 0.84),
    lookY: 0.35,
    lookZ: THREE.MathUtils.lerp(0.2, 0.55, t),
  };
}

/**
 * Computes hero-angled, scenic 3/4 showcase camera rig for the Start Screen cover
 * so the windmill, barn shed, scarecrow, sunflowers, and 9 moles frame cleanly.
 */
function getStartCameraRig(aspect: number): {
  x: number;
  y: number;
  z: number;
  lookY: number;
  lookZ: number;
} {
  if (aspect >= 1.0) {
    return {
      x: 1.9,
      y: 8.6,
      z: 15.4,
      lookY: 1.15,
      lookZ: -1.5,
    };
  }
  const safeAspect = Math.max(0.42, aspect);
  const t = THREE.MathUtils.clamp((1.0 - safeAspect) / 0.45, 0, 1);
  return {
    x: 1.45,
    y: THREE.MathUtils.lerp(9.6, 13.8, t),
    z: THREE.MathUtils.lerp(16.4, 22.8, t),
    lookY: THREE.MathUtils.lerp(1.15, 1.38, t),
    lookZ: THREE.MathUtils.lerp(-1.3, -0.9, t),
  };
}

const PARTICLE_POOL_SIZE = 128;
const CARROT_POOL_SIZE = 32;
const GREENS_POOL_SIZE = 32;
const CORN_POOL_SIZE = 24;
const HELMET_POOL_SIZE = 4;
const SHOCKWAVE_POOL_SIZE = 6;
const POLLEN_COUNT = 45;

type HolePhase = 'HIDDEN' | 'TELEGRAPH' | 'RISING' | 'UP' | 'WHACKED' | 'FALLING';

interface HoleRuntime {
  phase: HolePhase;
  moleType: MoleType;
  hasHelmet: boolean;
  easterHits: number;
  timer: number;
  duration: number;
  stayDuration: number;
  stunTimer: number;
  hitFlashTimer: number;
  moundSquash: number;
  bobSeed: number;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
  maxLife: number;
  size: number;
  colorHex: number;
  gravity: number;
}

interface FoodParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  life: number;
  maxLife: number;
  size: number;
}

interface HelmetDebrisSlot {
  active: boolean;
  life: number;
}

interface ShockwaveSlot {
  active: boolean;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface MalletRuntime {
  currentX: number;
  currentZ: number;
  targetX: number;
  targetZ: number;
  swinging: boolean;
  swingElapsed: number;
  impactFired: boolean;
  targetHole: number;
}

interface MoleSlotRefs {
  moleGroup: THREE.Group | null;
  moundGroup: THREE.Group | null;
  furMat: THREE.MeshStandardMaterial | null;
  bellyMat: THREE.MeshStandardMaterial | null;
  crownGroup: THREE.Group | null;
  helmetGroup: THREE.Group | null;
  bombGroup: THREE.Group | null;
  easterGroup: THREE.Group | null;
  easterEggMat: THREE.MeshStandardMaterial | null;
  bombSphereMat: THREE.MeshStandardMaterial | null;
  sparkMesh: THREE.Mesh | null;
  angryBrowsGroup: THREE.Group | null;
  dizzyStarsGroup: THREE.Group | null;
  bombRingMat: THREE.MeshBasicMaterial | null;
  easterRingMat: THREE.MeshBasicMaterial | null;
  telegraphRingMesh: THREE.Mesh | null;
}

interface SceneProps {
  lang: Language;
  runToken: number;
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  inputRef: MutableRefObject<InputSnapshot>;
  exitChat: (payload: Record<string, unknown>) => Promise<void>;
  gameStateRef: MutableRefObject<GameState>;
  isPaused: boolean;
  onToggleMenu: () => void;
  onFeedback: (popup: Omit<FeedbackPopup, 'id'>) => void;
  onBombExplode: () => void;
  prewarmTriggerRef: MutableRefObject<boolean>;
  comboRatioRef?: MutableRefObject<number>;
  onPrewarmProgress?: (progress: number, label: string) => void;
  onSceneReady?: () => void;
}

// ============================================================================
// Procedural Canvas Textures & Noise (Zero external images)
// ============================================================================

function createCanvasTexture(
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  size = 512,
  repeat = 1,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildMeadowGrassTexture(repeat = 8): THREE.CanvasTexture {
  const rng = createSeededRandom(4021);
  return createCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#4e8c33';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 8000; i++) {
        const x = rng() * w;
        const y = rng() * h;
        const sz = 1.5 + rng() * 2.5;
        const r = rng();
        ctx.fillStyle =
          r < 0.35 ? '#5ea33d' : r < 0.7 ? '#3d7226' : '#73b549';
        ctx.fillRect(x, y, sz, sz);
      }
      ctx.strokeStyle = '#6db349';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 320; i++) {
        const x = rng() * w;
        const y = rng() * h;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rng() - 0.5) * 5, y - 5 - rng() * 6);
        ctx.stroke();
      }
    },
    512,
    repeat,
  );
}

function buildWoodPlankTexture(repeat = 2): THREE.CanvasTexture {
  const rng = createSeededRandom(9103);
  return createCanvasTexture(
    (ctx, w, h) => {
      ctx.fillStyle = '#9c5f27';
      ctx.fillRect(0, 0, w, h);
      const planks = 6;
      const ph = h / planks;
      for (let p = 0; p < planks; p++) {
        const shade = (rng() - 0.5) * 14;
        ctx.fillStyle = `rgb(${156 + shade}, ${95 + shade * 0.7}, ${39 + shade * 0.4})`;
        ctx.fillRect(0, p * ph, w, ph);
        ctx.strokeStyle = 'rgba(65, 34, 12, 0.22)';
        ctx.lineWidth = 1.5;
        for (let g = 0; g < 10; g++) {
          const gy = p * ph + (g + 0.5) * (ph / 10);
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(
            w * 0.33,
            gy + (rng() - 0.5) * 6,
            w * 0.66,
            gy + (rng() - 0.5) * 6,
            w,
            gy,
          );
          ctx.stroke();
        }
        ctx.fillStyle = '#4b270b';
        ctx.fillRect(0, p * ph, w, 3);
      }
    },
    256,
    repeat,
  );
}

// ============================================================================
// Central 3x3 Whac-A-Mole Board, Moles, Mallet & Effects
// ============================================================================

function BoardGrassTufts({ count = 150 }: { count?: number }) {
  const tuftRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    if (!tuftRef.current) return;
    const rng = createSeededRandom(6123);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const greens = [0x4e8c33, 0x5ea33d, 0x73b549, 0x3d7226];
    let placed = 0;
    let attempts = 0;

    while (placed < count && attempts < count * 8) {
      attempts++;
      const x = (rng() - 0.5) * 7.2;
      const z = (rng() - 0.5) * 7.2;
      let nearHole = false;
      for (let h = 0; h < HOLE_COORDS.length; h++) {
        const [hx, hz] = HOLE_COORDS[h];
        if (Math.hypot(x - hx, z - hz) < 1.05) {
          nearHole = true;
          break;
        }
      }
      if (nearHole) continue;

      const s = 0.7 + rng() * 0.75;
      dummy.position.set(x, 0.47, z);
      dummy.rotation.set((rng() - 0.5) * 0.25, rng() * Math.PI * 2, (rng() - 0.5) * 0.25);
      dummy.scale.set(s, s * (0.8 + rng() * 0.6), s);
      dummy.updateMatrix();
      tuftRef.current.setMatrixAt(placed, dummy.matrix);
      color.setHex(greens[Math.floor(rng() * greens.length)]);
      tuftRef.current.setColorAt(placed, color);
      placed++;
    }
    tuftRef.current.count = placed;
    tuftRef.current.instanceMatrix.needsUpdate = true;
    if (tuftRef.current.instanceColor) {
      tuftRef.current.instanceColor.needsUpdate = true;
    }
  }, [count]);

  return (
    <instancedMesh ref={tuftRef} args={[undefined, undefined, count]}>
      <coneGeometry args={[0.045, 0.14, 4]} />
      <meshStandardMaterial color="#ffffff" roughness={0.85} />
    </instancedMesh>
  );
}

const WhacBoardBase = React.memo(function WhacBoardBase({
  woodTexture,
  grassTexture,
  onBoardPress,
}: {
  woodTexture: THREE.CanvasTexture;
  grassTexture: THREE.CanvasTexture;
  onBoardPress: (x: number, z: number) => void;
}) {
  return (
    <RigidBody type="fixed" colliders={false} name="whac_board">
      <CuboidCollider args={[4.25, 0.24, 4.25]} position={[0, 0.24, 0]} />
      <group>
        {/* Stepped base timber plinth */}
        <mesh position={[0, 0.12, 0]} castShadow receiveShadow>
          <boxGeometry args={[8.75, 0.24, 8.75]} />
          <meshStandardMaterial color="#58310f" roughness={0.82} />
        </mesh>
        <mesh position={[0, 0.24, 0]} castShadow receiveShadow>
          <boxGeometry args={[8.45, 0.34, 8.45]} />
          <meshStandardMaterial map={woodTexture} roughness={0.76} />
        </mesh>

        {/* Lush garden bed inset */}
        <mesh
          position={[0, 0.42, 0]}
          receiveShadow
          onPointerDown={(e) => {
            e.stopPropagation();
            onBoardPress(e.point.x, e.point.z);
          }}>
          <boxGeometry args={[7.7, 0.06, 7.7]} />
          <meshStandardMaterial map={grassTexture} roughness={0.9} />
        </mesh>

        <BoardGrassTufts count={150} />

        {/* Wooden Frame Rails with golden bevel strips */}
        <mesh position={[0, 0.48, -4.05]} castShadow receiveShadow>
          <boxGeometry args={[8.6, 0.24, 0.42]} />
          <meshStandardMaterial color={THEME.woodTrim} roughness={0.72} />
        </mesh>
        <mesh position={[0, 0.48, 4.05]} castShadow receiveShadow>
          <boxGeometry args={[8.6, 0.24, 0.42]} />
          <meshStandardMaterial color={THEME.woodTrim} roughness={0.72} />
        </mesh>
        <mesh position={[-4.05, 0.48, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.42, 0.24, 7.7]} />
          <meshStandardMaterial color={THEME.woodTrim} roughness={0.72} />
        </mesh>
        <mesh position={[4.05, 0.48, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.42, 0.24, 7.7]} />
          <meshStandardMaterial color={THEME.woodTrim} roughness={0.72} />
        </mesh>

        {/* Front wooden badge with 3D carrot relief */}
        <group position={[0, 0.38, 4.3]}>
          <mesh castShadow>
            <boxGeometry args={[1.65, 0.34, 0.14]} />
            <meshStandardMaterial color="#f59e0b" roughness={0.4} metalness={0.3} />
          </mesh>
          <mesh position={[-0.1, 0, 0.08]} rotation={[0, 0, 1.35]}>
            <cylinderGeometry args={[0.075, 0.02, 0.34, 7]} />
            <meshStandardMaterial color="#ea580c" roughness={0.45} />
          </mesh>
          <mesh position={[-0.3, 0.04, 0.08]}>
            <dodecahedronGeometry args={[0.075, 0]} />
            <meshStandardMaterial color="#16a34a" roughness={0.65} />
          </mesh>
        </group>

        {/* Corner Posts with Brass Finials & Iron Studs */}
        {[
          [-4.08, -4.08],
          [4.08, -4.08],
          [-4.08, 4.08],
          [4.08, 4.08],
        ].map(([cx, cz], idx) => (
          <group key={`corner-${idx}`} position={[cx, 0, cz]}>
            <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.58, 0.84, 0.58]} />
              <meshStandardMaterial color="#58310f" roughness={0.75} />
            </mesh>
            <mesh position={[0, 0.86, 0]} castShadow>
              <boxGeometry args={[0.64, 0.08, 0.64]} />
              <meshStandardMaterial color="#78350f" roughness={0.7} />
            </mesh>
            <mesh position={[0, 0.96, 0]} castShadow>
              <sphereGeometry args={[0.19, 12, 12]} />
              <meshStandardMaterial color="#fbbf24" metalness={0.65} roughness={0.28} />
            </mesh>
          </group>
        ))}
      </group>
    </RigidBody>
  );
});

const MalletMesh = React.memo(function MalletMesh() {
  return (
    <>
      <mesh position={[0, 0, 1.05]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.075, 0.095, 2.1, 12]} />
        <meshStandardMaterial color="#d97706" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0, 1.85]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.105, 0.105, 0.55, 12]} />
        <meshStandardMaterial color="#991b1b" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0, 0.12]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.12, 0.12, 0.2, 12]} />
        <meshStandardMaterial color="#f59e0b" metalness={0.6} roughness={0.3} />
      </mesh>
      <group position={[0, 0, -0.05]}>
        <mesh castShadow receiveShadow>
          <cylinderGeometry args={[0.46, 0.46, 1.05, 18]} />
          <meshStandardMaterial color="#7c2d12" roughness={0.62} />
        </mesh>
        <mesh position={[0, 0.34, 0]} castShadow>
          <cylinderGeometry args={[0.48, 0.48, 0.08, 18]} />
          <meshStandardMaterial color="#fbbf24" metalness={0.7} roughness={0.25} />
        </mesh>
        <mesh position={[0, -0.34, 0]} castShadow>
          <cylinderGeometry args={[0.48, 0.48, 0.08, 18]} />
          <meshStandardMaterial color="#fbbf24" metalness={0.7} roughness={0.25} />
        </mesh>
        <mesh position={[0, -0.53, 0]} castShadow>
          <cylinderGeometry args={[0.42, 0.42, 0.04, 18]} />
          <meshStandardMaterial color="#fde68a" roughness={0.45} />
        </mesh>
        <mesh position={[0, 0.53, 0]} castShadow>
          <cylinderGeometry args={[0.42, 0.42, 0.04, 18]} />
          <meshStandardMaterial color="#fde68a" roughness={0.45} />
        </mesh>
      </group>
    </>
  );
});

const MalletVisual = React.memo(function MalletVisual({
  malletGroupRef,
  headMeshRef,
}: {
  malletGroupRef: React.RefObject<THREE.Group>;
  headMeshRef: React.RefObject<THREE.Group>;
}) {
  return (
    <group ref={malletGroupRef} position={[0, 2.3, 0]} visible={false}>
      <group ref={headMeshRef} position={[0, 0, 0]}>
        <MalletMesh />
      </group>
    </group>
  );
});

function Scene({
  lang,
  runToken,
  gameState,
  setGameState,
  inputRef,
  exitChat,
  gameStateRef,
  isPaused,
  onToggleMenu,
  onFeedback,
  onBombExplode,
  prewarmTriggerRef,
  comboRatioRef,
  onPrewarmProgress,
  onSceneReady,
}: SceneProps): React.ReactElement {
  const { camera, gl, scene, size } = useThree();
  const readyFramesRef = useRef(0);
  const sceneNotifiedRef = useRef(false);
  const langRef = useRef(lang);
  langRef.current = lang;

  const grassTexture = useMemo(() => buildMeadowGrassTexture(10), []);
  const woodTexture = useMemo(() => buildWoodPlankTexture(2), []);

  useEffect(() => {
    return () => {
      grassTexture.dispose();
      woodTexture.dispose();
    };
  }, [grassTexture, woodTexture]);

  const slotRefs = useRef<MoleSlotRefs[]>(
    Array.from({ length: 9 }, () => ({
      moleGroup: null,
      moundGroup: null,
      furMat: null,
      bellyMat: null,
      crownGroup: null,
      helmetGroup: null,
      bombGroup: null,
      easterGroup: null,
      easterEggMat: null,
      bombSphereMat: null,
      sparkMesh: null,
      angryBrowsGroup: null,
      dizzyStarsGroup: null,
      bombRingMat: null,
      easterRingMat: null,
      telegraphRingMesh: null,
    })),
  );

  const holesRuntime = useRef<HoleRuntime[]>(
    Array.from({ length: 9 }, (_, i) => {
      const startMode = gameState.status === 'START';
      const showcaseType = START_SHOWCASE_MOLES[i];
      return {
        phase: startMode ? 'UP' : 'HIDDEN',
        moleType: startMode ? showcaseType : 'normal',
        hasHelmet: startMode && showcaseType === 'helmet',
        easterHits: 0,
        timer: 0,
        duration: 0.2,
        stayDuration: 1.2,
        stunTimer: 0,
        hitFlashTimer: 0,
        moundSquash: 0,
        bobSeed: i * 1.37,
      };
    }),
  );
  const prevStatusRef = useRef(gameState.status);
  const prevRunTokenRef = useRef(runToken);

  const boardGroupRef = useRef<THREE.Group>(null);
  const malletGroupRef = useRef<THREE.Group>(null);
  const malletHeadRef = useRef<THREE.Group>(null);
  const coverMalletMoundRef = useRef<THREE.Group>(null);
  const flyingMalletBodyRef = useRef<RapierRigidBody | null>(null);
  const flyingMalletVisualRef = useRef<THREE.Group>(null);
  const malletState = useRef<MalletRuntime>({
    currentX: 0,
    currentZ: 0,
    targetX: 0,
    targetZ: 0,
    swinging: false,
    swingElapsed: 0,
    impactFired: false,
    targetHole: 4,
  });

  // Pooled 3D shockwave rings for snappy impact bursts
  const shockwaveMeshRefs = useRef<Array<THREE.Mesh | null>>(
    Array.from({ length: SHOCKWAVE_POOL_SIZE }, () => null),
  );
  const shockwaveMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>(
    Array.from({ length: SHOCKWAVE_POOL_SIZE }, () => null),
  );
  const shockwaveSlots = useRef<ShockwaveSlot[]>(
    Array.from({ length: SHOCKWAVE_POOL_SIZE }, () => ({
      active: false,
      life: 0,
      maxLife: 0.28,
      maxScale: 1.8,
    })),
  );
  const nextShockwaveIdx = useRef(0);

  const helmetBodyRefs = useRef<Array<RapierRigidBody | null>>(
    Array.from({ length: HELMET_POOL_SIZE }, () => null),
  );
  const helmetSlots = useRef<HelmetDebrisSlot[]>(
    Array.from({ length: HELMET_POOL_SIZE }, () => ({ active: false, life: 0 })),
  );
  const nextHelmetSlot = useRef(0);

  const particleMeshRef = useRef<THREE.InstancedMesh>(null);
  const particlePool = useRef<ParticleSlot[]>(
    Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -50,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      life: 0,
      maxLife: 1,
      size: 0.12,
      colorHex: 0xfbbf24,
      gravity: 12,
    })),
  );
  const nextParticleIdx = useRef(0);

  // Pooled 3D food particles (Carrots, Bok Choy Greens, Sweet Corn) burst when whacking moles
  const carrotBodyMeshRef = useRef<THREE.InstancedMesh>(null);
  const carrotLeafMeshRef = useRef<THREE.InstancedMesh>(null);
  const carrotPool = useRef<FoodParticleSlot[]>(
    Array.from({ length: CARROT_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -50,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      vrz: 0,
      life: 0,
      maxLife: 0.9,
      size: 1,
    })),
  );
  const nextCarrotIdx = useRef(0);

  const greensStemMeshRef = useRef<THREE.InstancedMesh>(null);
  const greensLeafMeshRef = useRef<THREE.InstancedMesh>(null);
  const greensPool = useRef<FoodParticleSlot[]>(
    Array.from({ length: GREENS_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -50,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      vrz: 0,
      life: 0,
      maxLife: 0.9,
      size: 1,
    })),
  );
  const nextGreensIdx = useRef(0);

  const cornBodyMeshRef = useRef<THREE.InstancedMesh>(null);
  const cornHuskMeshRef = useRef<THREE.InstancedMesh>(null);
  const cornPool = useRef<FoodParticleSlot[]>(
    Array.from({ length: CORN_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -50,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      vrz: 0,
      life: 0,
      maxLife: 0.9,
      size: 1,
    })),
  );
  const nextCornIdx = useRef(0);

  const pollenMeshRef = useRef<THREE.InstancedMesh>(null);
  const pollenData = useMemo(() => {
    const rng = createSeededRandom(5512);
    return Array.from({ length: POLLEN_COUNT }, () => ({
      x: (rng() - 0.5) * 16,
      y: 0.8 + rng() * 4.5,
      z: (rng() - 0.5) * 16,
      speed: 0.3 + rng() * 0.5,
      phase: rng() * Math.PI * 2,
      scale: 0.6 + rng() * 0.8,
    }));
  }, []);

  const gameplayRef = useRef({
    selectedHole: 4,
    spawnCooldown: 0.4,
    introTimer: 0,
    combo: 0,
    comboTimeLeft: 0,
    maxCombo: 0,
    hitCount: 0,
    playElapsed: 0,
    cameraShake: 0,
    cameraRollShake: 0,
    cameraPunch: 0,
    boardBounce: 0,
    hitStop: 0,
    comboLightPulse: 0,
    bombDetonating: false,
    bombDetonateElapsed: 0,
    bombDetonateDuration: 1.15,
    bombSecondaryBurstFired: false,
    bombTrailTimer: 0,
    bombX: 0,
    bombZ: 0,
  });

  const comboLightRef = useRef<THREE.PointLight>(null);
  const explosionGroupRef = useRef<THREE.Group>(null);
  const explosionCoreMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const explosionOuterMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const explosionCoreMeshRef = useRef<THREE.Mesh>(null);
  const explosionOuterMeshRef = useRef<THREE.Mesh>(null);
  const explosionLightRef = useRef<THREE.PointLight>(null);

  // Preload & precompile all explosion, shockwave, particle, and mole shaders
  // at startup so triggering an explosion never stalls the main thread.
  useEffect(() => {
    if (prewarmTriggerRef.current) return;
    prewarmTriggerRef.current = true;
    const t = TRANSLATIONS[langRef.current];
    onPrewarmProgress?.(65, t.loadingInit3D);

    // 1. Pre-initialize InstancedMesh instanceColor attribute so shader compiles with it.
    if (particleMeshRef.current) {
      for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
        particleDummy.position.set(0, -50, 0);
        particleDummy.scale.setScalar(0.001);
        particleDummy.updateMatrix();
        particleMeshRef.current.setMatrixAt(i, particleDummy.matrix);
        particleColor.setHex(0xfbbf24);
        particleMeshRef.current.setColorAt(i, particleColor);
      }
      particleMeshRef.current.instanceMatrix.needsUpdate = true;
      if (particleMeshRef.current.instanceColor) {
        particleMeshRef.current.instanceColor.needsUpdate = true;
      }
    }

    const initFoodPoolMatrices = (
      meshA: THREE.InstancedMesh | null,
      meshB: THREE.InstancedMesh | null,
      count: number,
    ) => {
      if (!meshA || !meshB) return;
      foodDummy.position.set(0, -50, 0);
      foodDummy.rotation.set(0, 0, 0);
      foodDummy.scale.setScalar(0.001);
      foodDummy.updateMatrix();
      for (let i = 0; i < count; i++) {
        meshA.setMatrixAt(i, foodDummy.matrix);
        meshB.setMatrixAt(i, foodDummy.matrix);
      }
      meshA.instanceMatrix.needsUpdate = true;
      meshB.instanceMatrix.needsUpdate = true;
    };
    initFoodPoolMatrices(
      carrotBodyMeshRef.current,
      carrotLeafMeshRef.current,
      CARROT_POOL_SIZE,
    );
    initFoodPoolMatrices(
      greensStemMeshRef.current,
      greensLeafMeshRef.current,
      GREENS_POOL_SIZE,
    );
    initFoodPoolMatrices(
      cornBodyMeshRef.current,
      cornHuskMeshRef.current,
      CORN_POOL_SIZE,
    );

    // 2. Temporarily unhide explosion, shockwave, mallet & mole accessories
    // offscreen/micro-scaled for gl.compile so every GLSL program is cached upfront.
    const restored: Array<{ obj: THREE.Object3D; prevVis: boolean }> = [];
    const revealTemp = (obj: THREE.Object3D | null) => {
      if (!obj || obj.visible) return;
      restored.push({ obj, prevVis: obj.visible });
      obj.visible = true;
    };

    if (explosionGroupRef.current) {
      explosionGroupRef.current.position.set(0, -60, 0);
      revealTemp(explosionGroupRef.current);
    }
    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      const m = shockwaveMeshRefs.current[i];
      if (m) {
        m.position.set(0, -60, 0);
        revealTemp(m);
      }
    }
    revealTemp(malletGroupRef.current);
    revealTemp(flyingMalletVisualRef.current);
    const slot0 = slotRefs.current[0];
    if (slot0) {
      revealTemp(slot0.moleGroup);
      revealTemp(slot0.crownGroup);
      revealTemp(slot0.helmetGroup);
      revealTemp(slot0.bombGroup);
      revealTemp(slot0.easterGroup);
      revealTemp(slot0.angryBrowsGroup);
      revealTemp(slot0.dizzyStarsGroup);
      revealTemp(slot0.telegraphRingMesh);
    }

    onPrewarmProgress?.(82, t.loadingShaders);
    try {
      gl.compile(scene, camera);
    } catch {
      // Ignore compile fallback if WebGL context is unavailable.
    }

    for (let i = 0; i < restored.length; i++) {
      restored[i].obj.visible = restored[i].prevVis;
    }
    if (explosionGroupRef.current) {
      explosionGroupRef.current.position.set(0, 0.9, 0);
    }
    onPrewarmProgress?.(92, t.loadingPhysics);
  }, [camera, gl, onPrewarmProgress, prewarmTriggerRef, scene]);

  const prevActionsRef = useRef<Record<InputAction, boolean>>({
    left: false,
    right: false,
    up: false,
    down: false,
    confirm: false,
    cancel: false,
    tap: false,
    hole0: false,
    hole1: false,
    hole2: false,
    hole3: false,
    hole4: false,
    hole5: false,
    hole6: false,
    hole7: false,
    hole8: false,
  });

  const emitParticles = useCallback(
    (
      x: number,
      y: number,
      z: number,
      count: number,
      colors: number[],
      speedScale = 1,
      sizeBase = 0.12,
      gravity = 12,
    ) => {
      const pool = particlePool.current;
      for (let i = 0; i < count; i++) {
        const idx = nextParticleIdx.current;
        nextParticleIdx.current = (idx + 1) % PARTICLE_POOL_SIZE;
        const slot = pool[idx];
        const angle = Math.random() * Math.PI * 2;
        const spd = (1.5 + Math.random() * 3.2) * speedScale;
        slot.active = true;
        slot.x = x + (Math.random() - 0.5) * 0.25;
        slot.y = y + Math.random() * 0.25;
        slot.z = z + (Math.random() - 0.5) * 0.25;
        slot.vx = Math.cos(angle) * spd;
        slot.vy = (2.2 + Math.random() * 3.8) * speedScale;
        slot.vz = Math.sin(angle) * spd;
        slot.rx = Math.random() * Math.PI;
        slot.ry = Math.random() * Math.PI;
        slot.life = 0;
        slot.maxLife = 0.4 + Math.random() * 0.35;
        slot.size = sizeBase * (0.7 + Math.random() * 0.7);
        slot.colorHex = colors[Math.floor(Math.random() * colors.length)];
        slot.gravity = gravity;
      }
    },
    [],
  );

  const spawnFoodSlot = useCallback(
    (
      pool: FoodParticleSlot[],
      nextIdxRef: MutableRefObject<number>,
      poolSize: number,
      x: number,
      y: number,
      z: number,
      speedScale: number,
      sizeBase: number,
    ) => {
      const idx = nextIdxRef.current;
      nextIdxRef.current = (idx + 1) % poolSize;
      const slot = pool[idx];
      const angle = Math.random() * Math.PI * 2;
      const spd = (1.6 + Math.random() * 2.9) * speedScale;
      slot.active = true;
      slot.x = x + (Math.random() - 0.5) * 0.3;
      slot.y = y + Math.random() * 0.25;
      slot.z = z + (Math.random() - 0.5) * 0.3;
      slot.vx = Math.cos(angle) * spd;
      slot.vy = (3.4 + Math.random() * 3.6) * speedScale;
      slot.vz = Math.sin(angle) * spd;
      slot.rx = Math.random() * Math.PI * 2;
      slot.ry = Math.random() * Math.PI * 2;
      slot.rz = Math.random() * Math.PI * 2;
      slot.vrx = (Math.random() - 0.5) * 14;
      slot.vry = (Math.random() - 0.5) * 14;
      slot.vrz = (Math.random() - 0.5) * 14;
      slot.life = 0;
      slot.maxLife = 0.65 + Math.random() * 0.35;
      slot.size = sizeBase * (0.85 + Math.random() * 0.4);
    },
    [],
  );

  const emitFoodParticles = useCallback(
    (
      x: number,
      y: number,
      z: number,
      carrots: number,
      greens: number,
      corns: number,
      speedScale = 1,
      sizeBase = 1.0,
    ) => {
      for (let i = 0; i < carrots; i++) {
        spawnFoodSlot(
          carrotPool.current,
          nextCarrotIdx,
          CARROT_POOL_SIZE,
          x,
          y,
          z,
          speedScale,
          sizeBase,
        );
      }
      for (let i = 0; i < greens; i++) {
        spawnFoodSlot(
          greensPool.current,
          nextGreensIdx,
          GREENS_POOL_SIZE,
          x,
          y,
          z,
          speedScale,
          sizeBase,
        );
      }
      for (let i = 0; i < corns; i++) {
        spawnFoodSlot(
          cornPool.current,
          nextCornIdx,
          CORN_POOL_SIZE,
          x,
          y,
          z,
          speedScale,
          sizeBase,
        );
      }
    },
    [spawnFoodSlot],
  );

  const launchDynamicHelmet = useCallback((x: number, y: number, z: number) => {
    const idx = nextHelmetSlot.current;
    nextHelmetSlot.current = (idx + 1) % HELMET_POOL_SIZE;
    const body = helmetBodyRefs.current[idx];
    if (!body || !isBodyAlive(body)) return;

    helmetSlots.current[idx].active = true;
    helmetSlots.current[idx].life = 2.4;

    const dirAngle = Math.random() * Math.PI * 2;
    body.setTranslation(toVec3({ x, y: y + 0.55, z }), true);
    body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    body.setLinvel(
      toVec3({
        x: Math.cos(dirAngle) * 3.4,
        y: 7.5,
        z: Math.sin(dirAngle) * 3.4,
      }),
      true,
    );
    body.setAngvel(
      toVec3({
        x: randomRange(-8, 8),
        y: randomRange(-6, 6),
        z: randomRange(-8, 8),
      }),
      true,
    );
  }, []);

  const emitShockwave = useCallback(
    (x: number, z: number, colorHex: number, maxScale = 1.9, maxLife = 0.26) => {
      const idx = nextShockwaveIdx.current;
      nextShockwaveIdx.current = (idx + 1) % SHOCKWAVE_POOL_SIZE;
      const slot = shockwaveSlots.current[idx];
      const mesh = shockwaveMeshRefs.current[idx];
      const mat = shockwaveMatRefs.current[idx];
      slot.active = true;
      slot.life = 0;
      slot.maxLife = maxLife;
      slot.maxScale = maxScale;
      if (mesh) {
        mesh.visible = true;
        mesh.position.set(x, 0.53, z);
        mesh.scale.setScalar(0.35);
      }
      if (mat) {
        mat.color.setHex(colorHex);
        mat.opacity = 0.95;
      }
    },
    [],
  );

  const emitWorldPopup = useCallback(
    (
      worldX: number,
      worldY: number,
      worldZ: number,
      text: string,
      color: string,
      subtext?: string,
      impactWord?: string,
      variant: MoleType = 'normal',
    ) => {
      projVec.set(worldX, worldY, worldZ).project(camera);
      const isPortrait = size.width < size.height;
      const minX = isPortrait ? 18 : 14;
      const maxX = isPortrait ? 82 : 86;
      const minY = isPortrait ? 16 : 20;
      const maxY = isPortrait ? 76 : 78;
      const xPct = Math.min(maxX, Math.max(minX, (projVec.x * 0.5 + 0.5) * 100));
      const yPct = Math.min(maxY, Math.max(minY, (-projVec.y * 0.5 + 0.5) * 100));
      const tilt = (Math.random() - 0.5) * 16;

      // Radial scatter vectors so score & combo fly outward around the hit point
      const angle1 = Math.random() * Math.PI * 2;
      const dist1 = 48 + Math.random() * 24;
      const scoreDx = Math.round(Math.cos(angle1) * dist1);
      const scoreDy = Math.round(Math.sin(angle1) * dist1 - 12);
      const scoreRot = Math.round((Math.random() - 0.5) * 22);

      const angle2 = angle1 + Math.PI * (0.7 + Math.random() * 0.6);
      const dist2 = 54 + Math.random() * 26;
      const comboDx = Math.round(Math.cos(angle2) * dist2);
      const comboDy = Math.round(Math.sin(angle2) * dist2 - 12);
      const comboRot = Math.round((Math.random() - 0.5) * 24);

      onFeedback({
        impactWord,
        text,
        subtext,
        color,
        variant,
        tilt,
        scoreDx,
        scoreDy,
        scoreRot,
        comboDx,
        comboDy,
        comboRot,
        xPct,
        yPct,
      });
    },
    [camera, onFeedback, size.height, size.width],
  );

  const resolveHoleImpact = useCallback(
    (holeIdx: number) => {
      if (
        gameStateRef.current.status !== 'PLAYING' ||
        gameplayRef.current.bombDetonating ||
        gameplayRef.current.introTimer > 0
      ) {
        return;
      }
      if (holeIdx < 0 || holeIdx >= HOLE_COORDS.length) {
        const m = malletState.current;
        gameAudio.playCrispClick();
        emitParticles(
          m.targetX,
          0.5,
          m.targetZ,
          6,
          [0x5ea33d, 0x8b5a2b, 0x73b549],
          0.65,
          0.08,
          14,
        );
        return;
      }
      const hole = holesRuntime.current[holeIdx];
      const [hx, hz] = HOLE_COORDS[holeIdx];
      const g = gameplayRef.current;

      const isHittable =
        hole.phase === 'RISING' || hole.phase === 'UP' || hole.phase === 'FALLING';

      if (!isHittable) {
        gameAudio.playErrorBuzz();
        emitParticles(hx, 0.5, hz, 8, [0x8b5a2b, 0x5c3a1e, 0xa87544], 0.75, 0.09, 14);
        return;
      }

      if (hole.moleType === 'bomb') {
        hole.phase = 'WHACKED';
        hole.timer = 0;
        hole.duration = 0.25;
        hole.hitFlashTimer = 0.14;
        hole.moundSquash = 1.0;
        g.combo = 0;
        g.comboTimeLeft = 0;
        g.cameraShake = 1.25;
        g.cameraRollShake = 0.1;
        g.cameraPunch = 0.72;
        g.boardBounce = 0.2;
        g.bombDetonating = true;
        g.bombDetonateElapsed = 0;
        g.bombDetonateDuration = 1.15;
        g.bombSecondaryBurstFired = false;
        g.bombTrailTimer = 0;
        g.bombX = hx;
        g.bombZ = hz;

        // Hide normal swinging mallet & blast the physical mallet straight out past the center of the camera!
        malletState.current.swinging = false;
        if (malletGroupRef.current) {
          malletGroupRef.current.visible = false;
        }
        if (flyingMalletVisualRef.current) {
          flyingMalletVisualRef.current.visible = true;
        }
        const fmBody = flyingMalletBodyRef.current;
        if (fmBody && isBodyAlive(fmBody)) {
          const aspect = size.width / Math.max(1, size.height);
          const rig = getResponsiveCameraRig(aspect);
          malletFlightTarget.set(0, rig.lookY, rig.lookZ);
          malletFlightDir
            .subVectors(malletFlightTarget, camTargetPos.set(rig.x, rig.y, rig.z))
            .normalize();
          // Aim slightly behind the camera along the center view ray so it flies straight out past the lens
          malletFlightTarget
            .set(rig.x, rig.y, rig.z)
            .addScaledVector(malletFlightDir, -1.6);

          const flightTime = 0.62;
          const grav = getConfig('gravity');
          const vx = (malletFlightTarget.x - hx) / flightTime;
          const vz = (malletFlightTarget.z - hz) / flightTime;
          const vy =
            (malletFlightTarget.y -
              1.05 -
              0.5 * grav * flightTime * flightTime) /
            flightTime;

          fmBody.setTranslation(toVec3({ x: hx, y: 1.05, z: hz }), true);
          fmBody.setRotation({ x: -0.2, y: 0, z: 0, w: 0.98 }, true);
          fmBody.setLinvel(toVec3({ x: vx, y: vy, z: vz }), true);
          fmBody.setAngvel(
            toVec3({
              x: -18,
              y: randomRange(-10, 10),
              z: (Math.random() < 0.5 ? -1 : 1) * randomRange(10, 16),
            }),
            true,
          );
        }

        if (explosionGroupRef.current) {
          explosionGroupRef.current.visible = true;
          explosionGroupRef.current.position.set(hx, 0.9, hz);
        }
        if (explosionLightRef.current) {
          explosionLightRef.current.position.set(hx, 1.3, hz);
        }
        onBombExplode();
        gameAudio.playMegaBombExplosion();
        emitShockwave(hx, hz, 0xff4500, 3.0, 0.5);
        emitParticles(
          hx,
          0.95,
          hz,
          48,
          [0xff4500, 0xfbbf24, 0xfef08a, 0x27272a, 0xef4444],
          1.85,
          0.2,
          9,
        );
        const t = TRANSLATIONS[langRef.current];
        emitWorldPopup(
          hx,
          1.65,
          hz,
          t.popupBombText,
          '#fecaca',
          t.popupBombSub,
          t.popupBombImpact,
          'bomb',
        );

        setGameState((prev) => ({
          ...prev,
          combo: 0,
        }));
        return;
      }

      if (hole.moleType === 'easter') {
        // Easter Egg Mole can be whacked repeatedly for continuous bonus points while up!
        if (hole.phase === 'RISING') {
          hole.phase = 'UP';
          hole.timer = 0;
          hole.duration = hole.stayDuration;
        }
        hole.easterHits += 1;
        hole.stunTimer = 0.14;
        hole.hitFlashTimer = 0.09;
        hole.moundSquash = 1.0;

        const prevMult = Math.min(
          getConfig('maxComboMultiplier'),
          1 + Math.floor(g.combo / 3),
        );
        g.combo += 1;
        g.comboTimeLeft = getConfig('comboDuration');
        g.hitCount += 1;
        g.maxCombo = Math.max(g.maxCombo, g.combo);
        const mult = Math.min(
          getConfig('maxComboMultiplier'),
          1 + Math.floor(g.combo / 3),
        );
        if (mult > prevMult) {
          gameAudio.playPowerupChime();
          g.comboLightPulse = 1.0;
        }

        const earned = getConfig('easterMoleHitPoints') * mult;
        g.cameraShake = 0.34;
        g.cameraPunch = 0.3;
        g.boardBounce = 0.1;
        g.hitStop = 0.025;
        gameAudio.playEasterMoleWhack(hole.easterHits);
        emitShockwave(hx, hz, 0xec4899, 2.35, 0.24);
        emitParticles(
          hx,
          1.05,
          hz,
          12,
          [0xf472b6, 0xa855f7, 0x38bdf8, 0xfef08a],
          1.25,
          0.12,
          10,
        );
        emitFoodParticles(hx, 1.0, hz, 3, 3, 3, 1.15, 1.0);
        const t = TRANSLATIONS[langRef.current];
        const easterWord =
          t.popupEasterRandomWords && t.popupEasterRandomWords.length > 0
            ? t.popupEasterRandomWords[
            Math.floor(Math.random() * t.popupEasterRandomWords.length)
            ]
            : hole.easterHits % 5 === 0
              ? t.popupEasterSuper
              : t.popupEasterImpact;
        emitWorldPopup(
          hx,
          1.65,
          hz,
          `+${earned}`,
          '#f9a8d4',
          t.popupEasterSub(hole.easterHits),
          easterWord,
          'easter',
        );

        setGameState((prev) => ({
          ...prev,
          score: prev.score + earned,
          combo: g.combo,
          maxCombo: g.maxCombo,
          hitCount: g.hitCount,
        }));
        return;
      }

      if (hole.moleType === 'helmet' && hole.hasHelmet) {
        hole.hasHelmet = false;
        hole.stunTimer = 0.28;
        hole.hitFlashTimer = 0.11;
        hole.moundSquash = 1.0;
        hole.timer = Math.max(0, hole.timer - 0.55);
        g.combo += 1;
        g.comboTimeLeft = getConfig('comboDuration');
        g.maxCombo = Math.max(g.maxCombo, g.combo);
        g.cameraShake = 0.34;
        g.cameraPunch = 0.34;
        g.boardBounce = 0.11;
        g.hitStop = 0.048;

        const mult = Math.min(
          getConfig('maxComboMultiplier'),
          1 + Math.floor(g.combo / 3),
        );
        const pts = getConfig('helmetFirstHitPoints') * mult;

        gameAudio.playSwordClash();
        gameAudio.playShieldBlock();
        launchDynamicHelmet(hx, 0.9, hz);
        emitShockwave(hx, hz, 0x38bdf8, 2.1, 0.24);
        emitParticles(hx, 1.15, hz, 10, [0xcbd5e1, 0xfbbf24, 0xffffff], 1.35, 0.11, 14);
        emitFoodParticles(hx, 0.95, hz, 3, 3, 1, 1.0, 0.95);
        const t = TRANSLATIONS[langRef.current];
        emitWorldPopup(
          hx,
          1.6,
          hz,
          t.popupHelmetBreakText(pts),
          '#e0f2fe',
          mult > 1 ? t.popupComboSub(mult) : undefined,
          t.popupHelmetImpact,
          'helmet',
        );

        setGameState((prev) => ({
          ...prev,
          score: prev.score + pts,
          combo: g.combo,
          maxCombo: g.maxCombo,
        }));
        return;
      }

      hole.phase = 'WHACKED';
      hole.timer = 0;
      hole.duration = 0.26;
      hole.hitFlashTimer = 0.11;
      hole.moundSquash = 1.0;

      const prevMult = Math.min(
        getConfig('maxComboMultiplier'),
        1 + Math.floor(g.combo / 3),
      );
      g.combo += 1;
      g.comboTimeLeft = getConfig('comboDuration');
      g.hitCount += 1;
      g.maxCombo = Math.max(g.maxCombo, g.combo);
      const mult = Math.min(
        getConfig('maxComboMultiplier'),
        1 + Math.floor(g.combo / 3),
      );
      if (mult > prevMult) {
        gameAudio.playPowerupChime();
        g.comboLightPulse = 1.0;
      }

      const t = TRANSLATIONS[langRef.current];
      let basePts = getConfig('normalMolePoints');
      let popupColor = '#fef9c3';
      let impactWord = t.popupPowImpact;
      if (hole.moleType === 'golden') {
        basePts = getConfig('goldenMolePoints');
        popupColor = '#fef08a';
        impactWord = t.popupCritImpact;
        g.cameraShake = 0.42;
        g.cameraPunch = 0.42;
        g.boardBounce = 0.13;
        g.hitStop = 0.055;
        gameAudio.playCoinPickup();
        gameAudio.playGeneralUpgrade();
        emitShockwave(hx, hz, 0xfbbf24, 2.45, 0.28);
        emitFoodParticles(hx, 1.0, hz, 6, 5, 6, 1.25, 1.15);
      } else if (hole.moleType === 'helmet') {
        basePts = getConfig('helmetSecondHitPoints');
        popupColor = '#dcfce7';
        impactWord = t.popupPowImpact;
        g.cameraShake = 0.36;
        g.cameraPunch = 0.35;
        g.boardBounce = 0.115;
        g.hitStop = 0.048;
        gameAudio.playShieldBlock();
        gameAudio.playGeneralCoin();
        emitShockwave(hx, hz, 0x4ade80, 2.15, 0.25);
        emitFoodParticles(hx, 0.95, hz, 5, 5, 3, 1.12, 1.05);
      } else {
        g.cameraShake = 0.3;
        g.cameraPunch = 0.3;
        g.boardBounce = 0.095;
        g.hitStop = 0.042;
        gameAudio.playNormalMoleWhack();
        emitShockwave(hx, hz, 0xfef08a, 2.05, 0.24);
        emitFoodParticles(hx, 0.9, hz, 5, 5, 2, 1.05, 1.0);
      }

      const earned = basePts * mult;
      emitWorldPopup(
        hx,
        1.6,
        hz,
        `+${earned}`,
        popupColor,
        mult > 1 ? t.popupComboSub(mult) : undefined,
        impactWord,
        hole.moleType,
      );

      setGameState((prev) => ({
        ...prev,
        score: prev.score + earned,
        combo: g.combo,
        maxCombo: g.maxCombo,
        hitCount: g.hitCount,
      }));
    },
    [
      emitFoodParticles,
      emitParticles,
      emitShockwave,
      emitWorldPopup,
      gameStateRef,
      launchDynamicHelmet,
      onBombExplode,
      setGameState,
      size.height,
      size.width,
    ],
  );

  const triggerWhack = useCallback(
    (holeIdx: number, customX?: number, customZ?: number) => {
      if (
        isPaused ||
        gameStateRef.current.status !== 'PLAYING' ||
        gameplayRef.current.bombDetonating ||
        gameplayRef.current.introTimer > 0
      ) {
        return;
      }
      const [hx, hz] =
        holeIdx >= 0 && holeIdx < HOLE_COORDS.length
          ? HOLE_COORDS[holeIdx]
          : [customX ?? 0, customZ ?? 0];
      if (holeIdx >= 0) {
        gameplayRef.current.selectedHole = holeIdx;
      }
      const m = malletState.current;
      if (!m.swinging) {
        m.currentX = hx;
        m.currentZ = hz;
      }
      m.targetX = hx;
      m.targetZ = hz;
      m.targetHole = holeIdx;
      m.swinging = true;
      m.swingElapsed = 0;
      m.impactFired = false;
      if (malletGroupRef.current) {
        malletGroupRef.current.visible = true;
      }
    },
    [gameStateRef, isPaused],
  );

  const handleBoardPress = useCallback(
    (px: number, pz: number) => {
      let bestIdx = -1;
      let bestDistSq = Infinity;
      for (let i = 0; i < HOLE_COORDS.length; i++) {
        const [hx, hz] = HOLE_COORDS[i];
        const dSq = (px - hx) * (px - hx) + (pz - hz) * (pz - hz);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0 && bestDistSq <= 0.88 * 0.88) {
        triggerWhack(bestIdx);
      } else {
        triggerWhack(-1, px, pz);
      }
    },
    [triggerWhack],
  );

  const setHoverHole = useCallback(
    (holeIdx: number) => {
      if (
        isPaused ||
        gameStateRef.current.status !== 'PLAYING' ||
        gameplayRef.current.bombDetonating ||
        gameplayRef.current.introTimer > 0
      ) {
        return;
      }
      const [hx, hz] = HOLE_COORDS[holeIdx];
      gameplayRef.current.selectedHole = holeIdx;
      if (!malletState.current.swinging) {
        malletState.current.targetX = hx;
        malletState.current.targetZ = hz;
      }
    },
    [gameStateRef, isPaused],
  );

  const spawnMole = useCallback((progress: number) => {
    const cfg = getPaceForProgress(progress);
    const holes = holesRuntime.current;

    let activeCount = 0;
    let hasActiveEaster = false;
    const freeIndices: number[] = [];
    for (let i = 0; i < 9; i++) {
      if (holes[i].phase === 'HIDDEN') {
        freeIndices.push(i);
      } else {
        activeCount++;
        if (holes[i].moleType === 'easter') {
          hasActiveEaster = true;
        }
      }
    }
    if (activeCount >= cfg.maxConcurrent || freeIndices.length === 0) return;

    const chosen = freeIndices[Math.floor(Math.random() * freeIndices.length)];
    const h = holes[chosen];

    const bombProb = Math.min(0.35, getConfig('bombProbability') * cfg.bombChanceScale);
    const easterProb = hasActiveEaster ? 0 : getConfig('easterProbability');
    const r = Math.random();
    let type: MoleType = 'normal';
    if (r < easterProb) {
      type = 'easter';
    } else if (r < easterProb + bombProb) {
      type = 'bomb';
    } else if (r < easterProb + bombProb + cfg.goldenChance) {
      type = 'golden';
    } else if (r < easterProb + bombProb + cfg.goldenChance + cfg.helmetChance) {
      type = 'helmet';
    }

    const speedMult = Math.max(0.5, getConfig('spawnSpeedMultiplier'));
    const stayMin = cfg.stayDurationMin / speedMult;
    const stayMax = cfg.stayDurationMax / speedMult;
    let stay = randomRange(stayMin, stayMax);
    if (type === 'golden') stay *= 0.82;
    if (type === 'helmet') stay *= 1.15;
    if (type === 'easter') stay = randomRange(3.1, 3.7);

    h.phase = 'TELEGRAPH';
    h.moleType = type;
    h.hasHelmet = type === 'helmet';
    h.easterHits = 0;
    h.timer = 0;
    h.duration = cfg.telegraphDuration / speedMult;
    h.stayDuration = stay;
    h.stunTimer = 0;
  }, []);

  useFrame(({ clock }, delta) => {
    if (!sceneNotifiedRef.current) {
      readyFramesRef.current += 1;
      if (readyFramesRef.current >= 2) {
        sceneNotifiedRef.current = true;
        onSceneReady?.();
      }
    }

    const dt = Math.min(delta, 0.08);
    const elapsed = clock.getElapsedTime();
    const curStatus = gameStateRef.current.status;
    const g = gameplayRef.current;
    const runChanged = prevRunTokenRef.current !== runToken;
    prevRunTokenRef.current = runToken;

    const resetTransientEffects = (clearShockwaves: boolean) => {
      g.bombDetonating = false;
      g.bombDetonateElapsed = 0;
      g.bombSecondaryBurstFired = false;
      g.bombTrailTimer = 0;
      g.cameraShake = 0;
      g.cameraRollShake = 0;
      g.cameraPunch = 0;
      g.boardBounce = 0;
      g.hitStop = 0;
      g.comboLightPulse = 0;
      malletState.current.swinging = false;
      malletState.current.swingElapsed = 0;
      malletState.current.impactFired = false;
      if (malletGroupRef.current) {
        malletGroupRef.current.visible = false;
        malletGroupRef.current.rotation.set(0, 0, 0);
        malletGroupRef.current.scale.set(1, 1, 1);
      }
      if (malletHeadRef.current) {
        malletHeadRef.current.rotation.set(0, 0, 0);
        malletHeadRef.current.scale.set(1, 1, 1);
      }
      if (coverMalletMoundRef.current) {
        coverMalletMoundRef.current.visible = false;
      }
      if (boardGroupRef.current) {
        boardGroupRef.current.position.y = 0;
      }
      if (explosionGroupRef.current) {
        explosionGroupRef.current.visible = false;
      }
      if (explosionLightRef.current) {
        explosionLightRef.current.intensity = 0;
      }
      if (flyingMalletVisualRef.current) {
        flyingMalletVisualRef.current.visible = false;
      }
      const fmBody = flyingMalletBodyRef.current;
      if (fmBody && isBodyAlive(fmBody)) {
        fmBody.setTranslation({ x: 0, y: -25, z: 0 }, true);
        fmBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
        fmBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
      if (comboLightRef.current) {
        comboLightRef.current.intensity = 0;
      }
      if (comboRatioRef) {
        comboRatioRef.current = 0;
      }
      for (let i = 0; i < HELMET_POOL_SIZE; i++) {
        helmetSlots.current[i].active = false;
        const hBody = helmetBodyRefs.current[i];
        if (hBody && isBodyAlive(hBody)) {
          hBody.setTranslation({ x: i * 2 - 3, y: -20, z: 0 }, true);
          hBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
          hBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
        }
      }
      for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
        particlePool.current[i].active = false;
      }
      if (particleMeshRef.current) {
        particleDummy.position.set(0, -50, 0);
        particleDummy.scale.setScalar(0.001);
        particleDummy.updateMatrix();
        for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
          particleMeshRef.current.setMatrixAt(i, particleDummy.matrix);
        }
        particleMeshRef.current.instanceMatrix.needsUpdate = true;
      }
      const clearFoodPool = (
        pool: FoodParticleSlot[],
        meshA: THREE.InstancedMesh | null,
        meshB: THREE.InstancedMesh | null,
        count: number,
      ) => {
        for (let i = 0; i < count; i++) pool[i].active = false;
        if (!meshA || !meshB) return;
        foodDummy.position.set(0, -50, 0);
        foodDummy.scale.setScalar(0.001);
        foodDummy.updateMatrix();
        for (let i = 0; i < count; i++) {
          meshA.setMatrixAt(i, foodDummy.matrix);
          meshB.setMatrixAt(i, foodDummy.matrix);
        }
        meshA.instanceMatrix.needsUpdate = true;
        meshB.instanceMatrix.needsUpdate = true;
      };
      clearFoodPool(
        carrotPool.current,
        carrotBodyMeshRef.current,
        carrotLeafMeshRef.current,
        CARROT_POOL_SIZE,
      );
      clearFoodPool(
        greensPool.current,
        greensStemMeshRef.current,
        greensLeafMeshRef.current,
        GREENS_POOL_SIZE,
      );
      clearFoodPool(
        cornPool.current,
        cornBodyMeshRef.current,
        cornHuskMeshRef.current,
        CORN_POOL_SIZE,
      );
      if (clearShockwaves) {
        for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
          shockwaveSlots.current[i].active = false;
          const swMesh = shockwaveMeshRefs.current[i];
          const swMat = shockwaveMatRefs.current[i];
          if (swMesh) swMesh.visible = false;
          if (swMat) swMat.opacity = 0;
        }
      }
    };

    // Detect starting a run (from START or from GAME_OVER retry) without reloading the 3D scene
    if (curStatus === 'PLAYING' && (prevStatusRef.current === 'START' || runChanged)) {
      const fromStart = prevStatusRef.current === 'START';
      resetTransientEffects(!fromStart);
      g.selectedHole = 4;
      g.introTimer = fromStart ? 1.05 : 0.16;
      g.spawnCooldown = fromStart ? 0.18 : 0.12;
      g.combo = 0;
      g.comboTimeLeft = 0;
      g.maxCombo = 0;
      g.hitCount = 0;
      g.playElapsed = 0;
      const holes = holesRuntime.current;
      for (let i = 0; i < 9; i++) {
        const isVisibleMole =
          holes[i].phase === 'UP' ||
          holes[i].phase === 'RISING' ||
          holes[i].phase === 'FALLING';
        if (fromStart || isVisibleMole) {
          holes[i].phase = 'FALLING';
          holes[i].timer = fromStart ? -0.12 : 0;
          holes[i].duration = fromStart ? 0.68 : 0.36;
          holes[i].stunTimer = 0;
          holes[i].hitFlashTimer = 0;
        } else {
          holes[i].phase = 'HIDDEN';
          holes[i].moleType = 'normal';
          holes[i].hasHelmet = false;
          holes[i].easterHits = 0;
          holes[i].timer = 0;
          holes[i].duration = 0.2;
          holes[i].stunTimer = 0;
          holes[i].hitFlashTimer = 0;
          holes[i].moundSquash = 0;
          const refs = slotRefs.current[i];
          if (refs.moleGroup) {
            refs.moleGroup.visible = false;
            refs.moleGroup.position.y = -0.95;
          }
          if (refs.moundGroup) {
            refs.moundGroup.position.set(0, 0, 0);
            refs.moundGroup.scale.set(1, 1, 1);
          }
          if (refs.telegraphRingMesh) {
            refs.telegraphRingMesh.visible = false;
          }
          if (refs.bombRingMat) refs.bombRingMat.opacity = 0;
          if (refs.easterRingMat) refs.easterRingMat.opacity = 0;
          if (refs.dizzyStarsGroup) refs.dizzyStarsGroup.visible = false;
        }
      }
    } else if (prevStatusRef.current !== 'START' && curStatus === 'START') {
      // Returning to Main Menu WITHOUT reloading scene: reset runtime & bring out all 9 showcase moles
      resetTransientEffects(false);
      g.introTimer = 0;
      g.combo = 0;
      g.comboTimeLeft = 0;
      g.maxCombo = 0;
      g.hitCount = 0;
      g.playElapsed = 0;
      const holes = holesRuntime.current;
      for (let i = 0; i < 9; i++) {
        const showcaseType = START_SHOWCASE_MOLES[i];
        holes[i].phase = 'UP';
        holes[i].moleType = showcaseType;
        holes[i].hasHelmet = showcaseType === 'helmet';
        holes[i].easterHits = 0;
        holes[i].stunTimer = 0;
        holes[i].hitFlashTimer = 0;
        holes[i].moundSquash = 0;
        const refs = slotRefs.current[i];
        if (refs.moundGroup) {
          refs.moundGroup.position.set(0, 0, 0);
          refs.moundGroup.scale.set(1, 1, 1);
        }
        if (refs.telegraphRingMesh) {
          refs.telegraphRingMesh.visible = false;
        }
      }
    }
    prevStatusRef.current = curStatus;

    const aspect = size.width / Math.max(1, size.height);
    const isStartView = curStatus === 'START';
    const rig = isStartView
      ? getStartCameraRig(aspect)
      : getResponsiveCameraRig(aspect);

    if (g.cameraShake > 0) {
      g.cameraShake = Math.max(0, g.cameraShake - dt * 2.1);
    }
    if (g.cameraRollShake > 0) {
      g.cameraRollShake = Math.max(0, g.cameraRollShake - dt * 0.22);
    }
    if (g.cameraPunch > 0) {
      g.cameraPunch = Math.max(0, g.cameraPunch - dt * 2.4);
    }
    if (g.boardBounce > 0) {
      g.boardBounce = Math.max(0, g.boardBounce - dt * 0.85);
    }
    if (boardGroupRef.current) {
      boardGroupRef.current.position.y = -g.boardBounce;
    }

    const coverDriftX = isStartView ? Math.sin(elapsed * 0.36) * 1.45 : 0;
    const coverDriftY = isStartView ? Math.cos(elapsed * 0.5) * 0.25 : 0;
    camTargetPos.set(
      rig.x + coverDriftX,
      rig.y + coverDriftY - g.cameraPunch * 0.45,
      rig.z - g.cameraPunch * 0.55,
    );
    const camLerpRate = isStartView ? 6 : g.introTimer > 0 ? 6.5 : 16;
    camera.position.lerp(camTargetPos, Math.min(1, dt * camLerpRate));
    camLookTarget.lerp(
      sunFocus.set(0, rig.lookY, rig.lookZ),
      Math.min(1, dt * camLerpRate),
    );
    camera.lookAt(camLookTarget);

    // Apply crisp un-lerped screen shake directly to camera position & roll
    if (g.cameraShake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * g.cameraShake;
      camera.position.y += (Math.random() - 0.5) * g.cameraShake * 0.85;
      camera.position.z += (Math.random() - 0.5) * g.cameraShake * 0.45;
    }
    if (g.cameraRollShake > 0.001) {
      camera.rotation.z += (Math.random() - 0.5) * g.cameraRollShake;
    }

    const actions = inputRef.current?.actions;
    if (actions) {
      const cancelDown = actions.cancel;
      if (cancelDown && !prevActionsRef.current.cancel) {
        const curStatus = gameStateRef.current.status;
        if (curStatus === 'PLAYING') {
          onToggleMenu();
        } else if (curStatus === 'START') {
          exitChat({}).catch(() => { });
        } else if (
          ['GAME_OVER', 'VICTORY', 'LEVEL_COMPLETE'].includes(curStatus)
        ) {
          setGameState((prev) => ({ ...prev, status: 'START' }));
        }
      }
      prevActionsRef.current.cancel = cancelDown;
    }

    if (pollenMeshRef.current && !isPaused) {
      for (let i = 0; i < POLLEN_COUNT; i++) {
        const pd = pollenData[i];
        const py = pd.y + Math.sin(elapsed * pd.speed + pd.phase) * 0.35;
        const px = pd.x + Math.cos(elapsed * pd.speed * 0.7 + pd.phase) * 0.3;
        particleDummy.position.set(px, py, pd.z);
        particleDummy.rotation.set(0, elapsed + pd.phase, 0);
        particleDummy.scale.setScalar(0.045 * pd.scale);
        particleDummy.updateMatrix();
        pollenMeshRef.current.setMatrixAt(i, particleDummy.matrix);
      }
      pollenMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (isPaused || curStatus !== 'PLAYING') {
      malletState.current.swinging = false;
      if (malletGroupRef.current) {
        if (curStatus === 'START') {
          malletGroupRef.current.visible = true;
          malletGroupRef.current.position.set(-0.15, 0.34, -9.8);
          malletGroupRef.current.rotation.set(0, 0.56, -0.14);
          malletGroupRef.current.scale.setScalar(1.75);
          if (malletHeadRef.current) {
            malletHeadRef.current.rotation.set(-1.26, 0, 0);
            malletHeadRef.current.scale.set(1, 1, 1);
          }
          if (coverMalletMoundRef.current) {
            coverMalletMoundRef.current.visible = true;
          }
        } else {
          malletGroupRef.current.visible = false;
          malletGroupRef.current.rotation.set(0, 0, 0);
          malletGroupRef.current.scale.set(1, 1, 1);
          if (malletHeadRef.current) {
            malletHeadRef.current.rotation.set(0, 0, 0);
            malletHeadRef.current.scale.set(1, 1, 1);
          }
          if (coverMalletMoundRef.current) {
            coverMalletMoundRef.current.visible = false;
          }
        }
      }

      // While on Start Screen, animate all 9 showcase moles bobbing cheerfully!
      if (curStatus === 'START') {
        const holes = holesRuntime.current;
        for (let i = 0; i < 9; i++) {
          const h = holes[i];
          const refs = slotRefs.current[i];
          if (refs.moleGroup) {
            const wave = Math.sin(elapsed * 4.2 + i * 0.65);
            const bob = wave * 0.065;
            const targetY = 0.44 + bob;
            const prevY = refs.moleGroup.visible ? refs.moleGroup.position.y : -0.9;
            refs.moleGroup.visible = true;
            refs.moleGroup.position.y = THREE.MathUtils.lerp(
              prevY,
              targetY,
              Math.min(1, dt * 10),
            );
            refs.moleGroup.rotation.y = Math.sin(elapsed * 1.4 + h.bobSeed) * 0.14;
            refs.moleGroup.scale.set(1, 1, 1);

            if (refs.furMat && refs.bellyMat) {
              if (h.moleType === 'easter') {
                refs.furMat.color.set('#ec4899');
                refs.furMat.metalness = 0.25;
                refs.furMat.roughness = 0.45;
                refs.furMat.emissive.set('#a855f7');
                refs.furMat.emissiveIntensity = 0.45 + Math.sin(elapsed * 10) * 0.2;
                refs.bellyMat.color.set('#fce7f3');
              } else if (h.moleType === 'golden') {
                refs.furMat.color.set('#fbbf24');
                refs.furMat.metalness = 0.6;
                refs.furMat.roughness = 0.25;
                refs.furMat.emissive.set('#b45309');
                refs.furMat.emissiveIntensity = 0.35;
                refs.bellyMat.color.set('#fef08a');
              } else if (h.moleType === 'bomb') {
                refs.furMat.color.set('#27272a');
                refs.furMat.metalness = 0.1;
                refs.furMat.roughness = 0.85;
                refs.furMat.emissive.set('#450a0a');
                refs.furMat.emissiveIntensity = 0.25;
                refs.bellyMat.color.set('#52525b');
              } else if (h.moleType === 'helmet') {
                refs.furMat.color.set('#785c42');
                refs.furMat.metalness = 0.05;
                refs.furMat.roughness = 0.85;
                refs.furMat.emissive.set('#000000');
                refs.furMat.emissiveIntensity = 0;
                refs.bellyMat.color.set('#e7d3b8');
              } else {
                refs.furMat.color.set('#8b5a2b');
                refs.furMat.metalness = 0.05;
                refs.furMat.roughness = 0.85;
                refs.furMat.emissive.set('#000000');
                refs.furMat.emissiveIntensity = 0;
                refs.bellyMat.color.set('#f5deb3');
              }
            }
            if (refs.crownGroup) {
              refs.crownGroup.visible = h.moleType === 'golden';
              refs.crownGroup.rotation.y = elapsed * 2.5;
            }
            if (refs.helmetGroup) {
              refs.helmetGroup.visible = h.moleType === 'helmet' && h.hasHelmet;
            }
            if (refs.bombGroup) {
              refs.bombGroup.visible = h.moleType === 'bomb';
              if (refs.bombSphereMat) {
                refs.bombSphereMat.emissiveIntensity =
                  1.1 + Math.sin(elapsed * 16) * 0.7;
              }
              if (refs.sparkMesh) {
                refs.sparkMesh.scale.setScalar(0.8 + Math.sin(elapsed * 28) * 0.45);
              }
            }
            if (refs.angryBrowsGroup) {
              refs.angryBrowsGroup.visible = h.moleType === 'bomb';
            }
            if (refs.easterGroup) {
              refs.easterGroup.visible = h.moleType === 'easter';
              refs.easterGroup.rotation.y = Math.sin(elapsed * 5 + h.bobSeed) * 0.22;
              if (refs.easterEggMat) {
                refs.easterEggMat.emissiveIntensity =
                  0.7 + Math.sin(elapsed * 14) * 0.4;
              }
            }
            if (refs.dizzyStarsGroup) {
              refs.dizzyStarsGroup.visible = false;
            }
          }
          if (refs.bombRingMat) {
            refs.bombRingMat.opacity =
              h.moleType === 'bomb' ? 0.55 + Math.sin(elapsed * 18) * 0.35 : 0;
          }
          if (refs.easterRingMat) {
            refs.easterRingMat.opacity =
              h.moleType === 'easter' ? 0.65 + Math.sin(elapsed * 15) * 0.3 : 0;
          }
        }

        // Let any active shockwaves / particles finish fading when returning to menu
        for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
          const sw = shockwaveSlots.current[i];
          if (!sw.active) continue;
          sw.life += dt;
          const mesh = shockwaveMeshRefs.current[i];
          const mat = shockwaveMatRefs.current[i];
          if (sw.life >= sw.maxLife) {
            sw.active = false;
            if (mesh) mesh.visible = false;
          } else if (mesh && mat) {
            const p = sw.life / sw.maxLife;
            mesh.scale.setScalar(
              THREE.MathUtils.lerp(0.35, sw.maxScale, 1 - (1 - p) * (1 - p)),
            );
            mat.opacity = (1 - p) * 0.92;
          }
        }
      }
      return;
    }

    // Update pooled 3D shockwave rings smoothly even during hit-stop
    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      const sw = shockwaveSlots.current[i];
      if (!sw.active) continue;
      sw.life += dt;
      const mesh = shockwaveMeshRefs.current[i];
      const mat = shockwaveMatRefs.current[i];
      if (sw.life >= sw.maxLife) {
        sw.active = false;
        if (mesh) mesh.visible = false;
        continue;
      }
      const p = sw.life / sw.maxLife;
      const easeOut = 1 - (1 - p) * (1 - p);
      if (mesh) {
        mesh.scale.setScalar(THREE.MathUtils.lerp(0.35, sw.maxScale, easeOut));
      }
      if (mat) {
        mat.opacity = (1 - p) * 0.92;
      }
    }

    // Handle dramatic bomb detonation sequence before showing GAME_OVER
    if (g.bombDetonating) {
      g.bombDetonateElapsed += dt;
      const p = Math.min(1, g.bombDetonateElapsed / g.bombDetonateDuration);

      if (!g.bombSecondaryBurstFired && g.bombDetonateElapsed >= 0.14) {
        g.bombSecondaryBurstFired = true;
        emitShockwave(g.bombX, g.bombZ, 0xfbbf24, 3.4, 0.52);
        emitParticles(
          g.bombX,
          1.1,
          g.bombZ,
          36,
          [0xfbbf24, 0xff5500, 0x3f3f46, 0x18181b],
          1.45,
          0.22,
          7,
        );
      }

      // Emit trailing smoke & sparks from the blasted flying mallet
      g.bombTrailTimer += dt;
      if (g.bombTrailTimer >= 0.035) {
        g.bombTrailTimer = 0;
        const fmBody = flyingMalletBodyRef.current;
        if (fmBody && isBodyAlive(fmBody)) {
          const fmPos = fmBody.translation();
          emitParticles(
            fmPos.x,
            fmPos.y,
            fmPos.z,
            3,
            [0x3f3f46, 0x18181b, 0xff5500, 0xfbbf24],
            0.35,
            0.14,
            2,
          );
        }
      }

      if (explosionGroupRef.current) {
        explosionGroupRef.current.visible = true;
        const coreScale =
          p < 0.25
            ? THREE.MathUtils.lerp(0.3, 2.3, p / 0.25)
            : THREE.MathUtils.lerp(2.3, 0.05, (p - 0.25) / 0.75);
        const outerScale = THREE.MathUtils.lerp(0.5, 2.8, 1 - (1 - p) * (1 - p));
        if (explosionCoreMeshRef.current) {
          explosionCoreMeshRef.current.scale.setScalar(Math.max(0.05, coreScale));
          explosionCoreMeshRef.current.rotation.y += dt * 8;
        }
        if (explosionOuterMeshRef.current) {
          explosionOuterMeshRef.current.scale.setScalar(outerScale);
          explosionOuterMeshRef.current.rotation.x += dt * 5;
          explosionOuterMeshRef.current.rotation.y -= dt * 6;
        }
        if (explosionCoreMatRef.current) {
          explosionCoreMatRef.current.opacity = Math.max(0, 1 - p * 1.15);
        }
        if (explosionOuterMatRef.current) {
          explosionOuterMatRef.current.opacity = Math.max(0, (1 - p) * 0.85);
        }
        if (explosionLightRef.current) {
          explosionLightRef.current.intensity = Math.max(0, (1 - p) * 48);
        }
      }

      if (g.bombDetonateElapsed >= g.bombDetonateDuration) {
        g.bombDetonating = false;
        if (explosionGroupRef.current) {
          explosionGroupRef.current.visible = false;
        }
        if (flyingMalletVisualRef.current) {
          flyingMalletVisualRef.current.visible = false;
        }
        setGameState((prev) => ({
          ...prev,
          combo: 0,
          status: 'GAME_OVER',
        }));
      }
    } else {
      if (actions) {
        let row = Math.floor(g.selectedHole / 3);
        let col = g.selectedHole % 3;
        let moved = false;

        if (actions.left && !prevActionsRef.current.left) {
          col = (col + 2) % 3;
          moved = true;
        }
        if (actions.right && !prevActionsRef.current.right) {
          col = (col + 1) % 3;
          moved = true;
        }
        if (actions.up && !prevActionsRef.current.up) {
          row = (row + 2) % 3;
          moved = true;
        }
        if (actions.down && !prevActionsRef.current.down) {
          row = (row + 1) % 3;
          moved = true;
        }
        if (moved) {
          const nextIdx = row * 3 + col;
          setHoverHole(nextIdx);
          gameAudio.playCrispClick();
        }

        if (actions.confirm && !prevActionsRef.current.confirm) {
          triggerWhack(g.selectedHole);
        }

        const holeActionKeys: InputAction[] = [
          'hole0',
          'hole1',
          'hole2',
          'hole3',
          'hole4',
          'hole5',
          'hole6',
          'hole7',
          'hole8',
        ];
        for (let i = 0; i < 9; i++) {
          const k = holeActionKeys[i];
          if (actions[k] && !prevActionsRef.current[k]) {
            triggerWhack(i);
          }
          prevActionsRef.current[k] = actions[k];
        }

        prevActionsRef.current.left = actions.left;
        prevActionsRef.current.right = actions.right;
        prevActionsRef.current.up = actions.up;
        prevActionsRef.current.down = actions.down;
        prevActionsRef.current.confirm = actions.confirm;
      }

      if (g.introTimer > 0) {
        g.introTimer = Math.max(0, g.introTimer - dt);
      } else {
        g.playElapsed += dt;
        g.spawnCooldown -= dt;
        if (g.spawnCooldown <= 0) {
          const progress = Math.min(1, Math.max(0, g.playElapsed / 60));
          const cfg = getPaceForProgress(progress);
          const speedMult = Math.max(0.5, getConfig('spawnSpeedMultiplier'));
          spawnMole(progress);
          g.spawnCooldown =
            randomRange(cfg.spawnIntervalMin, cfg.spawnIntervalMax) / speedMult;
        }

        // Countdown-based combo timer decay
        if (g.combo > 0) {
          const maxComboDur = Math.max(0.5, getConfig('comboDuration'));
          g.comboTimeLeft = Math.max(0, g.comboTimeLeft - dt);
          const ratio = Math.min(1, g.comboTimeLeft / maxComboDur);

          if (comboRatioRef) {
            comboRatioRef.current = ratio;
          }

          if (g.comboTimeLeft <= 0) {
            g.combo = 0;
            g.comboTimeLeft = 0;
            if (comboRatioRef) {
              comboRatioRef.current = 0;
            }
            setGameState((prev) => (prev.combo ? { ...prev, combo: 0 } : prev));
          }
        } else if (comboRatioRef && comboRatioRef.current !== 0) {
          comboRatioRef.current = 0;
        }
      }
    }

    if (g.hitStop > 0) {
      g.hitStop = Math.max(0, g.hitStop - dt);
    }
    const simDt = g.hitStop > 0 ? dt * 0.12 : dt;

    const holes = holesRuntime.current;
    for (let i = 0; i < 9; i++) {
      const h = holes[i];
      const refs = slotRefs.current[i];
      h.timer += simDt;
      if (h.stunTimer > 0) h.stunTimer = Math.max(0, h.stunTimer - simDt);
      if (h.hitFlashTimer > 0) h.hitFlashTimer = Math.max(0, h.hitFlashTimer - dt);
      if (h.moundSquash > 0) h.moundSquash = Math.max(0, h.moundSquash - dt * 5.2);

      if (h.phase === 'TELEGRAPH' && h.timer >= h.duration) {
        h.phase = 'RISING';
        h.timer = 0;
        h.duration = 0.15;
        if (!g.bombDetonating) {
          gameAudio.playMolePopOut(h.moleType);
          if (h.moleType === 'easter') {
            gameAudio.playPowerupChime();
          }
        }
      } else if (h.phase === 'RISING' && h.timer >= h.duration) {
        h.phase = 'UP';
        h.timer = 0;
        h.duration = h.stayDuration;
      } else if (h.phase === 'UP' && h.timer >= h.duration) {
        h.phase = 'FALLING';
        h.timer = 0;
        h.duration = 0.18;
      } else if (h.phase === 'WHACKED' && h.timer >= h.duration) {
        h.phase = 'HIDDEN';
        h.timer = 0;
      } else if (h.phase === 'FALLING' && h.timer >= h.duration) {
        h.phase = 'HIDDEN';
        h.timer = 0;
      }

      if (refs.moleGroup) {
        let yPos = -0.95;
        let sx = 1;
        let sy = 1;
        let sz = 1;

        if (h.phase === 'RISING') {
          const t = Math.min(1, h.timer / h.duration);
          const ease = 1 + Math.sin(t * Math.PI) * 0.14;
          yPos = THREE.MathUtils.lerp(-0.9, 0.44, t);
          sy = ease;
          sx = 1 / Math.sqrt(ease);
          sz = sx;
        } else if (h.phase === 'UP') {
          const bob = Math.sin(elapsed * 9 + h.bobSeed) * 0.035;
          yPos = 0.44 + bob;
          if (h.stunTimer > 0) {
            sy = 0.72;
            sx = 1.18;
            sz = 1.18;
          }
        } else if (h.phase === 'WHACKED') {
          const t = Math.min(1, h.timer / h.duration);
          yPos = THREE.MathUtils.lerp(0.32, -0.9, t * t);
          sy = 0.42;
          sx = 1.32;
          sz = 1.32;
        } else if (h.phase === 'FALLING') {
          const t = Math.max(0, Math.min(1, h.timer / h.duration));
          const curve = h.duration > 0.4 ? t : t * t;
          yPos = THREE.MathUtils.lerp(0.44, -0.95, curve);
        }

        refs.moleGroup.visible = h.phase !== 'HIDDEN' && h.phase !== 'TELEGRAPH';
        refs.moleGroup.position.y = yPos;
        refs.moleGroup.rotation.y = 0;
        refs.moleGroup.scale.set(sx, sy, sz);

        if (refs.furMat && refs.bellyMat) {
          if (h.hitFlashTimer > 0) {
            refs.furMat.color.set('#ffffff');
            refs.furMat.emissive.set('#fef08a');
            refs.furMat.emissiveIntensity = 1.65;
            refs.bellyMat.color.set('#ffffff');
          } else if (h.moleType === 'easter') {
            refs.furMat.color.set('#ec4899');
            refs.furMat.metalness = 0.25;
            refs.furMat.roughness = 0.45;
            refs.furMat.emissive.set('#a855f7');
            refs.furMat.emissiveIntensity = 0.45 + Math.sin(elapsed * 10) * 0.2;
            refs.bellyMat.color.set('#fce7f3');
          } else if (h.moleType === 'golden') {
            refs.furMat.color.set('#fbbf24');
            refs.furMat.metalness = 0.6;
            refs.furMat.roughness = 0.25;
            refs.furMat.emissive.set('#b45309');
            refs.furMat.emissiveIntensity = 0.35;
            refs.bellyMat.color.set('#fef08a');
          } else if (h.moleType === 'bomb') {
            refs.furMat.color.set('#27272a');
            refs.furMat.metalness = 0.1;
            refs.furMat.roughness = 0.85;
            refs.furMat.emissive.set('#450a0a');
            refs.furMat.emissiveIntensity = 0.25;
            refs.bellyMat.color.set('#52525b');
          } else if (h.moleType === 'helmet') {
            refs.furMat.color.set('#785c42');
            refs.furMat.metalness = 0.05;
            refs.furMat.roughness = 0.85;
            refs.furMat.emissive.set('#000000');
            refs.furMat.emissiveIntensity = 0;
            refs.bellyMat.color.set('#e7d3b8');
          } else {
            refs.furMat.color.set('#8b5a2b');
            refs.furMat.metalness = 0.05;
            refs.furMat.roughness = 0.85;
            refs.furMat.emissive.set('#000000');
            refs.furMat.emissiveIntensity = 0;
            refs.bellyMat.color.set('#f5deb3');
          }
        }

        if (refs.crownGroup) {
          refs.crownGroup.visible = h.moleType === 'golden';
          refs.crownGroup.rotation.y = elapsed * 2.5;
        }
        if (refs.helmetGroup) {
          refs.helmetGroup.visible = h.moleType === 'helmet' && h.hasHelmet;
        }
        if (refs.bombGroup) {
          refs.bombGroup.visible = h.moleType === 'bomb';
          if (refs.bombSphereMat) {
            refs.bombSphereMat.emissiveIntensity =
              1.1 + Math.sin(elapsed * 16) * 0.7;
          }
          if (refs.sparkMesh) {
            const sp = 0.8 + Math.sin(elapsed * 28) * 0.45;
            refs.sparkMesh.scale.setScalar(sp);
          }
        }
        if (refs.angryBrowsGroup) {
          refs.angryBrowsGroup.visible = h.moleType === 'bomb';
        }
        if (refs.easterGroup) {
          refs.easterGroup.visible = h.moleType === 'easter';
          refs.easterGroup.rotation.y = Math.sin(elapsed * 5 + h.bobSeed) * 0.22;
          if (refs.easterEggMat) {
            refs.easterEggMat.emissiveIntensity =
              0.7 + Math.sin(elapsed * 14) * 0.4;
          }
        }
        if (refs.dizzyStarsGroup) {
          refs.dizzyStarsGroup.visible =
            h.phase === 'WHACKED' || h.stunTimer > 0;
          refs.dizzyStarsGroup.rotation.y = elapsed * 8;
        }
      }

      if (refs.moundGroup) {
        if (h.phase === 'TELEGRAPH') {
          refs.moundGroup.position.x = Math.sin(elapsed * 55 + i) * 0.045;
          refs.moundGroup.position.z = Math.cos(elapsed * 48 + i) * 0.045;
        } else {
          refs.moundGroup.position.x = 0;
          refs.moundGroup.position.z = 0;
        }
        const sq = h.moundSquash;
        refs.moundGroup.scale.set(1 + sq * 0.16, 1 - sq * 0.28, 1 + sq * 0.16);
      }
      if (refs.telegraphRingMesh) {
        refs.telegraphRingMesh.visible = h.phase === 'TELEGRAPH';
        const pulse = 0.85 + Math.sin(elapsed * 24) * 0.15;
        refs.telegraphRingMesh.scale.set(pulse, pulse, 1);
      }
      if (refs.bombRingMat) {
        const showDanger =
          h.moleType === 'bomb' &&
          (h.phase === 'RISING' || h.phase === 'UP');
        refs.bombRingMat.opacity = showDanger
          ? 0.55 + Math.sin(elapsed * 18) * 0.35
          : 0;
      }
      if (refs.easterRingMat) {
        const showEaster =
          h.moleType === 'easter' &&
          (h.phase === 'RISING' || h.phase === 'UP');
        refs.easterRingMat.opacity = showEaster
          ? 0.65 + Math.sin(elapsed * 15) * 0.3
          : 0;
      }
    }

    const m = malletState.current;
    const mGroup = malletGroupRef.current;
    const mHead = malletHeadRef.current;
    const isPressing = Boolean(
      inputRef.current?.pointer.down ||
      actions?.confirm ||
      actions?.hole0 ||
      actions?.hole1 ||
      actions?.hole2 ||
      actions?.hole3 ||
      actions?.hole4 ||
      actions?.hole5 ||
      actions?.hole6 ||
      actions?.hole7 ||
      actions?.hole8,
    );

    if (mGroup && mHead) {
      const followRate = m.swinging ? 34 : 18;
      m.currentX = THREE.MathUtils.lerp(
        m.currentX,
        m.targetX,
        Math.min(1, dt * followRate),
      );
      m.currentZ = THREE.MathUtils.lerp(
        m.currentZ,
        m.targetZ,
        Math.min(1, dt * followRate),
      );

      let yOffset = 2.25;
      let swingRotX = 0.32;
      let squashY = 1;

      if (m.swinging) {
        const downDur = 0.036;
        const upDur = 0.13;

        if (m.swingElapsed < downDur) {
          m.swingElapsed += dt;
          const p = Math.min(1, m.swingElapsed / downDur);
          yOffset = THREE.MathUtils.lerp(2.25, 0.8, p * p * p);
          swingRotX = THREE.MathUtils.lerp(0.38, -0.48, p * p);
        } else {
          if (!m.impactFired) {
            m.impactFired = true;
            resolveHoleImpact(m.targetHole);
          }
          if (isPressing) {
            // Keep mallet visibly slammed down while player holds the press
            m.swingElapsed = downDur;
            yOffset = 0.82;
            swingRotX = -0.42;
            squashY = 0.76;
          } else {
            m.swingElapsed += simDt;
            const upT = Math.min(1, (m.swingElapsed - downDur) / upDur);
            const bounce = Math.sin(upT * Math.PI);
            yOffset = THREE.MathUtils.lerp(0.82, 2.25, upT);
            swingRotX = THREE.MathUtils.lerp(-0.42, 0.32, upT);
            squashY = 1 - bounce * 0.24;
            if (upT >= 1) {
              m.swinging = false;
            }
          }
        }
      }

      mGroup.visible = !g.bombDetonating && (m.swinging || isPressing);
      mGroup.position.set(m.currentX, yOffset, m.currentZ);
      mGroup.rotation.set(0, 0, 0);
      mGroup.scale.set(1, 1, 1);
      mHead.rotation.x = swingRotX;
      mHead.scale.set(1 + (1 - squashY) * 0.5, squashY, 1 + (1 - squashY) * 0.5);
    }

    if (comboLightRef.current) {
      if (g.comboLightPulse > 0) {
        g.comboLightPulse = Math.max(0, g.comboLightPulse - dt * 2.0);
      }
      const baseGlow = g.combo >= 3 ? Math.min(18, g.combo * 1.4) : 0;
      comboLightRef.current.intensity = baseGlow + g.comboLightPulse * 24;
    }

    for (let i = 0; i < HELMET_POOL_SIZE; i++) {
      const slot = helmetSlots.current[i];
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        slot.active = false;
        const body = helmetBodyRefs.current[i];
        if (body && isBodyAlive(body)) {
          body.setTranslation({ x: i * 2 - 3, y: -20, z: 0 }, true);
          body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        }
      }
    }

    if (particleMeshRef.current) {
      const pool = particlePool.current;
      for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
        const p = pool[i];
        if (!p.active) {
          particleDummy.position.set(0, -50, 0);
          particleDummy.scale.setScalar(0.001);
          particleDummy.updateMatrix();
          particleMeshRef.current.setMatrixAt(i, particleDummy.matrix);
          continue;
        }
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          particleDummy.position.set(0, -50, 0);
          particleDummy.scale.setScalar(0.001);
          particleDummy.updateMatrix();
          particleMeshRef.current.setMatrixAt(i, particleDummy.matrix);
          continue;
        }
        p.vy -= p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < 0.45) {
          p.y = 0.45;
          p.vy = Math.abs(p.vy) * 0.45;
        }
        p.rx += dt * 7;
        p.ry += dt * 5;
        const fade = 1 - p.life / p.maxLife;
        particleDummy.position.set(p.x, p.y, p.z);
        particleDummy.rotation.set(p.rx, p.ry, 0);
        particleDummy.scale.setScalar(p.size * fade);
        particleDummy.updateMatrix();
        particleMeshRef.current.setMatrixAt(i, particleDummy.matrix);
        particleColor.setHex(p.colorHex);
        particleMeshRef.current.setColorAt(i, particleColor);
      }
      particleMeshRef.current.instanceMatrix.needsUpdate = true;
      if (particleMeshRef.current.instanceColor) {
        particleMeshRef.current.instanceColor.needsUpdate = true;
      }
    }

    const updateFoodPool = (
      pool: FoodParticleSlot[],
      meshA: THREE.InstancedMesh | null,
      meshB: THREE.InstancedMesh | null,
      count: number,
      childOffsetY: number,
      childScaleX: number,
      childScaleY: number,
      childScaleZ: number,
    ) => {
      if (!meshA || !meshB) return;
      for (let i = 0; i < count; i++) {
        const f = pool[i];
        if (!f.active) {
          foodDummy.position.set(0, -50, 0);
          foodDummy.scale.setScalar(0.001);
          foodDummy.updateMatrix();
          meshA.setMatrixAt(i, foodDummy.matrix);
          meshB.setMatrixAt(i, foodDummy.matrix);
          continue;
        }
        f.life += dt;
        if (f.life >= f.maxLife) {
          f.active = false;
          foodDummy.position.set(0, -50, 0);
          foodDummy.scale.setScalar(0.001);
          foodDummy.updateMatrix();
          meshA.setMatrixAt(i, foodDummy.matrix);
          meshB.setMatrixAt(i, foodDummy.matrix);
          continue;
        }
        f.vy -= 13.5 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.z += f.vz * dt;
        if (f.y < 0.5) {
          f.y = 0.5;
          f.vy = Math.abs(f.vy) * 0.48;
          f.vx *= 0.8;
          f.vz *= 0.8;
        }
        f.rx += f.vrx * dt;
        f.ry += f.vry * dt;
        f.rz += f.vrz * dt;

        const lifeRatio = f.life / f.maxLife;
        const popScale =
          lifeRatio < 0.14
            ? THREE.MathUtils.lerp(0.35, 1.15, lifeRatio / 0.14)
            : lifeRatio > 0.72
              ? THREE.MathUtils.lerp(1.0, 0.01, (lifeRatio - 0.72) / 0.28)
              : 1.0;
        const s = f.size * popScale;

        foodDummy.position.set(f.x, f.y, f.z);
        foodDummy.rotation.set(f.rx, f.ry, f.rz);
        foodDummy.scale.setScalar(s);
        foodDummy.updateMatrix();
        meshA.setMatrixAt(i, foodDummy.matrix);

        foodLocalMat.compose(
          foodOffsetVec.set(0, childOffsetY, 0),
          foodIdentityQuat,
          foodScaleVec.set(childScaleX, childScaleY, childScaleZ),
        );
        foodChildMat.multiplyMatrices(foodDummy.matrix, foodLocalMat);
        meshB.setMatrixAt(i, foodChildMat);
      }
      meshA.instanceMatrix.needsUpdate = true;
      meshB.instanceMatrix.needsUpdate = true;
    };

    updateFoodPool(
      carrotPool.current,
      carrotBodyMeshRef.current,
      carrotLeafMeshRef.current,
      CARROT_POOL_SIZE,
      0.22,
      1.0,
      1.35,
      1.0,
    );
    updateFoodPool(
      greensPool.current,
      greensStemMeshRef.current,
      greensLeafMeshRef.current,
      GREENS_POOL_SIZE,
      0.13,
      1.3,
      1.15,
      0.48,
    );
    updateFoodPool(
      cornPool.current,
      cornBodyMeshRef.current,
      cornHuskMeshRef.current,
      CORN_POOL_SIZE,
      -0.06,
      1.22,
      1.0,
      1.22,
    );
  });

  return (
    <group>
      <fog attach="fog" args={[getConfig('backgroundColor'), 36, 88]} />

      <MeadowScenery grassTexture={grassTexture} />

      <group ref={boardGroupRef}>
        <WhacBoardBase
          woodTexture={woodTexture}
          grassTexture={grassTexture}
          onBoardPress={handleBoardPress}
        />

        <pointLight
          ref={comboLightRef}
          position={[0, 3.2, 0]}
          color="#fbbf24"
          intensity={0}
          distance={14}
          decay={1.4}
          castShadow={false}
        />

        {HOLE_COORDS.map(([hx, hz], idx) => (
          <group key={`hole-${idx}`} position={[hx, 0, hz]}>
            <mesh position={[0, 0.43, 0]} receiveShadow>
              <cylinderGeometry args={[0.62, 0.56, 0.08, 20]} />
              <meshStandardMaterial color="#1c1008" roughness={0.98} />
            </mesh>

            <group
              ref={(el) => {
                slotRefs.current[idx].moundGroup = el;
              }}>
              <mesh
                position={[0, 0.47, 0]}
                rotation={[Math.PI / 2, 0, 0]}
                castShadow
                receiveShadow>
                <torusGeometry args={[0.66, 0.14, 10, 22]} />
                <meshStandardMaterial color={THEME.soilRim} roughness={0.92} />
              </mesh>
              <mesh position={[0, 0.45, 0]} receiveShadow>
                <cylinderGeometry args={[0.78, 0.9, 0.1, 20]} />
                <meshStandardMaterial color={THEME.soilDark} roughness={0.95} />
              </mesh>
              {/* Sculpted dirt clods around burrow */}
              {[0, 1, 2, 3, 4].map((c) => {
                const ca = (c / 5) * Math.PI * 2 + idx * 0.7;
                return (
                  <mesh
                    key={`clod-${c}`}
                    position={[Math.cos(ca) * 0.76, 0.47, Math.sin(ca) * 0.76]}
                    scale={[1.1, 0.75, 1.0]}
                    castShadow>
                    <dodecahedronGeometry args={[0.09, 0]} />
                    <meshStandardMaterial color={THEME.soilRim} roughness={0.94} />
                  </mesh>
                );
              })}
            </group>

            <mesh
              ref={(el) => {
                slotRefs.current[idx].telegraphRingMesh = el;
              }}
              position={[0, 0.5, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              visible={false}>
              <ringGeometry args={[0.78, 0.92, 24]} />
              <meshBasicMaterial color="#fde047" transparent opacity={0.75} side={THREE.DoubleSide} />
            </mesh>

            <mesh position={[0, 0.51, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.76, 0.95, 24]} />
              <meshBasicMaterial
                ref={(el) => {
                  slotRefs.current[idx].bombRingMat = el;
                }}
                color="#ff4500"
                transparent
                opacity={0}
                side={THREE.DoubleSide}
              />
            </mesh>

            {/* Easter Egg Mole Festive Ring */}
            <mesh position={[0, 0.515, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.76, 0.96, 28]} />
              <meshBasicMaterial
                ref={(el) => {
                  slotRefs.current[idx].easterRingMat = el;
                }}
                color="#f472b6"
                transparent
                opacity={0}
                side={THREE.DoubleSide}
              />
            </mesh>

            {/* Procedural Mole Character (Faces +Z toward player) */}
            <group
              ref={(el) => {
                slotRefs.current[idx].moleGroup = el;
                if (el && !el.userData.inited) {
                  el.userData.inited = true;
                  el.position.set(0, -0.95, 0);
                  el.visible = false;
                }
              }}
              onPointerDown={(e) => {
                const phase = holesRuntime.current[idx].phase;
                if (phase === 'RISING' || phase === 'UP' || phase === 'FALLING') {
                  e.stopPropagation();
                  triggerWhack(idx);
                }
              }}
              onPointerEnter={(e) => {
                const phase = holesRuntime.current[idx].phase;
                if (phase === 'RISING' || phase === 'UP' || phase === 'FALLING') {
                  e.stopPropagation();
                  setHoverHole(idx);
                }
              }}>
              <mesh position={[0, 0.36, 0]} castShadow receiveShadow>
                <capsuleGeometry args={[0.38, 0.38, 8, 16]} />
                <meshStandardMaterial
                  ref={(el) => {
                    slotRefs.current[idx].furMat = el;
                  }}
                  color="#8b5a2b"
                  roughness={0.85}
                />
              </mesh>

              <mesh position={[0, 0.25, 0.25]} scale={[0.85, 0.95, 0.55]}>
                <sphereGeometry args={[0.28, 12, 12]} />
                <meshStandardMaterial
                  ref={(el) => {
                    slotRefs.current[idx].bellyMat = el;
                  }}
                  color="#f5deb3"
                  roughness={0.9}
                />
              </mesh>

              <mesh position={[0, 0.48, 0.36]} scale={[1.15, 0.85, 0.85]} castShadow>
                <sphereGeometry args={[0.14, 12, 12]} />
                <meshStandardMaterial color="#f5cba7" roughness={0.8} />
              </mesh>
              <mesh position={[0, 0.52, 0.48]}>
                <sphereGeometry args={[0.065, 10, 10]} />
                <meshStandardMaterial color="#fb7185" roughness={0.4} />
              </mesh>
              <mesh position={[-0.035, 0.4, 0.46]}>
                <boxGeometry args={[0.055, 0.065, 0.03]} />
                <meshStandardMaterial color="#ffffff" roughness={0.3} />
              </mesh>
              <mesh position={[0.035, 0.4, 0.46]}>
                <boxGeometry args={[0.055, 0.065, 0.03]} />
                <meshStandardMaterial color="#ffffff" roughness={0.3} />
              </mesh>

              <mesh position={[-0.14, 0.62, 0.33]}>
                <sphereGeometry args={[0.055, 10, 10]} />
                <meshStandardMaterial color="#111827" roughness={0.2} />
              </mesh>
              <mesh position={[0.14, 0.62, 0.33]}>
                <sphereGeometry args={[0.055, 10, 10]} />
                <meshStandardMaterial color="#111827" roughness={0.2} />
              </mesh>
              <mesh position={[-0.125, 0.64, 0.375]}>
                <sphereGeometry args={[0.018, 6, 6]} />
                <meshBasicMaterial color="#ffffff" />
              </mesh>
              <mesh position={[0.155, 0.64, 0.375]}>
                <sphereGeometry args={[0.018, 6, 6]} />
                <meshBasicMaterial color="#ffffff" />
              </mesh>

              <mesh position={[-0.24, 0.52, 0.28]}>
                <sphereGeometry args={[0.055, 8, 8]} />
                <meshStandardMaterial color="#f472b6" roughness={0.7} />
              </mesh>
              <mesh position={[0.24, 0.52, 0.28]}>
                <sphereGeometry args={[0.055, 8, 8]} />
                <meshStandardMaterial color="#f472b6" roughness={0.7} />
              </mesh>

              <mesh position={[-0.28, 0.16, 0.3]} castShadow>
                <sphereGeometry args={[0.1, 8, 8]} />
                <meshStandardMaterial color="#e6b89c" roughness={0.8} />
              </mesh>
              <mesh position={[0.28, 0.16, 0.3]} castShadow>
                <sphereGeometry args={[0.1, 8, 8]} />
                <meshStandardMaterial color="#e6b89c" roughness={0.8} />
              </mesh>

              <group
                ref={(el) => {
                  slotRefs.current[idx].angryBrowsGroup = el;
                }}
                visible={false}>
                <mesh position={[-0.14, 0.7, 0.35]} rotation={[0, 0, -0.35]}>
                  <boxGeometry args={[0.14, 0.035, 0.04]} />
                  <meshStandardMaterial color="#ef4444" emissive="#dc2626" emissiveIntensity={1.1} />
                </mesh>
                <mesh position={[0.14, 0.7, 0.35]} rotation={[0, 0, 0.35]}>
                  <boxGeometry args={[0.14, 0.035, 0.04]} />
                  <meshStandardMaterial color="#ef4444" emissive="#dc2626" emissiveIntensity={1.1} />
                </mesh>
              </group>

              <group
                ref={(el) => {
                  slotRefs.current[idx].crownGroup = el;
                }}
                position={[0, 0.86, 0]}
                visible={false}>
                <mesh castShadow>
                  <cylinderGeometry args={[0.2, 0.17, 0.12, 8]} />
                  <meshStandardMaterial
                    color="#fde047"
                    emissive="#f59e0b"
                    emissiveIntensity={0.8}
                    metalness={0.75}
                    roughness={0.2}
                  />
                </mesh>
                {[0, 1, 2, 3].map((p) => {
                  const a = (p / 4) * Math.PI * 2;
                  return (
                    <mesh
                      key={`spike-${p}`}
                      position={[Math.cos(a) * 0.16, 0.11, Math.sin(a) * 0.16]}>
                      <coneGeometry args={[0.055, 0.14, 4]} />
                      <meshStandardMaterial color="#fef08a" emissive="#fbbf24" emissiveIntensity={0.9} />
                    </mesh>
                  );
                })}
                <mesh position={[0, 0.02, 0.18]}>
                  <octahedronGeometry args={[0.055, 0]} />
                  <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={1.4} />
                </mesh>
              </group>

              <group
                ref={(el) => {
                  slotRefs.current[idx].helmetGroup = el;
                }}
                position={[0, 0.72, 0]}
                visible={false}>
                <mesh castShadow>
                  <sphereGeometry args={[0.42, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
                  <meshStandardMaterial color="#cbd5e1" metalness={0.78} roughness={0.25} />
                </mesh>
                <mesh position={[0, 0.02, 0.03]} rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[0.41, 0.045, 8, 20]} />
                  <meshStandardMaterial color="#64748b" metalness={0.7} roughness={0.35} />
                </mesh>
                <mesh position={[0, 0.25, 0.31]}>
                  <boxGeometry args={[0.14, 0.08, 0.06]} />
                  <meshStandardMaterial color="#fbbf24" metalness={0.6} roughness={0.3} />
                </mesh>
              </group>

              <group
                ref={(el) => {
                  slotRefs.current[idx].bombGroup = el;
                }}
                position={[0, 0.94, 0]}
                visible={false}>
                <mesh castShadow>
                  <sphereGeometry args={[0.3, 14, 14]} />
                  <meshStandardMaterial
                    ref={(el) => {
                      slotRefs.current[idx].bombSphereMat = el;
                    }}
                    color="#18181b"
                    emissive="#ff4500"
                    emissiveIntensity={1.2}
                    roughness={0.35}
                  />
                </mesh>
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[0.3, 0.04, 8, 20]} />
                  <meshStandardMaterial color="#ff5500" emissive="#ff3300" emissiveIntensity={2.0} />
                </mesh>
                <mesh position={[0, 0.3, 0]}>
                  <cylinderGeometry args={[0.07, 0.09, 0.08, 8]} />
                  <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.3} />
                </mesh>
                <mesh position={[0.04, 0.39, 0]} rotation={[0, 0, -0.35]}>
                  <cylinderGeometry args={[0.02, 0.02, 0.15, 6]} />
                  <meshStandardMaterial color="#d4d4d8" />
                </mesh>
                <mesh
                  ref={(el) => {
                    slotRefs.current[idx].sparkMesh = el;
                  }}
                  position={[0.08, 0.47, 0]}>
                  <dodecahedronGeometry args={[0.08, 0]} />
                  <meshStandardMaterial color="#fef08a" emissive="#ff7700" emissiveIntensity={2.6} />
                </mesh>
              </group>

              {/* Easter Egg Mole: Bunny Ears + Painted Festive Egg */}
              <group
                ref={(el) => {
                  slotRefs.current[idx].easterGroup = el;
                }}
                position={[0, 0.78, 0]}
                visible={false}>
                {/* Left & Right Bunny Ears */}
                <group position={[-0.22, 0.16, -0.02]} rotation={[0, 0, 0.22]}>
                  <mesh castShadow>
                    <capsuleGeometry args={[0.075, 0.28, 6, 10]} />
                    <meshStandardMaterial color="#fbcfe8" roughness={0.6} />
                  </mesh>
                  <mesh position={[0, 0, 0.05]} scale={[0.55, 0.8, 0.5]}>
                    <capsuleGeometry args={[0.07, 0.24, 4, 8]} />
                    <meshStandardMaterial color="#f472b6" roughness={0.5} />
                  </mesh>
                </group>
                <group position={[0.22, 0.16, -0.02]} rotation={[0, 0, -0.22]}>
                  <mesh castShadow>
                    <capsuleGeometry args={[0.075, 0.28, 6, 10]} />
                    <meshStandardMaterial color="#fbcfe8" roughness={0.6} />
                  </mesh>
                  <mesh position={[0, 0, 0.05]} scale={[0.55, 0.8, 0.5]}>
                    <capsuleGeometry args={[0.07, 0.24, 4, 8]} />
                    <meshStandardMaterial color="#f472b6" roughness={0.5} />
                  </mesh>
                </group>
                {/* Painted Colorful Easter Egg on Top */}
                <group position={[0, 0.18, 0.04]}>
                  <mesh scale={[0.92, 1.25, 0.92]} castShadow>
                    <sphereGeometry args={[0.2, 14, 14]} />
                    <meshStandardMaterial
                      ref={(el) => {
                        slotRefs.current[idx].easterEggMat = el;
                      }}
                      color="#38bdf8"
                      emissive="#a855f7"
                      emissiveIntensity={0.8}
                      roughness={0.25}
                      metalness={0.35}
                    />
                  </mesh>
                  <mesh position={[0, 0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
                    <torusGeometry args={[0.185, 0.028, 8, 18]} />
                    <meshStandardMaterial color="#fde047" emissive="#fbbf24" emissiveIntensity={1.1} />
                  </mesh>
                  <mesh position={[0, -0.09, 0]} rotation={[Math.PI / 2, 0, 0]}>
                    <torusGeometry args={[0.155, 0.024, 8, 18]} />
                    <meshStandardMaterial color="#f472b6" emissive="#ec4899" emissiveIntensity={1.0} />
                  </mesh>
                </group>
              </group>

              <group
                ref={(el) => {
                  slotRefs.current[idx].dizzyStarsGroup = el;
                }}
                position={[0, 1.05, 0]}
                visible={false}>
                {[0, 1, 2].map((s) => {
                  const a = (s / 3) * Math.PI * 2;
                  return (
                    <mesh key={`star-${s}`} position={[Math.cos(a) * 0.32, 0, Math.sin(a) * 0.32]}>
                      <octahedronGeometry args={[0.075, 0]} />
                      <meshStandardMaterial color="#fef08a" emissive="#fbbf24" emissiveIntensity={1.5} />
                    </mesh>
                  );
                })}
              </group>
            </group>

            {/* Grounded burrow disc hitbox (flush with the dirt mound, never floating high) */}
            <mesh
              position={[0, 0.48, 0]}
              onPointerDown={(e) => {
                e.stopPropagation();
                triggerWhack(idx);
              }}
              onPointerEnter={(e) => {
                e.stopPropagation();
                setHoverHole(idx);
              }}>
              <cylinderGeometry args={[0.84, 0.88, 0.16, 16]} />
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Keep explosion PointLight always visible at intensity=0 outside explosionGroup
          so toggling the explosion never changes NUM_POINT_LIGHTS or recompiles scene shaders! */}
      <pointLight
        ref={explosionLightRef}
        position={[0, 1.3, 0]}
        color="#ff6b00"
        intensity={0}
        distance={16}
        decay={1.4}
        castShadow={false}
      />

      {/* 3D Bomb Explosion Fireball */}
      <group ref={explosionGroupRef} position={[0, 0.9, 0]} visible={false}>
        <mesh ref={explosionCoreMeshRef}>
          <icosahedronGeometry args={[0.72, 1]} />
          <meshStandardMaterial
            ref={explosionCoreMatRef}
            color="#fef08a"
            emissive="#ffaa00"
            emissiveIntensity={2.8}
            transparent
            opacity={1}
            depthWrite={false}
          />
        </mesh>
        <mesh ref={explosionOuterMeshRef}>
          <dodecahedronGeometry args={[0.92, 1]} />
          <meshStandardMaterial
            ref={explosionOuterMatRef}
            color="#ff4500"
            emissive="#dc2626"
            emissiveIntensity={1.6}
            transparent
            opacity={0.85}
            depthWrite={false}
          />
        </mesh>
      </group>

      {/* Pooled 3D Expanding Impact Shockwave Rings */}
      {Array.from({ length: SHOCKWAVE_POOL_SIZE }, (_, idx) => (
        <mesh
          key={`shockwave-${idx}`}
          ref={(el) => {
            shockwaveMeshRefs.current[idx] = el;
          }}
          position={[0, 0.53, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          visible={false}>
          <ringGeometry args={[0.52, 0.78, 28]} />
          <meshBasicMaterial
            ref={(el) => {
              shockwaveMatRefs.current[idx] = el;
            }}
            color="#fef08a"
            transparent
            opacity={0}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      ))}

      <MalletVisual malletGroupRef={malletGroupRef} headMeshRef={malletHeadRef} />

      {/* Dynamic Rapier RigidBody for the Mallet when blasted flying by a bomb */}
      <RigidBody
        ref={flyingMalletBodyRef}
        type="dynamic"
        colliders={false}
        position={[0, -25, 0]}
        restitution={0.5}
        friction={0.5}
        mass={1.2}>
        <BallCollider args={[0.45]} position={[0, 0, 0]} />
        <group ref={flyingMalletVisualRef} visible={false}>
          <MalletMesh />
        </group>
      </RigidBody>

      {Array.from({ length: HELMET_POOL_SIZE }, (_, idx) => (
        <RigidBody
          key={`helmet-debris-${idx}`}
          ref={(el) => {
            helmetBodyRefs.current[idx] = el;
          }}
          type="dynamic"
          colliders={false}
          position={[idx * 2 - 3, -20, 0]}
          restitution={0.45}
          friction={0.6}
          mass={0.8}>
          <BallCollider args={[0.35]} position={[0, 0.1, 0]} />
          <group>
            <mesh castShadow>
              <sphereGeometry args={[0.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
              <meshStandardMaterial color="#cbd5e1" metalness={0.78} roughness={0.25} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.39, 0.04, 8, 18]} />
              <meshStandardMaterial color="#64748b" metalness={0.7} roughness={0.35} />
            </mesh>
          </group>
        </RigidBody>
      ))}

      <instancedMesh
        ref={particleMeshRef}
        args={[undefined, undefined, PARTICLE_POOL_SIZE]}
        frustumCulled={false}>
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#ffffff" roughness={0.4} />
      </instancedMesh>

      {/* Pooled 3D Carrots (胡萝卜) */}
      <instancedMesh
        ref={carrotBodyMeshRef}
        args={[undefined, undefined, CARROT_POOL_SIZE]}
        frustumCulled={false}>
        <cylinderGeometry args={[0.095, 0.025, 0.36, 7]} />
        <meshStandardMaterial color="#f97316" roughness={0.45} />
      </instancedMesh>
      <instancedMesh
        ref={carrotLeafMeshRef}
        args={[undefined, undefined, CARROT_POOL_SIZE]}
        frustumCulled={false}>
        <dodecahedronGeometry args={[0.08, 0]} />
        <meshStandardMaterial color="#16a34a" roughness={0.65} flatShading />
      </instancedMesh>

      {/* Pooled 3D Bok Choy / Leafy Greens (青菜) */}
      <instancedMesh
        ref={greensStemMeshRef}
        args={[undefined, undefined, GREENS_POOL_SIZE]}
        frustumCulled={false}>
        <capsuleGeometry args={[0.065, 0.1, 4, 7]} />
        <meshStandardMaterial color="#ecfccb" roughness={0.55} />
      </instancedMesh>
      <instancedMesh
        ref={greensLeafMeshRef}
        args={[undefined, undefined, GREENS_POOL_SIZE]}
        frustumCulled={false}>
        <sphereGeometry args={[0.125, 8, 6]} />
        <meshStandardMaterial color="#22c55e" roughness={0.55} />
      </instancedMesh>

      {/* Pooled 3D Sweet Corn (玉米) */}
      <instancedMesh
        ref={cornBodyMeshRef}
        args={[undefined, undefined, CORN_POOL_SIZE]}
        frustumCulled={false}>
        <capsuleGeometry args={[0.075, 0.18, 4, 8]} />
        <meshStandardMaterial color="#facc15" roughness={0.4} />
      </instancedMesh>
      <instancedMesh
        ref={cornHuskMeshRef}
        args={[undefined, undefined, CORN_POOL_SIZE]}
        frustumCulled={false}>
        <cylinderGeometry args={[0.085, 0.06, 0.16, 7]} />
        <meshStandardMaterial color="#4ade80" roughness={0.65} />
      </instancedMesh>

      <instancedMesh
        ref={pollenMeshRef}
        args={[undefined, undefined, POLLEN_COUNT]}
        frustumCulled={false}>
        <sphereGeometry args={[1, 6, 6]} />
        <meshBasicMaterial color="#fef9c3" transparent opacity={0.65} />
      </instancedMesh>
    </group>
  );
}

function CameraSetup({ status }: { status: GameState['status'] }): null {
  const { camera, size } = useThree();
  const initializedRef = useRef(false);
  const prevSizeRef = useRef({ w: size.width, h: size.height });

  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const rig =
      status === 'START'
        ? getStartCameraRig(aspect)
        : getResponsiveCameraRig(aspect);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = getConfig('fov');
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    const sizeChanged =
      prevSizeRef.current.w !== size.width ||
      prevSizeRef.current.h !== size.height;
    prevSizeRef.current = { w: size.width, h: size.height };

    // Snap only on first mount or viewport resize; status transitions lerp smoothly in useFrame
    if (!initializedRef.current || sizeChanged) {
      initializedRef.current = true;
      camera.position.set(rig.x, rig.y, rig.z);
      camLookTarget.set(0, rig.lookY, rig.lookZ);
      camera.lookAt(camLookTarget);
    }
  }, [camera, size.height, size.width, status]);

  return null;
}

function SunLight(): React.ReactElement {
  const lightRef = useRef<THREE.DirectionalLight>(null);

  useFrame(() => {
    const light = lightRef.current;
    if (!light) return;

    sunFocus.set(0, 0, 0);
    light.position.set(
      sunFocus.x + SUN_OFFSET[0],
      sunFocus.y + SUN_OFFSET[1],
      sunFocus.z + SUN_OFFSET[2],
    );
    light.target.position.copy(sunFocus);
    light.target.updateMatrixWorld();
  });

  return (
    <directionalLight
      ref={lightRef}
      intensity={getConfig('sunIntensity')}
      color={getConfig('sunColor')}
      castShadow
      shadow-mapSize={[1024, 1024]}
      shadow-camera-near={0.5}
      shadow-camera-far={70}
      shadow-camera-left={-SUN_SHADOW_EXTENT}
      shadow-camera-right={SUN_SHADOW_EXTENT}
      shadow-camera-top={SUN_SHADOW_EXTENT}
      shadow-camera-bottom={-SUN_SHADOW_EXTENT}
      shadow-bias={-0.0005}
      shadow-normalBias={0.02}
    />
  );
}

function canCreateWebGLContext(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    probeCanvas.width = 0;
    probeCanvas.height = 0;
    return true;
  } catch {
    return false;
  }
}

function WebGlUnavailableFallback({ lang }: { lang: Language }): React.ReactElement {
  return (
    <div
      role="alert"
      className="w-full h-full flex items-center justify-center bg-zinc-950 text-zinc-300 p-6 text-center text-sm">
      {TRANSLATIONS[lang].webglUnavailable}
    </div>
  );
}

const WEBGL_CONTEXT_ERROR_RE = /webgl2? context/i;

interface CanvasErrorBoundaryProps {
  readonly lang: Language;
  readonly children: React.ReactNode;
}

interface CanvasErrorBoundaryState {
  readonly error: Error | null;
}

class CanvasErrorBoundary extends Component {
  declare readonly props: CanvasErrorBoundaryProps;
  state: CanvasErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): CanvasErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error): void {
    if (WEBGL_CONTEXT_ERROR_RE.test(error?.message ?? '')) {
      console.error(error);
    }
  }

  render(): React.ReactNode {
    const { error } = this.state;
    if (error) {
      if (!WEBGL_CONTEXT_ERROR_RE.test(error.message ?? '')) {
        throw error;
      }
      return <WebGlUnavailableFallback lang={this.props.lang} />;
    }
    return this.props.children;
  }
}

export function Game({
  lang,
  runToken = 0,
  gameState,
  setGameState,
  exitChat,
  gameStateRef,
  externalInputRef,
  isPaused,
  onToggleMenu,
  comboRatioRef,
  onFeedbackPopup,
  onBombFlash,
  onClearUiEffects,
  onPrewarmProgress,
  onSceneReady,
}: {
  lang: Language;
  runToken?: number;
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  exitChat: (payload: Record<string, unknown>) => Promise<void>;
  gameStateRef: React.MutableRefObject<GameState>;
  externalInputRef?: React.MutableRefObject<InputSnapshot>;
  isPaused: boolean;
  onToggleMenu: () => void;

  comboRatioRef?: React.MutableRefObject<number>;
  onFeedbackPopup?: (popup: Omit<FeedbackPopup, 'id'>) => void;
  onBombFlash?: () => void;
  onClearUiEffects?: () => void;
  onPrewarmProgress?: (progress: number, label: string) => void;
  onSceneReady?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useInput(containerRef, { enabled: true, externalInputRef });
  const [webGlAvailable, setWebGlAvailable] = useState(canCreateWebGLContext);
  const prewarmTriggerRef = useRef(false);

  useEffect(() => {
    onClearUiEffects?.();
  }, [gameState.status, runToken, onClearUiEffects]);

  useEffect(() => {
    if (!webGlAvailable) {
      onSceneReady?.();
    }
  }, [onSceneReady, webGlAvailable]);

  const handleFeedback = useCallback(
    (popup: Omit<FeedbackPopup, 'id'>) => {
      onFeedbackPopup?.(popup);
    },
    [onFeedbackPopup],
  );

  const handleBombExplode = useCallback(() => {
    onBombFlash?.();
  }, [onBombFlash]);

  const createGlRenderer = useCallback(
    (
      canvasOrProps:
        | HTMLCanvasElement
        | OffscreenCanvas
        | Record<string, unknown>,
    ): any => {
      try {
        const isCanvasElement =
          (typeof HTMLCanvasElement !== 'undefined' &&
            canvasOrProps instanceof HTMLCanvasElement) ||
          (typeof OffscreenCanvas !== 'undefined' &&
            canvasOrProps instanceof OffscreenCanvas);
        const options = isCanvasElement
          ? { canvas: canvasOrProps }
          : (canvasOrProps as Record<string, unknown>);
        const renderer = new THREE.WebGLRenderer({
          ...options,
          antialias: true,
        });
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.1;
        return renderer;
      } catch (err) {
        console.error(err);
        setWebGlAvailable(false);
        return new Promise<never>(() => { });
      }
    },
    [],
  );

  return (
    <div ref={containerRef} className="w-full h-full canvas-wrapper relative select-none">
      {webGlAvailable ? (
        <CanvasErrorBoundary lang={lang}>
          <Canvas
            shadows
            dpr={[1, 1.5]}
            camera={INITIAL_CAMERA_PROPS}
            gl={createGlRenderer}
            scene={SCENE_PROPS}
            className="w-full h-full block">
            <Suspense fallback={null}>
              <CameraSetup status={gameState.status} />

              <ambientLight
                color={getConfig('ambientColor')}
                intensity={getConfig('ambientIntensity')}
              />
              <SunLight />
              <hemisphereLight
                color={getConfig('hemiSkyColor')}
                groundColor={getConfig('hemiGroundColor')}
                intensity={getConfig('hemiIntensity')}
              />

              <Physics
                gravity={[0, getConfig('gravity'), 0]}
                timeStep="vary"
                paused={isPaused || gameState.status !== 'PLAYING'}>
                <Scene
                  lang={lang}
                  runToken={runToken}
                  gameState={gameState}
                  setGameState={setGameState}
                  inputRef={inputRef}
                  exitChat={exitChat}
                  gameStateRef={gameStateRef}
                  isPaused={isPaused}
                  onToggleMenu={onToggleMenu}
                  onFeedback={handleFeedback}
                  onBombExplode={handleBombExplode}
                  prewarmTriggerRef={prewarmTriggerRef}
                  comboRatioRef={comboRatioRef}
                  onPrewarmProgress={onPrewarmProgress}
                  onSceneReady={onSceneReady}
                />
              </Physics>

              <EffectComposer>
                <Bloom
                  luminanceThreshold={1.15}
                  luminanceSmoothing={0.85}
                  intensity={0.4}
                  mipmapBlur
                />
              </EffectComposer>
            </Suspense>
          </Canvas>
        </CanvasErrorBoundary>
      ) : (
        <WebGlUnavailableFallback lang={lang} />
      )}
    </div>
  );
}
