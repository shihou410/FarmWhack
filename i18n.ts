export type Language = 'en' | 'zh';

const LANG_STORAGE_KEY = 'farm_mole_lang_v1';

export function getInitialLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'zh' || saved === 'en') {
      return saved;
    }
  } catch {
    // Ignore storage errors in restricted iframes.
  }
  return 'zh';
}

export function saveLanguage(lang: Language): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage errors in restricted iframes.
  }
}

export interface TranslationDict {
  title: string;
  coverTagline: string;
  coverStartHint: string;
  startGame: string;
  score: string;
  combo: string;
  settings: string;
  openSettings: string;
  musicOn: string;
  musicOff: string;
  sfxOn: string;
  sfxOff: string;
  languageLabel: string;
  resumeGame: string;
  mainMenu: string;
  tryAgain: string;
  newRecordTitle: string;
  newRecordSubtitle: string;
  gameOverTitle: string;
  gameOverNewRecordTitle: string;
  gameOverSubtitle: string;
  gameOverScoreLabel: string;
  gameOverBestLabel: (best: number) => string;
  gameOverNewRecordBadge: string;
  gameOverHitsLabel: string;
  gameOverMaxComboLabel: string;
  gameOverDesc: (score: number, hits: number, maxCombo: number) => string;
  leaderboardTitle: string;
  leaderboardBtn: string;
  shareBtn: string;
  leaderboardEmpty: string;
  leaderboardScoreUnit: string;
  leaderboardStats: (hits: number, maxCombo: number) => string;
  leaderboardNewTag: string;
  leaderboardClear: string;
  leaderboardConfirmClear: string;
  closeLabel: string;
  mobileHint: string;
  desktopHint: string;
  whackBtn: string;
  dpadUp: string;
  dpadLeft: string;
  dpadDown: string;
  dpadRight: string;
  loadingPrepare: string;
  loadingFontsAudio: string;
  loadingInit3D: string;
  loadingShaders: string;
  loadingPhysics: string;
  loadingReady: string;
  webglUnavailable: string;
  popupBombText: string;
  popupBombSub: string;
  popupBombImpact: string;
  popupEasterSuper: string;
  popupEasterImpact: string;
  popupEasterRandomWords?: readonly string[];
  popupEasterSub: (hits: number) => string;
  popupHelmetBreakText: (pts: number) => string;
  popupHelmetImpact: string;
  popupCritImpact: string;
  popupPowImpact: string;
  popupComboSub: (mult: number) => string;
}

