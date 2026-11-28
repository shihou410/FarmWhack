import React, {useEffect, useRef} from 'react';
import {getConfig} from './constants';
import {type Language, TRANSLATIONS} from './i18n';
import type {InputSnapshot} from './input';
import type {FeedbackPopup} from './types';

export interface LeaderboardEntry {
  id: string;
  score: number;
  hits: number;
  maxCombo: number;
  date: number;
}

export interface CanvasUIState {
  status: string;
  score: number;
  bestScore: number;
  hasHistory: boolean;
  combo: number;
  maxCombo: number;
  hitCount: number;
  maxComboMultiplier: number;
  isNewRecord: boolean;
  showNewRecordPopup: boolean;
  isLoading: boolean;
  loadingFading: boolean;
  loadProgress: number;
  loadLabel: string;
  autoStartPending: boolean;
  isGameMenuOpen: boolean;
  isLeaderboardOpen: boolean;
  leaderboard: LeaderboardEntry[];
  lastRunId: string | null;
  confirmClearLb: boolean;
  isMusicMuted: boolean;
  isSfxMuted: boolean;
  lang: Language;
  isMobile: boolean;
}

export interface CanvasUICallbacks {
  onStartGame: () => void;
  onRetryGame: () => void;
  onResumeGame: () => void;
  onQuitToMenu: () => void;
  onOpenSettings: () => void;
  onToggleMusic: () => void;
  onToggleSfx: () => void;
  onToggleLanguage: () => void;
  onOpenLeaderboard: () => void;
  onCloseLeaderboard: () => void;
  onClearLeaderboard: () => void;
}

export interface CanvasUIHandle {
  handlePointerDown: (x: number, y: number, pointerId: number) => boolean;
  handlePointerMove: (x: number, y: number, pointerId: number) => void;
  handlePointerUp: (x: number, y: number, pointerId: number) => boolean;
  pushFeedback: (popup: Omit<FeedbackPopup, 'id'>) => void;
  triggerBombFlash: () => void;
  clearEffects: () => void;
}

interface HitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  circle?: boolean;
  action?: () => void;
  holdAction?: 'up' | 'down' | 'left' | 'right' | 'confirm';
}

interface ActivePopup extends Omit<FeedbackPopup, 'id'> {
  startTime: number;
  duration: number;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function strokeAndFillText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
  stroke = '#451a03',
  lineWidth = 5,
  shadowY = 3,
): void {
  if (shadowY > 0) {
    ctx.save();
    ctx.fillStyle = stroke;
    ctx.fillText(text, x, y + shadowY);
    ctx.restore();
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(1, lineWidth);
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line.length > 0) {
      // Break at last space if English word boundary exists
      const lastSpace = line.lastIndexOf(' ');
      if (lastSpace > Math.floor(line.length * 0.45) && ch !== ' ') {
        lines.push(line.slice(0, lastSpace));
        line = line.slice(lastSpace + 1) + ch;
      } else {
        lines.push(line);
        line = ch === ' ' ? '' : ch;
      }
    } else {
      line = test;
    }
  }
  if (line.length > 0) {
    lines.push(line);
  }
  return lines;
}

