'use client';

import { useRef, useMemo, useState, useCallback, Suspense } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { Text } from '@react-three/drei';
import * as THREE from 'three';

// ─── TANK CONSTANTS ───────────────────────────────────────────
const TW = 22;      // tank width
const TH = 13;      // tank height
const TD = 5;       // tank depth
const WATER_Y = 4.8;
const FLOOR_Y = -5.8;

// ─── SHADERS ─────────────────────────────────────────────────

const waterVert = `
uniform float uTime;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vUv = uv;
  vec3 p = position;
  float w = sin(p.x*0.8+uTime*1.6)*0.13
          + cos(p.z*1.2+uTime*2.0)*0.09
          + sin(p.x*2.0-p.z*1.4+uTime*3.1)*0.04
          + cos(p.x*3.5+p.z*2.8+uTime*4.0)*0.02;
  p.y += w;
  vec4 worldPos4 = modelMatrix * vec4(p,1.0);
  vWorldPos = worldPos4.xyz;
  vWorldNormal = normalize(mat3(modelMatrix)*normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos4;
}`;

const waterFrag = `
uniform float uTime;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main(){
  vec3 view = normalize(cameraPosition - vWorldPos);
  float fr = pow(1.0-max(dot(vWorldNormal,view),0.0),2.8);
  vec3 deep    = vec3(0.02,0.09,0.26);
  vec3 shallow = vec3(0.22,0.62,0.85);
  vec3 c = mix(deep,shallow,fr*0.9);
  float sh = sin(vUv.x*48.0+uTime*4.8)*cos(vUv.y*40.0+uTime*3.9)*0.5+0.5;
  sh = pow(sh,7.0)*0.7;
  c += vec3(sh*0.4,sh*0.6,sh*1.0);
  float alpha = mix(0.55,0.80,fr);
  gl_FragColor = vec4(c, alpha);
}`;

const causticVert = `
varying vec2 vUv;
void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

const causticFrag = `
uniform float uTime;
varying vec2 vUv;
void main(){
  vec2 u = vUv*14.0;
  float c = sin(u.x*2.4+uTime*1.3+sin(u.y*1.8+uTime*0.9))*0.5+0.5;
  float d = sin(u.y*2.2-uTime*1.6+cos(u.x*2.0+uTime*1.2))*0.5+0.5;
  float e = (c+d)*0.5; e=pow(e,4.0)*0.4;
  gl_FragColor=vec4(0.45,0.82,1.0,e);
}`;

const algaeVert = `void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

const algaeFrag = `
uniform float uAlpha;
void main(){
  gl_FragColor=vec4(0.12,0.42,0.10,uAlpha);
}`;

// ─── LIGHTS ───────────────────────────────────────────────────
function Lights() {
  return (
    <>
      <ambientLight intensity={0.45} color="#5599cc" />
      <directionalLight position={[2, 10, 5]} intensity={1.8} color="#aaddff" castShadow />
      <directionalLight position={[-4, 8, 4]} intensity={0.7} color="#99ccff" />
      <pointLight position={[0, 3, 2]} intensity={1.0} color="#66ccff" distance={25} />
      {/* Underwater tint lights */}
      <pointLight position={[-6, -2, 0]} intensity={0.5} color="#2266bb" distance={18} />
      <pointLight position={[6, -2, 0]} intensity={0.5} color="#2266bb" distance={18} />
      {/* Bottom fill light */}
      <pointLight position={[0, -4, 3]} intensity={0.3} color="#4488aa" distance={12} />
    </>
  );
}

