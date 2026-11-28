// tslint:disable
/* eslint-disable */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  CanvasUI,
  type CanvasUICallbacks,
  type CanvasUIHandle,
  type CanvasUIState,
  type LeaderboardEntry,
} from './CanvasUI';
import {getConfig, TOTAL_LEVELS} from './constants';
import {Game} from './Game';
import {
  getInitialLanguage,
  type Language,
  saveLanguage,
  TRANSLATIONS,
} from './i18n';
import {createInitialInputSnapshot, type InputSnapshot} from './input';
import type {FeedbackPopup} from './types';
import {gameAudio} from './utils';
import BackgroundMusic from './utils/BackgroundMusic';
import {GameState, useIsMobile} from './utils/helper';
import {
  initTapTapLifecycle,
  loadTapCloudBestScore,
  openTapLeaderboard,
  saveTapCloudBestScore,
  shareTapGame,
  submitTapLeaderboardScore,
  vibrateTapLong,
  vibrateTapShort,
} from './utils/taptap';

const BEST_SCORE_STORAGE_KEY = 'meadow_mole_best_score_v1';
const LEADERBOARD_STORAGE_KEY = 'meadow_mole_leaderboard_v1';
const MAX_LEADERBOARD_ENTRIES = 10;

function readBestScore(): number {
  try {
    const raw = localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeBestScore(score: number): void {
  try {
    localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(score));
  } catch {
    // Ignore storage errors in restricted iframes.
  }
}

function readLeaderboard(): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(LEADERBOARD_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is LeaderboardEntry =>
          item !== null &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.score === 'number' &&
          Number.isFinite(item.score),
      )
      .map((item) => ({
        id: item.id,
        score: item.score,
        hits: typeof item.hits === 'number' ? item.hits : 0,
        maxCombo: typeof item.maxCombo === 'number' ? item.maxCombo : 0,
        date: typeof item.date === 'number' ? item.date : Date.now(),
      }))
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.maxCombo - a.maxCombo ||
          b.hits - a.hits ||
          b.date - a.date,
      )
      .slice(0, MAX_LEADERBOARD_ENTRIES);
  } catch {
    return [];
  }
}

