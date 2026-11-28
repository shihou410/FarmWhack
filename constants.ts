import {MusicTrack} from './utils/helper';

/** Game configuration schema. */
export const CONFIG = {
  // --- Game ---
  title: {
    value: '农场打地鼠',
    type: 'string',
    label: 'Game Title',
    group: 'Game',
  },
  baseCanvasWidth: {
    value: 1080,
    type: 'number',
    label: 'Base Canvas Width',
    group: 'Game',
  },
  baseCanvasHeight: {
    value: 1920,
    type: 'number',
    label: 'Base Canvas Height',
    group: 'Game',
  },

  // --- Camera ---
  fov: {
    value: 48,
    type: 'number',
    label: 'Field of View',
    group: 'Camera',
    min: 30,
    max: 90,
    step: 2,
  },
  cameraX: {
    value: 0,
    type: 'number',
    label: 'Camera X',
    group: 'Camera',
  },
  cameraY: {
    value: 8.6,
    type: 'number',
    label: 'Camera Y',
    group: 'Camera',
  },
  cameraZ: {
    value: 9.2,
    type: 'number',
    label: 'Camera Z',
    group: 'Camera',
  },

  // --- Visuals & Theme ---
  backgroundColor: {
    value: '#cfe8ff',
    type: 'color',
    label: 'Background Color',
    group: 'Visuals',
  },
  primaryColor: {
    value: '#f59e0b',
    type: 'color',
    label: 'Primary Color',
    group: 'Visuals',
  },
  fontFamily: {
    value: '"Fredoka", "Noto Sans SC", system-ui, sans-serif',
    type: 'string',
    label: 'Font Family',
    group: 'Visuals',
  },
  ambientColor: {
    value: '#fff7e6',
    type: 'color',
    label: 'Ambient Light Color',
    group: 'Visuals',
  },
  ambientIntensity: {
    value: 1.5,
    type: 'number',
    label: 'Ambient Intensity',
    group: 'Visuals',
    min: 1.5,
    max: 5,
    step: 0.1,
  },
  sunColor: {
    value: '#fff6dc',
    type: 'color',
    label: 'Sun Color',
    group: 'Visuals',
  },
  sunIntensity: {
    value: 3.8,
    type: 'number',
    label: 'Sun Intensity',
    group: 'Visuals',
    min: 3.0,
    max: 10,
    step: 0.1,
  },
  hemiSkyColor: {
    value: '#7ec8ff',
    type: 'color',
    label: 'Hemisphere Sky Color',
    group: 'Visuals',
  },
  hemiGroundColor: {
    value: '#5a7d3a',
    type: 'color',
    label: 'Hemisphere Ground Color',
    group: 'Visuals',
  },
  hemiIntensity: {
    value: 1.3,
    type: 'number',
    label: 'Hemisphere Intensity',
    group: 'Visuals',
    min: 0.5,
    max: 3,
    step: 0.1,
  },

  // --- Physics ---
  gravity: {
    value: -18,
    type: 'number',
    label: 'Gravity',
    group: 'Physics',
    min: -30,
    max: -5,
    step: 0.5,
  },

  // --- Rules & Gameplay ---
  normalMolePoints: {
    value: 10,
    type: 'number',
    label: 'Normal Mole Points',
    group: 'Rules',
    min: 5,
    max: 30,
    step: 5,
  },
  goldenMolePoints: {
    value: 35,
    type: 'number',
    label: 'Golden Mole Points',
    group: 'Rules',
    min: 20,
    max: 80,
    step: 5,
  },
  helmetFirstHitPoints: {
    value: 15,
    type: 'number',
    label: 'Helmet Break Points',
    group: 'Rules',
    min: 5,
    max: 30,
    step: 5,
  },
  helmetSecondHitPoints: {
    value: 30,
    type: 'number',
    label: 'Armored Mole Points',
    group: 'Rules',
    min: 15,
    max: 60,
    step: 5,
  },
  maxComboMultiplier: {
    value: 4,
    type: 'number',
    label: 'Max Combo Multiplier',
    group: 'Rules',
    min: 1,
    max: 6,
    step: 1,
  },
  comboDuration: {
    value: 3.0,
    type: 'number',
    label: 'Combo Countdown (s)',
    group: 'Rules',
    min: 1.5,
    max: 6.0,
    step: 0.5,
  },
  spawnSpeedMultiplier: {
    value: 1.0,
    type: 'number',
    label: 'Mole Speed Multiplier',
    group: 'Rules',
    min: 0.6,
    max: 2.0,
    step: 0.1,
  },
  bombProbability: {
    value: 0.15,
    type: 'number',
    label: 'Bomb Mole Chance',
    group: 'Rules',
    min: 0,
    max: 0.35,
    step: 0.02,
  },
  easterProbability: {
    value: 0.05,
    type: 'number',
    label: 'Easter Egg Mole Chance',
    group: 'Rules',
    min: 0.01,
    max: 0.15,
    step: 0.01,
  },
  easterMoleHitPoints: {
    value: 20,
    type: 'number',
    label: 'Easter Egg Mole Hit Points',
    group: 'Rules',
    min: 10,
    max: 50,
    step: 5,
  },

  // --- System ---
  targetFPS: {
    value: 60,
    type: 'number',
    label: 'Target FPS',
    group: 'System',
  },
  stepMs: {
    value: 1000 / 60,
    type: 'number',
    label: 'Step MS',
    group: 'System',
  },
  maxSubSteps: {
    value: 5,
    type: 'number',
    label: 'Max Sub Steps',
    group: 'System',
  },

  // --- Audio ---
  backgroundMusicUrl: {
    value:
      'https://storage.googleapis.com/assets-gen-playground/musiclibrary/island_breeze.mp3',
    type: 'string',
    label: 'Background Music URL',
    group: 'Audio',
  },
  defaultMusicVolume: {
    value: 0.25,
    type: 'number',
    label: 'Default Music Volume',
    group: 'Audio',
    min: 0,
    max: 1,
    step: 0.05,
  },
  defaultSfxVolume: {
    value: 1.0,
    type: 'number',
    label: 'Default SFX Volume',
    group: 'Audio',
    min: 0,
    max: 1,
    step: 0.05,
  },
};