// ─── TANK ENVIRONMENT ────────────────────────────────────────
function TankEnvironment() {
  const causticMatRef = useRef<THREE.ShaderMaterial | null>(null);

  const causticMat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: causticVert,
    fragmentShader: causticFrag,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
  }), []);

  useFrame(({ clock }) => { causticMat.uniforms.uTime.value = clock.elapsedTime; });

  return (
    <group>
      {/* Back wall – deep ocean blue */}
      <mesh position={[0, 0, -TD / 2 - 0.01]}>
        <planeGeometry args={[TW, TH]} />
        <meshStandardMaterial color="#0a2035" roughness={0.9} emissive="#020a18" emissiveIntensity={0.4} />
      </mesh>

      {/* Sandy floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y, 0]}>
        <planeGeometry args={[TW, TD, 40, 20]} />
        <meshStandardMaterial color="#b8a070" roughness={1.0} metalness={0.0} />
      </mesh>

      {/* Caustic overlay on floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, FLOOR_Y + 0.02, 0]}>
        <planeGeometry args={[TW, TD, 40, 20]} />
        <primitive object={causticMat} attach="material" />
      </mesh>

      {/* Left wall */}
      <mesh rotation={[0, Math.PI / 2, 0]} position={[-TW / 2, 0, 0]}>
        <planeGeometry args={[TD, TH]} />
        <meshStandardMaterial color="#0a2040" transparent opacity={0.55} side={THREE.DoubleSide} />
      </mesh>

      {/* Right wall */}
      <mesh rotation={[0, -Math.PI / 2, 0]} position={[TW / 2, 0, 0]}>
        <planeGeometry args={[TD, TH]} />
        <meshStandardMaterial color="#0a2040" transparent opacity={0.55} side={THREE.DoubleSide} />
      </mesh>

      {/* Water volume (subtle blue inside) */}
      <mesh position={[0, (FLOOR_Y + WATER_Y) / 2, 0]}>
        <boxGeometry args={[TW, WATER_Y - FLOOR_Y, TD]} />
        <meshStandardMaterial color="#0a2e5c" transparent opacity={0.10} side={THREE.BackSide} depthWrite={false} />
      </mesh>

      {/* Front glass (very subtle tint) */}
      <mesh position={[0, 0, TD / 2 + 0.01]}>
        <planeGeometry args={[TW, TH]} />
        <meshStandardMaterial color="#88aabb" transparent opacity={0.04} />
      </mesh>

      {/* Tank frame – top rim */}
      <mesh position={[0, TH / 2 + 0.05, 0]}>
        <boxGeometry args={[TW + 0.5, 0.35, TD + 0.5]} />
        <meshStandardMaterial color="#192736" metalness={0.4} roughness={0.6} />
      </mesh>
      {/* Tank frame – bottom rim */}
      <mesh position={[0, -TH / 2 - 0.05, 0]}>
        <boxGeometry args={[TW + 0.5, 0.35, TD + 0.5]} />
        <meshStandardMaterial color="#192736" metalness={0.4} roughness={0.6} />
      </mesh>
      {/* Tank frame – left/right pillars */}
      {([-TW / 2 - 0.1, TW / 2 + 0.1] as number[]).map((x, i) => (
        <mesh key={i} position={[x, 0, 0]}>
          <boxGeometry args={[0.3, TH + 0.4, TD + 0.5]} />
          <meshStandardMaterial color="#192736" metalness={0.4} roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

// ─── WATER SURFACE ───────────────────────────────────────────
function WaterSurface() {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: waterVert,
    fragmentShader: waterFrag,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  }), []);

  useFrame(({ clock }) => { mat.uniforms.uTime.value = clock.elapsedTime; });

  return (
    <mesh position={[0, WATER_Y, 0]} rotation={[0, 0, 0]}>
      <planeGeometry args={[TW, TD, 80, 30]} />
      <primitive object={mat} attach="material" />
    </mesh>
  );
}

// ─── ALGAE EFFECT ────────────────────────────────────────────
function AlgaeEffect({ filterOn }: { filterOn: boolean }) {
  const alphaRef = useRef(0);

  const mat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: algaeVert,
    fragmentShader: algaeFrag,
    uniforms: { uAlpha: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  }), []);

  useFrame((_, delta) => {
    if (!filterOn) {
      alphaRef.current = Math.min(0.78, alphaRef.current + delta / 10.0);
    } else {
      alphaRef.current = Math.max(0, alphaRef.current - delta * 1.8);
    }
    mat.uniforms.uAlpha.value = alphaRef.current;
  });

  return (
    <mesh position={[0, 0, TD / 2 - 0.04]}>
      <planeGeometry args={[TW, TH]} />
      <primitive object={mat} attach="material" />
    </mesh>
  );
}

