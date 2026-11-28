import {useFrame} from '@react-three/fiber';
import {
  BallCollider,
  CuboidCollider,
  CylinderCollider,
  RigidBody,
} from '@react-three/rapier';
import React, {useEffect, useMemo, useRef} from 'react';
import * as THREE from 'three';
import {getConfig} from './constants';
import {createSeededRandom} from './utils';

// ============================================================================
// Procedural Noise & Canvas Textures
// ============================================================================

function makeNoise(seed: number) {
  const rng = createSeededRandom(seed);
  const p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a: number, b: number, t: number) => a + t * (b - a);
  const grad = (h: number, x: number, y: number) =>
    (h & 1 ? x : -x) + (h & 2 ? y : -y);

  function noise2(x: number, y: number) {
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    x -= Math.floor(x);
    y -= Math.floor(y);
    const u = fade(x);
    const v = fade(y);
    const A = p[X] + Y;
    const B = p[X + 1] + Y;
    return lerp(
      lerp(grad(p[A], x, y), grad(p[B], x - 1, y), u),
      lerp(grad(p[A + 1], x, y - 1), grad(p[B + 1], x - 1, y - 1), u),
      v,
    );
  }

  return (x: number, y: number) => {
    let s = 0;
    let a = 0.5;
    let f = 1;
    let n = 0;
    for (let i = 0; i < 4; i++) {
      s += a * noise2(x * f, y * f);
      n += a;
      a *= 0.5;
      f *= 2;
    }
    return (s / n) * 0.5 + 0.5;
  };
}

// ============================================================================
// Sky Gradient Dome, Drifting Cartoon Clouds & Distant Rolling Hills
// ============================================================================

function SkyDome() {
  const skyTexture = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0.0, '#4ca6f5');
      grad.addColorStop(0.32, '#86ceff');
      grad.addColorStop(0.5, '#cfe8ff');
      grad.addColorStop(0.62, '#e4f3ff');
      grad.addColorStop(1.0, '#cfe8ff');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 16, 256);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);

  useEffect(() => {
    return () => skyTexture.dispose();
  }, [skyTexture]);

  return (
    <mesh>
      <sphereGeometry args={[94, 24, 16]} />
      <meshBasicMaterial map={skyTexture} side={THREE.BackSide} fog={false} depthWrite={false} />
    </mesh>
  );
}

function DriftingClouds() {
  const cloudRefs = useRef<Array<THREE.Group | null>>([]);
  const clouds = useMemo(
    () => [
      {x: -24, y: 15.5, z: -26, scale: 1.35, speed: 0.35, seed: 0},
      {x: -6, y: 17.0, z: -30, scale: 1.6, speed: 0.25, seed: 1.5},
      {x: 16, y: 14.8, z: -24, scale: 1.25, speed: 0.32, seed: 3.1},
      {x: 28, y: 16.5, z: -18, scale: 1.15, speed: 0.28, seed: 4.2},
      {x: -18, y: 13.5, z: -14, scale: 0.95, speed: 0.4, seed: 5.7},
      {x: 8, y: 16.0, z: -19, scale: 1.1, speed: 0.3, seed: 2.3},
    ],
    [],
  );

  useFrame(({clock}, delta) => {
    const dt = Math.min(delta, 0.08);
    const t = clock.getElapsedTime();
    for (let i = 0; i < clouds.length; i++) {
      const grp = cloudRefs.current[i];
      if (!grp) continue;
      grp.position.x += clouds[i].speed * dt;
      if (grp.position.x > 38) grp.position.x = -38;
      grp.position.y = clouds[i].y + Math.sin(t * 0.45 + clouds[i].seed) * 0.25;
    }
  });

  return (
    <group>
      {clouds.map((c, idx) => (
        <group
          key={`cloud-${idx}`}
          ref={(el) => {
            cloudRefs.current[idx] = el;
          }}
          position={[c.x, c.y, c.z]}
          scale={c.scale}>
          <mesh position={[0, 0, 0]}>
            <dodecahedronGeometry args={[1.45, 1]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.92} fog={false} />
          </mesh>
          <mesh position={[-1.25, -0.25, 0.1]} scale={0.78}>
            <dodecahedronGeometry args={[1.35, 1]} />
            <meshBasicMaterial color="#f8fafc" transparent opacity={0.9} fog={false} />
          </mesh>
          <mesh position={[1.3, -0.2, -0.05]} scale={0.82}>
            <dodecahedronGeometry args={[1.35, 1]} />
            <meshBasicMaterial color="#f8fafc" transparent opacity={0.9} fog={false} />
          </mesh>
          <mesh position={[0.25, 0.55, 0.15]} scale={0.7}>
            <dodecahedronGeometry args={[1.25, 1]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.94} fog={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function DistantHills() {
  const hills = useMemo(() => {
    const rng = createSeededRandom(3108);
    const arr: Array<{
      pos: [number, number, number];
      sx: number;
      sy: number;
      sz: number;
      color: string;
    }> = [];
    const palette = ['#6ab845', '#58a338', '#7ac752', '#4c8e2e'];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + (rng() - 0.5) * 0.16;
      const dist = 30 + rng() * 8;
      arr.push({
        pos: [Math.cos(a) * dist, -0.6, Math.sin(a) * dist],
        sx: 8.5 + rng() * 5.0,
        sy: 3.4 + rng() * 2.8,
        sz: 6.5 + rng() * 4.5,
        color: palette[i % palette.length],
      });
    }
    return arr;
  }, []);

  return (
    <group>
      {hills.map((h, idx) => (
        <mesh
          key={`hill-${idx}`}
          position={h.pos}
          scale={[h.sx, h.sy, h.sz]}>
          <sphereGeometry args={[1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55]} />
          <meshStandardMaterial color={h.color} roughness={0.95} flatShading />
        </mesh>
      ))}
    </group>
  );
}

function HazeWall({
  radius = 48,
  height = 18,
  color,
}: {
  radius?: number;
  height?: number;
  color: string;
}) {
  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      const gr = ctx.createLinearGradient(0, 256, 0, 0);
      const col = new THREE.Color(color);
      const r = Math.round(col.r * 255);
      const g = Math.round(col.g * 255);
      const b = Math.round(col.b * 255);
      gr.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`);
      gr.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.2)`);
      gr.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, 16, 256);
    }
    return new THREE.CanvasTexture(c);
  }, [color]);

  useEffect(() => {
    return () => texture.dispose();
  }, [texture]);

  return (
    <mesh position={[0, height * 0.38, 0]}>
      <cylinderGeometry args={[radius, radius, height, 48, 1, true]} />
      <meshBasicMaterial
        map={texture}
        transparent
        side={THREE.DoubleSide}
        fog={false}
        depthWrite={false}
      />
    </mesh>
  );
}