function writeLeaderboard(entries: LeaderboardEntry[]): void {
  try {
    localStorage.setItem(LEADERBOARD_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage errors in restricted iframes.
  }
}

export default function App() {
  const exitChat = useCallback(async (_payload: Record<string, unknown>) => {}, []);
  const isMobile = useIsMobile();
  const sharedInputRef = useRef<InputSnapshot>(createInitialInputSnapshot());
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasUiRef = useRef<CanvasUIHandle>(null);
  const capturedHudPointersRef = useRef<Set<number>>(new Set());

  const [lang, setLang] = useState<Language>(getInitialLanguage);
  const t = TRANSLATIONS[lang];
  const tRef = useRef(t);
  tRef.current = t;

  const toggleLanguage = useCallback(() => {
    gameAudio.playCrispClick();
    setLang((prev) => {
      const next: Language = prev === 'en' ? 'zh' : 'en';
      saveLanguage(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = t.title;
      document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    }
  }, [lang, t.title]);

  // Load Google Fonts dynamically for crisp 3D-cartoon English & Chinese arcade typography.
  useEffect(() => {
    const id = 'meadow-mole-fonts';
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href =
      'https://fonts.googleapis.com/css2?family=Fredoka:wght@500;700&family=Noto+Sans+SC:wght@500;700;900&display=swap';
    document.head.appendChild(link);
  }, []);

  const [isLoading, setIsLoading] = useState(true);
  const isLoadingRef = useRef(true);
  isLoadingRef.current = isLoading;

  const startLevel = 1;
  const startScore = 0;
  const autoStartPending = false;

  const levelStartScoreRef = useRef(startScore);
  const prevLevelRef = useRef(startLevel);
  const runWonRef = useRef(false);

  const [gameState, setGameState] = useState<GameState>({
    status: 'START',
    score: startScore,
    level: startLevel,
    combo: 0,
    maxCombo: 0,
    hitCount: 0,
  });

  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;

  const runInitialBestRef = useRef<number>(readBestScore());
  const newRecordTriggeredRef = useRef(false);
  const runRecordedRef = useRef(false);
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [showNewRecordPopup, setShowNewRecordPopup] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() =>
    readLeaderboard(),
  );
  const [cloudBestScore, setCloudBestScore] = useState<number>(0);
  const [lastRunId, setLastRunId] = useState<string | null>(null);
  const [isLeaderboardOpen, setIsLeaderboardOpen] = useState(false);
  const [confirmClearLb, setConfirmClearLb] = useState(false);

  const [loadingFading, setLoadingFading] = useState(false);
  const [loadProgress, setLoadProgress] = useState(10);
  const [loadLabel, setLoadLabel] = useState(
    () => TRANSLATIONS[getInitialLanguage()].loadingPrepare,
  );
  const fontsReadyRef = useRef(false);
  const audioReadyRef = useRef(false);
  const sceneReadyRef = useRef(false);

  const [gameKey] = useState(0);
  const [runToken, setRunToken] = useState(0);
  const [isGameMenuOpen, setIsGameMenuOpen] = useState(false);
  const [isMusicMuted, setIsMusicMuted] = useState(false);
  const [isSfxMuted, setIsSfxMuted] = useState(false);
  const comboRatioRef = useRef<number>(0);

  const tryFinishLoading = useCallback(() => {
    if (
      !fontsReadyRef.current ||
      !audioReadyRef.current ||
      !sceneReadyRef.current
    ) {
      return;
    }
    setLoadProgress(100);
    setLoadLabel(tRef.current.loadingReady);
  }, []);

  const isLoadComplete = loadProgress >= 100;
  useEffect(() => {
    if (!isLoadComplete) return;
    const tFade = window.setTimeout(() => setLoadingFading(true), 180);
    const tDone = window.setTimeout(() => setIsLoading(false), 520);
    return () => {
      window.clearTimeout(tFade);
      window.clearTimeout(tDone);
    };
  }, [isLoadComplete]);

  // Preload Fonts & Background Music in parallel with 3D Scene / Shader compilation
  useEffect(() => {
    let cancelled = false;
    setLoadProgress((p) => Math.max(p, 18));
    setLoadLabel(tRef.current.loadingFontsAudio);

    const fontsPromise =
      typeof document !== 'undefined' && document.fonts?.ready
        ? Promise.race([
            document.fonts.ready,
            new Promise<void>((r) => window.setTimeout(r, 1200)),
          ])
        : Promise.resolve();

    fontsPromise.then(() => {
      if (cancelled) return;
      fontsReadyRef.current = true;
      setLoadProgress((p) => Math.max(p, 35));
      tryFinishLoading();
    });

    const musicUrl = getConfig('backgroundMusicUrl');
    const audioPromise = new Promise<void>((resolve) => {
      if (!musicUrl) {
        resolve();
        return;
      }
      const tid = window.setTimeout(resolve, 1800);
      const audio = new Audio();
      const finish = () => {
        window.clearTimeout(tid);
        audio.removeEventListener('canplaythrough', finish);
        audio.removeEventListener('loadeddata', finish);
        audio.removeEventListener('error', finish);
        resolve();
      };
      audio.preload = 'auto';
      audio.addEventListener('canplaythrough', finish, {once: true});
      audio.addEventListener('loadeddata', finish, {once: true});
      audio.addEventListener('error', finish, {once: true});
      audio.src = musicUrl;
      audio.load();
    });

    audioPromise.then(() => {
      if (cancelled) return;
      audioReadyRef.current = true;
      setLoadProgress((p) => Math.max(p, 55));
      tryFinishLoading();
    });

    // Safety ceiling so initial loading never blocks indefinitely
    const maxTimeout = window.setTimeout(() => {
      if (cancelled) return;
      fontsReadyRef.current = true;
      audioReadyRef.current = true;
      sceneReadyRef.current = true;
      tryFinishLoading();
    }, 5500);

    return () => {
      cancelled = true;
      window.clearTimeout(maxTimeout);
    };
  }, [tryFinishLoading]);

  const handlePrewarmProgress = useCallback((progress: number, label: string) => {
    if (!isLoadingRef.current) return;
    setLoadProgress((prev) => Math.max(prev, progress));
    setLoadLabel(label);
  }, []);

  const handleSceneReady = useCallback(() => {
    if (!isLoadingRef.current) return;
    sceneReadyRef.current = true;
    setLoadProgress((p) => Math.max(p, 95));
    tryFinishLoading();
  }, [tryFinishLoading]);

  // TapTap Minigame / H5 lifecycle, share sceneParam, and cloud save sync
  useEffect(() => {
    const cleanup = initTapTapLifecycle({
      onHide: () => {
        if (gameStateRef.current.status === 'PLAYING') {
          setIsGameMenuOpen(true);
        }
      },
    });
    loadTapCloudBestScore().then((cloudBest) => {
      if (cloudBest && cloudBest > 0) {
        setCloudBestScore(cloudBest);
        if (cloudBest > readBestScore()) {
          writeBestScore(cloudBest);
        }
      }
    });
    return cleanup;
  }, []);

  useEffect(() => {
    gameAudio.setVolume(getConfig('defaultSfxVolume'));
  }, []);

  useEffect(() => {
    if (gameState.level !== prevLevelRef.current) {
      prevLevelRef.current = gameState.level;
      levelStartScoreRef.current = gameStateRef.current.score;
    }
  }, [gameState.level]);

  // Silently persist best score & trigger eye-catching in-game popup when beating a prior record
  useEffect(() => {
    const storedBest = readBestScore();
    if (gameState.score > storedBest) {
      writeBestScore(gameState.score);
    }
    if (
      gameState.status === 'PLAYING' &&
      runInitialBestRef.current > 0 &&
      gameState.score > runInitialBestRef.current &&
      !newRecordTriggeredRef.current
    ) {
      newRecordTriggeredRef.current = true;
      setIsNewRecord(true);
      setShowNewRecordPopup(true);
      gameAudio.playNewRecordFanfare();
      vibrateTapShort('heavy');
    }
  }, [gameState.score, gameState.status]);

  useEffect(() => {
    if (!showNewRecordPopup) return;
    const tid = window.setTimeout(() => setShowNewRecordPopup(false), 2600);
    return () => window.clearTimeout(tid);
  }, [showNewRecordPopup]);

  useEffect(() => {
    if (gameState.status === 'VICTORY') {
      runWonRef.current = true;
    }
  }, [gameState.status]);

  // Win / Lose audio stingers & local leaderboard recording
  useEffect(() => {
    if (gameState.status === 'GAME_OVER') {
      gameAudio.playDefeatMotif();
      if (!runRecordedRef.current) {
        runRecordedRef.current = true;
        const snapshot = gameStateRef.current;
        submitTapLeaderboardScore(snapshot.score);
        if (snapshot.score > runInitialBestRef.current && snapshot.score > 0) {
          setCloudBestScore((prev) => Math.max(prev, snapshot.score));
          saveTapCloudBestScore(snapshot.score);
        }
        const entry: LeaderboardEntry = {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          score: snapshot.score,
          hits: snapshot.hitCount ?? 0,
          maxCombo: snapshot.maxCombo ?? 0,
          date: Date.now(),
        };
        setLastRunId(entry.id);
        setLeaderboard((prev) => {
          const next = [...prev, entry]
            .sort(
              (a, b) =>
                b.score - a.score ||
                b.maxCombo - a.maxCombo ||
                b.hits - a.hits ||
                b.date - a.date,
            )
            .slice(0, MAX_LEADERBOARD_ENTRIES);
          writeLeaderboard(next);
          return next;
        });
      }
    } else if (gameState.status === 'VICTORY') {
      gameAudio.playVictoryFanfare();
    }
  }, [gameState.status]);

  useEffect(() => {
    const canHandleBackKey = ['PLAYING', 'PAUSED'].includes(gameState.status);
    (window as unknown as Record<string, unknown>).canHandleBackKey =
      canHandleBackKey;
  }, [gameState.status]);

  // --- Game Init / Run Control ---
  const startRun = useCallback(
    (level: number, score: number) => {
      const clampedLevel = Math.min(Math.max(1, level), TOTAL_LEVELS);
      levelStartScoreRef.current = score;
      prevLevelRef.current = clampedLevel;
      runWonRef.current = false;
      runInitialBestRef.current = readBestScore();
      newRecordTriggeredRef.current = false;
      runRecordedRef.current = false;
      setIsNewRecord(false);
      setShowNewRecordPopup(false);
      setIsGameMenuOpen(false);
      setIsLeaderboardOpen(false);
      setConfirmClearLb(false);
      comboRatioRef.current = 0;
      Object.assign(sharedInputRef.current, createInitialInputSnapshot());
      setRunToken((prev) => prev + 1);
      setGameState({
        status: 'PLAYING',
        level: clampedLevel,
        score,
        combo: 0,
        maxCombo: 0,
        hitCount: 0,
      });
    },
    [],
  );

  const initGame = useCallback(() => {
    gameAudio.playConfirmSelect();
    startRun(1, 0);
  }, [startRun]);

  const resetGame = useCallback(() => {
    gameAudio.playConfirmSelect();
    startRun(1, 0);
  }, [startRun]);

  const handleQuitToMenu = useCallback(() => {
    gameAudio.playCrispClick();
    setIsGameMenuOpen(false);
    setIsLeaderboardOpen(false);
    setConfirmClearLb(false);
    setShowNewRecordPopup(false);
    runRecordedRef.current = false;
    comboRatioRef.current = 0;
    setGameState((prev) => ({
      ...prev,
      status: 'START',
      score: 0,
      combo: 0,
      maxCombo: 0,
      hitCount: 0,
    }));
  }, []);

  const handleToggleMenu = useCallback(() => {
    gameAudio.playCrispClick();
    setIsGameMenuOpen((menuOpen) => !menuOpen);
  }, []);

  // Keyboard shortcuts for Canvas UI screens (Start, Settings, Game Over, Leaderboard)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isLoading) return;
      if (isLeaderboardOpen) {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          gameAudio.playCrispClick();
          setConfirmClearLb(false);
          setIsLeaderboardOpen(false);
        }
        return;
      }
      if (isGameMenuOpen && gameState.status === 'PLAYING') {
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          gameAudio.playConfirmSelect();
          setIsGameMenuOpen(false);
        }
        return;
      }
      if (gameState.status === 'START' && !autoStartPending) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          initGame();
        }
      } else if (gameState.status === 'GAME_OVER') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          resetGame();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          handleQuitToMenu();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    autoStartPending,
    gameState.status,
    handleQuitToMenu,
    initGame,
    isGameMenuOpen,
    isLeaderboardOpen,
    isLoading,
    resetGame,
  ]);

  // Auto-start when ?autoplay is in the URL
  const hasAutoplayed = useRef(false);
  useEffect(() => {
    if (
      !hasAutoplayed.current &&
      new URLSearchParams(window.location.search).has('autoplay')
    ) {
      hasAutoplayed.current = true;
      initGame();
    }
  }, [initGame]);

  const isPaused = isGameMenuOpen;
  const isMusicPlaying =
    !isLoading &&
    ['START', 'PLAYING', 'PAUSED'].includes(gameState.status) &&
    !isPaused;

  const handleFeedbackPopup = useCallback((popup: Omit<FeedbackPopup, 'id'>) => {
    canvasUiRef.current?.pushFeedback(popup);
    if (popup.variant !== 'bomb') {
      vibrateTapShort(
        popup.variant === 'golden' || popup.variant === 'easter' ? 'medium' : 'light',
      );
    }
  }, []);

  const handleBombFlash = useCallback(() => {
    canvasUiRef.current?.triggerBombFlash();
    vibrateTapLong();
  }, []);

  const handleClearUiEffects = useCallback(() => {
    canvasUiRef.current?.clearEffects();
  }, []);

  const canvasUiState: CanvasUIState = useMemo(
    () => ({
      status: gameState.status,
      score: gameState.score,
      bestScore: Math.max(
        readBestScore(),
        cloudBestScore,
        gameState.score,
        leaderboard[0]?.score ?? 0,
      ),
      hasHistory:
        leaderboard.length > 0 || readBestScore() > 0 || cloudBestScore > 0,
      combo: gameState.combo ?? 0,
      maxCombo: gameState.maxCombo ?? 0,
      hitCount: gameState.hitCount ?? 0,
      maxComboMultiplier: getConfig('maxComboMultiplier'),
      isNewRecord,
      showNewRecordPopup,
      isLoading,
      loadingFading,
      loadProgress,
      loadLabel,
      autoStartPending,
      isGameMenuOpen,
      isLeaderboardOpen,
      leaderboard,
      lastRunId,
      confirmClearLb,
      isMusicMuted,
      isSfxMuted,
      lang,
      isMobile,
    }),
    [
      autoStartPending,
      confirmClearLb,
      gameState.combo,
      gameState.hitCount,
      gameState.maxCombo,
      gameState.score,
      gameState.status,
      isGameMenuOpen,
      isLeaderboardOpen,
      isLoading,
      isMobile,
      isMusicMuted,
      isNewRecord,
      isSfxMuted,
      lang,
      lastRunId,
      leaderboard,
      loadLabel,
      loadProgress,
      loadingFading,
      showNewRecordPopup,
    ],
  );

  const canvasUiCallbacks: CanvasUICallbacks = useMemo(
    () => ({
      onStartGame: initGame,
      onRetryGame: resetGame,
      onResumeGame: () => {
        gameAudio.playConfirmSelect();
        setIsGameMenuOpen(false);
      },
      onQuitToMenu: handleQuitToMenu,
      onOpenSettings: () => {
        gameAudio.playCrispClick();
        setIsGameMenuOpen(true);
      },
      onToggleMusic: () => {
        gameAudio.playCrispClick();
        setIsMusicMuted((m) => !m);
      },
      onToggleSfx: () => {
        const nextMuted = gameAudio.toggleMute();
        setIsSfxMuted(nextMuted);
        if (!nextMuted) gameAudio.playCrispClick();
      },
      onToggleLanguage: toggleLanguage,
      onOpenLeaderboard: () => {
        gameAudio.playCrispClick();
        if (openTapLeaderboard()) return;
        setConfirmClearLb(false);
        setIsLeaderboardOpen(true);
      },
      onShareGame: () => {
        gameAudio.playCrispClick();
        const best = Math.max(
          readBestScore(),
          cloudBestScore,
          gameStateRef.current.score,
        );
        shareTapGame(best);
      },
      onCloseLeaderboard: () => {
        gameAudio.playCrispClick();
        setConfirmClearLb(false);
        setIsLeaderboardOpen(false);
      },
      onClearLeaderboard: () => {
        gameAudio.playCrispClick();
        if (!confirmClearLb) {
          setConfirmClearLb(true);
        } else {
          setLeaderboard([]);
          setLastRunId(null);
          writeLeaderboard([]);
          writeBestScore(0);
          setConfirmClearLb(false);
        }
      },
    }),
    [confirmClearLb, handleQuitToMenu, initGame, resetGame, toggleLanguage],
  );

  // Capture-phase HUD hit interception during active PLAYING mode so tapping
  // Canvas-drawn HUD buttons (Settings, D-Pad, Whack) never whacks the 3D field behind them.
  const isActiveHudMode =
    !isLoading &&
    gameState.status === 'PLAYING' &&
    !isGameMenuOpen &&
    !isLeaderboardOpen;

  const toLocalCoords = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  return (
    <div
      ref={rootRef}
      style={{fontFamily: getConfig('fontFamily')}}
      onPointerDownCapture={(e) => {
        if (!isActiveHudMode || !canvasUiRef.current) return;
        const {x, y} = toLocalCoords(e);
        if (canvasUiRef.current.handlePointerDown(x, y, e.pointerId)) {
          capturedHudPointersRef.current.add(e.pointerId);
          e.stopPropagation();
        }
      }}
      onPointerMoveCapture={(e) => {
        if (!isActiveHudMode || !canvasUiRef.current) return;
        const {x, y} = toLocalCoords(e);
        canvasUiRef.current.handlePointerMove(x, y, e.pointerId);
        if (capturedHudPointersRef.current.has(e.pointerId)) {
          e.stopPropagation();
        }
      }}
      onPointerUpCapture={(e) => {
        if (!capturedHudPointersRef.current.has(e.pointerId)) return;
        capturedHudPointersRef.current.delete(e.pointerId);
        const {x, y} = toLocalCoords(e);
        canvasUiRef.current?.handlePointerUp(x, y, e.pointerId);
        e.stopPropagation();
      }}
      onPointerCancelCapture={(e) => {
        if (!capturedHudPointersRef.current.has(e.pointerId)) return;
        capturedHudPointersRef.current.delete(e.pointerId);
        const {x, y} = toLocalCoords(e);
        canvasUiRef.current?.handlePointerUp(x, y, e.pointerId);
        e.stopPropagation();
      }}
      className="fixed inset-0 overflow-hidden touch-none flex flex-col bg-sky-200 text-white select-none">
      <BackgroundMusic
        url={getConfig('backgroundMusicUrl')}
        isPlaying={isMusicPlaying}
        isMuted={isMusicMuted}
        volume={getConfig('defaultMusicVolume')}
      />

      {/* Full-Viewport 3D Scene Canvas */}
      <div className="flex-1 w-full min-h-0 relative overflow-hidden">
        <Game
          key={gameKey}
          lang={lang}
          runToken={runToken}
          gameState={gameState}
          setGameState={setGameState}
          exitChat={exitChat}
          gameStateRef={gameStateRef}
          externalInputRef={sharedInputRef}
          isPaused={isPaused}
          onToggleMenu={handleToggleMenu}
          comboRatioRef={comboRatioRef}
          onFeedbackPopup={handleFeedbackPopup}
          onBombFlash={handleBombFlash}
          onClearUiEffects={handleClearUiEffects}
          onPrewarmProgress={handlePrewarmProgress}
          onSceneReady={handleSceneReady}
        />
      </div>

      {/* Unified 2D Canvas UI Overlay (Loading, Start, HUD, Popups, Settings, Game Over, Leaderboard) */}
      <CanvasUI
        uiRef={canvasUiRef}
        uiState={canvasUiState}
        callbacks={canvasUiCallbacks}
        comboRatioRef={comboRatioRef}
        sharedInputRef={sharedInputRef}
      />
    </div>
  );
}