// ─── BUBBLES ─────────────────────────────────────────────────
function Bubbles({ filterOn }: { filterOn: boolean }) {
  const countRef = useRef(30);
  const bubbles = useRef<{ x: number; y: number; z: number; speed: number; radius: number }[]>([]);
  const meshesRef = useRef<THREE.InstancedMesh | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useMemo(() => {
    bubbles.current = Array.from({ length: 30 }, () => ({
      x: (Math.random() - 0.5) * TW * 0.8,
      y: FLOOR_Y + Math.random() * (WATER_Y - FLOOR_Y),
      z: (Math.random() - 0.5) * TD * 0.7,
      speed: 0.3 + Math.random() * 0.8,
      radius: 0.03 + Math.random() * 0.07,
    }));
  }, []);

  useFrame((_, delta) => {
    const mesh = meshesRef.current;
    if (!mesh) return;
    const activeBubbles = filterOn ? 30 : 8;
    bubbles.current.forEach((b, i) => {
      if (i >= activeBubbles) { dummy.scale.setScalar(0); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); return; }
      b.y += b.speed * delta;
      b.x += Math.sin(b.y * 2.0 + i) * 0.008;
      if (b.y > WATER_Y - 0.1) {
        b.y = FLOOR_Y + Math.random() * 0.5;
        b.x = (Math.random() - 0.5) * TW * 0.75;
      }
      dummy.position.set(b.x, b.y, b.z);
      dummy.scale.setScalar(b.radius);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshesRef} args={[undefined, undefined, 30]}>
      <sphereGeometry args={[1, 6, 5]} />
      <meshStandardMaterial color="#99ddff" transparent opacity={0.35} roughness={0} metalness={0.1} />
    </instancedMesh>
  );
}

// ─── TANK FILTER ─────────────────────────────────────────────
function TankFilter({ filterOn, onToggle }: { filterOn: boolean; onToggle: () => void }) {
  const filterGlowRef = useRef<THREE.PointLight>(null);

  useFrame(() => {
    if (filterGlowRef.current) {
      filterGlowRef.current.color.set(filterOn ? '#00ee88' : '#ee3300');
      filterGlowRef.current.intensity = filterOn ? 1.0 : 0.4;
    }
  });

  const fx = -9.0, fy = 1.8;
  const bodyMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4a5860', metalness: 0.88, roughness: 0.22, emissive: '#111820', emissiveIntensity: 0.3 }), []);
  const tubeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#6a7880', metalness: 0.7, roughness: 0.3 }), []);

  return (
    <group position={[fx, fy, -0.5]}>
      {/* Main cylinder body */}
      <mesh>
        <cylinderGeometry args={[0.5, 0.5, 7, 20]} />
        <primitive object={bodyMat} attach="material" />
      </mesh>

      {/* Decorative ribs */}
      {[-2.5, -1.5, -0.5, 0.5, 1.5].map((y, i) => (
        <mesh key={i} position={[0, y, 0]}>
          <cylinderGeometry args={[0.54, 0.54, 0.1, 20]} />
          <meshStandardMaterial color="#222" metalness={0.95} roughness={0.15} />
        </mesh>
      ))}

      {/* Top cap */}
      <mesh position={[0, 3.6, 0]}>
        <cylinderGeometry args={[0.56, 0.56, 0.18, 20]} />
        <primitive object={bodyMat} attach="material" />
      </mesh>

      {/* Base */}
      <mesh position={[0, -3.6, 0]}>
        <cylinderGeometry args={[0.7, 0.7, 0.2, 20]} />
        <primitive object={bodyMat} attach="material" />
      </mesh>

      {/* Intake tube (down into water) */}
      <mesh position={[0.35, -4.5, 0]}>
        <cylinderGeometry args={[0.065, 0.065, 2.2, 8]} />
        <primitive object={tubeMat} attach="material" />
      </mesh>
      <mesh position={[0.35, -5.65, 0]}>
        <cylinderGeometry args={[0.13, 0.13, 0.22, 10]} />
        <meshStandardMaterial color="#333" metalness={0.6} roughness={0.5} />
      </mesh>

      {/* Output tube (up, above water) */}
      <mesh position={[-0.35, 4.2, 0]}>
        <cylinderGeometry args={[0.055, 0.055, 1.5, 8]} />
        <primitive object={tubeMat} attach="material" />
      </mesh>
      {/* Output spout */}
      <mesh position={[-0.35, 5.1, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.055, 0.055, 0.5, 8]} />
        <primitive object={tubeMat} attach="material" />
      </mesh>

      {/* Power switch (clickable) – sticks out of top */}
      <mesh
        position={[0, 3.85, 0]}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onToggle(); }}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; }}
        onPointerOut={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); document.body.style.cursor = ''; }}
      >
        <cylinderGeometry args={[0.22, 0.22, 0.28, 14]} />
        <meshStandardMaterial
          color={filterOn ? '#00ee88' : '#ee4422'}
          emissive={filterOn ? '#003322' : '#330800'}
          emissiveIntensity={filterOn ? 0.6 : 0.4}
          metalness={0.25}
          roughness={0.45}
        />
      </mesh>

      {/* Glow light */}
      <pointLight ref={filterGlowRef} position={[0, 4, 0.6]} distance={4} />

      {/* Wall mount bracket */}
      <mesh position={[-0.62, 0.5, 0]}>
        <boxGeometry args={[0.22, 2.5, 0.45]} />
        <meshStandardMaterial color="#404848" metalness={0.7} roughness={0.35} />
      </mesh>

      {/* Tooltip label above switch */}
      <Text
        position={[0, 4.6, 0.3]}
        fontSize={0.22}
        color={filterOn ? '#00ee88' : '#ff6633'}
        anchorX="center"
        anchorY="middle"
      >
        {filterOn ? 'FILTER ON' : 'FILTER OFF'}
      </Text>
    </group>
  );
}