// ============================================================================
// Vertex-Colored Rolling Sunny Meadow Terrain
// ============================================================================

function SunnyMeadowTerrain({grassTexture}: {grassTexture: THREE.CanvasTexture}) {
  const geometry = useMemo(() => {
    const size = 114;
    const geom = new THREE.PlaneGeometry(size, size, 52, 52);
    const pos = geom.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const noise = makeNoise(7731);
    const colCenter = new THREE.Color('#a7df76');
    const colLush = new THREE.Color('#86cc56');
    const colDeep = new THREE.Color('#69ab44');
    const colPath = new THREE.Color('#d6b984');
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = -pos.getY(i);
      const dist = Math.hypot(x, z);
      const n = noise(x * 0.08, z * 0.08);
      let y = 0;
      if (dist > 8.2) {
        const blend = Math.min(1, (dist - 8.2) / 9);
        y = (n - 0.34) * 3.5 * blend;
      }
      if (dist > size * 0.36) {
        const t = (dist - size * 0.36) / (size * 0.14);
        y -= t * t * 5.0;
      }
      pos.setZ(i, y);

      // Blend rich meadow tones + warm sandy pathway leading from the front of the board
      tmpCol.copy(colLush).lerp(colCenter, Math.max(0, 1 - dist / 14));
      if (n < 0.48) tmpCol.lerp(colDeep, (0.48 - n) * 1.1);
      if (z > 4.2 && z < 14 && Math.abs(x) < 1.8) {
        const pathFactor =
          (1 - Math.abs(x) / 1.8) * (1 - Math.max(0, z - 10) / 4);
        tmpCol.lerp(colPath, Math.max(0, Math.min(0.85, pathFactor)));
      }
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.computeVertexNormals();
    return geom;
  }, []);

  return (
    <RigidBody type="fixed" colliders={false} name="meadow_ground">
      <CuboidCollider args={[57, 0.5, 57]} position={[0, -0.5, 0]} />
      <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <meshStandardMaterial
          map={grassTexture}
          vertexColors
          roughness={0.92}
          metalness={0.0}
        />
      </mesh>
    </RigidBody>
  );
}

// ============================================================================
// Pastoral Landmarks & Storytelling Garden Props
// ============================================================================