function formatRunDate(ts: number): string {
  try {
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${mm}/${dd} ${hh}:${min}`;
  } catch {
    return '';
  }
}

// ============================================================================
// Crisp Vector Icons for Canvas 2D
// ============================================================================

function drawPlayIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  const r = size * 0.45;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.55, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx - r * 0.55, cy + r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTrophyIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  const s = size * 0.5;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.11);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Cup body
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.58, cy - s * 0.72);
  ctx.lineTo(cx + s * 0.58, cy - s * 0.72);
  ctx.lineTo(cx + s * 0.42, cy + s * 0.05);
  ctx.quadraticCurveTo(cx, cy + s * 0.42, cx - s * 0.42, cy + s * 0.05);
  ctx.closePath();
  ctx.fill();
  // Handles
  ctx.beginPath();
  ctx.arc(cx - s * 0.65, cy - s * 0.4, s * 0.25, Math.PI * 0.5, Math.PI * 1.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + s * 0.65, cy - s * 0.4, s * 0.25, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.stroke();
  // Stem & base
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.25);
  ctx.lineTo(cx, cy + s * 0.7);
  ctx.moveTo(cx - s * 0.48, cy + s * 0.75);
  ctx.lineTo(cx + s * 0.48, cy + s * 0.75);
  ctx.stroke();
  ctx.restore();
}

function drawGearIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  const outerR = Math.max(1, size * 0.46);
  const innerR = Math.max(1, size * 0.33);
  const holeR = Math.max(1, size * 0.16);
  const teeth = 8;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i * Math.PI) / teeth;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.moveTo(cx + holeR, cy);
  ctx.arc(cx, cy, holeR, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
  ctx.restore();
}

function drawSpeakerIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  muted: boolean,
  color: string,
): void {
  const s = size * 0.5;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.7, cy - s * 0.28);
  ctx.lineTo(cx - s * 0.32, cy - s * 0.28);
  ctx.lineTo(cx + s * 0.15, cy - s * 0.68);
  ctx.lineTo(cx + s * 0.15, cy + s * 0.68);
  ctx.lineTo(cx - s * 0.32, cy + s * 0.28);
  ctx.lineTo(cx - s * 0.7, cy + s * 0.28);
  ctx.closePath();
  ctx.fill();

  if (muted) {
    ctx.beginPath();
    ctx.moveTo(cx + s * 0.38, cy - s * 0.32);
    ctx.lineTo(cx + s * 0.82, cy + s * 0.32);
    ctx.moveTo(cx + s * 0.82, cy - s * 0.32);
    ctx.lineTo(cx + s * 0.38, cy + s * 0.32);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(cx + s * 0.28, cy, s * 0.36, -0.7, 0.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + s * 0.28, cy, s * 0.62, -0.7, 0.7);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHomeIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  const s = size * 0.5;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.11);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy - s * 0.78);
  ctx.lineTo(cx + s * 0.82, cy - s * 0.05);
  ctx.lineTo(cx + s * 0.55, cy - s * 0.05);
  ctx.lineTo(cx + s * 0.55, cy + s * 0.72);
  ctx.lineTo(cx - s * 0.55, cy + s * 0.72);
  ctx.lineTo(cx - s * 0.55, cy - s * 0.05);
  ctx.lineTo(cx - s * 0.82, cy - s * 0.05);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawRestartIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  const r = Math.max(1, size * 0.36);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.8, size * 0.13);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI * 0.25, Math.PI * 1.45);
  ctx.stroke();
  const ax = cx + Math.cos(-Math.PI * 0.25) * r;
  const ay = cy + Math.sin(-Math.PI * 0.25) * r;
  ctx.beginPath();
  ctx.moveTo(ax + r * 0.45, ay - r * 0.35);
  ctx.lineTo(ax - r * 0.45, ay - r * 0.2);
  ctx.lineTo(ax + r * 0.15, ay + r * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTargetHitIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  const r = Math.max(2, size * 0.42);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, size * 0.11);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.52, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(1, r * 0.18), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawFlameStarIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  const s = size * 0.5;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI * 0.5;
    const r = i % 2 === 0 ? s : s * 0.46;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSunburstRays(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  rays: number,
  rotation: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.fillStyle = color;
  const halfAngle = Math.PI / (rays * 2);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a - halfAngle * 0.65) * innerR, Math.sin(a - halfAngle * 0.65) * innerR);
    ctx.lineTo(Math.cos(a - halfAngle * 0.95) * outerR, Math.sin(a - halfAngle * 0.95) * outerR);
    ctx.lineTo(Math.cos(a + halfAngle * 0.95) * outerR, Math.sin(a + halfAngle * 0.95) * outerR);
    ctx.lineTo(Math.cos(a + halfAngle * 0.65) * innerR, Math.sin(a + halfAngle * 0.65) * innerR);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawMalletIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angleRad: number,
): void {
  const s = size / 44;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.scale(s, s);
  // Handle
  ctx.fillStyle = '#d97706';
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 2.4;
  roundedRectPath(ctx, -3.5, 2, 7, 20, 3);
  ctx.fill();
  ctx.stroke();
  // Red grip
  ctx.fillStyle = '#dc2626';
  roundedRectPath(ctx, -4, 13, 8, 9, 3);
  ctx.fill();
  ctx.stroke();
  // Mallet head
  ctx.fillStyle = '#7c2d12';
  roundedRectPath(ctx, -16, -13, 32, 18, 6);
  ctx.fill();
  ctx.stroke();
  // Gold bands
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(-10, -12, 4, 16);
  ctx.fillRect(6, -12, 4, 16);
  // Highlight strip
  ctx.fillStyle = 'rgba(254, 243, 199, 0.32)';
  roundedRectPath(ctx, -12, -10, 24, 4, 2);
  ctx.fill();
  ctx.restore();
}

function drawLeafAccent(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  angleRad: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.fillStyle = color;
  ctx.strokeStyle = '#14532d';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(size * 0.55, -size * 0.55, size, 0);
  ctx.quadraticCurveTo(size * 0.55, size * 0.55, 0, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawCartoonMoleEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
): void {
  const s = size / 80;
  ctx.save();
  ctx.translate(cx - 40 * s, cy - 40 * s);
  ctx.scale(s, s);
  // Dirt mound
  ctx.fillStyle = '#5c3a1e';
  ctx.beginPath();
  ctx.ellipse(40, 64, 28, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  // Mole dome
  ctx.fillStyle = '#8b5a2b';
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(20, 62);
  ctx.bezierCurveTo(20, 34, 60, 34, 60, 62);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Belly
  ctx.fillStyle = '#f5deb3';
  ctx.beginPath();
  ctx.ellipse(40, 54, 12, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  // Eyes
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.arc(32, 40, 3.5, 0, Math.PI * 2);
  ctx.arc(48, 40, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(33, 39, 1.2, 0, Math.PI * 2);
  ctx.arc(49, 39, 1.2, 0, Math.PI * 2);
  ctx.fill();
  // Nose & Cheeks
  ctx.fillStyle = '#fb7185';
  ctx.beginPath();
  ctx.ellipse(40, 46, 4.5, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = '#f472b6';
  ctx.beginPath();
  ctx.arc(27, 46, 3, 0, Math.PI * 2);
  ctx.arc(53, 46, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTactileButton(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  opts: {
    fill: string;
    hoverFill?: string;
    border?: string;
    borderWidth?: number;
    lipColor?: string;
    lipHeight?: number;
    isHovered?: boolean;
    isPressed?: boolean;
  },
): {drawY: number} {
  const lipH = opts.lipHeight ?? 4;
  const pressOffset = opts.isPressed ? Math.min(3, lipH) : 0;
  const drawY = y + pressOffset;

  if (lipH > 0 && opts.lipColor) {
    ctx.fillStyle = opts.lipColor;
    roundedRectPath(ctx, x, y + lipH, w, h, r);
    ctx.fill();
  }

  ctx.fillStyle =
    opts.isHovered && opts.hoverFill ? opts.hoverFill : opts.fill;
  roundedRectPath(ctx, x, drawY, w, h, r);
  ctx.fill();

  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = opts.borderWidth ?? 2;
    roundedRectPath(ctx, x, drawY, w, h, r);
    ctx.stroke();
  }

  return {drawY};
}

// ============================================================================
// Main CanvasUI Component
// ============================================================================

export function CanvasUI({
  uiRef,
  uiState,
  callbacks,
  comboRatioRef,
  sharedInputRef,
}: {
  uiRef: React.MutableRefObject<CanvasUIHandle | null>;
  uiState: CanvasUIState;
  callbacks: CanvasUICallbacks;
  comboRatioRef: React.MutableRefObject<number>;
  sharedInputRef: React.MutableRefObject<InputSnapshot>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const uiStateRef = useRef(uiState);
  uiStateRef.current = uiState;
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const hitRegionsRef = useRef<HitRegion[]>([]);
  const hoveredIdRef = useRef<string | null>(null);
  const pressedPointersRef = useRef<
    Map<
      number,
      {
        regionId: string;
        holdAction?: 'up' | 'down' | 'left' | 'right' | 'confirm';
        isScrollDrag?: boolean;
        lastY: number;
        movedDist: number;
      }
    >
  >(new Map());

  const lbViewportRef = useRef({x: 0, y: 0, w: 0, h: 0});
  const lbScrollRef = useRef(0);
  const lbMaxScrollRef = useRef(0);

  const popupsRef = useRef<ActivePopup[]>([]);
  const bombFlashStartRef = useRef<number | null>(null);
  const newRecordStartRef = useRef<number | null>(null);
  const prevNewRecordPopupRef = useRef(false);
  const gameOverStartRef = useRef<number | null>(null);
  const prevStatusRef = useRef(uiState.status);
  const loadFadeStartRef = useRef<number | null>(null);
  const prevLoadingFadingRef = useRef(false);
  const displayScoreRef = useRef(uiState.score);
  const prevTargetScoreRef = useRef(uiState.score);
  const scorePulseStartRef = useRef<number | null>(null);
  const lastFrameNowRef = useRef<number | null>(null);

  const clearAllHoldActions = () => {
    const acts = sharedInputRef.current.actions;
    acts.up = false;
    acts.down = false;
    acts.left = false;
    acts.right = false;
    acts.confirm = false;
  };

  useEffect(() => {
    if (uiState.status !== 'PLAYING' || uiState.isGameMenuOpen) {
      clearAllHoldActions();
      pressedPointersRef.current.clear();
    }
  }, [uiState.status, uiState.isGameMenuOpen]);

  useEffect(() => {
    if (uiState.isLeaderboardOpen) {
      lbScrollRef.current = 0;
    }
  }, [uiState.isLeaderboardOpen]);

  const findRegionAt = (x: number, y: number): HitRegion | null => {
    const regions = hitRegionsRef.current;
    for (let i = regions.length - 1; i >= 0; i--) {
      const r = regions[i];
      if (r.circle) {
        const cx = r.x + r.w * 0.5;
        const cy = r.y + r.h * 0.5;
        const rad = Math.max(r.w, r.h) * 0.5;
        if (Math.hypot(x - cx, y - cy) <= rad) return r;
      } else if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        return r;
      }
    }
    return null;
  };

  const handlePointerDownInternal = (
    x: number,
    y: number,
    pointerId: number,
  ): boolean => {
    const s = uiStateRef.current;
    const hit = findRegionAt(x, y);

    if (hit) {
      if (hit.holdAction) {
        sharedInputRef.current.actions[hit.holdAction] = true;
      }
      pressedPointersRef.current.set(pointerId, {
        regionId: hit.id,
        holdAction: hit.holdAction,
        lastY: y,
        movedDist: 0,
      });
      return true;
    }

    // Check if dragging inside scrollable leaderboard area
    if (s.isLeaderboardOpen) {
      const vp = lbViewportRef.current;
      if (x >= vp.x && x <= vp.x + vp.w && y >= vp.y && y <= vp.y + vp.h) {
        pressedPointersRef.current.set(pointerId, {
          regionId: '__lb_scroll__',
          isScrollDrag: true,
          lastY: y,
          movedDist: 0,
        });
        return true;
      }
    }

    return false;
  };

  const handlePointerMoveInternal = (
    x: number,
    y: number,
    pointerId: number,
  ): void => {
    const active = pressedPointersRef.current.get(pointerId);
    if (active?.isScrollDrag) {
      const dy = y - active.lastY;
      active.lastY = y;
      active.movedDist += Math.abs(dy);
      lbScrollRef.current = Math.max(
        0,
        Math.min(lbMaxScrollRef.current, lbScrollRef.current - dy),
      );
      return;
    }
    const hit = findRegionAt(x, y);
    hoveredIdRef.current = hit?.id ?? null;
    if (canvasRef.current) {
      canvasRef.current.style.cursor = hit ? 'pointer' : 'default';
    }
  };

  const handlePointerUpInternal = (
    x: number,
    y: number,
    pointerId: number,
  ): boolean => {
    const active = pressedPointersRef.current.get(pointerId);
    if (!active) return false;
    pressedPointersRef.current.delete(pointerId);

    if (active.holdAction) {
      sharedInputRef.current.actions[active.holdAction] = false;
      return true;
    }
    if (active.isScrollDrag) {
      return true;
    }
    const hit = findRegionAt(x, y);
    if (hit && hit.id === active.regionId && hit.action) {
      hit.action();
    }
    return true;
  };

  useEffect(() => {
    uiRef.current = {
      handlePointerDown: handlePointerDownInternal,
      handlePointerMove: handlePointerMoveInternal,
      handlePointerUp: handlePointerUpInternal,
      pushFeedback: (popup) => {
        popupsRef.current.push({
          ...popup,
          startTime: performance.now(),
          duration: 680,
        });
        if (popupsRef.current.length > 8) {
          popupsRef.current.shift();
        }
      },
      triggerBombFlash: () => {
        bombFlashStartRef.current = performance.now();
      },
      clearEffects: () => {
        popupsRef.current = [];
        bombFlashStartRef.current = null;
      },
    };
    return () => {
      uiRef.current = null;
    };
  }, [uiRef]);

  // Main 60fps Canvas 2D Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const renderFrame = (now: number) => {
      rafId = window.requestAnimationFrame(renderFrame);

      const dt =
        lastFrameNowRef.current !== null
          ? Math.min(0.08, Math.max(0.001, (now - lastFrameNowRef.current) / 1000))
          : 1 / 60;
      lastFrameNowRef.current = now;

      const s = uiStateRef.current;
      const cb = callbacksRef.current;
      const t = TRANSLATIONS[s.lang];
      const fontStack = getConfig('fontFamily');

      // Smooth rolling score interpolation + subtle pulse when score rises
      if (s.score > prevTargetScoreRef.current && s.status === 'PLAYING') {
        scorePulseStartRef.current = now;
      }
      prevTargetScoreRef.current = s.score;

      if (s.status === 'START' || s.score < displayScoreRef.current) {
        displayScoreRef.current = s.score;
        scorePulseStartRef.current = null;
      } else if (displayScoreRef.current < s.score) {
        const diff = s.score - displayScoreRef.current;
        const speed = 1 - Math.exp(-12 * dt);
        const step = Math.max(diff * speed, Math.min(diff, Math.max(30, diff * 3.2) * dt));
        displayScoreRef.current = Math.min(s.score, displayScoreRef.current + step);
        if (s.score - displayScoreRef.current < 0.35) {
          displayScoreRef.current = s.score;
        }
      }

      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      if (w <= 0 || h <= 0) return;

      const targetW = Math.floor(w * dpr);
      const targetH = Math.floor(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const regions: HitRegion[] = [];
      const isNarrow = w < 640;
      const isShort = h < 540;

      // Track transient animation start timestamps
      if (s.showNewRecordPopup && !prevNewRecordPopupRef.current) {
        newRecordStartRef.current = now;
      } else if (!s.showNewRecordPopup) {
        newRecordStartRef.current = null;
      }
      prevNewRecordPopupRef.current = s.showNewRecordPopup;

      if (s.loadingFading && !prevLoadingFadingRef.current) {
        loadFadeStartRef.current = now;
      } else if (!s.loadingFading) {
        loadFadeStartRef.current = null;
      }
      prevLoadingFadingRef.current = s.loadingFading;

      if (s.status === 'GAME_OVER' && prevStatusRef.current !== 'GAME_OVER') {
        gameOverStartRef.current = now;
      } else if (s.status !== 'GAME_OVER') {
        gameOverStartRef.current = null;
      }
      prevStatusRef.current = s.status;

      const isRegionPressed = (id: string) => {
        for (const v of pressedPointersRef.current.values()) {
          if (v.regionId === id) return true;
        }
        return false;
      };

      // ----------------------------------------------------------------------
      // 1. BOMB EXPLOSION SCREEN FLASH (Drawn behind HUD/Modals)
      // ----------------------------------------------------------------------
      if (bombFlashStartRef.current !== null) {
        const elapsed = now - bombFlashStartRef.current;
        if (elapsed >= 900) {
          bombFlashStartRef.current = null;
        } else {
          const p = elapsed / 900;
          const alpha =
            p < 0.25
              ? 0.9 - (p / 0.25) * 0.25
              : Math.max(0, 0.65 * (1 - (p - 0.25) / 0.75));
          const rad = Math.max(10, Math.hypot(w, h) * 0.65);
          const grad = ctx.createRadialGradient(
            w * 0.5,
            h * 0.5,
            0,
            w * 0.5,
            h * 0.5,
            rad,
          );
          grad.addColorStop(0, `rgba(254, 240, 138, ${0.85 * alpha})`);
          grad.addColorStop(0.45, `rgba(249, 115, 22, ${0.65 * alpha})`);
          grad.addColorStop(1, `rgba(220, 38, 38, ${0.55 * alpha})`);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
        }
      }

      // ----------------------------------------------------------------------
      // 2. COMIC STARBURST POPUPS & SCATTERED SCORE/COMBO TEXT (PLAYING)
      // ----------------------------------------------------------------------
      if (s.status === 'PLAYING' && popupsRef.current.length > 0) {
        const alivePopups: ActivePopup[] = [];
        for (let i = 0; i < popupsRef.current.length; i++) {
          const p = popupsRef.current[i];
          const elapsed = now - p.startTime;
          if (elapsed >= p.duration) continue;
          alivePopups.push(p);

          const tNorm = elapsed / p.duration;
          const px = (p.xPct / 100) * w;
          const py = (p.yPct / 100) * h;

          const isBomb = p.variant === 'bomb';
          const isGolden = p.variant === 'golden';
          const isHelmet = p.variant === 'helmet';
          const isEaster = p.variant === 'easter';

          const burstFill = isBomb
            ? '#ef4444'
            : isEaster
              ? '#ec4899'
              : isGolden
                ? '#fbbf24'
                : isHelmet
                  ? '#38bdf8'
                  : '#f97316';
          const burstInner = isBomb
            ? '#fde047'
            : isEaster
              ? '#f5d0fe'
              : isGolden
                ? '#fef9c3'
                : isHelmet
                  ? '#e0f2fe'
                  : '#fde047';
          const scoreFill = isBomb
            ? '#fca5a5'
            : isEaster
              ? '#f9a8d4'
              : isGolden
                ? '#fde047'
                : isHelmet
                  ? '#7dd3fc'
                  : '#ffffff';

          // Starburst animation curve
          let burstScale = 1;
          let burstAlpha = 1;
          let burstAngleDeg = p.tilt ?? 0;
          if (tNorm < 0.14) {
            const k = tNorm / 0.14;
            burstScale = 0.25 + k * 1.15;
            burstAlpha = k;
            burstAngleDeg += -14 + k * 20;
          } else if (tNorm < 0.35) {
            const k = (tNorm - 0.14) / 0.21;
            burstScale = 1.4 - k * 0.36;
            burstAngleDeg += 6 - k * 8;
          } else if (tNorm < 0.6) {
            burstScale = 1.04;
          } else {
            const k = (tNorm - 0.6) / 0.4;
            burstScale = 1.04 - k * 0.2;
            burstAlpha = Math.max(0, 1 - k);
          }

          ctx.save();
          ctx.globalAlpha = burstAlpha;
          ctx.translate(px, py - tNorm * 14);
          ctx.rotate((burstAngleDeg * Math.PI) / 180);
          ctx.scale(burstScale, burstScale);

          const spikes = 10;
          const outerR = isNarrow ? 50 : 58;
          const innerR = outerR * 0.56;
          const rotSpin = Math.min(0.45, tNorm * 0.65);

          ctx.save();
          ctx.rotate(rotSpin);
          // Outer starburst
          ctx.beginPath();
          for (let k = 0; k < spikes * 2; k++) {
            const a = (k * Math.PI) / spikes;
            const r = k % 2 === 0 ? outerR : innerR;
            const vx = Math.cos(a) * r;
            const vy = Math.sin(a) * r * 0.82;
            if (k === 0) ctx.moveTo(vx, vy);
            else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
          ctx.fillStyle = burstFill;
          ctx.fill();
          ctx.lineWidth = 4;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = '#451a03';
          ctx.stroke();

          // Inner starburst
          ctx.beginPath();
          for (let k = 0; k < spikes * 2; k++) {
            const a = (k * Math.PI) / spikes;
            const r = (k % 2 === 0 ? outerR : innerR) * 0.68;
            const vx = Math.cos(a) * r;
            const vy = Math.sin(a) * r * 0.82;
            if (k === 0) ctx.moveTo(vx, vy);
            else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
          ctx.fillStyle = burstInner;
          ctx.fill();
          ctx.restore();

          if (p.impactWord) {
            let wordFontSize = isNarrow ? 24 : 28;
            ctx.font = `italic 900 ${wordFontSize}px ${fontStack}`;
            const maxWordW = outerR * 1.7;
            const measuredW = ctx.measureText(p.impactWord).width;
            if (measuredW > maxWordW && measuredW > 0) {
              wordFontSize = Math.max(15, Math.floor((wordFontSize * maxWordW) / measuredW));
              ctx.font = `italic 900 ${wordFontSize}px ${fontStack}`;
            }
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            strokeAndFillText(ctx, p.impactWord, 0, 1, '#ffffff', '#451a03', 5, 3);
          }
          ctx.restore();

          // Scatter curve for bare score & combo text
          let scatterFactor = 1;
          let textScale = 1;
          let textAlpha = 1;
          if (tNorm < 0.16) {
            const k = tNorm / 0.16;
            scatterFactor = k * 0.45;
            textScale = 0.3 + k * 1.08;
            textAlpha = k;
          } else if (tNorm < 0.48) {
            const k = (tNorm - 0.16) / 0.32;
            scatterFactor = 0.45 + k * 0.4;
            textScale = 1.38 - k * 0.3;
          } else {
            const k = (tNorm - 0.48) / 0.52;
            scatterFactor = 0.85 + k * 0.15;
            textScale = 1.08 - k * 0.16;
            textAlpha = Math.max(0, 1 - k);
          }

          const sdx = (p.scoreDx ?? 32) * scatterFactor;
          const sdy = (p.scoreDy ?? -44) * scatterFactor + (tNorm > 0.5 ? (tNorm - 0.5) * 28 : 0);
          const srot = ((p.scoreRot ?? -8) * Math.PI) / 180;

          ctx.save();
          ctx.globalAlpha = textAlpha;
          ctx.translate(px + sdx, py + sdy);
          ctx.rotate(srot);
          ctx.scale(textScale, textScale);
          ctx.font = `italic 900 ${isNarrow ? 22 : 25}px ${fontStack}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          strokeAndFillText(ctx, p.text, 0, 0, scoreFill, '#451a03', 5, 3);
          ctx.restore();

          if (p.subtext) {
            const cdx = (p.comboDx ?? -42) * scatterFactor;
            const cdy =
              (p.comboDy ?? -36) * scatterFactor +
              (tNorm > 0.5 ? (tNorm - 0.5) * 28 : 0);
            const crot = ((p.comboRot ?? 10) * Math.PI) / 180;
            const subCol = isBomb
              ? '#fca5a5'
              : isEaster
                ? '#e879f9'
                : '#fde047';
            ctx.save();
            ctx.globalAlpha = textAlpha;
            ctx.translate(px + cdx, py + cdy);
            ctx.rotate(crot);
            ctx.scale(textScale, textScale);
            ctx.font = `italic 900 ${isNarrow ? 15 : 17}px ${fontStack}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            strokeAndFillText(ctx, p.subtext, 0, 0, subCol, '#451a03', 4, 2);
            ctx.restore();
          }
        }
        popupsRef.current = alivePopups;
      }

      // ----------------------------------------------------------------------
      // 3. IN-GAME HUD (Score, Combo Countdown Bar, Settings, New Record, Hints, Mobile D-Pad)
      // ----------------------------------------------------------------------
      if (s.status === 'PLAYING') {
        const padX = isNarrow ? 14 : 22;
        const topY = isNarrow ? 14 : 18;

        // Top-Center Score (smooth rolling count-up + gentle scale pop)
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.font = `900 ${isNarrow ? 12 : 14}px ${fontStack}`;
        strokeAndFillText(ctx, t.score, w * 0.5, topY, '#fde68a', '#451a03', 3.5, 2);

        let scoreScale = 1;
        if (scorePulseStartRef.current !== null) {
          const pulseElapsed = now - scorePulseStartRef.current;
          if (pulseElapsed >= 240) {
            scorePulseStartRef.current = null;
          } else {
            const p = pulseElapsed / 240;
            scoreScale = 1 + Math.sin(p * Math.PI) * 0.14;
          }
        }
        const shownScore = Math.round(displayScoreRef.current);
        const scoreY = topY + (isNarrow ? 15 : 18);
        const scoreFontSize = isNarrow ? 38 : 48;
        ctx.translate(w * 0.5, scoreY + scoreFontSize * 0.5);
        ctx.scale(scoreScale, scoreScale);
        ctx.textBaseline = 'middle';
        ctx.font = `900 ${scoreFontSize}px ${fontStack}`;
        strokeAndFillText(
          ctx,
          String(shownScore),
          0,
          0,
          '#fde047',
          '#451a03',
          6.5,
          4,
        );
        ctx.restore();

        // Top-Right Settings Gear Button (Icon Only)
        const gearSize = isNarrow ? 44 : 48;
        const gearX = w - padX - gearSize;
        const gearY = topY;
        const gearId = 'btn_settings';
        drawTactileButton(ctx, gearX, gearY, gearSize, gearSize, 12, {
          fill: 'rgba(245, 158, 11, 0.96)',
          hoverFill: '#fbbf24',
          border: 'rgba(69, 26, 3, 0.85)',
          borderWidth: 2,
          lipColor: 'rgba(69, 26, 3, 0.85)',
          lipHeight: 4,
          isHovered: hoveredIdRef.current === gearId,
          isPressed: isRegionPressed(gearId),
        });
        drawGearIcon(
          ctx,
          gearX + gearSize * 0.5,
          gearY + gearSize * 0.5 + (isRegionPressed(gearId) ? 3 : 0),
          23,
          '#451a03',
        );
        if (!s.isGameMenuOpen && !s.isLeaderboardOpen) {
          regions.push({
            id: gearId,
            x: gearX,
            y: gearY,
            w: gearSize,
            h: gearSize,
            action: cb.onOpenSettings,
          });
        }

        // Top-Right Combo Countdown Progress Bar (Only shown when combo >= 3)
        if (s.combo >= 3) {
          const maxMult = Math.max(2, s.maxComboMultiplier);
          const comboMult = Math.min(maxMult, 1 + Math.floor(s.combo / 3));
          const comboTxt = `${t.combo} ${s.combo}`;
          const badgeText = `x${comboMult}`;

          ctx.font = `900 ${isNarrow ? 11 : 12}px ${fontStack}`;
          const badgeW = Math.max(26, ctx.measureText(badgeText).width + 12);
          const badgeH = 17;

          ctx.font = `900 ${isNarrow ? 12 : 14}px ${fontStack}`;
          const comboTxtW = ctx.measureText(comboTxt).width;

          const barW = Math.max(isNarrow ? 120 : 148, comboTxtW + badgeW + 14);
          const barH = isNarrow ? 14 : 16;
          const barX = isNarrow ? w - padX - barW : gearX - 12 - barW;
          const barY = (isNarrow ? gearY + gearSize + 10 : topY + 4) + (isNarrow ? 18 : 20);
          const labelCenterY = barY - (isNarrow ? 11.5 : 13.5);

          // Combo label anchored to left of progress bar
          ctx.font = `900 ${isNarrow ? 12 : 14}px ${fontStack}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          strokeAndFillText(
            ctx,
            comboTxt,
            barX + 2,
            labelCenterY,
            '#fef3c7',
            '#451a03',
            3.5,
            2,
          );

          // Multiplier badge (x2..x4) anchored to right of progress bar
          const badgeX = barX + barW - badgeW;
          const badgeY = labelCenterY - badgeH * 0.5;

          if (comboMult >= maxMult) {
            const bgGrad = ctx.createLinearGradient(badgeX, badgeY, badgeX + badgeW, badgeY);
            bgGrad.addColorStop(0, '#ec4899');
            bgGrad.addColorStop(1, '#fbbf24');
            ctx.fillStyle = bgGrad;
          } else {
            ctx.fillStyle = '#facc15';
          }
          roundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 5);
          ctx.fill();
          ctx.strokeStyle = '#451a03';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = comboMult >= maxMult ? '#ffffff' : '#451a03';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `900 ${isNarrow ? 11 : 12}px ${fontStack}`;
          ctx.fillText(badgeText, badgeX + badgeW * 0.5, badgeY + badgeH * 0.5 + 0.5);

          // Countdown Bar Track
          ctx.fillStyle = 'rgba(69, 26, 3, 0.85)';
          roundedRectPath(ctx, barX, barY + 2, barW, barH, barH * 0.5);
          ctx.fill();
          ctx.fillStyle = 'rgba(69, 26, 3, 0.82)';
          roundedRectPath(ctx, barX, barY, barW, barH, barH * 0.5);
          ctx.fill();
          ctx.strokeStyle = '#451a03';
          ctx.lineWidth = 2;
          ctx.stroke();

          // Countdown Bar Fill
          const ratio = Math.max(0, Math.min(1, comboRatioRef.current));
          const innerW = (barW - 6) * ratio;
          if (innerW > 2) {
            const isUrgent = ratio < 0.32;
            const pulseAlpha = isUrgent
              ? 0.72 + Math.sin(now * 0.018) * 0.28
              : 1;
            ctx.save();
            ctx.globalAlpha = pulseAlpha;
            if (isUrgent) {
              ctx.fillStyle = '#ef4444';
            } else {
              const fg = ctx.createLinearGradient(barX + 3, barY, barX + 3 + innerW, barY);
              if (comboMult >= maxMult) {
                fg.addColorStop(0, '#fde047');
                fg.addColorStop(0.5, '#f472b6');
                fg.addColorStop(1, '#fcd34d');
              } else if (comboMult >= 3) {
                fg.addColorStop(0, '#fbbf24');
                fg.addColorStop(1, '#f97316');
              } else {
                fg.addColorStop(0, '#fde047');
                fg.addColorStop(1, '#fbbf24');
              }
              ctx.fillStyle = fg;
            }
            roundedRectPath(ctx, barX + 3, barY + 3, innerW, barH - 6, (barH - 6) * 0.5);
            ctx.fill();
            ctx.restore();
          }
        }

        // New Record Celebration Banner
        if (s.showNewRecordPopup && newRecordStartRef.current !== null) {
          const elapsed = now - newRecordStartRef.current;
          const p = Math.min(1, elapsed / 2600);
          let bannerScale = 1;
          let bannerAlpha = 1;
          let offsetY = 0;
          if (p < 0.14) {
            const k = p / 0.14;
            bannerScale = 0.35 + k * 0.81;
            bannerAlpha = k;
            offsetY = -16 * (1 - k);
          } else if (p < 0.26) {
            const k = (p - 0.14) / 0.12;
            bannerScale = 1.16 - k * 0.2;
          } else if (p < 0.82) {
            bannerScale = 1.0;
          } else {
            const k = (p - 0.82) / 0.18;
            bannerScale = 1.0 - k * 0.1;
            bannerAlpha = Math.max(0, 1 - k);
            offsetY = -18 * k;
          }

          const bw = Math.min(w - 32, isNarrow ? 300 : 360);
          const bh = isNarrow ? 58 : 66;
          const by = (isNarrow ? 94 : 108) + offsetY;

          ctx.save();
          ctx.globalAlpha = bannerAlpha;
          ctx.translate(w * 0.5, by + bh * 0.5);
          ctx.scale(bannerScale, bannerScale);

          ctx.shadowColor = 'rgba(250, 204, 21, 0.95)';
          ctx.shadowBlur = 16 + Math.sin(now * 0.01) * 8;

          ctx.fillStyle = '#451a03';
          roundedRectPath(ctx, -bw * 0.5, -bh * 0.5 + 5, bw, bh, 16);
          ctx.fill();

          const bGrad = ctx.createLinearGradient(-bw * 0.5, 0, bw * 0.5, 0);
          bGrad.addColorStop(0, '#f59e0b');
          bGrad.addColorStop(0.5, '#facc15');
          bGrad.addColorStop(1, '#f97316');
          ctx.fillStyle = bGrad;
          roundedRectPath(ctx, -bw * 0.5, -bh * 0.5, bw, bh, 16);
          ctx.fill();

          ctx.shadowBlur = 0;
          ctx.strokeStyle = '#451a03';
          ctx.lineWidth = 4;
          ctx.stroke();

          drawTrophyIcon(ctx, -bw * 0.5 + 26, 0, 26, '#451a03');
          drawTrophyIcon(ctx, bw * 0.5 - 26, 0, 26, '#451a03');

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `900 ${isNarrow ? 22 : 26}px ${fontStack}`;
          strokeAndFillText(ctx, t.newRecordTitle, 0, -8, '#ffffff', '#451a03', 4, 2);

          ctx.font = `900 ${isNarrow ? 10 : 11}px ${fontStack}`;
          ctx.fillStyle = '#451a03';
          ctx.fillText(t.newRecordSubtitle, 0, 16);
          ctx.restore();
        }

        // Mobile Touch Controls (Bottom-left D-Pad + Bottom-right Whack Button; hidden in portrait mode)
        if (s.isMobile && h <= w && !s.isGameMenuOpen && !s.isLeaderboardOpen) {
          const btnSz = 48;
          const gap = 4;
          const leftOrigin = 32;
          const bottomMargin = 24;
          const row2Y = h - bottomMargin - btnSz;
          const row1Y = row2Y - gap - btnSz;

          const dpadDefs: Array<{
            id: string;
            action: 'up' | 'down' | 'left' | 'right';
            x: number;
            y: number;
            label: string;
          }> = [
            {id: 'dpad_up', action: 'up', x: leftOrigin + btnSz + gap, y: row1Y, label: '▲'},
            {id: 'dpad_left', action: 'left', x: leftOrigin, y: row2Y, label: '◀'},
            {id: 'dpad_down', action: 'down', x: leftOrigin + btnSz + gap, y: row2Y, label: '▼'},
            {id: 'dpad_right', action: 'right', x: leftOrigin + (btnSz + gap) * 2, y: row2Y, label: '▶'},
          ];

          for (const d of dpadDefs) {
            const pressed = isRegionPressed(d.id);
            drawTactileButton(ctx, d.x, d.y, btnSz, btnSz, 12, {
              fill: pressed ? 'rgba(217, 119, 6, 0.92)' : 'rgba(69, 26, 3, 0.82)',
              border: 'rgba(251, 191, 36, 0.65)',
              borderWidth: 1.5,
              lipColor: 'rgba(0, 0, 0, 0.35)',
              lipHeight: 2,
              isPressed: pressed,
            });
            ctx.fillStyle = '#fef3c7';
            ctx.font = `900 19px ${fontStack}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              d.label,
              d.x + btnSz * 0.5,
              d.y + btnSz * 0.5 + (pressed ? 2 : 0),
            );
            regions.push({
              id: d.id,
              x: d.x,
              y: d.y,
              w: btnSz,
              h: btnSz,
              holdAction: d.action,
            });
          }

          // Bottom-right circular Whack button
          const whackSz = 62;
          const whackX = w - 30 - whackSz;
          const whackY = h - 22 - whackSz;
          const whackPressed = isRegionPressed('btn_whack');
          ctx.save();
          ctx.fillStyle = 'rgba(69, 26, 3, 0.55)';
          ctx.beginPath();
          ctx.arc(
            whackX + whackSz * 0.5,
            whackY + whackSz * 0.5 + 3,
            whackSz * 0.5,
            0,
            Math.PI * 2,
          );
          ctx.fill();

          ctx.fillStyle = whackPressed ? '#fbbf24' : '#f59e0b';
          ctx.beginPath();
          ctx.arc(
            whackX + whackSz * 0.5,
            whackY + whackSz * 0.5 + (whackPressed ? 2 : 0),
            whackSz * 0.5,
            0,
            Math.PI * 2,
          );
          ctx.fill();
          ctx.strokeStyle = '#fde68a';
          ctx.lineWidth = 2.5;
          ctx.stroke();

          ctx.fillStyle = '#451a03';
          ctx.font = `900 ${s.lang === 'zh' ? 17 : 13}px ${fontStack}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            t.whackBtn,
            whackX + whackSz * 0.5,
            whackY + whackSz * 0.5 + (whackPressed ? 2 : 0),
          );
          ctx.restore();

          regions.push({
            id: 'btn_whack',
            x: whackX,
            y: whackY,
            w: whackSz,
            h: whackSz,
            circle: true,
            holdAction: 'confirm',
          });
        }
      }

      // ----------------------------------------------------------------------
      // 4. START SCREEN OVERLAY (Illustrated Harvest Signboard Cover)
      // ----------------------------------------------------------------------
      if (
        s.status === 'START' &&
        !s.autoStartPending &&
        !s.isLoading &&
        !s.isLeaderboardOpen
      ) {
        const topPad = isNarrow ? 16 : 20;
        const sidePad = isNarrow ? 16 : 20;

        // Subtle atmospheric sunbeam glow at top & warm contrast scrim at bottom
        const topGlow = ctx.createRadialGradient(
          w * 0.5,
          isNarrow ? 110 : 84,
          10,
          w * 0.5,
          isNarrow ? 110 : 84,
          Math.max(240, w * 0.45),
        );
        topGlow.addColorStop(0, 'rgba(254, 240, 138, 0.34)');
        topGlow.addColorStop(0.55, 'rgba(251, 191, 36, 0.12)');
        topGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = topGlow;
        ctx.fillRect(0, 0, w, h * 0.48);

        const bottomScrim = ctx.createLinearGradient(0, h - 135, 0, h);
        bottomScrim.addColorStop(0, 'rgba(28, 12, 3, 0)');
        bottomScrim.addColorStop(1, 'rgba(28, 12, 3, 0.36)');
        ctx.fillStyle = bottomScrim;
        ctx.fillRect(0, h - 135, w, 135);

        // Hero Wooden Farm Signboard Plaque
        const isTightHoriz = w < 740;
        const maxPlaqueW = isTightHoriz ? w - 34 : Math.min(430, w - 270);
        const plaqueW = Math.max(250, maxPlaqueW);
        const plaqueH = isShort ? 72 : isNarrow ? 84 : 94;
        const plaqueX = (w - plaqueW) * 0.5;
        const emblemR = isShort ? 22 : isNarrow ? 27 : 31;
        const plaqueY = isShort ? 24 : 46;

        // Rotating sunburst behind top emblem
        const emblemCx = w * 0.5;
        const emblemCy = plaqueY - (isShort ? 4 : 6);
        ctx.save();
        ctx.globalAlpha = 0.28;
        drawSunburstRays(
          ctx,
          emblemCx,
          emblemCy,
          emblemR * 2.1,
          emblemR * 0.8,
          10,
          now * 0.00045,
          '#fef08a',
        );
        ctx.restore();

        // Leaf sprouts on left & right signboard shoulders
        drawLeafAccent(ctx, plaqueX + 12, plaqueY + 8, 20, -2.55, '#22c55e');
        drawLeafAccent(ctx, plaqueX + 20, plaqueY + 4, 15, -1.95, '#4ade80');
        drawLeafAccent(ctx, plaqueX + plaqueW - 12, plaqueY + 8, 20, -0.58, '#22c55e');
        drawLeafAccent(ctx, plaqueX + plaqueW - 20, plaqueY + 4, 15, -1.18, '#4ade80');

        // Signboard drop shadow lip
        ctx.fillStyle = '#2d1203';
        roundedRectPath(ctx, plaqueX, plaqueY + 7, plaqueW, plaqueH, 22);
        ctx.fill();

        // Wooden plank signboard gradient
        const signGrad = ctx.createLinearGradient(
          plaqueX,
          plaqueY,
          plaqueX,
          plaqueY + plaqueH,
        );
        signGrad.addColorStop(0, '#8b4a1b');
        signGrad.addColorStop(0.5, '#6b3510');
        signGrad.addColorStop(1, '#4b2309');
        ctx.fillStyle = signGrad;
        roundedRectPath(ctx, plaqueX, plaqueY, plaqueW, plaqueH, 22);
        ctx.fill();

        // Subtle horizontal plank seam & wood grain lines
        ctx.save();
        roundedRectPath(ctx, plaqueX, plaqueY, plaqueW, plaqueH, 22);
        ctx.clip();
        ctx.strokeStyle = 'rgba(42, 17, 4, 0.38)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(plaqueX, plaqueY + plaqueH * 0.52);
        ctx.lineTo(plaqueX + plaqueW, plaqueY + plaqueH * 0.52);
        ctx.stroke();
        ctx.fillStyle = 'rgba(254, 240, 138, 0.08)';
        ctx.fillRect(plaqueX, plaqueY, plaqueW, 12);
        ctx.restore();

        // Outer gold border & inner highlight
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 3;
        roundedRectPath(ctx, plaqueX, plaqueY, plaqueW, plaqueH, 22);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(254, 240, 138, 0.25)';
        ctx.lineWidth = 1.5;
        roundedRectPath(ctx, plaqueX + 5, plaqueY + 5, plaqueW - 10, plaqueH - 10, 17);
        ctx.stroke();

        // 4 Brass Corner Rivets
        const rivetCoords = [
          [plaqueX + 16, plaqueY + 16],
          [plaqueX + plaqueW - 16, plaqueY + 16],
          [plaqueX + 16, plaqueY + plaqueH - 16],
          [plaqueX + plaqueW - 16, plaqueY + plaqueH - 16],
        ];
        for (const [rx, ry] of rivetCoords) {
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(rx, ry, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#78350f';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        // Top Medallion Badge (Cute Mole + Mini Mallet Crest)
        ctx.save();
        ctx.fillStyle = '#2d1203';
        ctx.beginPath();
        ctx.arc(emblemCx, emblemCy + 3, emblemR, 0, Math.PI * 2);
        ctx.fill();

        const badgeGrad = ctx.createLinearGradient(
          emblemCx,
          emblemCy - emblemR,
          emblemCx,
          emblemCy + emblemR,
        );
        badgeGrad.addColorStop(0, '#fef08a');
        badgeGrad.addColorStop(0.55, '#f59e0b');
        badgeGrad.addColorStop(1, '#b45309');
        ctx.fillStyle = badgeGrad;
        ctx.beginPath();
        ctx.arc(emblemCx, emblemCy, emblemR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fef9c3';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.fillStyle = '#3d1e09';
        ctx.beginPath();
        ctx.arc(emblemCx, emblemCy, emblemR - 4, 0, Math.PI * 2);
        ctx.fill();

        drawCartoonMoleEmblem(
          ctx,
          emblemCx - emblemR * 0.14,
          emblemCy + 2,
          emblemR * 1.38,
        );
        drawMalletIcon(
          ctx,
          emblemCx + emblemR * 0.42,
          emblemCy - emblemR * 0.08,
          emblemR * 0.92,
          0.42 + Math.sin(now * 0.0045) * 0.12,
        );
        ctx.restore();

        // Main Game Title inside the signboard
        let titleFontSize = isNarrow ? 34 : isShort ? 30 : 42;
        ctx.font = `900 ${titleFontSize}px ${fontStack}`;
        const maxTitleW = plaqueW - 44;
        const measuredTitleW = ctx.measureText(t.title).width;
        if (measuredTitleW > maxTitleW && measuredTitleW > 0) {
          titleFontSize = Math.max(
            24,
            Math.floor((titleFontSize * maxTitleW) / measuredTitleW),
          );
          ctx.font = `900 ${titleFontSize}px ${fontStack}`;
        }
        const titleCenterY = plaqueY + plaqueH * 0.57;
        const titleGrad = ctx.createLinearGradient(
          0,
          titleCenterY - titleFontSize * 0.5,
          0,
          titleCenterY + titleFontSize * 0.5,
        );
        titleGrad.addColorStop(0, '#fffbeb');
        titleGrad.addColorStop(0.5, '#fde047');
        titleGrad.addColorStop(1, '#f59e0b');
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.save();
        ctx.fillStyle = '#2d1203';
        ctx.fillText(t.title, w * 0.5, titleCenterY + 3.5);
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#3a1703';
        ctx.lineWidth = isNarrow ? 6 : 7;
        ctx.strokeText(t.title, w * 0.5, titleCenterY);
        ctx.fillStyle = titleGrad;
        ctx.fillText(t.title, w * 0.5, titleCenterY);
        ctx.restore();

        // Harvest Green Tagline Ribbon overlapping bottom of signboard
        ctx.font = `900 ${isNarrow ? 11.5 : 12.5}px ${fontStack}`;
        const tagW = Math.min(plaqueW - 18, ctx.measureText(t.coverTagline).width + 32);
        const tagH = isShort ? 24 : 26;
        const tagX = (w - tagW) * 0.5;
        const tagY = plaqueY + plaqueH - tagH * 0.35;

        ctx.fillStyle = '#0f3d1e';
        roundedRectPath(ctx, tagX, tagY + 3, tagW, tagH, tagH * 0.5);
        ctx.fill();
        const ribGrad = ctx.createLinearGradient(tagX, tagY, tagX + tagW, tagY);
        ribGrad.addColorStop(0, '#15803d');
        ribGrad.addColorStop(0.5, '#16a34a');
        ribGrad.addColorStop(1, '#15803d');
        ctx.fillStyle = ribGrad;
        roundedRectPath(ctx, tagX, tagY, tagW, tagH, tagH * 0.5);
        ctx.fill();
        ctx.strokeStyle = '#bbf7d0';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.fillStyle = '#fefce8';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(t.coverTagline, w * 0.5, tagY + tagH * 0.5 + 0.5);

        // Best Score Trophy Badge tucked below the ribbon (Only shown when history exists)
        if (s.hasHistory) {
          const bestText = t.gameOverBestLabel(s.bestScore);
          const badgeH = isShort ? 28 : 32;
          const badgeFontSize = isNarrow || isShort ? 13 : 14;
          ctx.font = `900 ${badgeFontSize}px ${fontStack}`;
          const bestTextW = ctx.measureText(bestText).width;
          const iconSize = isShort ? 15 : 17;
          const badgeW = Math.min(w - 40, bestTextW + iconSize + 36);
          const badgeX = (w - badgeW) * 0.5;
          const badgeY = tagY + tagH + (isShort ? 6 : 9);

          ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
          roundedRectPath(ctx, badgeX, badgeY + 3, badgeW, badgeH, badgeH * 0.5);
          ctx.fill();

          ctx.fillStyle = 'rgba(69, 26, 3, 0.88)';
          roundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, badgeH * 0.5);
          ctx.fill();
          ctx.strokeStyle = 'rgba(252, 211, 77, 0.9)';
          ctx.lineWidth = 2;
          ctx.stroke();

          const contentW = iconSize + 7 + bestTextW;
          const contentStart = w * 0.5 - contentW * 0.5;
          drawTrophyIcon(
            ctx,
            contentStart + iconSize * 0.5,
            badgeY + badgeH * 0.5,
            iconSize,
            '#fde047',
          );
          ctx.fillStyle = '#fef3c7';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(
            bestText,
            contentStart + iconSize + 7,
            badgeY + badgeH * 0.5 + 0.5,
          );
        }

        // Bottom-center Start Game Button with subtle idle pulse & sweep sheen
        const pulse =
          hoveredIdRef.current === 'btn_start' || isRegionPressed('btn_start')
            ? 1
            : 1 + Math.sin(now * 0.0042) * 0.018;
        const startW = Math.min(316, w - 48);
        const startH = 62;
        const startX = (w - startW) * 0.5;
        const startY = h - (isShort ? 34 : isNarrow ? 50 : 56) - startH;

        ctx.save();
        ctx.translate(w * 0.5, startY + startH * 0.5);
        ctx.scale(pulse, pulse);
        ctx.translate(-w * 0.5, -(startY + startH * 0.5));

        const startRes = drawTactileButton(
          ctx,
          startX,
          startY,
          startW,
          startH,
          startH * 0.5,
          {
            fill: '#fbbf24',
            hoverFill: '#fcd34d',
            border: '#fef08a',
            borderWidth: 2.5,
            lipColor: '#92400e',
            lipHeight: 6,
            isHovered: hoveredIdRef.current === 'btn_start',
            isPressed: isRegionPressed('btn_start'),
          },
        );

        // Glossy sheen sweep across the start button
        const sweep = ((now * 0.00055) % 2.4) - 0.7;
        if (sweep > -0.3 && sweep < 1.3) {
          ctx.save();
          roundedRectPath(ctx, startX, startRes.drawY, startW, startH, startH * 0.5);
          ctx.clip();
          const sx = startX + sweep * startW;
          const sheenGrad = ctx.createLinearGradient(sx - 35, 0, sx + 35, 0);
          sheenGrad.addColorStop(0, 'rgba(255,255,255,0)');
          sheenGrad.addColorStop(0.5, 'rgba(255,255,255,0.42)');
          sheenGrad.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = sheenGrad;
          ctx.fillRect(sx - 40, startRes.drawY, 80, startH);
          ctx.restore();
        }

        ctx.font = `900 24px ${fontStack}`;
        const stTextW = ctx.measureText(t.startGame).width;
        const groupStart = w * 0.5 - (22 + 10 + stTextW) * 0.5;
        drawPlayIcon(ctx, groupStart + 11, startRes.drawY + startH * 0.5, 22, '#451a03');
        ctx.fillStyle = '#451a03';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(t.startGame, groupStart + 32, startRes.drawY + startH * 0.5 + 1);
        ctx.restore();

        // Subtle cover control hint below Start button
        if (!isShort) {
          ctx.font = `700 ${isNarrow ? 12.5 : 13.5}px ${fontStack}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          strokeAndFillText(
            ctx,
            t.coverStartHint,
            w * 0.5,
            startY + startH + 13,
            '#fef3c7',
            'rgba(45, 18, 3, 0.9)',
            3.5,
            1.5,
          );
        }

        regions.push({
          id: 'btn_start',
          x: startX,
          y: startY,
          w: startW,
          h: startH,
          action: cb.onStartGame,
        });
      }

      // ----------------------------------------------------------------------
      // 5. IN-GAME SETTINGS MODAL
      // ----------------------------------------------------------------------
      if (s.isGameMenuOpen && s.status === 'PLAYING' && !s.isLeaderboardOpen) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.68)';
        ctx.fillRect(0, 0, w, h);

        const cardW = Math.min(376, w - 32);
        const cardH = 288;
        const cardX = (w - cardW) * 0.5;
        const cardY = (h - cardH) * 0.5;

        ctx.fillStyle = '#2e1b0e';
        roundedRectPath(ctx, cardX, cardY, cardW, cardH, 20);
        ctx.fill();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Title: Gear + Settings
        ctx.font = `900 24px ${fontStack}`;
        const headW = ctx.measureText(t.settings).width;
        const headX = w * 0.5 - (24 + 8 + headW) * 0.5;
        drawGearIcon(ctx, headX + 11, cardY + 38, 22, '#fcd34d');
        ctx.fillStyle = '#fcd34d';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(t.settings, headX + 30, cardY + 39);

        const innerPad = isNarrow ? 18 : 24;
        const innerW = cardW - innerPad * 2;
        const halfGap = 10;
        const halfW = (innerW - halfGap) * 0.5;
        const row1Y = cardY + 74;
        const toggleH = 54;
        const toggleFontPx = isNarrow ? 14 : 15;

        // Music Toggle
        const musicRes = drawTactileButton(ctx, cardX + innerPad, row1Y, halfW, toggleH, 12, {
          fill: s.isMusicMuted ? 'rgba(39, 39, 42, 0.92)' : 'rgba(120, 53, 15, 0.92)',
          hoverFill: s.isMusicMuted ? '#3f3f46' : '#92400e',
          border: s.isMusicMuted ? '#52525b' : 'rgba(245, 158, 11, 0.75)',
          borderWidth: 1.5,
          lipColor: '#1c0f06',
          lipHeight: 3,
          isHovered: hoveredIdRef.current === 'btn_music',
          isPressed: isRegionPressed('btn_music'),
        });
        const mTxt = s.isMusicMuted ? t.musicOff : t.musicOn;
        ctx.font = `700 ${toggleFontPx}px ${fontStack}`;
        const mW = ctx.measureText(mTxt).width;
        const mStart = cardX + innerPad + halfW * 0.5 - (18 + 6 + mW) * 0.5;
        drawSpeakerIcon(
          ctx,
          mStart + 9,
          musicRes.drawY + toggleH * 0.5,
          18,
          s.isMusicMuted,
          s.isMusicMuted ? '#d4d4d8' : '#fef3c7',
        );
        ctx.fillStyle = s.isMusicMuted ? '#d4d4d8' : '#fef3c7';
        ctx.textAlign = 'left';
        ctx.fillText(mTxt, mStart + 24, musicRes.drawY + toggleH * 0.5 + 1);
        regions.push({
          id: 'btn_music',
          x: cardX + innerPad,
          y: row1Y,
          w: halfW,
          h: toggleH,
          action: cb.onToggleMusic,
        });

        // SFX Toggle
        const sfxX = cardX + innerPad + halfW + halfGap;
        const sfxRes = drawTactileButton(ctx, sfxX, row1Y, halfW, toggleH, 12, {
          fill: s.isSfxMuted ? 'rgba(39, 39, 42, 0.92)' : 'rgba(120, 53, 15, 0.92)',
          hoverFill: s.isSfxMuted ? '#3f3f46' : '#92400e',
          border: s.isSfxMuted ? '#52525b' : 'rgba(245, 158, 11, 0.75)',
          borderWidth: 1.5,
          lipColor: '#1c0f06',
          lipHeight: 3,
          isHovered: hoveredIdRef.current === 'btn_sfx',
          isPressed: isRegionPressed('btn_sfx'),
        });
        const sTxt = s.isSfxMuted ? t.sfxOff : t.sfxOn;
        ctx.font = `700 ${toggleFontPx}px ${fontStack}`;
        const sW = ctx.measureText(sTxt).width;
        const sStart = sfxX + halfW * 0.5 - (18 + 6 + sW) * 0.5;
        drawSpeakerIcon(
          ctx,
          sStart + 9,
          sfxRes.drawY + toggleH * 0.5,
          18,
          s.isSfxMuted,
          s.isSfxMuted ? '#d4d4d8' : '#fef3c7',
        );
        ctx.fillStyle = s.isSfxMuted ? '#d4d4d8' : '#fef3c7';
        ctx.textAlign = 'left';
        ctx.fillText(sTxt, sStart + 24, sfxRes.drawY + toggleH * 0.5 + 1);
        regions.push({
          id: 'btn_sfx',
          x: sfxX,
          y: row1Y,
          w: halfW,
          h: toggleH,
          action: cb.onToggleSfx,
        });

        // Resume Game Button
        const row3Y = row1Y + toggleH + 16;
        const btnH = 54;
        const resBtn = drawTactileButton(ctx, cardX + innerPad, row3Y, innerW, btnH, btnH * 0.5, {
          fill: '#fbbf24',
          hoverFill: '#fcd34d',
          border: '#fef08a',
          borderWidth: 1.5,
          lipColor: '#92400e',
          lipHeight: 4,
          isHovered: hoveredIdRef.current === 'btn_resume',
          isPressed: isRegionPressed('btn_resume'),
        });
        ctx.font = `900 18px ${fontStack}`;
        const rTxtW = ctx.measureText(t.resumeGame).width;
        const rStart = w * 0.5 - (18 + 8 + rTxtW) * 0.5;
        drawPlayIcon(ctx, rStart + 9, resBtn.drawY + btnH * 0.5, 18, '#451a03');
        ctx.fillStyle = '#451a03';
        ctx.textAlign = 'left';
        ctx.fillText(t.resumeGame, rStart + 26, resBtn.drawY + btnH * 0.5 + 1);
        regions.push({
          id: 'btn_resume',
          x: cardX + innerPad,
          y: row3Y,
          w: innerW,
          h: btnH,
          action: cb.onResumeGame,
        });

        // Main Menu Button
        const row4Y = row3Y + btnH + 14;
        const quitH = 50;
        const quitRes = drawTactileButton(ctx, cardX + innerPad, row4Y, innerW, quitH, quitH * 0.5, {
          fill: '#27272a',
          hoverFill: '#3f3f46',
          border: '#52525b',
          borderWidth: 1.5,
          lipColor: '#18181b',
          lipHeight: 3,
          isHovered: hoveredIdRef.current === 'btn_quit',
          isPressed: isRegionPressed('btn_quit'),
        });
        ctx.font = `700 16px ${fontStack}`;
        const qTxtW = ctx.measureText(t.mainMenu).width;
        const qStart = w * 0.5 - (18 + 8 + qTxtW) * 0.5;
        drawHomeIcon(ctx, qStart + 9, quitRes.drawY + quitH * 0.5, 18, '#f4f4f5');
        ctx.fillStyle = '#f4f4f5';
        ctx.textAlign = 'left';
        ctx.fillText(t.mainMenu, qStart + 26, quitRes.drawY + quitH * 0.5 + 1);
        regions.push({
          id: 'btn_quit',
          x: cardX + innerPad,
          y: row4Y,
          w: innerW,
          h: quitH,
          action: cb.onQuitToMenu,
        });
      }

      // ----------------------------------------------------------------------
      // 6. GAME OVER OVERLAY (Wooden Farm Arcade Summary Card)
      // ----------------------------------------------------------------------
      if (s.status === 'GAME_OVER' && !s.isLeaderboardOpen) {
        const elapsed =
          gameOverStartRef.current !== null ? now - gameOverStartRef.current : 400;
        const enterT = Math.min(1, elapsed / 280);
        // Standard easeOutBack curve for crisp card pop-in
        const tm1 = enterT - 1;
        const easeOutBack = 1 + 2.5 * tm1 * tm1 * tm1 + 1.5 * tm1 * tm1;
        const popScale = 0.84 + 0.16 * easeOutBack;
        const overlayAlpha = Math.min(1, elapsed / 180);

        // Warm dark radial vignette backdrop so 3D farm subtly shows around edges
        const vigRad = Math.max(10, Math.hypot(w, h) * 0.65);
        const vigGrad = ctx.createRadialGradient(
          w * 0.5,
          h * 0.45,
          vigRad * 0.15,
          w * 0.5,
          h * 0.5,
          vigRad,
        );
        vigGrad.addColorStop(
          0,
          s.isNewRecord
            ? `rgba(46, 24, 6, ${0.72 * overlayAlpha})`
            : `rgba(38, 12, 8, ${0.72 * overlayAlpha})`,
        );
        vigGrad.addColorStop(1, `rgba(12, 5, 2, ${0.88 * overlayAlpha})`);
        ctx.fillStyle = vigGrad;
        ctx.fillRect(0, 0, w, h);

        const compact = h < 600 || isNarrow;
        const hasTopMedal = s.isNewRecord;
        const cardW = Math.min(420, w - 28);
        const padX = isNarrow ? 20 : 26;
        const innerW = cardW - padX * 2;
        const headerPadTop = hasTopMedal
          ? compact
            ? 42
            : 48
          : compact
            ? 24
            : 28;
        const scoreBoxH = compact ? 104 : 118;
        const statBoxH = compact ? 70 : 78;
        const primaryBtnH = compact ? 54 : 58;
        const secBtnH = compact ? 48 : 50;
        const cardH =
          headerPadTop +
          38 + // title
          26 + // subtitle pill
          16 +
          scoreBoxH +
          12 +
          statBoxH +
          18 +
          primaryBtnH +
          12 +
          secBtnH +
          22;

        const medalR = compact ? 30 : 34;
        const fitScale = Math.min(
          1,
          Math.max(0.62, (h - 32) / (cardH + (hasTopMedal ? medalR : 0) + 14)),
        );
        const finalScale = popScale * fitScale;
        const cardX = (w - cardW) * 0.5;
        const cardY = (h - cardH) * 0.5 + (hasTopMedal ? medalR * 0.35 : 0);
        const cardCx = w * 0.5;
        const cardCy = cardY + cardH * 0.5;

        ctx.save();
        ctx.globalAlpha = overlayAlpha;
        ctx.translate(cardCx, cardCy);
        ctx.scale(finalScale, finalScale);
        ctx.translate(-cardCx, -cardCy);

        // Card drop shadow / bottom lip
        ctx.fillStyle = '#140802';
        roundedRectPath(ctx, cardX, cardY + 7, cardW, cardH, 24);
        ctx.fill();

        // Main wooden card body
        const cardGrad = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
        cardGrad.addColorStop(0, '#3d2413');
        cardGrad.addColorStop(0.55, '#2b180b');
        cardGrad.addColorStop(1, '#1e1007');
        ctx.fillStyle = cardGrad;
        roundedRectPath(ctx, cardX, cardY, cardW, cardH, 24);
        ctx.fill();

        // Warm golden outer border + subtle inner highlight ring
        ctx.strokeStyle = s.isNewRecord ? '#facc15' : '#f59e0b';
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.strokeStyle = 'rgba(254, 240, 138, 0.16)';
        ctx.lineWidth = 1.5;
        roundedRectPath(ctx, cardX + 4, cardY + 4, cardW - 8, cardH - 8, 20);
        ctx.stroke();

        // Top Floating Medallion (Only shown for New Record Trophy; no bomb icon on standard Game Over)
        if (hasTopMedal) {
          const medalY = cardY;
          ctx.save();
          ctx.shadowColor = 'rgba(250, 204, 21, 0.75)';
          ctx.shadowBlur = 16 + Math.sin(now * 0.008) * 6;
          ctx.fillStyle = '#140802';
          ctx.beginPath();
          ctx.arc(cardCx, medalY + 4, medalR, 0, Math.PI * 2);
          ctx.fill();

          const medalGrad = ctx.createLinearGradient(
            cardCx,
            medalY - medalR,
            cardCx,
            medalY + medalR,
          );
          medalGrad.addColorStop(0, '#fef08a');
          medalGrad.addColorStop(0.5, '#fbbf24');
          medalGrad.addColorStop(1, '#d97706');
          ctx.fillStyle = medalGrad;
          ctx.beginPath();
          ctx.arc(cardCx, medalY, medalR, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = '#fef9c3';
          ctx.lineWidth = 3;
          ctx.stroke();

          drawTrophyIcon(ctx, cardCx, medalY + 1, medalR * 1.05, '#451a03');
          ctx.restore();
        }

        let curY = cardY + headerPadTop;

        // Title
        const title = s.isNewRecord ? t.gameOverNewRecordTitle : t.gameOverTitle;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.font = `900 ${compact ? 30 : 34}px ${fontStack}`;
        strokeAndFillText(
          ctx,
          title,
          cardCx,
          curY,
          s.isNewRecord ? '#fde047' : '#fef3c7',
          '#1c0b03',
          5.5,
          3,
        );
        curY += compact ? 38 : 42;

        // Subtitle Pill (e.g. "哎呀，砸到炸弹了！")
        ctx.font = `700 ${compact ? 12 : 13}px ${fontStack}`;
        const subText = t.gameOverSubtitle;
        const subPillW = Math.min(innerW, ctx.measureText(subText).width + 26);
        const subPillH = 24;
        ctx.fillStyle = s.isNewRecord
          ? 'rgba(250, 204, 21, 0.16)'
          : 'rgba(239, 68, 68, 0.2)';
        roundedRectPath(
          ctx,
          cardCx - subPillW * 0.5,
          curY,
          subPillW,
          subPillH,
          subPillH * 0.5,
        );
        ctx.fill();
        ctx.strokeStyle = s.isNewRecord
          ? 'rgba(250, 204, 21, 0.45)'
          : 'rgba(248, 113, 113, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = s.isNewRecord ? '#fde68a' : '#fecaca';
        ctx.textBaseline = 'middle';
        ctx.fillText(subText, cardCx, curY + subPillH * 0.5 + 0.5);
        curY += subPillH + 14;

        // Hero Score Showcase Box
        const scoreBoxX = cardX + padX;
        const scoreBoxGrad = ctx.createLinearGradient(
          scoreBoxX,
          curY,
          scoreBoxX,
          curY + scoreBoxH,
        );
        scoreBoxGrad.addColorStop(0, 'rgba(18, 8, 3, 0.85)');
        scoreBoxGrad.addColorStop(1, 'rgba(34, 16, 6, 0.78)');
        ctx.fillStyle = scoreBoxGrad;
        roundedRectPath(ctx, scoreBoxX, curY, innerW, scoreBoxH, 16);
        ctx.fill();
        ctx.strokeStyle = s.isNewRecord
          ? 'rgba(250, 204, 21, 0.7)'
          : 'rgba(245, 158, 11, 0.35)';
        ctx.lineWidth = s.isNewRecord ? 2 : 1.5;
        ctx.stroke();

        // Score Label
        ctx.font = `700 12px ${fontStack}`;
        ctx.fillStyle = 'rgba(253, 230, 138, 0.78)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(t.gameOverScoreLabel, cardCx, curY + 11);

        // Big Hero Score Value
        const scoreValFont = compact ? 40 : 46;
        ctx.font = `900 ${scoreValFont}px ${fontStack}`;
        ctx.textBaseline = 'middle';
        strokeAndFillText(
          ctx,
          String(s.score),
          cardCx,
          curY + scoreBoxH * 0.5 + 1,
          '#fde047',
          '#1c0b03',
          6,
          3.5,
        );

        // Bottom Best Score / New Record Pill inside Score Box
        if (s.isNewRecord) {
          ctx.font = `900 11px ${fontStack}`;
          const nrW = Math.max(82, ctx.measureText(t.gameOverNewRecordBadge).width + 20);
          const nrH = 20;
          const nrY = curY + scoreBoxH - nrH - 8;
          const nrGrad = ctx.createLinearGradient(
            cardCx - nrW * 0.5,
            nrY,
            cardCx + nrW * 0.5,
            nrY,
          );
          nrGrad.addColorStop(0, '#f59e0b');
          nrGrad.addColorStop(0.5, '#fde047');
          nrGrad.addColorStop(1, '#f97316');
          ctx.fillStyle = nrGrad;
          roundedRectPath(ctx, cardCx - nrW * 0.5, nrY, nrW, nrH, 10);
          ctx.fill();
          ctx.fillStyle = '#451a03';
          ctx.fillText(t.gameOverNewRecordBadge, cardCx, nrY + nrH * 0.5 + 0.5);
        } else {
          ctx.font = `700 12px ${fontStack}`;
          ctx.fillStyle = 'rgba(252, 211, 77, 0.72)';
          ctx.textBaseline = 'bottom';
          ctx.fillText(t.gameOverBestLabel(s.bestScore), cardCx, curY + scoreBoxH - 9);
        }
        curY += scoreBoxH + 12;

        // 2-Column Stat Cards (Hits & Best Combo)
        const statGap = 10;
        const statW = (innerW - statGap) * 0.5;
        const statCards = [
          {
            x: scoreBoxX,
            label: t.gameOverHitsLabel,
            value: String(s.hitCount),
            accent: '#86efac',
            icon: 'hits' as const,
          },
          {
            x: scoreBoxX + statW + statGap,
            label: t.gameOverMaxComboLabel,
            value: String(s.maxCombo),
            accent: '#fcd34d',
            icon: 'combo' as const,
          },
        ];

        for (const sc of statCards) {
          ctx.fillStyle = 'rgba(69, 26, 3, 0.52)';
          roundedRectPath(ctx, sc.x, curY, statW, statBoxH, 14);
          ctx.fill();
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.3)';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          // Small header with icon + label
          ctx.font = `700 11.5px ${fontStack}`;
          const lblW = ctx.measureText(sc.label).width;
          const lblStart = sc.x + statW * 0.5 - (14 + 5 + lblW) * 0.5;
          if (sc.icon === 'hits') {
            drawTargetHitIcon(ctx, lblStart + 7, curY + 19, 13, sc.accent);
          } else {
            drawFlameStarIcon(ctx, lblStart + 7, curY + 19, 14, sc.accent);
          }
          ctx.fillStyle = 'rgba(254, 243, 199, 0.85)';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(sc.label, lblStart + 18, curY + 20);

          // Stat Value
          ctx.textAlign = 'center';
          ctx.font = `900 ${compact ? 25 : 28}px ${fontStack}`;
          strokeAndFillText(
            ctx,
            sc.value,
            sc.x + statW * 0.5,
            curY + statBoxH * 0.65,
            sc.accent,
            '#1c0b03',
            4.5,
            2.5,
          );
        }
        curY += statBoxH + 18;

        // Primary CTA Button: Try Again (Farm Gold Tactile Button)
        const tryRes = drawTactileButton(
          ctx,
          scoreBoxX,
          curY,
          innerW,
          primaryBtnH,
          primaryBtnH * 0.5,
          {
            fill: '#fbbf24',
            hoverFill: '#fcd34d',
            border: '#fef08a',
            borderWidth: 2,
            lipColor: '#92400e',
            lipHeight: 5,
            isHovered: hoveredIdRef.current === 'btn_retry',
            isPressed: isRegionPressed('btn_retry'),
          },
        );
        ctx.font = `900 ${compact ? 20 : 21}px ${fontStack}`;
        const tryTxtW = ctx.measureText(t.tryAgain).width;
        const tryStart = cardCx - (21 + 8 + tryTxtW) * 0.5;
        drawRestartIcon(
          ctx,
          tryStart + 10.5,
          tryRes.drawY + primaryBtnH * 0.5,
          21,
          '#451a03',
        );
        ctx.fillStyle = '#451a03';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          t.tryAgain,
          tryStart + 29,
          tryRes.drawY + primaryBtnH * 0.5 + 1,
        );
        if (elapsed > 140) {
          regions.push({
            id: 'btn_retry',
            x: cardCx + (scoreBoxX - cardCx) * fitScale,
            y: cardCy + (curY - cardCy) * fitScale,
            w: innerW * fitScale,
            h: primaryBtnH * fitScale,
            action: cb.onRetryGame,
          });
        }
        curY += primaryBtnH + 12;

        // Secondary Row: Local Leaderboard + Main Menu (Equal 2-Column)
        const secW = (innerW - statGap) * 0.5;
        const lbRes = drawTactileButton(
          ctx,
          scoreBoxX,
          curY,
          secW,
          secBtnH,
          secBtnH * 0.5,
          {
            fill: 'rgba(120, 53, 15, 0.88)',
            hoverFill: '#92400e',
            border: 'rgba(251, 191, 36, 0.65)',
            borderWidth: 1.5,
            lipColor: '#1c0f06',
            lipHeight: 3,
            isHovered: hoveredIdRef.current === 'btn_go_lb',
            isPressed: isRegionPressed('btn_go_lb'),
          },
        );
        ctx.font = `800 ${isNarrow ? 15 : 16}px ${fontStack}`;
        const lbShortText = t.leaderboardBtn;
        const ltW = ctx.measureText(lbShortText).width;
        const lStart = scoreBoxX + secW * 0.5 - (17 + 6 + ltW) * 0.5;
        drawTrophyIcon(ctx, lStart + 8.5, lbRes.drawY + secBtnH * 0.5, 17, '#fde047');
        ctx.fillStyle = '#fef3c7';
        ctx.textAlign = 'left';
        ctx.fillText(lbShortText, lStart + 23, lbRes.drawY + secBtnH * 0.5 + 1);
        if (elapsed > 140) {
          regions.push({
            id: 'btn_go_lb',
            x: cardCx + (scoreBoxX - cardCx) * fitScale,
            y: cardCy + (curY - cardCy) * fitScale,
            w: secW * fitScale,
            h: secBtnH * fitScale,
            action: cb.onOpenLeaderboard,
          });
        }

        const mmX = scoreBoxX + secW + statGap;
        const mmRes = drawTactileButton(ctx, mmX, curY, secW, secBtnH, secBtnH * 0.5, {
          fill: '#27272a',
          hoverFill: '#3f3f46',
          border: '#52525b',
          borderWidth: 1.5,
          lipColor: '#18181b',
          lipHeight: 3,
          isHovered: hoveredIdRef.current === 'btn_go_mm',
          isPressed: isRegionPressed('btn_go_mm'),
        });
        ctx.font = `700 ${isNarrow ? 15 : 16}px ${fontStack}`;
        const mmTxtW = ctx.measureText(t.mainMenu).width;
        const mmStart = mmX + secW * 0.5 - (17 + 6 + mmTxtW) * 0.5;
        drawHomeIcon(ctx, mmStart + 8.5, mmRes.drawY + secBtnH * 0.5, 17, '#f4f4f5');
        ctx.fillStyle = '#f4f4f5';
        ctx.textAlign = 'left';
        ctx.fillText(t.mainMenu, mmStart + 23, mmRes.drawY + secBtnH * 0.5 + 1);
        if (elapsed > 140) {
          regions.push({
            id: 'btn_go_mm',
            x: cardCx + (mmX - cardCx) * fitScale,
            y: cardCy + (curY - cardCy) * fitScale,
            w: secW * fitScale,
            h: secBtnH * fitScale,
            action: cb.onQuitToMenu,
          });
        }

        ctx.restore();
      }

      // ----------------------------------------------------------------------
      // 7. LOCAL LEADERBOARD MODAL
      // ----------------------------------------------------------------------
      if (s.isLeaderboardOpen) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
        ctx.fillRect(0, 0, w, h);

        const cardW = Math.min(430, w - 28);
        const cardH = Math.min(Math.floor(h * 0.84), 560);
        const cardX = (w - cardW) * 0.5;
        const cardY = (h - cardH) * 0.5;

        ctx.fillStyle = '#2e1b0e';
        roundedRectPath(ctx, cardX, cardY, cardW, cardH, 20);
        ctx.fill();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Modal Header
        ctx.font = `900 22px ${fontStack}`;
        const hW = ctx.measureText(t.leaderboardTitle).width;
        const hStart = w * 0.5 - (24 + 8 + hW) * 0.5;
        drawTrophyIcon(ctx, hStart + 12, cardY + 34, 24, '#fde047');
        ctx.fillStyle = '#fde047';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(t.leaderboardTitle, hStart + 32, cardY + 35);

        const footerH = s.leaderboard.length > 0 ? 124 : 74;
        const listX = cardX + 20;
        const listY = cardY + 62;
        const listW = cardW - 40;
        const listH = Math.max(80, cardH - 62 - footerH - 12);
        lbViewportRef.current = {x: listX, y: listY, w: listW, h: listH};

        ctx.save();
        roundedRectPath(ctx, listX, listY, listW, listH, 12);
        ctx.clip();

        if (s.leaderboard.length === 0) {
          lbMaxScrollRef.current = 0;
          lbScrollRef.current = 0;
          ctx.fillStyle = 'rgba(69, 26, 3, 0.58)';
          roundedRectPath(ctx, listX, listY, listW, Math.min(120, listH), 12);
          ctx.fill();
          ctx.strokeStyle = 'rgba(146, 64, 14, 0.7)';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = 'rgba(253, 230, 138, 0.85)';
          ctx.font = `600 14px ${fontStack}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const eLines = wrapTextLines(ctx, t.leaderboardEmpty, listW - 32);
          const eStartY = listY + Math.min(120, listH) * 0.5 - (eLines.length - 1) * 10;
          for (let i = 0; i < eLines.length; i++) {
            ctx.fillText(eLines[i], listX + listW * 0.5, eStartY + i * 20);
          }
        } else {
          const itemH = 56;
          const itemGap = 8;
          const totalListH =
            s.leaderboard.length * itemH +
            Math.max(0, s.leaderboard.length - 1) * itemGap;
          lbMaxScrollRef.current = Math.max(0, totalListH - listH);
          lbScrollRef.current = Math.max(
            0,
            Math.min(lbMaxScrollRef.current, lbScrollRef.current),
          );

          const hasBar = lbMaxScrollRef.current > 0;
          const rowW = hasBar ? listW - 10 : listW;

          for (let idx = 0; idx < s.leaderboard.length; idx++) {
            const entry = s.leaderboard[idx];
            const iy = listY + idx * (itemH + itemGap) - lbScrollRef.current;
            if (iy + itemH < listY || iy > listY + listH) continue;

            const isLatest = entry.id === s.lastRunId;
            ctx.fillStyle = isLatest
              ? 'rgba(245, 158, 11, 0.25)'
              : 'rgba(69, 26, 3, 0.72)';
            roundedRectPath(ctx, listX, iy, rowW, itemH, 12);
            ctx.fill();
            ctx.strokeStyle = isLatest ? '#fde047' : 'rgba(146, 64, 14, 0.7)';
            ctx.lineWidth = isLatest ? 2 : 1.2;
            ctx.stroke();

            // Rank badge
            const badgeX = listX + 12;
            const badgeY = iy + (itemH - 28) * 0.5;
            ctx.fillStyle =
              idx === 0
                ? '#facc15'
                : idx === 1
                  ? '#e2e8f0'
                  : idx === 2
                    ? '#d97706'
                    : 'rgba(69, 26, 3, 0.9)';
            roundedRectPath(ctx, badgeX, badgeY, 28, 28, 8);
            ctx.fill();
            ctx.strokeStyle =
              idx === 0
                ? '#fef08a'
                : idx === 1
                  ? '#ffffff'
                  : idx === 2
                    ? '#fcd34d'
                    : '#b45309';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            ctx.fillStyle =
              idx === 0
                ? '#451a03'
                : idx === 1
                  ? '#0f172a'
                  : idx === 2
                    ? '#fffbeb'
                    : '#fde68a';
            ctx.font = `900 12px ${fontStack}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(idx + 1), badgeX + 14, badgeY + 14.5);

            // Right score
            ctx.textAlign = 'right';
            ctx.font = `700 12px ${fontStack}`;
            const unitW = ctx.measureText(t.leaderboardScoreUnit).width;
            ctx.fillStyle = 'rgba(253, 230, 138, 0.85)';
            ctx.fillText(t.leaderboardScoreUnit, listX + rowW - 12, iy + itemH * 0.5 + 1);
            ctx.font = `900 18px ${fontStack}`;
            ctx.fillStyle = '#fde047';
            ctx.fillText(
              String(entry.score),
              listX + rowW - 16 - unitW,
              iy + itemH * 0.5 + 0.5,
            );

            // Left stats & date
            const textLeft = badgeX + 38;
            const statsTxt = t.leaderboardStats(entry.hits, entry.maxCombo);
            ctx.textAlign = 'left';
            ctx.font = `700 12px ${fontStack}`;
            ctx.fillStyle = '#fef3c7';
            ctx.fillText(statsTxt, textLeft, iy + 20);

            if (isLatest) {
              const stW = ctx.measureText(statsTxt).width;
              const tagX = textLeft + stW + 6;
              ctx.font = `900 10px ${fontStack}`;
              const tagW = ctx.measureText(t.leaderboardNewTag).width + 10;
              if (tagX + tagW < listX + rowW - 85) {
                ctx.fillStyle = '#facc15';
                roundedRectPath(ctx, tagX, iy + 11, tagW, 16, 4);
                ctx.fill();
                ctx.fillStyle = '#451a03';
                ctx.textAlign = 'center';
                ctx.fillText(t.leaderboardNewTag, tagX + tagW * 0.5, iy + 19.5);
              }
            }

            ctx.textAlign = 'left';
            ctx.font = `500 11px ${fontStack}`;
            ctx.fillStyle = 'rgba(252, 211, 77, 0.65)';
            ctx.fillText(formatRunDate(entry.date), textLeft, iy + 39);
          }

          if (hasBar) {
            const barTrackX = listX + listW - 5;
            const thumbH = Math.max(
              24,
              (listH / totalListH) * listH,
            );
            const thumbY =
              listY +
              (lbScrollRef.current / Math.max(1, lbMaxScrollRef.current)) *
                (listH - thumbH);
            ctx.fillStyle = 'rgba(255,255,255,0.12)';
            roundedRectPath(ctx, barTrackX, listY, 4, listH, 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(251, 191, 36, 0.75)';
            roundedRectPath(ctx, barTrackX, thumbY, 4, thumbH, 2);
            ctx.fill();
          }
        }
        ctx.restore();

        // Modal Footer Buttons
        const footY = listY + listH + 12;
        const closeBtnH = 52;
        const closeRes = drawTactileButton(ctx, listX, footY, listW, closeBtnH, closeBtnH * 0.5, {
          fill: '#fbbf24',
          hoverFill: '#fcd34d',
          border: '#fef08a',
          borderWidth: 1.5,
          lipColor: '#92400e',
          lipHeight: 4,
          isHovered: hoveredIdRef.current === 'btn_lb_close',
          isPressed: isRegionPressed('btn_lb_close'),
        });
        ctx.fillStyle = '#451a03';
        ctx.font = `900 18px ${fontStack}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(t.closeLabel, w * 0.5, closeRes.drawY + closeBtnH * 0.5);
        regions.push({
          id: 'btn_lb_close',
          x: listX,
          y: footY,
          w: listW,
          h: closeBtnH,
          action: cb.onCloseLeaderboard,
        });

        if (s.leaderboard.length > 0) {
          const clrY = footY + 60;
          const clrBtnH = 44;
          const clrRes = drawTactileButton(ctx, listX, clrY, listW, clrBtnH, clrBtnH * 0.5, {
            fill: s.confirmClearLb ? '#b91c1c' : 'rgba(24, 24, 27, 0.85)',
            hoverFill: s.confirmClearLb ? '#dc2626' : '#27272a',
            border: s.confirmClearLb ? '#f87171' : '#3f3f46',
            borderWidth: 1.5,
            lipColor: '#09090b',
            lipHeight: 2,
            isHovered: hoveredIdRef.current === 'btn_lb_clear',
            isPressed: isRegionPressed('btn_lb_clear'),
          });
          ctx.fillStyle = s.confirmClearLb ? '#ffffff' : '#d4d4d8';
          ctx.font = `700 14px ${fontStack}`;
          ctx.textAlign = 'center';
          ctx.fillText(
            s.confirmClearLb ? t.leaderboardConfirmClear : t.leaderboardClear,
            w * 0.5,
            clrRes.drawY + clrBtnH * 0.5,
          );
          regions.push({
            id: 'btn_lb_clear',
            x: listX,
            y: clrY,
            w: listW,
            h: clrBtnH,
            action: cb.onClearLeaderboard,
          });
        }
      }

      // ----------------------------------------------------------------------
      // 8. LOADING SCREEN (Topmost layer until fade finishes)
      // ----------------------------------------------------------------------
      if (s.isLoading) {
        let loadAlpha = 1;
        if (s.loadingFading && loadFadeStartRef.current !== null) {
          const fe = now - loadFadeStartRef.current;
          loadAlpha = Math.max(0, 1 - fe / 350);
        }

        ctx.save();
        ctx.globalAlpha = loadAlpha;

        const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
        skyGrad.addColorStop(0, '#38bdf8');
        skyGrad.addColorStop(0.5, '#bae6fd');
        skyGrad.addColorStop(1, '#15803d');
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, h);

        const blockW = Math.min(360, w - 48);
        const cx = w * 0.5;
        const cy = h * 0.5;
        const bounceOffset = Math.abs(Math.sin(now * 0.0055)) * -12;

        // Rotating sunburst + Cute Mole & Mallet Emblem Badge
        const emblemY = cy - 92 + bounceOffset;
        ctx.save();
        ctx.globalAlpha = 0.25;
        drawSunburstRays(ctx, cx, emblemY, 108, 36, 10, now * 0.0005, '#fef08a');
        ctx.restore();

        const boxSize = 104;
        const bx = cx - boxSize * 0.5;
        const by = cy - 144 + bounceOffset;
        ctx.fillStyle = '#2d1203';
        roundedRectPath(ctx, bx, by + 8, boxSize, boxSize, 26);
        ctx.fill();
        ctx.fillStyle = '#4b2309';
        roundedRectPath(ctx, bx, by, boxSize, boxSize, 26);
        ctx.fill();
        ctx.strokeStyle = '#fcd34d';
        ctx.lineWidth = 4;
        ctx.stroke();

        drawCartoonMoleEmblem(ctx, cx - 8, by + boxSize * 0.52, 64);
        drawMalletIcon(ctx, cx + 22, by + boxSize * 0.4, 40, 0.42);

        // Title
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `900 ${isNarrow ? 40 : 48}px ${fontStack}`;
        strokeAndFillText(ctx, t.title, cx, cy + 12, '#fcd34d', '#451a03', 8, 5);

        // Progress Bar
        const pBarX = cx - blockW * 0.5;
        const pBarY = cy + 64;
        const pBarH = 20;
        ctx.fillStyle = 'rgba(69, 26, 3, 0.85)';
        roundedRectPath(ctx, pBarX, pBarY + 3, blockW, pBarH, 10);
        ctx.fill();
        ctx.fillStyle = 'rgba(69, 26, 3, 0.92)';
        roundedRectPath(ctx, pBarX, pBarY, blockW, pBarH, 10);
        ctx.fill();
        ctx.strokeStyle = '#451a03';
        ctx.lineWidth = 2;
        ctx.stroke();

        const pct = Math.max(0, Math.min(1, s.loadProgress / 100));
        const fillW = Math.max(10, (blockW - 6) * pct);
        const pGrad = ctx.createLinearGradient(pBarX + 3, pBarY, pBarX + blockW - 3, pBarY);
        pGrad.addColorStop(0, '#fbbf24');
        pGrad.addColorStop(0.5, '#fde047');
        pGrad.addColorStop(1, '#a3e635');
        ctx.fillStyle = pGrad;
        roundedRectPath(ctx, pBarX + 3, pBarY + 3, fillW, pBarH - 6, 7);
        ctx.fill();

        // Status label & percentage
        ctx.font = `900 ${isNarrow ? 12 : 13}px ${fontStack}`;
        ctx.textAlign = 'left';
        strokeAndFillText(
          ctx,
          s.loadLabel,
          pBarX + 4,
          pBarY + pBarH + 18,
          '#fef3c7',
          '#451a03',
          3,
          1,
        );
        ctx.textAlign = 'right';
        strokeAndFillText(
          ctx,
          `${Math.round(s.loadProgress)}%`,
          pBarX + blockW - 4,
          pBarY + pBarH + 18,
          '#fde047',
          '#451a03',
          3,
          1,
        );

        ctx.restore();
      }

      hitRegionsRef.current = regions;
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [comboRatioRef, sharedInputRef]);

  const blockingCanvasPointer =
    uiState.isLoading ||
    uiState.status !== 'PLAYING' ||
    uiState.isGameMenuOpen ||
    uiState.isLeaderboardOpen;

  return (
    <canvas
      ref={canvasRef}
      data-testid="canvas-ui"
      onPointerDown={(e) => {
        if (!blockingCanvasPointer) return;
        const rect = e.currentTarget.getBoundingClientRect();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        handlePointerDownInternal(
          e.clientX - rect.left,
          e.clientY - rect.top,
          e.pointerId,
        );
      }}
      onPointerMove={(e) => {
        if (!blockingCanvasPointer) return;
        const rect = e.currentTarget.getBoundingClientRect();
        handlePointerMoveInternal(
          e.clientX - rect.left,
          e.clientY - rect.top,
          e.pointerId,
        );
      }}
      onPointerUp={(e) => {
        if (!blockingCanvasPointer) return;
        const rect = e.currentTarget.getBoundingClientRect();
        handlePointerUpInternal(
          e.clientX - rect.left,
          e.clientY - rect.top,
          e.pointerId,
        );
      }}
      onPointerCancel={(e) => {
        if (!blockingCanvasPointer) return;
        const rect = e.currentTarget.getBoundingClientRect();
        handlePointerUpInternal(
          e.clientX - rect.left,
          e.clientY - rect.top,
          e.pointerId,
        );
      }}
      onWheel={(e) => {
        if (!uiState.isLeaderboardOpen) return;
        lbScrollRef.current = Math.max(
          0,
          Math.min(lbMaxScrollRef.current, lbScrollRef.current + e.deltaY),
        );
      }}
      className={`fixed inset-0 w-full h-full z-30 select-none touch-none ${
        blockingCanvasPointer ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    />
  );
}