export const TRANSLATIONS: Record<Language, TranslationDict> = {
  en: {
    title: 'Farm Whack',
    coverTagline: 'GUARD THE SUNNY HARVEST GARDEN',
    coverStartHint: 'Tap burrows to whack · Dodge glowing bombs!',
    startGame: 'Start Game',
    score: 'SCORE',
    combo: 'COMBO',
    settings: 'Settings',
    openSettings: 'Open Settings',
    musicOn: 'Music: ON',
    musicOff: 'Music: OFF',
    sfxOn: 'SFX: ON',
    sfxOff: 'SFX: OFF',
    languageLabel: 'Language: EN',
    resumeGame: 'Resume',
    mainMenu: 'Main Menu',
    tryAgain: 'Try Again',
    newRecordTitle: 'NEW RECORD!',
    newRecordSubtitle: 'KEEP THE COMBO GOING!',
    gameOverTitle: 'Game Over',
    gameOverNewRecordTitle: 'New Record!',
    gameOverSubtitle: 'Boom! You hit a bomb!',
    gameOverScoreLabel: 'FINAL SCORE',
    gameOverBestLabel: (best) => `Best: ${best}`,
    gameOverNewRecordBadge: 'NEW RECORD',
    gameOverHitsLabel: 'MOLES HIT',
    gameOverMaxComboLabel: 'BEST COMBO',
    gameOverDesc: (score, hits, maxCombo) =>
      `Boom! You hit a bomb! Score: ${score} · Hits: ${hits} · Best Combo: ${maxCombo}`,
    leaderboardTitle: 'Local Leaderboard',
    leaderboardBtn: 'Ranks',
    shareBtn: 'Share',
    leaderboardEmpty: 'No runs recorded yet. Play a round to set the first score!',
    leaderboardScoreUnit: 'pts',
    leaderboardStats: (hits, maxCombo) =>
      `Hits ${hits} · Max Combo ${maxCombo}`,
    leaderboardNewTag: 'NEW',
    leaderboardClear: 'Clear History',
    leaderboardConfirmClear: 'Tap again to clear',
    closeLabel: 'Close',
    mobileHint: 'Tap a burrow or mole to whack · Avoid glowing red bombs!',
    desktopHint:
      'Click burrows or moles to whack · Keys 1-9 or Arrows+Space · Avoid red bombs!',
    whackBtn: 'WHACK',
    dpadUp: 'Move cursor up',
    dpadLeft: 'Move cursor left',
    dpadDown: 'Move cursor down',
    dpadRight: 'Move cursor right',
    loadingPrepare: 'Preparing farm assets...',
    loadingFontsAudio: 'Loading fonts & audio...',
    loadingInit3D: 'Building 3D farm & particles...',
    loadingShaders: 'Precompiling shaders & effects...',
    loadingPhysics: 'Syncing physics & lighting...',
    loadingReady: 'Ready! Entering the farm...',
    webglUnavailable:
      '3D rendering is unavailable in this device or browser tab.',
    popupBombText: 'BOOM!!',
    popupBombSub: 'Bomb Triggered!',
    popupBombImpact: 'BAM!!',
    popupEasterSuper: 'MEGA EGG!',
    popupEasterImpact: 'EGG!',
    popupEasterSub: (hits) => `SMASH x${hits}`,
    popupHelmetBreakText: (pts) => `+${pts} CRACK`,
    popupHelmetImpact: 'CLANG!',
    popupCritImpact: 'CRIT!',
    popupPowImpact: 'POW!',
    popupComboSub: (mult) => `Combo x${mult}`,
  },
  zh: {
    title: '农场打地鼠',
    coverTagline: '挥舞木槌 · 守护丰收菜园',
    coverStartHint: '点击洞口挥舞木槌 · 小心发光炸弹！',
    startGame: '开始游戏',
    score: '分数',
    combo: '连击',
    settings: '设置',
    openSettings: '打开设置',
    musicOn: '音乐: 开',
    musicOff: '音乐: 关',
    sfxOn: '音效: 开',
    sfxOff: '音效: 关',
    languageLabel: '语言: 中文',
    resumeGame: '继续游戏',
    mainMenu: '返回主页',
    tryAgain: '再试一次',
    newRecordTitle: '新纪录',
    newRecordSubtitle: 'NEW RECORD · 继续连击!',
    gameOverTitle: '挑战结束',
    gameOverNewRecordTitle: '刷新纪录！',
    gameOverSubtitle: '哎呀，砸到炸弹了！',
    gameOverScoreLabel: '本次得分',
    gameOverBestLabel: (best) => `历史最高：${best} 分`,
    gameOverNewRecordBadge: '历史新高',
    gameOverHitsLabel: '命中地鼠',
    gameOverMaxComboLabel: '最高连击',
    gameOverDesc: (score, hits, maxCombo) =>
      `砸到炸弹，游戏结束！本次得分：${score} 分 · 命中 ${hits} 只 · 最高连击：${maxCombo}`,
    leaderboardTitle: '本地排行榜',
    leaderboardBtn: '排行榜',
    shareBtn: '分享',
    leaderboardEmpty: '暂无本地成绩记录，快来挑战第一局吧！',
    leaderboardScoreUnit: '分',
    leaderboardStats: (hits, maxCombo) =>
      `命中 ${hits} 只 · 最高连击 ${maxCombo}`,
    leaderboardNewTag: '本次',
    leaderboardClear: '清空记录',
    leaderboardConfirmClear: '再次点击确认清空',
    closeLabel: '关闭',
    mobileHint: '点击洞口或地鼠即可出现木槌重击 · 躲避红橙炸弹！',
    desktopHint:
      '按下洞口或地鼠即可出现木槌重击 · 数字键 1-9 / 方向键+空格 操作 · 躲避红橙炸弹！',
    whackBtn: '重击',
    dpadUp: '向上移动光标',
    dpadLeft: '向左移动光标',
    dpadDown: '向下移动光标',
    dpadRight: '向右移动光标',
    loadingPrepare: '正在准备农场资源...',
    loadingFontsAudio: '正在加载字体与音频资源...',
    loadingInit3D: '正在初始化3D农场与粒子池...',
    loadingShaders: '正在预编译爆炸与特效着色器...',
    loadingPhysics: '正在同步物理引擎与光影...',
    loadingReady: '准备就绪，即将进入农场！',
    webglUnavailable: '3D 渲染在当前设备或浏览器标签页中不可用。',
    popupBombText: 'BOOM!!',
    popupBombSub: '炸弹引爆!',
    popupBombImpact: '砰!!',
    popupEasterSuper: '伍德！',
    popupEasterImpact: '不讲伍德！',
    popupEasterRandomWords: [
      '我靠！',
      'GIAO！',
      '哎呀！',
      '没闪！',
      '不讲伍德！',
      '伍德！',
    ],
    popupEasterSub: (hits) => `狂敲 x${hits}`,
    popupHelmetBreakText: (pts) => `+${pts} 破盔`,
    popupHelmetImpact: '哐砰!',
    popupCritImpact: '暴击!',
    popupPowImpact: '砰!',
    popupComboSub: (mult) => `连击 x${mult}`,
  },
};