function FarmWindmill({
  position,
  rotationY = 0.45,
}: {
  position: [number, number, number];
  rotationY?: number;
}) {
  const bladesRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (bladesRef.current) {
      bladesRef.current.rotation.z -= Math.min(delta, 0.08) * 0.95;
    }
  });

  return (
    <RigidBody type="fixed" position={position} colliders={false}>
      <CylinderCollider args={[3.2, 1.4]} position={[0, 3.2, 0]} />
      <group rotation={[0, rotationY, 0]}>
        {/* Stone foundation */}
        <mesh position={[0, 0.55, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[1.38, 1.56, 1.1, 10]} />
          <meshStandardMaterial color="#a8a29e" roughness={0.9} flatShading />
        </mesh>
        {/* Tapered cream plaster tower */}
        <mesh position={[0, 2.7, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[1.02, 1.36, 3.2, 10]} />
          <meshStandardMaterial color="#fef3c7" roughness={0.85} />
        </mesh>
        {/* Timber belt & doorway */}
        <mesh position={[0, 2.2, 0]} castShadow>
          <cylinderGeometry args={[1.22, 1.24, 0.18, 10]} />
          <meshStandardMaterial color="#78350f" roughness={0.8} />
        </mesh>
        <mesh position={[0, 0.72, 1.38]} castShadow>
          <boxGeometry args={[0.68, 1.15, 0.16]} />
          <meshStandardMaterial color="#5c2d0c" roughness={0.85} />
        </mesh>
        {/* Warm lit window */}
        <mesh position={[0, 2.95, 1.1]}>
          <boxGeometry args={[0.45, 0.48, 0.14]} />
          <meshStandardMaterial color="#fde047" emissive="#f59e0b" emissiveIntensity={0.4} />
        </mesh>
        {/* Terracotta Roof */}
        <mesh position={[0, 4.95, 0]} castShadow>
          <coneGeometry args={[1.26, 1.5, 10]} />
          <meshStandardMaterial color="#c2410c" roughness={0.72} flatShading />
        </mesh>
        <mesh position={[0, 5.75, 0]} castShadow>
          <sphereGeometry args={[0.14, 8, 8]} />
          <meshStandardMaterial color="#f59e0b" metalness={0.5} roughness={0.3} />
        </mesh>
        {/* Rotating Sail Assembly */}
        <group position={[0, 3.75, 1.15]} ref={bladesRef}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.16, 0.16, 0.45, 10]} />
            <meshStandardMaterial color="#78350f" roughness={0.75} />
          </mesh>
          {[0, 1, 2, 3].map((i) => (
            <group key={`sail-${i}`} rotation={[0, 0, (i * Math.PI) / 2]}>
              <mesh position={[0, 1.1, 0.1]} castShadow>
                <boxGeometry args={[0.1, 2.2, 0.08]} />
                <meshStandardMaterial color="#78350f" roughness={0.8} />
              </mesh>
              <mesh position={[0.28, 1.32, 0.12]} castShadow>
                <boxGeometry args={[0.48, 1.55, 0.03]} />
                <meshStandardMaterial color="#fffbeb" roughness={0.65} />
              </mesh>
            </group>
          ))}
        </group>
      </group>
    </RigidBody>
  );
}

function GardenShedAndHay({
  position,
  rotationY = -0.38,
}: {
  position: [number, number, number];
  rotationY?: number;
}) {
  return (
    <RigidBody type="fixed" position={position} colliders={false}>
      <CuboidCollider args={[1.7, 1.5, 1.5]} position={[0, 1.5, 0]} />
      <group rotation={[0, rotationY, 0]}>
        {/* Timber barn shed */}
        <mesh position={[0, 1.05, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.5, 2.1, 2.1]} />
          <meshStandardMaterial color="#b45309" roughness={0.84} />
        </mesh>
        {/* Pitched roof */}
        <mesh position={[0, 2.48, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
          <coneGeometry args={[1.95, 1.1, 4]} />
          <meshStandardMaterial color="#dc2626" roughness={0.72} flatShading />
        </mesh>
        {/* Barn door */}
        <mesh position={[0, 0.78, 1.08]} castShadow>
          <boxGeometry args={[0.92, 1.45, 0.08]} />
          <meshStandardMaterial color="#78350f" roughness={0.8} />
        </mesh>
        <mesh position={[0, 0.78, 1.13]}>
          <boxGeometry args={[0.85, 0.1, 0.04]} />
          <meshStandardMaterial color="#fef3c7" roughness={0.6} />
        </mesh>
        {/* Golden Hay Bales beside the shed */}
        <mesh position={[-1.65, 0.42, 0.55]} rotation={[0, 0.4, Math.PI / 2]} castShadow receiveShadow>
          <cylinderGeometry args={[0.42, 0.42, 0.95, 12]} />
          <meshStandardMaterial color="#eab308" roughness={0.92} />
        </mesh>
        <mesh position={[-1.55, 0.42, -0.35]} rotation={[0, -0.2, Math.PI / 2]} castShadow receiveShadow>
          <cylinderGeometry args={[0.42, 0.42, 0.95, 12]} />
          <meshStandardMaterial color="#facc15" roughness={0.92} />
        </mesh>
        <mesh position={[-1.6, 1.12, 0.1]} rotation={[0, 0.1, Math.PI / 2]} castShadow receiveShadow>
          <cylinderGeometry args={[0.4, 0.4, 0.9, 12]} />
          <meshStandardMaterial color="#eab308" roughness={0.92} />
        </mesh>
      </group>
    </RigidBody>
  );
}

function GardenScarecrow({
  position,
  rotationY = 0.25,
}: {
  position: [number, number, number];
  rotationY?: number;
}) {
  const swayRef = useRef<THREE.Group>(null);
  useFrame(({clock}) => {
    if (swayRef.current) {
      swayRef.current.rotation.z = Math.sin(clock.getElapsedTime() * 1.6) * 0.04;
    }
  });

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Vertical wooden stake */}
      <mesh position={[0, 1.0, 0]} castShadow>
        <cylinderGeometry args={[0.07, 0.09, 2.0, 8]} />
        <meshStandardMaterial color="#78350f" roughness={0.9} />
      </mesh>
      <group ref={swayRef}>
        {/* Crossbar arms */}
        <mesh position={[0, 1.45, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.055, 0.055, 1.45, 8]} />
          <meshStandardMaterial color="#92400e" roughness={0.85} />
        </mesh>
        {/* Cozy flannel tunic */}
        <mesh position={[0, 1.25, 0]} castShadow>
          <cylinderGeometry args={[0.24, 0.34, 0.72, 8]} />
          <meshStandardMaterial color="#ef4444" roughness={0.85} />
        </mesh>
        {/* Straw cuffs */}
        <mesh position={[-0.72, 1.45, 0]} rotation={[0, 0, Math.PI / 2]}>
          <coneGeometry args={[0.1, 0.24, 6]} />
          <meshStandardMaterial color="#fde047" roughness={0.9} />
        </mesh>
        <mesh position={[0.72, 1.45, 0]} rotation={[0, 0, -Math.PI / 2]}>
          <coneGeometry args={[0.1, 0.24, 6]} />
          <meshStandardMaterial color="#fde047" roughness={0.9} />
        </mesh>
        {/* Pumpkin Head */}
        <mesh position={[0, 1.85, 0]} scale={[1.05, 0.9, 1.05]} castShadow>
          <sphereGeometry args={[0.26, 12, 10]} />
          <meshStandardMaterial color="#f97316" roughness={0.65} />
        </mesh>
        {/* Cute eyes */}
        <mesh position={[-0.08, 1.87, 0.23]}>
          <sphereGeometry args={[0.035, 6, 6]} />
          <meshBasicMaterial color="#1f2937" />
        </mesh>
        <mesh position={[0.08, 1.87, 0.23]}>
          <sphereGeometry args={[0.035, 6, 6]} />
          <meshBasicMaterial color="#1f2937" />
        </mesh>
        {/* Straw Hat */}
        <mesh position={[0, 2.06, 0]} castShadow>
          <cylinderGeometry args={[0.42, 0.44, 0.05, 14]} />
          <meshStandardMaterial color="#facc15" roughness={0.85} />
        </mesh>
        <mesh position={[0, 2.18, 0]} castShadow>
          <cylinderGeometry args={[0.2, 0.25, 0.24, 12]} />
          <meshStandardMaterial color="#eab308" roughness={0.85} />
        </mesh>
      </group>
    </group>
  );
}

