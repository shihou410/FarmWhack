/**
 * TapTap Minigame / H5 runtime adapter.
 * Uses the global `tap` object injected by the TapTap runtime (no npm SDK package).
 */

export const TAPTAP_LEADERBOARD_ID = 'mgq2a1l5eezr7oc7o5';
export const TAPTAP_SHARE_TEMPLATE_ID = 'ST1795840758384GDXRNU24D';
const CLOUD_SAVE_NAME = 'farm_whack_save';
const CLOUD_SAVE_FILE = 'farm_whack_save.json';
const CLOUD_SAVE_MIN_INTERVAL_MS = 62_000;

interface TapCallbackResult {
  errMsg?: string;
  errno?: number;
}

interface TapShowRes {
  query?: {
    sceneParam?: string;
    [key: string]: unknown;
  };
}

interface TapArchiveItem {
  uuid: string;
  fileId: string;
  name: string;
  summary?: string;
  playtime?: number;
}

interface TapGlobal {
  env?: {
    USER_DATA_PATH?: string;
  };
  onShow?: (cb: (res?: TapShowRes) => void) => void;
  offShow?: (cb: (res?: TapShowRes) => void) => void;
  onHide?: (cb: () => void) => void;
  offHide?: (cb: () => void) => void;
  getEnterOptionsSync?: () => TapShowRes;
  vibrateShort?: (opts: {
    type?: 'heavy' | 'medium' | 'light';
    success?: () => void;
    fail?: (err: TapCallbackResult) => void;
  }) => void;
  vibrateLong?: (opts?: {
    success?: () => void;
    fail?: (err: TapCallbackResult) => void;
  }) => void;
  getLeaderboardManager?: () => {
    submitScores: (opts: {
      scores: Array<{leaderboardId: string; score: number}>;
      callback?: {
        onSuccess?: (res: unknown) => void;
        onFailure?: (code: number, msg: string) => void;
      };
    }) => void;
    openLeaderboard: (opts: {
      leaderboardId: string;
      collection?: 'public' | 'friends';
      callback?: {
        onSuccess?: () => void;
        onFailure?: (code: number, msg: string) => void;
      };
    }) => void;
  };
  getCloudSaveManager?: () => {
    getArchiveList: (opts: {
      success?: (res: {saves?: TapArchiveItem[]}) => void;
      fail?: (err: TapCallbackResult) => void;
    }) => void;
    getArchiveData: (opts: {
      archiveUUID: string;
      archiveFileId: string;
      targetFilePath: string;
      success?: (res: {filePath: string}) => void;
      fail?: (err: TapCallbackResult) => void;
    }) => void;
    createArchive: (opts: {
      archiveMetaData: {name: string; summary: string; playtime: number};
      archiveFilePath: string;
      success?: (res: {uuid: string}) => void;
      fail?: (err: TapCallbackResult) => void;
    }) => void;
    updateArchive: (opts: {
      archiveUUID: string;
      archiveMetaData: {name: string; summary: string; playtime: number};
      archiveFilePath: string;
      success?: () => void;
      fail?: (err: TapCallbackResult) => void;
    }) => void;
  };
  getFileSystemManager?: () => {
    writeFile: (opts: {
      filePath: string;
      data: string;
      encoding: 'utf8';
      success?: () => void;
      fail?: (err: TapCallbackResult) => void;
    }) => void;
    readFile: (opts: {
      filePath: string;
      encoding: 'utf8';
      success?: (res: {data: string}) => void;
      fail?: (err: TapCallbackResult) => void;
    }) => void;
  };
  showShareboard?: (opts: {
    templateId: string;
    sceneParam?: string;
    success?: () => void;
    fail?: (err: TapCallbackResult) => void;
  }) => void;
  setShareboardHidden?: (opts: {
    hidden: boolean;
    success?: () => void;
    fail?: (err: TapCallbackResult) => void;
  }) => void;
  onShareMessage?: (opts: {
    success?: (res: {channel?: string}) => void;
    fail?: (err: TapCallbackResult) => void;
  }) => void;
  offShareMessage?: () => void;
}

