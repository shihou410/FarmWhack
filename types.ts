// tslint:disable
/* eslint-disable */
/** 3D Vector. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 3D Position as a tuple. */
export type Position3D = [number, number, number];

/** Represents an object in the 3D scene. */
export interface Entity3D {
  id: string | number;
  type?: string;
  position: Vec3 | Position3D;
  rotation?: Vec3 | Position3D;
  scale?: Vec3 | Position3D;
  velocity?: Vec3;
  active?: boolean;
  [key: string]: any;
}

/** Represents a particle in a particle system. */
export interface Particle {
  id: string | number;
  position: Vec3 | Position3D;
  velocity?: Vec3 | Position3D;
  life: number;
  maxLife: number;
  color?: string;
  size?: number;
  [key: string]: any;
}

/** Types of moles appearing from burrows. */
export type MoleType = 'normal' | 'golden' | 'helmet' | 'bomb' | 'easter';

/** Floating feedback popup rendered over the 3D canvas. */
export interface FeedbackPopup {
  id: number;
  impactWord?: string;
  text: string;
  subtext?: string;
  color: string;
  variant?: MoleType;
  tilt?: number;
  scoreDx?: number;
  scoreDy?: number;
  scoreRot?: number;
  comboDx?: number;
  comboDy?: number;
  comboRot?: number;
  /** Normalized screen percentage 0..100 */
  xPct: number;
  yPct: number;
}