function VegetablePatch({
  position,
  rotationY = 0,
}: {
  position: [number, number, number];
  rotationY?: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Raised wooden planter frame */}
      <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.1, 0.28, 3.2]} />
        <meshStandardMaterial color="#854d0e" roughness={0.85} />
      </mesh>
      {/* Rich tilled garden soil */}
      <mesh position={[0, 0.26, 0]} receiveShadow>
        <boxGeometry args={[1.82, 0.08, 2.92]} />
        <meshStandardMaterial color="#4a2c16" roughness={0.96} />
      </mesh>
      {/* Row 1: Carrots peeking from soil */}
      {[-0.95, -0.35, 0.25, 0.85].map((cz, i) => (
        <group key={`p-carrot-${i}`} position={[-0.45, 0.3, cz]}>
          <mesh position={[0, 0.05, 0]} castShadow>
            <cylinderGeometry args={[0.1, 0.06, 0.16, 7]} />
            <meshStandardMaterial color="#f97316" roughness={0.45} />
          </mesh>
          <mesh position={[0, 0.22, 0]} castShadow>
            <dodecahedronGeometry args={[0.11, 0]} />
            <meshStandardMaterial color="#16a34a" roughness={0.7} flatShading />
          </mesh>
        </group>
      ))}
      {/* Row 2: Plump Cabbages & Pumpkins */}
      {[-0.9, 0.0, 0.9].map((cz, i) =>
        i === 1 ? (
          <group key={`p-pumpkin-${i}`} position={[0.42, 0.42, cz]}>
            <mesh scale={[1.15, 0.82, 1.15]} castShadow>
              <sphereGeometry args={[0.22, 10, 8]} />
              <meshStandardMaterial color="#ea580c" roughness={0.55} />
            </mesh>
            <mesh position={[0, 0.19, 0]}>
              <cylinderGeometry args={[0.03, 0.04, 0.1, 6]} />
              <meshStandardMaterial color="#3f6212" roughness={0.8} />
            </mesh>
          </group>
        ) : (
          <group key={`p-cabbage-${i}`} position={[0.42, 0.38, cz]}>
            <mesh castShadow>
              <dodecahedronGeometry args={[0.2, 1]} />
              <meshStandardMaterial color="#4ade80" roughness={0.65} flatShading />
            </mesh>
            <mesh position={[0, 0.06, 0]} scale={0.75}>
              <dodecahedronGeometry args={[0.17, 1]} />
              <meshStandardMaterial color="#bbf7d0" roughness={0.6} flatShading />
            </mesh>
          </group>
        ),
      )}
    </group>
  );
}