// ─── BLUE FISH ───────────────────────────────────────────────
function BlueFish() {
  const groupRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Mesh>(null);
  const leftEyeRef = useRef<THREE.Mesh>(null);
  const rightEyeRef = useRef<THREE.Mesh>(null);
  const tailRef = useRef<THREE.Mesh>(null);
  const [startled, setStartled] = useState(false);
  const timerRef = useRef(0);
  const posRef = useRef({ x: 0.5, y: 1.2, vx: 0.55 });

  const handleClick = useCallback(() => {
    setStartled(true);
    timerRef.current = 3.0;
  }, []);

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    const g = groupRef.current;
    if (!g) return;
    const pos = posRef.current;

    // Swimming movement
    pos.x += pos.vx * delta;
    pos.y = 1.2 + Math.sin(t * 0.45) * 1.3 + Math.sin(t * 0.8) * 0.4;

    if (pos.x > 7.5) pos.vx = -Math.abs(pos.vx) - Math.random() * 0.2;
    if (pos.x < -7.5) pos.vx = Math.abs(pos.vx) + Math.random() * 0.2;
    pos.vx = Math.max(-1.4, Math.min(1.4, pos.vx + (Math.random() - 0.5) * 0.015));

    g.position.set(pos.x, pos.y, 0.3);
    g.rotation.y = pos.vx < 0 ? Math.PI : 0;

    // Tail wag
    if (tailRef.current) {
      tailRef.current.rotation.y = Math.sin(t * 5.5) * 0.35;
    }

    if (startled) {
      timerRef.current -= delta;
      if (timerRef.current <= 0) {
        setStartled(false);
        if (leftEyeRef.current) leftEyeRef.current.scale.setScalar(1);
        if (rightEyeRef.current) rightEyeRef.current.scale.setScalar(1);
        if (bodyRef.current) { bodyRef.current.rotation.z = 0; bodyRef.current.rotation.y = 0; }
      } else {
        if (bodyRef.current) {
          bodyRef.current.rotation.z = Math.sin(t * 22) * 0.32;
          bodyRef.current.rotation.y = Math.sin(t * 19 + 0.8) * 0.22;
        }
        const sc = 1.55 + Math.sin(t * 12) * 0.08;
        if (leftEyeRef.current) leftEyeRef.current.scale.setScalar(sc);
        if (rightEyeRef.current) rightEyeRef.current.scale.setScalar(sc);
        pos.vx += Math.sin(t * 25) * 0.25;
      }
    } else {
      if (bodyRef.current) {
        bodyRef.current.rotation.z = Math.sin(t * 4.5) * 0.06;
        bodyRef.current.rotation.y = 0;
      }
    }
  });

  const bodyMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1a2fa0', roughness: 0.28, metalness: 0.12 }), []);
  const finMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f5c012', roughness: 0.4, transparent: true, opacity: 0.88, side: THREE.DoubleSide }), []);

  return (
    <group ref={groupRef} position={[0, 1.2, 0]}>
      {/* Body */}
      <mesh
        ref={bodyRef}
        scale={[1.3, 0.85, 0.65]}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); handleClick(); }}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; }}
        onPointerOut={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); document.body.style.cursor = ''; }}
      >
        <sphereGeometry args={[0.7, 18, 14]} />
        <primitive object={bodyMat} attach="material" />
      </mesh>

      {/* Light belly */}
      <mesh scale={[1.0, 0.55, 0.4]} position={[0.1, -0.18, 0]}>
        <sphereGeometry args={[0.62, 14, 10]} />
        <meshStandardMaterial color="#3050cc" roughness={0.3} metalness={0.05} />
      </mesh>

      {/* Tail */}
      <mesh ref={tailRef} position={[-0.9, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <coneGeometry args={[0.5, 0.7, 4]} />
        <primitive object={finMat} attach="material" />
      </mesh>

      {/* Dorsal fin */}
      <mesh position={[0.05, 0.68, 0]} rotation={[0, 0, -0.25]}>
        <coneGeometry args={[0.14, 0.6, 4]} />
        <primitive object={finMat} attach="material" />
      </mesh>

      {/* Pectoral fins */}
      <mesh position={[0.1, -0.12, 0.48]} rotation={[0.45, 0, 0.5]} scale={[0.9, 1.25, 0.12]}>
        <sphereGeometry args={[0.28, 8, 6]} />
        <primitive object={finMat} attach="material" />
      </mesh>
      <mesh position={[0.1, -0.12, -0.48]} rotation={[-0.45, 0, -0.5]} scale={[0.9, 1.25, 0.12]}>
        <sphereGeometry args={[0.28, 8, 6]} />
        <primitive object={finMat} attach="material" />
      </mesh>

      {/* Eyes */}
      <mesh ref={leftEyeRef} position={[0.6, 0.25, 0.38]}>
        <sphereGeometry args={[0.13, 10, 8]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0.72, 0.25, 0.38]}>
        <sphereGeometry args={[0.07, 8, 6]} />
        <meshStandardMaterial color="#050510" />
      </mesh>
      <mesh ref={rightEyeRef} position={[0.6, 0.25, -0.38]}>
        <sphereGeometry args={[0.13, 10, 8]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0.72, 0.25, -0.38]}>
        <sphereGeometry args={[0.07, 8, 6]} />
        <meshStandardMaterial color="#050510" />
      </mesh>
    </group>
  );
}