function getTap(): TapGlobal | null {
  if (typeof globalThis === 'undefined') return null;
  const g = globalThis as unknown as {tap?: TapGlobal};
  return g.tap && typeof g.tap === 'object' ? g.tap : null;
}

export function isTapTapEnv(): boolean {
  return getTap() !== null;
}

export interface TapLifecycleCallbacks {
  onShow?: (sceneParam?: string) => void;
  onHide?: () => void;
}

export function initTapTapLifecycle(callbacks: TapLifecycleCallbacks): () => void {
  const tapObj = getTap();
  if (!tapObj) return () => {};

  try {
    const enterOptions = tapObj.getEnterOptionsSync?.();
    const initialSceneParam = enterOptions?.query?.sceneParam;
    if (initialSceneParam) {
      callbacks.onShow?.(initialSceneParam);
    }
  } catch {
    // Ignore unsupported enter options calls.
  }

  const handleShow = (res?: TapShowRes) => {
    callbacks.onShow?.(res?.query?.sceneParam);
  };
  const handleHide = () => {
    callbacks.onHide?.();
  };

  try {
    tapObj.onShow?.(handleShow);
    tapObj.onHide?.(handleHide);
  } catch {
    // Ignore lifecycle registration errors.
  }

  try {
    tapObj.setShareboardHidden?.({hidden: false});
    tapObj.onShareMessage?.({
      success: (res) => {
        console.log('[TapTap] Share success:', res?.channel);
      },
      fail: (err) => {
        console.warn('[TapTap] Share failed:', err?.errMsg);
      },
    });
  } catch {
    // Ignore share setup errors.
  }

  return () => {
    try {
      tapObj.offShow?.(handleShow);
      tapObj.offHide?.(handleHide);
      tapObj.offShareMessage?.();
    } catch {
      // Ignore cleanup errors.
    }
  };
}

export function vibrateTapShort(type: 'light' | 'medium' | 'heavy' = 'light'): void {
  const tapObj = getTap();
  if (tapObj?.vibrateShort) {
    try {
      tapObj.vibrateShort({
        type,
        fail: () => {},
      });
    } catch {
      // Ignore vibration errors.
    }
    return;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(type === 'heavy' ? 30 : 15);
    } catch {
      // Ignore Web vibration errors.
    }
  }
}

export function vibrateTapLong(): void {
  const tapObj = getTap();
  if (tapObj?.vibrateLong) {
    try {
      tapObj.vibrateLong({
        fail: () => {},
      });
    } catch {
      // Ignore vibration errors.
    }
    return;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(320);
    } catch {
      // Ignore Web vibration errors.
    }
  }
}

export function submitTapLeaderboardScore(score: number): void {
  const tapObj = getTap();
  if (!tapObj?.getLeaderboardManager || !Number.isFinite(score) || score <= 0) return;
  try {
    const manager = tapObj.getLeaderboardManager();
    manager.submitScores({
      scores: [
        {
          leaderboardId: TAPTAP_LEADERBOARD_ID,
          score: Math.floor(score),
        },
      ],
      callback: {
        onSuccess: () => {},
        onFailure: (code, msg) => {
          console.warn('[TapTap] submitScores failed:', code, msg);
        },
      },
    });
  } catch (err) {
    console.warn('[TapTap] submitScores error:', err);
  }
}

export function openTapLeaderboard(): boolean {
  const tapObj = getTap();
  if (!tapObj?.getLeaderboardManager) return false;
  try {
    const manager = tapObj.getLeaderboardManager();
    manager.openLeaderboard({
      leaderboardId: TAPTAP_LEADERBOARD_ID,
      collection: 'public',
      callback: {
        onSuccess: () => {},
        onFailure: (code, msg) => {
          console.warn('[TapTap] openLeaderboard failed:', code, msg);
        },
      },
    });
    return true;
  } catch {
    return false;
  }
}

let cachedArchiveUUID: string | null = null;
let lastCloudSaveAt = 0;