function HarvestCrateCluster({
  position,
  rotationY = 0.3,
}: {
  position: [number, number, number];
  rotationY?: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Wooden Crate */}
      <mesh position={[0, 0.24, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.85, 0.48, 0.65]} />
        <meshStandardMaterial color="#92400e" roughness={0.84} />
      </mesh>
      {/* Carrots & Pumpkins overflowing */}
      <mesh position={[-0.18, 0.54, 0.05]} rotation={[0.3, 0.5, 1.2]} castShadow>
        <cylinderGeometry args={[0.08, 0.02, 0.34, 7]} />
        <meshStandardMaterial color="#f97316" roughness={0.45} />
      </mesh>
      <mesh position={[0.16, 0.56, -0.05]} scale={[1.1, 0.85, 1.1]} castShadow>
        <sphereGeometry args={[0.18, 10, 8]} />
        <meshStandardMaterial color="#ea580c" roughness={0.55} />
      </mesh>
      <mesh position={[0.62, 0.22, 0.2]} scale={[1.15, 0.82, 1.15]} castShadow>
        <sphereGeometry args={[0.25, 10, 8]} />
        <meshStandardMaterial color="#f97316" roughness={0.55} />
      </mesh>
      {/* Cute Blue Metal Watering Can */}
      <group position={[-0.68, 0, 0.24]} rotation={[0, 0.7, 0]}>
        <mesh position={[0, 0.2, 0]} castShadow>
          <cylinderGeometry args={[0.17, 0.19, 0.36, 10]} />
          <meshStandardMaterial color="#38bdf8" metalness={0.45} roughness={0.35} />
        </mesh>
        <mesh position={[0.24, 0.26, 0]} rotation={[0, 0, -0.9]} castShadow>
          <cylinderGeometry args={[0.03, 0.045, 0.32, 8]} />
          <meshStandardMaterial color="#38bdf8" metalness={0.45} roughness={0.35} />
        </mesh>
      </group>
    </group>
  );
}

function SunflowerCluster() {
  const stemsRef = useRef<THREE.InstancedMesh>(null);
  const petalsRef = useRef<THREE.InstancedMesh>(null);
  const centersRef = useRef<THREE.InstancedMesh>(null);

  const spots = useMemo(
    () => [
      // Foreground left & right framing (especially visible in 1080x1920 portrait)
      {x: -4.2, z: 5.4, h: 0.95, rot: 0.2},
      {x: -4.8, z: 6.2, h: 1.15, rot: -0.15},
      {x: -3.5, z: 6.6, h: 0.85, rot: 0.4},
      {x: 4.1, z: 5.5, h: 1.05, rot: -0.25},
      {x: 4.9, z: 6.1, h: 0.9, rot: 0.18},
      {x: 3.4, z: 6.7, h: 1.12, rot: -0.35},
      // Rear fence accents
      {x: -5.4, z: -5.5, h: 1.25, rot: 0.1},
      {x: -4.7, z: -5.8, h: 1.05, rot: -0.2},
      {x: 4.6, z: -5.7, h: 1.2, rot: 0.25},
      {x: 5.3, z: -5.4, h: 1.0, rot: -0.1},
    ],
    [],
  );

  useFrame(({clock}) => {
    if (!stemsRef.current || !petalsRef.current || !centersRef.current) return;
    const t = clock.getElapsedTime();
    const dummy = new THREE.Object3D();
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const sway = Math.sin(t * 2.0 + i * 0.9) * 0.08;

      dummy.position.set(s.x, s.h * 0.5, s.z);
      dummy.rotation.set(0, s.rot, sway);
      dummy.scale.set(1, s.h, 1);
      dummy.updateMatrix();
      stemsRef.current.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x - Math.sin(sway) * s.h * 0.45, s.h + 0.06, s.z);
      dummy.rotation.set(0.35, s.rot, sway);
      dummy.scale.set(1, 1, 0.35);
      dummy.updateMatrix();
      petalsRef.current.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x - Math.sin(sway) * s.h * 0.45, s.h + 0.06, s.z + 0.05);
      dummy.rotation.set(0.35, s.rot, sway);
      dummy.scale.set(1, 1, 0.45);
      dummy.updateMatrix();
      centersRef.current.setMatrixAt(i, dummy.matrix);
    }
    stemsRef.current.instanceMatrix.needsUpdate = true;
    petalsRef.current.instanceMatrix.needsUpdate = true;
    centersRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={stemsRef} args={[undefined, undefined, spots.length]}>
        <cylinderGeometry args={[0.04, 0.055, 1, 6]} />
        <meshStandardMaterial color="#3f7d28" roughness={0.85} />
      </instancedMesh>
      <instancedMesh ref={petalsRef} args={[undefined, undefined, spots.length]}>
        <dodecahedronGeometry args={[0.26, 0]} />
        <meshStandardMaterial color="#facc15" roughness={0.45} />
      </instancedMesh>
      <instancedMesh ref={centersRef} args={[undefined, undefined, spots.length]}>
        <sphereGeometry args={[0.14, 8, 8]} />
        <meshStandardMaterial color="#5c2d0c" roughness={0.9} />
      </instancedMesh>
    </group>
  );
}

function SteppingStones() {
  const stones = useMemo(
    () => [
      {pos: [-0.35, 0.03, 5.1] as [number, number, number], r: 0.46, rot: 0.3},
      {pos: [0.38, 0.03, 6.05] as [number, number, number], r: 0.42, rot: -0.4},
      {pos: [-0.28, 0.03, 7.0] as [number, number, number], r: 0.48, rot: 0.6},
      {pos: [0.32, 0.03, 8.0] as [number, number, number], r: 0.44, rot: -0.2},
      {pos: [-0.2, 0.03, 9.0] as [number, number, number], r: 0.45, rot: 0.8},
    ],
    [],
  );

  return (
    <group>
      {stones.map((st, idx) => (
        <mesh
          key={`step-${idx}`}
          position={st.pos}
          rotation={[0, st.rot, 0]}
          scale={[1.15, 0.18, 0.92]}
          receiveShadow>
          <dodecahedronGeometry args={[st.r, 0]} />
          <meshStandardMaterial color="#b8b2a6" roughness={0.92} flatShading />
        </mesh>
      ))}
    </group>
  );
}