// ─── ORANGE CLOWNFISH ────────────────────────────────────────
function OrangeFish() {
  const groupRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Mesh>(null);
  const tailRef = useRef<THREE.Mesh>(null);
  const posRef = useRef({ x: 4.5, y: -2.8, vx: -0.38 });

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    const g = groupRef.current;
    if (!g) return;
    const pos = posRef.current;

    // Stays near bottom-right, bouncy swimming
    pos.x += pos.vx * delta;
    const baseY = -2.8 + Math.sin(t * 0.6) * 0.5;
    pos.y = baseY + Math.sin(t * 1.5) * 0.2;

    if (pos.x > 8.5) pos.vx = -Math.abs(pos.vx) * 0.9;
    if (pos.x < 1.5) pos.vx = Math.abs(pos.vx) * 0.9;
    pos.vx += (Math.random() - 0.5) * 0.01;
    pos.vx = Math.max(-0.7, Math.min(0.7, pos.vx));

    g.position.set(pos.x, pos.y, 0.1);
    g.rotation.y = pos.vx < 0 ? Math.PI : 0;

    // Bouncy body movement
    if (bodyRef.current) bodyRef.current.rotation.z = Math.sin(t * 6) * 0.08;
    if (tailRef.current) tailRef.current.rotation.y = Math.sin(t * 7) * 0.4;
  });

  return (
    <group ref={groupRef} position={[4.5, -2.8, 0.1]}>
      {/* Body */}
      <mesh ref={bodyRef} scale={[1.1, 0.78, 0.6]}>
        <sphereGeometry args={[0.55, 16, 12]} />
        <meshStandardMaterial color="#ff6600" roughness={0.3} metalness={0.08} />
      </mesh>

      {/* White stripes */}
      <mesh scale={[0.3, 0.78, 0.62]} position={[0.1, 0, 0]}>
        <sphereGeometry args={[0.55, 12, 10]} />
        <meshStandardMaterial color="#ffffff" roughness={0.4} transparent opacity={0.9} />
      </mesh>
      <mesh scale={[0.25, 0.7, 0.62]} position={[-0.35, 0, 0]}>
        <sphereGeometry args={[0.55, 10, 8]} />
        <meshStandardMaterial color="#ffffff" roughness={0.4} transparent opacity={0.85} />
      </mesh>

      {/* Black outline bands */}
      <mesh scale={[0.08, 0.84, 0.63]} position={[0.32, 0, 0]}>
        <sphereGeometry args={[0.55, 8, 6]} />
        <meshStandardMaterial color="#111" roughness={0.5} transparent opacity={0.8} />
      </mesh>
      <mesh scale={[0.07, 0.78, 0.62]} position={[-0.08, 0, 0]}>
        <sphereGeometry args={[0.55, 8, 6]} />
        <meshStandardMaterial color="#111" roughness={0.5} transparent opacity={0.8} />
      </mesh>

      {/* Tail */}
      <mesh ref={tailRef} position={[-0.7, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <coneGeometry args={[0.38, 0.55, 4]} />
        <meshStandardMaterial color="#ff5500" roughness={0.4} side={THREE.DoubleSide} />
      </mesh>

      {/* Dorsal fin */}
      <mesh position={[0, 0.52, 0]} rotation={[0, 0, -0.15]}>
        <coneGeometry args={[0.1, 0.48, 4]} />
        <meshStandardMaterial color="#ff7700" roughness={0.4} side={THREE.DoubleSide} />
      </mesh>

      {/* Eyes */}
      <mesh position={[0.5, 0.2, 0.32]}>
        <sphereGeometry args={[0.1, 8, 6]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0.6, 0.2, 0.32]}>
        <sphereGeometry args={[0.05, 6, 5]} />
        <meshStandardMaterial color="#050505" />
      </mesh>
      <mesh position={[0.5, 0.2, -0.32]}>
        <sphereGeometry args={[0.1, 8, 6]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      <mesh position={[0.6, 0.2, -0.32]}>
        <sphereGeometry args={[0.05, 6, 5]} />
        <meshStandardMaterial color="#050505" />
      </mesh>
    </group>
  );
}

// ─── SHIPWRECK ───────────────────────────────────────────────
function Shipwreck() {
  // A broken ship resting on the bottom-left, tilted ~18°
  const hullMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#7a5232', roughness: 0.88, metalness: 0.05, emissive: '#1a0800', emissiveIntensity: 0.15 }), []);
  const darkWoodMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4e3218', roughness: 0.92, metalness: 0.0 }), []);
  const deckMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8b6040', roughness: 0.85, metalness: 0.02, emissive: '#120800', emissiveIntensity: 0.1 }), []);
  const rustMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8a4a22', roughness: 0.82, metalness: 0.3 }), []);

  return (
    <group position={[-5.5, -4.2, -0.5]} rotation={[0, 0.15, 0.32]}>
      {/* Main hull – elongated box tapered at bow */}
      <mesh>
        <boxGeometry args={[4.5, 1.2, 1.8]} />
        <primitive object={hullMat} attach="material" />
      </mesh>

      {/* Hull curve bottom */}
      <mesh position={[0, -0.8, 0]} scale={[1, 0.3, 0.9]}>
        <cylinderGeometry args={[0.9, 0.6, 4.5, 12, 1, false, 0, Math.PI]} />
        <primitive object={darkWoodMat} attach="material" />
      </mesh>

      {/* Deck planks */}
      {[-1.2, -0.4, 0.4, 1.2].map((x, i) => (
        <mesh key={i} position={[x, 0.65, 0]} rotation={[0, 0, 0]}>
          <boxGeometry args={[0.3, 0.12, 1.85]} />
          <primitive object={deckMat} attach="material" />
        </mesh>
      ))}

      {/* Broken mast (fallen) */}
      <mesh position={[0.5, 1.0, 0]} rotation={[0, 0, 0.7]}>
        <cylinderGeometry args={[0.07, 0.05, 3.2, 8]} />
        <primitive object={darkWoodMat} attach="material" />
      </mesh>

      {/* Boom (horizontal piece fallen) */}
      <mesh position={[1.8, 2.0, 0.3]} rotation={[0.3, 0.8, 1.2]}>
        <cylinderGeometry args={[0.045, 0.04, 1.8, 6]} />
        <primitive object={darkWoodMat} attach="material" />
      </mesh>

      {/* Torn sail remnant */}
      <mesh position={[1.5, 1.8, 0.2]} rotation={[0.1, 0.5, 0.9]}>
        <planeGeometry args={[1.0, 0.8]} />
        <meshStandardMaterial color="#c8b89a" roughness={0.95} transparent opacity={0.7} side={THREE.DoubleSide} />
      </mesh>

      {/* Cabin structure (broken) */}
      <mesh position={[-0.8, 1.1, 0]}>
        <boxGeometry args={[1.4, 0.8, 1.5]} />
        <primitive object={deckMat} attach="material" />
      </mesh>
      {/* Cabin – broken roof */}
      <mesh position={[-0.5, 1.55, 0.35]} rotation={[0.4, 0.1, 0.2]}>
        <boxGeometry args={[0.8, 0.15, 0.9]} />
        <primitive object={darkWoodMat} attach="material" />
      </mesh>

      {/* Porthole rings */}
      {[-0.2, -1.0].map((x, i) => (
        <mesh key={i} position={[x, 0.2, 0.93]} rotation={[0, 0, 0]}>
          <torusGeometry args={[0.22, 0.045, 8, 16]} />
          <primitive object={rustMat} attach="material" />
        </mesh>
      ))}

      {/* Anchor (rusted) */}
      <mesh position={[2.0, -0.3, 0.6]} rotation={[0.3, 0.4, -0.6]}>
        <cylinderGeometry args={[0.04, 0.04, 1.0, 6]} />
        <primitive object={rustMat} attach="material" />
      </mesh>

      {/* "seabench" lettering on hull side */}
      <Text
        position={[0, 0.1, 0.92]}
        rotation={[0, 0, 0]}
        fontSize={0.28}
        color="#c8a060"
        anchorX="center"
        anchorY="middle"
        maxWidth={3.5}
      >
        seabench
      </Text>

      {/* Small barrel on deck */}
      <mesh position={[0.6, 0.88, 0.4]}>
        <cylinderGeometry args={[0.2, 0.2, 0.45, 10]} />
        <meshStandardMaterial color="#7a5038" roughness={0.9} metalness={0.05} />
      </mesh>
    </group>
  );
}

// ─── SEA PLANT ───────────────────────────────────────────────
function SeaPlant() {
  const groupRef = useRef<THREE.Group>(null);
  const isDragging = useRef(false);
  const dragAngle = useRef(0);
  const springAngle = useRef(0);
  const springVelocity = useRef(0);
  const lastPointerX = useRef(0);
  const { camera, gl } = useThree();

  const stemSegments = 6;
  const stemRefs = useRef<(THREE.Mesh | null)[]>(Array(stemSegments).fill(null));
  const leafGroupRef = useRef<THREE.Group>(null);

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;

    if (!isDragging.current) {
      // Spring physics
      const k = 3.5, c = 0.7;
      const force = -k * springAngle.current - c * springVelocity.current;
      springVelocity.current += force * delta;
      springAngle.current += springVelocity.current * delta;
      // Natural gentle sway
      springAngle.current += Math.sin(t * 0.8) * 0.004 + Math.sin(t * 1.4) * 0.002;
    }

    const baseAngle = springAngle.current + (isDragging.current ? dragAngle.current : 0);

    // Apply progressively more lean to higher segments
    stemRefs.current.forEach((seg, i) => {
      if (seg) {
        const influence = (i + 1) / stemSegments;
        seg.rotation.z = baseAngle * influence * 0.6 + Math.sin(t * 1.2 + i * 0.4) * 0.04 * influence;
        seg.rotation.x = Math.sin(t * 0.9 + i * 0.3) * 0.03 * influence;
      }
    });

    if (leafGroupRef.current) {
      leafGroupRef.current.rotation.z = baseAngle * 0.8 + Math.sin(t * 1.0) * 0.05;
      leafGroupRef.current.rotation.x = Math.sin(t * 0.7) * 0.04;
    }
  });

  const onPointerDown = useCallback((e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    isDragging.current = true;
    lastPointerX.current = e.clientX;
    springVelocity.current = 0;
    document.body.style.cursor = 'grabbing';
  }, []);

  const onPointerMove = useCallback((e: PointerEvent) => {
    if (!isDragging.current) return;
    const dx = (e.clientX - lastPointerX.current) / window.innerWidth;
    dragAngle.current += dx * 5.0;
    dragAngle.current = Math.max(-1.4, Math.min(1.4, dragAngle.current));
    lastPointerX.current = e.clientX;
  }, []);

  const onPointerUp = useCallback(() => {
    if (!isDragging.current) return;
    isDragging.current = false;
    springAngle.current = dragAngle.current;
    springVelocity.current = dragAngle.current * 1.8;
    dragAngle.current = 0;
    document.body.style.cursor = '';
  }, []);

  // Attach global pointer events via useEffect
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useMemo(() => {
    const canvas = gl.domElement;
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    return () => {
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const stemMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2d6b30', roughness: 0.8, metalness: 0.0 }), []);
  const leafMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#3daa38', roughness: 0.7, metalness: 0.0, side: THREE.DoubleSide }), []);
  const darkLeafMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#256b22', roughness: 0.75, side: THREE.DoubleSide }), []);
  const lightLeafMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#55cc44', roughness: 0.65, side: THREE.DoubleSide }), []);

  const stemH = 0.65;

  return (
    <group ref={groupRef} position={[7.5, FLOOR_Y + 0.3, 0.2]}>
      {/* Build stacked stem segments that can curve */}
      {Array.from({ length: stemSegments }, (_, i) => (
        <group key={i} position={[0, i * stemH, 0]}>
          <mesh
            ref={el => { stemRefs.current[i] = el; }}
            onPointerDown={onPointerDown}
            onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); document.body.style.cursor = 'grab'; }}
            onPointerOut={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); if (!isDragging.current) document.body.style.cursor = ''; }}
          >
            <cylinderGeometry args={[0.07 - i * 0.007, 0.08 - i * 0.006, stemH, 8]} />
            <primitive object={stemMat} attach="material" />
          </mesh>

          {/* Side leaves at alternating sides - bigger & more visible */}
          {i >= 1 && (
            <mesh
              position={[i % 2 === 0 ? 0.32 : -0.32, stemH * 0.4, 0]}
              rotation={[Math.PI * 0.1, 0, i % 2 === 0 ? -0.7 : 0.7]}
              scale={[0.8 + i * 0.05, 0.9 + i * 0.1, 0.18]}
            >
              <sphereGeometry args={[0.42, 8, 6]} />
              <primitive object={i % 3 === 0 ? leafMat : i % 3 === 1 ? darkLeafMat : lightLeafMat} attach="material" />
            </mesh>
          )}
          {/* Extra leaf on alternate segments */}
          {i >= 2 && i % 2 === 0 && (
            <mesh
              position={[0, stemH * 0.7, i % 3 === 0 ? 0.28 : -0.28]}
              rotation={[i % 3 === 0 ? -0.6 : 0.6, Math.PI * 0.3, 0]}
              scale={[0.7, 0.8 + i * 0.08, 0.15]}
            >
              <sphereGeometry args={[0.36, 8, 6]} />
              <primitive object={lightLeafMat} attach="material" />
            </mesh>
          )}
        </group>
      ))}

      {/* Top foliage cluster - lush and wide */}
      <group ref={leafGroupRef} position={[0, stemSegments * stemH, 0]}>
        {[0, 0.52, 1.05, 1.57, 2.09, 2.62, 3.14, 3.67].map((angle, i) => (
          <mesh
            key={i}
            position={[Math.cos(angle) * (0.35 + i * 0.04), 0.3 + i * 0.08, Math.sin(angle) * (0.22 + i * 0.02)]}
            rotation={[Math.cos(angle) * 0.55, angle, Math.sin(angle) * 0.45]}
            scale={[1.1 + i * 0.04, 1.3 + i * 0.06, 0.16]}
          >
            <sphereGeometry args={[0.44 - i * 0.02, 10, 8]} />
            <primitive object={i % 3 === 0 ? leafMat : i % 3 === 1 ? darkLeafMat : lightLeafMat} attach="material" />
          </mesh>
        ))}
      </group>
    </group>
  );
}