export function loadTapCloudBestScore(): Promise<number | null> {
  const tapObj = getTap();
  const userDataPath = tapObj?.env?.USER_DATA_PATH;
  if (
    !tapObj?.getCloudSaveManager ||
    !tapObj?.getFileSystemManager ||
    !userDataPath
  ) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const cloudSaveManager = tapObj.getCloudSaveManager!();
      const fs = tapObj.getFileSystemManager!();
      cloudSaveManager.getArchiveList({
        success: (res) => {
          const archive = res?.saves?.find((item) => item.name === CLOUD_SAVE_NAME);
          if (!archive) {
            resolve(null);
            return;
          }
          cachedArchiveUUID = archive.uuid;
          cloudSaveManager.getArchiveData({
            archiveUUID: archive.uuid,
            archiveFileId: archive.fileId,
            targetFilePath: `${userDataPath}/${CLOUD_SAVE_FILE}`,
            success: (downloadRes) => {
              fs.readFile({
                filePath: downloadRes.filePath,
                encoding: 'utf8',
                success: (fileRes) => {
                  try {
                    const parsed = JSON.parse(fileRes.data) as {bestScore?: number};
                    const best = Number(parsed?.bestScore ?? 0);
                    resolve(Number.isFinite(best) && best > 0 ? best : null);
                  } catch {
                    resolve(null);
                  }
                },
                fail: () => resolve(null),
              });
            },
            fail: () => resolve(null),
          });
        },
        fail: () => resolve(null),
      });
    } catch {
      resolve(null);
    }
  });
}

export function saveTapCloudBestScore(bestScore: number, playtimeSec = 0): void {
  const tapObj = getTap();
  const userDataPath = tapObj?.env?.USER_DATA_PATH;
  if (
    !tapObj?.getCloudSaveManager ||
    !tapObj?.getFileSystemManager ||
    !userDataPath ||
    !Number.isFinite(bestScore) ||
    bestScore <= 0
  ) {
    return;
  }

  const now = Date.now();
  if (now - lastCloudSaveAt < CLOUD_SAVE_MIN_INTERVAL_MS) return;
  lastCloudSaveAt = now;

  try {
    const cloudSaveManager = tapObj.getCloudSaveManager();
    const fs = tapObj.getFileSystemManager();
    const filePath = `${userDataPath}/${CLOUD_SAVE_FILE}`;
    const payload = JSON.stringify({
      bestScore: Math.floor(bestScore),
      updatedAt: now,
    });

    fs.writeFile({
      filePath,
      data: payload,
      encoding: 'utf8',
      success: () => {
        const meta = {
          name: CLOUD_SAVE_NAME,
          summary: `Best Score ${Math.floor(bestScore)}`,
          playtime: Math.max(0, Math.floor(playtimeSec)),
        };
        if (cachedArchiveUUID) {
          cloudSaveManager.updateArchive({
            archiveUUID: cachedArchiveUUID,
            archiveMetaData: meta,
            archiveFilePath: filePath,
            fail: (err) => {
              console.warn('[TapTap] updateArchive failed:', err?.errMsg);
            },
          });
        } else {
          cloudSaveManager.createArchive({
            archiveMetaData: meta,
            archiveFilePath: filePath,
            success: (res) => {
              if (res?.uuid) cachedArchiveUUID = res.uuid;
            },
            fail: (err) => {
              console.warn('[TapTap] createArchive failed:', err?.errMsg);
            },
          });
        }
      },
      fail: (err) => {
        console.warn('[TapTap] writeFile failed:', err?.errMsg);
      },
    });
  } catch {
    // Ignore cloud save errors.
  }
}

export function shareTapGame(bestScore?: number): boolean {
  const tapObj = getTap();
  if (!tapObj?.showShareboard) return false;
  try {
    tapObj.showShareboard({
      templateId: TAPTAP_SHARE_TEMPLATE_ID,
      sceneParam:
        typeof bestScore === 'number' && bestScore > 0
          ? JSON.stringify({bestScore: Math.floor(bestScore)})
          : undefined,
      fail: (err) => {
        console.warn('[TapTap] showShareboard failed:', err?.errMsg);
      },
    });
    return true;
  } catch {
    return false;
  }
}