function MeadowButterflies() {
  const bRefs = useRef<Array<THREE.Group | null>>([]);
  const leftWings = useRef<Array<THREE.Mesh | null>>([]);
  const rightWings = useRef<Array<THREE.Mesh | null>>([]);

  const butterflies = useMemo(
    () => [
      {cx: -4.4, cz: 3.8, r: 1.6, y: 1.4, speed: 0.9, phase: 0.0, color: '#fb923c'},
      {cx: 4.5, cz: 3.4, r: 1.4, y: 1.6, speed: 1.1, phase: 1.8, color: '#38bdf8'},
      {cx: -5.2, cz: -2.2, r: 1.8, y: 1.5, speed: 0.85, phase: 3.2, color: '#fde047'},
      {cx: 5.1, cz: -3.0, r: 1.5, y: 1.7, speed: 1.0, phase: 4.7, color: '#f472b6'},
    ],
    [],
  );

  useFrame(({clock}) => {
    const t = clock.getElapsedTime();
    for (let i = 0; i < butterflies.length; i++) {
      const b = butterflies[i];
      const grp = bRefs.current[i];
      if (!grp) continue;
      const a = t * b.speed + b.phase;
      const x = b.cx + Math.cos(a) * b.r;
      const z = b.cz + Math.sin(a * 1.3) * b.r * 0.75;
      const y = b.y + Math.sin(t * 3.5 + b.phase) * 0.25;
      grp.position.set(x, y, z);
      grp.rotation.y = -a + Math.PI * 0.5;
      const flap = Math.sin(t * 16 + b.phase) * 0.75;
      if (leftWings.current[i]) leftWings.current[i]!.rotation.z = flap;
      if (rightWings.current[i]) rightWings.current[i]!.rotation.z = -flap;
    }
  });

  return (
    <group>
      {butterflies.map((b, idx) => (
        <group
          key={`bf-${idx}`}
          ref={(el) => {
            bRefs.current[idx] = el;
          }}
          position={[b.cx, b.y, b.cz]}>
          <mesh
            ref={(el) => {
              leftWings.current[idx] = el;
            }}
            position={[-0.08, 0, 0]}>
            <boxGeometry args={[0.16, 0.015, 0.2]} />
            <meshStandardMaterial color={b.color} emissive={b.color} emissiveIntensity={0.25} />
          </mesh>
          <mesh
            ref={(el) => {
              rightWings.current[idx] = el;
            }}
            position={[0.08, 0, 0]}>
            <boxGeometry args={[0.16, 0.015, 0.2]} />
            <meshStandardMaterial color={b.color} emissive={b.color} emissiveIntensity={0.25} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function AppleTree({
  position,
  scale = 1,
  rotationY = 0,
  tint = '#3c7a28',
}: {
  key?: React.Key;
  position: [number, number, number];
  scale?: number;
  rotationY?: number;
  tint?: string;
}) {
  return (
    <RigidBody type="fixed" position={position} colliders={false}>
      <CylinderCollider args={[1.6 * scale, 0.35 * scale]} position={[0, 1.6 * scale, 0]} />
      <group scale={scale} rotation={[0, rotationY, 0]}>
        <mesh position={[0, 1.3, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.22, 0.38, 2.6, 8]} />
          <meshStandardMaterial color="#6b4423" roughness={0.9} />
        </mesh>
        <group position={[0, 3.0, 0]}>
          <mesh position={[0, 0.2, 0]} castShadow>
            <dodecahedronGeometry args={[1.35, 1]} />
            <meshStandardMaterial color={tint} roughness={0.82} flatShading />
          </mesh>
          <mesh position={[-0.95, -0.25, 0.2]} scale={0.75} castShadow>
            <dodecahedronGeometry args={[1.25, 1]} />
            <meshStandardMaterial color="#2f661e" roughness={0.82} flatShading />
          </mesh>
          <mesh position={[0.95, -0.2, -0.2]} scale={0.78} castShadow>
            <dodecahedronGeometry args={[1.25, 1]} />
            <meshStandardMaterial color="#4a8e32" roughness={0.82} flatShading />
          </mesh>
          <mesh position={[0, 0.95, 0.1]} scale={0.72} castShadow>
            <dodecahedronGeometry args={[1.15, 1]} />
            <meshStandardMaterial color="#59a23d" roughness={0.82} flatShading />
          </mesh>
          <mesh position={[0.8, 0.1, 0.9]} castShadow>
            <sphereGeometry args={[0.16, 8, 8]} />
            <meshStandardMaterial color="#ef4444" roughness={0.4} />
          </mesh>
          <mesh position={[-0.7, 0.4, 0.85]} castShadow>
            <sphereGeometry args={[0.15, 8, 8]} />
            <meshStandardMaterial color="#ef4444" roughness={0.4} />
          </mesh>
          <mesh position={[0.1, -0.1, 1.2]} castShadow>
            <sphereGeometry args={[0.15, 8, 8]} />
            <meshStandardMaterial color="#f97316" roughness={0.4} />
          </mesh>
        </group>
      </group>
    </RigidBody>
  );
}

function MeadowBoulder({
  position,
  scale = 1,
  rotationY = 0,
}: {
  key?: React.Key;
  position: [number, number, number];
  scale?: number;
  rotationY?: number;
}) {
  return (
    <RigidBody type="fixed" position={position} colliders={false}>
      <BallCollider args={[0.75 * scale]} position={[0, 0.45 * scale, 0]} />
      <group scale={scale} rotation={[0.1, rotationY, 0]}>
        <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
          <dodecahedronGeometry args={[0.85, 0]} />
          <meshStandardMaterial color="#8c8881" roughness={0.9} flatShading />
        </mesh>
      </group>
    </RigidBody>
  );
}

function MeadowShrub({
  position,
  scale = 1,
  color = '#4a8e32',
}: {
  key?: React.Key;
  position: [number, number, number];
  scale?: number;
  color?: string;
}) {
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 0.35, 0]} castShadow receiveShadow>
        <sphereGeometry args={[0.52, 8, 8]} />
        <meshStandardMaterial color={color} roughness={0.88} flatShading />
      </mesh>
      <mesh position={[0.38, 0.25, 0.15]} scale={0.72} castShadow>
        <sphereGeometry args={[0.48, 8, 8]} />
        <meshStandardMaterial color="#3c7a28" roughness={0.88} flatShading />
      </mesh>
      <mesh position={[-0.35, 0.24, -0.1]} scale={0.65} castShadow>
        <sphereGeometry args={[0.46, 8, 8]} />
        <meshStandardMaterial color="#5ca63e" roughness={0.88} flatShading />
      </mesh>
    </group>
  );
}

function FarmFenceSegment({
  position,
  rotationY = 0,
}: {
  key?: React.Key;
  position: [number, number, number];
  rotationY?: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[-0.9, 0.55, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.18, 1.1, 0.18]} />
        <meshStandardMaterial color="#8b5a2b" roughness={0.85} />
      </mesh>
      <mesh position={[-0.9, 1.13, 0]} castShadow>
        <coneGeometry args={[0.14, 0.12, 4]} />
        <meshStandardMaterial color="#6b3e14" roughness={0.8} />
      </mesh>
      <mesh position={[0.9, 0.55, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.18, 1.1, 0.18]} />
        <meshStandardMaterial color="#8b5a2b" roughness={0.85} />
      </mesh>
      <mesh position={[0.9, 1.13, 0]} castShadow>
        <coneGeometry args={[0.14, 0.12, 4]} />
        <meshStandardMaterial color="#6b3e14" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.8, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.1, 0.14, 0.08]} />
        <meshStandardMaterial color="#a6723b" roughness={0.82} />
      </mesh>
      <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.1, 0.14, 0.08]} />
        <meshStandardMaterial color="#a6723b" roughness={0.82} />
      </mesh>
    </group>
  );
}