// ─── PEBBLES ─────────────────────────────────────────────────
function Pebbles() {
  const pebbleData = useMemo(() => Array.from({ length: 45 }, (_, i) => ({
    x: (Math.random() - 0.5) * TW * 0.9,
    z: (Math.random() - 0.5) * TD * 0.8,
    r: 0.12 + Math.random() * 0.28,
    rx: Math.random() * Math.PI,
    ry: Math.random() * Math.PI,
    brightness: 0.55 + Math.random() * 0.3,
  })), []);

  return (
    <group>
      {pebbleData.map((p, i) => (
        <mesh
          key={i}
          position={[p.x, FLOOR_Y + p.r * 0.55, p.z]}
          rotation={[p.rx, p.ry, 0]}
          scale={[1, 0.65, 0.88]}
        >
          <sphereGeometry args={[p.r, 8, 6]} />
          <meshStandardMaterial
            color={new THREE.Color(p.brightness * 0.72, p.brightness * 0.62, p.brightness * 0.44)}
            roughness={0.95}
            metalness={0.05}
          />
        </mesh>
      ))}
    </group>
  );
}

// ─── LIGHT SHAFTS (volumetric look) ──────────────────────────
function LightShafts() {
  const meshRefs = useRef<THREE.Mesh[]>([]);
  const shafts = useMemo(() => Array.from({ length: 4 }, (_, i) => ({
    x: -6 + i * 4,
    offset: Math.random() * Math.PI * 2,
  })), []);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    meshRefs.current.forEach((m, i) => {
      if (m) {
        const opacity = 0.03 + Math.sin(t * 0.5 + shafts[i].offset) * 0.015;
        (m.material as THREE.MeshBasicMaterial).opacity = opacity;
      }
    });
  });

  return (
    <group>
      {shafts.map((s, i) => (
        <mesh
          key={i}
          ref={el => { if (el) meshRefs.current[i] = el; }}
          position={[s.x, (WATER_Y + FLOOR_Y) / 2, -0.5]}
          rotation={[0, 0, -0.06 + i * 0.03]}
        >
          <coneGeometry args={[0.5, WATER_Y - FLOOR_Y, 4]} />
          <meshBasicMaterial color="#99ddff" transparent opacity={0.04} side={THREE.FrontSide} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

// ─── SCENE ───────────────────────────────────────────────────
function Scene() {
  const [filterOn, setFilterOn] = useState(true);

  return (
    <>
      <Lights />
      <TankEnvironment />
      <LightShafts />
      <WaterSurface />
      <AlgaeEffect filterOn={filterOn} />
      <TankFilter filterOn={filterOn} onToggle={() => setFilterOn(v => !v)} />
      <Bubbles filterOn={filterOn} />
      <BlueFish />
      <OrangeFish />
      <Shipwreck />
      <Pebbles />
      <SeaPlant />
    </>
  );
}

// ─── EXPORTED COMPONENT ───────────────────────────────────────
export default function AquariumScene() {
  return (
    <Canvas
      camera={{ position: [0, 0, 14], fov: 62, near: 0.1, far: 100 }}
      style={{ width: '100%', height: '100%', background: '#030d1a' }}
      gl={{ antialias: true, alpha: false }}
    >
      <fog attach="fog" args={['#061525', 18, 35]} />
      <Suspense fallback={null}>
        <Scene />
      </Suspense>
    </Canvas>
  );
}
