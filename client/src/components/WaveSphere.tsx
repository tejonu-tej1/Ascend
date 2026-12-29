import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { SphereState } from '../types';

interface WaveSphereProps {
  state: SphereState;
  /** Normalized live audio amplitude from mic or TTS output (0..1) */
  audioLevel?: number;
  /** Size in CSS pixels */
  size?: number;
  /** Optional click handler (e.g., Talk to Ascend) */
  onClick?: () => void;
  ariaLabel?: string;
}

const STATE_LABEL: Record<SphereState, string> = {
  idle: 'Ready to listen',
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
  error: 'Voice unavailable — check settings',
};

/**
 * Three.js wave-particle sphere avatar for Ascend.
 * States:
 *  - idle: slow organic breathing waves
 *  - listening: ripples outward with live mic volume
 *  - thinking: energetic orbital swirl
 *  - speaking: rhythmic voice-driven pulses
 *  - error: dim amber-rose calm sphere
 *
 * Automatically respects `prefers-reduced-motion`.
 */
export const WaveSphere: React.FC<WaveSphereProps> = ({
  state,
  audioLevel = 0,
  size = 240,
  onClick,
  ariaLabel = 'Talk to Ascend',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<SphereState>(state);
  const levelRef = useRef<number>(audioLevel);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    levelRef.current = audioLevel;
  }, [audioLevel]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.z = 3.55;

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(size, size);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Fibonacci sphere distribution for crisp, even wave-particle bands
    const PARTICLE_COUNT = 2800;
    const basePositions = new Float32Array(PARTICLE_COUNT * 3);
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    const colors = new Float32Array(PARTICLE_COUNT * 3);

    const colorCyan = new THREE.Color('#67e8f9');
    const colorViolet = new THREE.Color('#a78bfa');
    const colorDeepViolet = new THREE.Color('#7c3aed');
    const colorError = new THREE.Color('#f87171');
    const tempColor = new THREE.Color();

    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const baseRadius = 1.05;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const y = 1 - (i / (PARTICLE_COUNT - 1)) * 2;
      const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;

      const x = Math.cos(theta) * radiusAtY * baseRadius;
      const z = Math.sin(theta) * radiusAtY * baseRadius;
      const py = y * baseRadius;

      basePositions[i * 3] = x;
      basePositions[i * 3 + 1] = py;
      basePositions[i * 3 + 2] = z;

      positions[i * 3] = x;
      positions[i * 3 + 1] = py;
      positions[i * 3 + 2] = z;

      // Diagonal cyan (top-right) -> lavender -> violet (bottom-left)
      const mix = Math.min(1, Math.max(0, (x + py) * 0.48 + 0.52));
      if (mix > 0.5) {
        tempColor.lerpColors(colorViolet, colorCyan, (mix - 0.5) * 2);
      } else {
        tempColor.lerpColors(colorDeepViolet, colorViolet, mix * 2);
      }
      colors[i * 3] = tempColor.r;
      colors[i * 3 + 1] = tempColor.g;
      colors[i * 3 + 2] = tempColor.b;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.029,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const points = new THREE.Points(geometry, material);
    scene.add(points);

    let rafId = 0;
    let time = 0;
    let smoothLevel = 0;

    const renderFrame = () => {
      const currentState = stateRef.current;
      const targetLevel = Math.min(1, Math.max(0, levelRef.current));
      smoothLevel += (targetLevel - smoothLevel) * 0.18;

      const speed =
        reducedMotion
          ? 0
          : currentState === 'thinking'
            ? 0.042
            : currentState === 'speaking'
              ? 0.032
              : currentState === 'listening'
                ? 0.028
                : currentState === 'error'
                  ? 0.008
                  : 0.015;

      time += speed;

      const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute;
      const colAttr = geometry.getAttribute('color') as THREE.BufferAttribute;
      const posArr = posAttr.array as Float32Array;
      const colArr = colAttr.array as Float32Array;

      const isError = currentState === 'error';
      material.opacity = isError ? 0.52 : currentState === 'speaking' || currentState === 'listening' ? 0.96 : 0.9;
      material.size = currentState === 'speaking' ? 0.032 + smoothLevel * 0.012 : 0.028;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const i3 = i * 3;
        const bx = basePositions[i3];
        const by = basePositions[i3 + 1];
        const bz = basePositions[i3 + 2];

        let disp = 0;
        if (currentState === 'idle') {
          const wave =
            Math.sin(bx * 3.1 + time * 1.4) *
            Math.cos(by * 3.0 - time * 1.1) *
            Math.sin(bz * 2.6 + time * 0.9);
          disp = 0.07 + wave * 0.11 + Math.sin(time * 0.9) * 0.03;
        } else if (currentState === 'listening') {
          const ripple = Math.sin(by * 7.5 - time * 5.2 + Math.hypot(bx, bz) * 4.0);
          disp = 0.06 + ripple * (0.09 + smoothLevel * 0.24) + smoothLevel * 0.12;
        } else if (currentState === 'thinking') {
          const swirl =
            Math.sin(bx * 4.2 + by * 3.8 + time * 3.4) *
            Math.cos(bz * 4.0 - time * 2.8);
          disp = 0.09 + swirl * 0.17;
        } else if (currentState === 'speaking') {
          const pulse = Math.sin(Math.hypot(bx, by, bz) * 5.2 - time * 4.5 + bx * 3.2);
          const harmonic = Math.cos(by * 4.4 + time * 3.6);
          disp = 0.07 + (pulse * 0.12 + harmonic * 0.08) * (0.65 + smoothLevel * 1.35);
        } else {
          // error
          disp = 0.02 + Math.sin(bx * 2.2 + time) * 0.035;
        }

        const scale = 1 + disp;
        posArr[i3] = bx * scale;
        posArr[i3 + 1] = by * scale;
        posArr[i3 + 2] = bz * scale;

        if (isError) {
          tempColor.lerpColors(colorDeepViolet, colorError, 0.58);
          colArr[i3] = tempColor.r;
          colArr[i3 + 1] = tempColor.g;
          colArr[i3 + 2] = tempColor.b;
        } else {
          const mixBase = (bx + by) * 0.48 + 0.52;
          const shimmer =
            currentState === 'thinking'
              ? Math.sin(time * 2.4 + by * 2.5) * 0.2
              : currentState === 'speaking'
                ? smoothLevel * 0.2
                : 0;
          const mix = Math.min(1, Math.max(0, mixBase + shimmer));
          if (mix > 0.5) {
            tempColor.lerpColors(colorViolet, colorCyan, (mix - 0.5) * 2);
          } else {
            tempColor.lerpColors(colorDeepViolet, colorViolet, mix * 2);
          }
          colArr[i3] = tempColor.r;
          colArr[i3 + 1] = tempColor.g;
          colArr[i3 + 2] = tempColor.b;
        }
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;

      if (!reducedMotion) {
        if (currentState === 'thinking') {
          points.rotation.y += 0.018;
          points.rotation.x = Math.sin(time * 0.7) * 0.24;
        } else {
          points.rotation.y += isError ? 0.0015 : 0.0045;
          points.rotation.x = Math.sin(time * 0.45) * 0.12;
        }
      } else {
        points.rotation.y = 0.42;
        points.rotation.x = 0.16;
      }

      renderer.render(scene, camera);

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      window.cancelAnimationFrame(rafId);
      renderFrame();
    };

    renderFrame();
    motionQuery.addEventListener('change', handleMotionChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      motionQuery.removeEventListener('change', handleMotionChange);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, [size]);

  const statusTextColor =
    state === 'error'
      ? 'text-rose-300'
      : state === 'listening'
        ? 'text-cyan-300'
        : state === 'thinking'
          ? 'text-violet-300'
          : state === 'speaking'
            ? 'text-sky-300'
            : 'text-sky-300/90';

  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className="group relative flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70"
        style={{ width: size, height: size }}
      >
        {/* Subtle ambient halo behind the particle sphere */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-4 rounded-full blur-3xl transition-opacity duration-500"
          style={{
            background:
              state === 'error'
                ? 'radial-gradient(circle, rgba(248,113,113,0.22) 0%, rgba(12,13,30,0) 72%)'
                : 'radial-gradient(circle, rgba(56,189,248,0.22) 0%, rgba(139,92,246,0.24) 48%, rgba(12,13,30,0) 74%)',
            opacity: state === 'listening' || state === 'speaking' ? 0.95 : 0.7,
          }}
        />
        <div ref={mountRef} className="relative z-10 h-full w-full" />
      </button>

      <span className={`mt-1 text-sm font-medium tracking-wide ${statusTextColor}`}>
        {STATE_LABEL[state]}
      </span>
    </div>
  );
};