function InstancedWildflowers({count = 210}: {count?: number}) {
  const stemRef = useRef<THREE.InstancedMesh>(null);
  const bloomRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    if (!stemRef.current || !bloomRef.current) return;
    const rng = createSeededRandom(2026);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const bloomColors = [0xfef08a, 0xfb7185, 0xffffff, 0xfdba74, 0x93c5fd, 0xf472b6];

    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < count * 6) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      const dist = 5.0 + rng() * 19;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (Math.abs(x) < 4.7 && Math.abs(z) < 4.7) continue;
      // Keep stepping stone path clean
      if (z > 4.4 && z < 10.5 && Math.abs(x) < 1.3) continue;

      const h = 0.25 + rng() * 0.24;
      dummy.position.set(x, h * 0.5, z);
      dummy.rotation.set((rng() - 0.5) * 0.15, rng() * Math.PI * 2, 0);
      dummy.scale.set(1, h / 0.3, 1);
      dummy.updateMatrix();
      stemRef.current.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, h + 0.05, z);
      const bScale = 0.85 + rng() * 0.55;
      dummy.scale.set(bScale, bScale * 0.65, bScale);
      dummy.updateMatrix();
      bloomRef.current.setMatrixAt(placed, dummy.matrix);

      color.setHex(bloomColors[Math.floor(rng() * bloomColors.length)]);
      bloomRef.current.setColorAt(placed, color);
      placed++;
    }
    stemRef.current.count = placed;
    bloomRef.current.count = placed;
    stemRef.current.instanceMatrix.needsUpdate = true;
    bloomRef.current.instanceMatrix.needsUpdate = true;
    if (bloomRef.current.instanceColor) {
      bloomRef.current.instanceColor.needsUpdate = true;
    }
  }, [count]);

  return (
    <group>
      <instancedMesh ref={stemRef} args={[undefined, undefined, count]}>
        <cylinderGeometry args={[0.025, 0.03, 0.3, 5]} />
        <meshStandardMaterial color="#3f7d28" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={bloomRef} args={[undefined, undefined, count]}>
        <dodecahedronGeometry args={[0.1, 0]} />
        <meshStandardMaterial color="#ffffff" roughness={0.5} />
      </instancedMesh>
    </group>
  );
}