// Merge customized config values if present (injected by Playground)
const {playgroundConfig} = globalThis as {
  playgroundConfig?: Record<string, unknown>;
};
if (playgroundConfig) {
  for (const [key, value] of Object.entries(playgroundConfig)) {
    if (key in CONFIG) {
      Object.assign(CONFIG[key as keyof typeof CONFIG], {value});
    }
  }
}

/** Type helper for reading values in game code. */
export type ConfigKey = keyof typeof CONFIG;

/**
 * Gets a configuration value by key.
 * @param key The configuration key.
 * @return The configuration value.
 */
export function getConfig<K extends ConfigKey>(
  key: K,
): (typeof CONFIG)[K]['value'] {
  return CONFIG[key].value;
}

/** Thematic UI tokens for 田园打地鼠. */
export const THEME = {
  panelBg: '#2e1b0e',
  panelBorder: '#d97706',
  accentGold: '#fbbf24',
  accentGreen: '#22c55e',
  accentDanger: '#ef4444',
  woodDeck: '#a16227',
  woodTrim: '#6b3e14',
  meadowGreen: '#4d8c32',
  soilDark: '#4a2e16',
  soilRim: '#784c24',
  bombGlow: '#ff4500',
};

export const TOTAL_LEVELS = 1;
export const GRID_SIZE = 3;
export const HOLE_SPACING = 2.35;

export const HOLE_COORDS: readonly [number, number][] = [
  [-HOLE_SPACING, -HOLE_SPACING],
  [0, -HOLE_SPACING],
  [HOLE_SPACING, -HOLE_SPACING],
  [-HOLE_SPACING, 0],
  [0, 0],
  [HOLE_SPACING, 0],
  [-HOLE_SPACING, HOLE_SPACING],
  [0, HOLE_SPACING],
  [HOLE_SPACING, HOLE_SPACING],
];

export interface PaceConfig {
  maxConcurrent: number;
  spawnIntervalMin: number;
  spawnIntervalMax: number;
  telegraphDuration: number;
  stayDurationMin: number;
  stayDurationMax: number;
  goldenChance: number;
  helmetChance: number;
  bombChanceScale: number;
}

/** Smoothly scales arcade pacing based on survival progress (0..1). */
export function getPaceForProgress(progress: number): PaceConfig {
  if (progress < 0.34) {
    return {
      maxConcurrent: 2,
      spawnIntervalMin: 0.58,
      spawnIntervalMax: 0.95,
      telegraphDuration: 0.34,
      stayDurationMin: 1.2,
      stayDurationMax: 1.65,
      goldenChance: 0.16,
      helmetChance: 0.16,
      bombChanceScale: 0.8,
    };
  }
  if (progress < 0.7) {
    return {
      maxConcurrent: 3,
      spawnIntervalMin: 0.42,
      spawnIntervalMax: 0.76,
      telegraphDuration: 0.28,
      stayDurationMin: 0.92,
      stayDurationMax: 1.35,
      goldenChance: 0.2,
      helmetChance: 0.22,
      bombChanceScale: 1.0,
    };
  }
  return {
    maxConcurrent: 4,
    spawnIntervalMin: 0.28,
    spawnIntervalMax: 0.56,
    telegraphDuration: 0.24,
    stayDurationMin: 0.75,
    stayDurationMax: 1.1,
    goldenChance: 0.24,
    helmetChance: 0.26,
    bombChanceScale: 1.15,
  };
}

/** Optional presets for the game. */
export const PRESETS = {};

/** Background music tracks available for the game to use. */
export const AVAILABLE_MUSIC_TRACKS: readonly MusicTrack[] = [
  {
    name: 'meadow_morning',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/meadow_morning.mp3',
    description:
      'Cozy acoustic folk with guitar, ukulele and glockenspiel. Use this for farming, life sim or crafting games.',
  },
  {
    name: 'verdant_bloom',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/verdant_bloom.mp3',
    description:
      'A relaxing, nature-inspired track with a calm and peaceful atmosphere.',
  },
  {
    name: 'island_breeze',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/island_breeze.mp3',
    description:
      'Carefree steel drums and ukulele for a sunny, upbeat farm vibe.',
  },
  {
    name: 'candy_pop',
    url: 'https://storage.googleapis.com/assets-gen-playground/musiclibrary/candy_pop.mp3',
    description: 'Bubbly, cute toy-piano pop.',
  },
];