/** Main Pastoral Scenery wrapper imported by Game.tsx */
export function MeadowScenery({
  grassTexture,
}: {
  grassTexture: THREE.CanvasTexture;
}) {
  const props = useMemo(() => {
    const rng = createSeededRandom(8842);
    const trees: Array<{
      pos: [number, number, number];
      scale: number;
      rot: number;
      tint: string;
    }> = [];
    const rocks: Array<{
      pos: [number, number, number];
      scale: number;
      rot: number;
    }> = [];
    const shrubs: Array<{
      pos: [number, number, number];
      scale: number;
      color: string;
    }> = [];

    const treeTints = ['#3c7a28', '#4d8c32', '#2f6820', '#589b39'];
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2 + (rng() - 0.5) * 0.22;
      const dist = 12.2 + rng() * 11;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      // Keep camera sightline wedge clear, and avoid overlapping the windmill/shed
      if (z > 2.5 && Math.abs(x) < 7.5) continue;
      if (Math.hypot(x - -7.8, z - -10.8) < 3.6) continue;
      if (Math.hypot(x - 7.6, z - -10.2) < 3.6) continue;
      trees.push({
        pos: [x, 0, z],
        scale: 0.85 + rng() * 0.48,
        rot: rng() * Math.PI * 2,
        tint: treeTints[i % treeTints.length],
      });
    }

    for (let i = 0; i < 16; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = 8.4 + rng() * 13;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (z > 4.6 && Math.abs(x) < 4.5) continue;
      if (Math.hypot(x - -7.8, z - -10.8) < 2.8) continue;
      if (Math.hypot(x - 7.6, z - -10.2) < 2.8) continue;
      rocks.push({
        pos: [x, 0, z],
        scale: 0.5 + rng() * 0.5,
        rot: rng() * Math.PI * 2,
      });
    }

    const shrubColors = ['#4a8e32', '#5ca63e', '#3c7a28'];
    for (let i = 0; i < 22; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = 6.6 + rng() * 12;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      if (z > 4.5 && Math.abs(x) < 5.0) continue;
      if (Math.hypot(x - -6.4, z - 1.2) < 2.4) continue;
      if (Math.hypot(x - 6.4, z - 1.2) < 2.4) continue;
      shrubs.push({
        pos: [x, 0, z],
        scale: 0.65 + rng() * 0.5,
        color: shrubColors[i % shrubColors.length],
      });
    }

    return {trees, rocks, shrubs};
  }, []);

  const fencePositions: Array<{pos: [number, number, number]; rot: number}> =
    useMemo(
      () => [
        {pos: [-4.4, 0, -6.2], rot: 0},
        {pos: [-2.2, 0, -6.2], rot: 0},
        {pos: [0, 0, -6.2], rot: 0},
        {pos: [2.2, 0, -6.2], rot: 0},
        {pos: [4.4, 0, -6.2], rot: 0},
        {pos: [-6.0, 0, -4.4], rot: Math.PI / 2},
        {pos: [-6.0, 0, -2.2], rot: Math.PI / 2},
        {pos: [6.0, 0, -4.4], rot: Math.PI / 2},
        {pos: [6.0, 0, -2.2], rot: Math.PI / 2},
      ],
      [],
    );

  return (
    <group>
      <SkyDome />
      <DriftingClouds />
      <DistantHills />
      <SunnyMeadowTerrain grassTexture={grassTexture} />
      <HazeWall radius={54} height={20} color={getConfig('backgroundColor')} />

      {/* Pastoral Hero Landmarks */}
      <FarmWindmill position={[-7.8, 0, -10.8]} rotationY={0.48} />
      <GardenShedAndHay position={[7.6, 0, -10.2]} rotationY={-0.42} />
      <GardenScarecrow position={[5.6, 0, -6.5]} rotationY={-0.35} />

      {/* Side Vegetable Patches & Harvest Props */}
      <VegetablePatch position={[-6.2, 0, 1.1]} rotationY={0.08} />
      <VegetablePatch position={[6.2, 0, 1.1]} rotationY={-0.08} />
      <HarvestCrateCluster position={[-5.4, 0, 4.35]} rotationY={0.45} />
      <HarvestCrateCluster position={[5.35, 0, 4.45]} rotationY={-0.55} />

      {/* Foreground & Ambient Life */}
      <SteppingStones />
      <SunflowerCluster />
      <MeadowButterflies />

      {props.trees.map((t, idx) => (
        <AppleTree
          key={`tree-${idx}`}
          position={t.pos}
          scale={t.scale}
          rotationY={t.rot}
          tint={t.tint}
        />
      ))}
      {props.rocks.map((r, idx) => (
        <MeadowBoulder
          key={`rock-${idx}`}
          position={r.pos}
          scale={r.scale}
          rotationY={r.rot}
        />
      ))}
      {props.shrubs.map((s, idx) => (
        <MeadowShrub
          key={`shrub-${idx}`}
          position={s.pos}
          scale={s.scale}
          color={s.color}
        />
      ))}
      {fencePositions.map((f, idx) => (
        <FarmFenceSegment
          key={`fence-${idx}`}
          position={f.pos}
          rotationY={f.rot}
        />
      ))}
      <InstancedWildflowers count={210} />
    </group>
  );
}
