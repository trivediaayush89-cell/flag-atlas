import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Check, GripVertical, RefreshCw, WifiOff } from 'lucide-react';
import { isValidRoomCode, normalizeRoomCode } from '../shared/moderation';
import { AnswerInput } from './components/AnswerInput';
import { FlagStage } from './components/FlagStage';
import { GuessedSidebar } from './components/GuessedSidebar';
import { LobbyRoom } from './components/multiplayer/LobbyRoom';
import { MultiplayerHub } from './components/multiplayer/MultiplayerHub';
import { MultiplayerMatch } from './components/multiplayer/MultiplayerMatch';
import { MultiplayerResults } from './components/multiplayer/MultiplayerResults';
import { MultiplayerToastStack } from './components/multiplayer/MultiplayerToastStack';
import { ResultsModal } from './components/ResultsModal';
import { StatsModal } from './components/StatsModal';
import { TimeUpOverlay } from './components/TimeUpOverlay';
import { TopBar } from './components/TopBar';
import { UpcomingTray } from './components/UpcomingTray';
import { COUNTRY_BY_CODE, QUIZ_DIFFICULTIES } from './data/countries';
import { useFlagPreload } from './hooks/useFlagPreload';
import { loadSavedPlayerName, useMultiplayer } from './hooks/useMultiplayer';
import { createInitialGameState, gameReducer } from './lib/gameReducer';
import { playCompleteChord, playCorrectChime, playHintTick, playTimeUpTone } from './lib/sound';
import {
  clearBestRecords,
  loadBestRecords,
  loadPrefs,
  recordQuizResult,
  savePrefs,
  type BestRecordsMap,
} from './lib/storage';
import type {
  AppMode,
  DarkPaletteId,
  GameMode,
  LightPaletteId,
  PracticeRegion,
  QuizDifficulty,
  UserPreferences,
} from './types/flag';

interface PendingSessionSwitch {
  mode: AppMode;
  difficulty?: QuizDifficulty;
  region?: PracticeRegion;
  label: string;
}

function parseInviteCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('join');
  if (!raw) return null;
  const normalized = normalizeRoomCode(raw);
  return isValidRoomCode(normalized) ? normalized : null;
}

export default function App() {
  const [inviteCode, setInviteCode] = useState<string | null>(() => parseInviteCodeFromUrl());
  const [appMode, setAppMode] = useState<AppMode>(() => (inviteCode ? 'multiplayer' : 'quiz'));
  const [state, dispatch] = useReducer(gameReducer, undefined, () =>
    createInitialGameState({ mode: 'quiz', difficulty: 'standard' }),
  );
  const mp = useMultiplayer({ enabled: appMode === 'multiplayer', inviteCode });
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPrefs());
  const [bests, setBests] = useState<BestRecordsMap>(() => loadBestRecords());
  const [isNewBest, setIsNewBest] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [showSoloTimeUp, setShowSoloTimeUp] = useState(false);
  const [showMpTimeUp, setShowMpTimeUp] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<PendingSessionSwitch | null>(null);
  const [showCorrectToast, setShowCorrectToast] = useState(false);
  const [showHintNotice, setShowHintNotice] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const altAloneRef = useRef(false);
  const prevFeedbackIdRef = useRef(0);
  const prevHintIdRef = useRef(0);
  const prevStatusRef = useRef(state.status);
  const prevMpPhaseRef = useRef(mp.room?.phase ?? null);
  const themeRafRef = useRef<number | null>(null);

  useFlagPreload(
    appMode === 'multiplayer' ? [] : state.remainingCodes,
    state.currentIndex,
  );

  const focusInputToEnd = useCallback(() => {
    const el = inputRef.current;
    if (!el || el.disabled) return;
    el.focus({ preventScroll: true });
    const len = el.value.length;
    try {
      el.setSelectionRange(len, len);
    } catch {
      // Ignore selection error on unsupported input states
    }
  }, []);

  // Theme & palette DOM sync + preference persistence
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', prefs.theme === 'dark');
    root.dataset.palette = prefs.theme === 'dark' ? prefs.darkPalette : prefs.lightPalette;
    savePrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    return () => {
      if (themeRafRef.current !== null) {
        window.cancelAnimationFrame(themeRafRef.current);
      }
      document.documentElement.classList.remove('theme-switching');
    };
  }, []);

  // Sync URL ?join=CODE for shareable invites without page reload
  useEffect(() => {
    const url = new URL(window.location.href);
    const currentParam = url.searchParams.get('join');
    if (appMode === 'multiplayer' && mp.room) {
      if (currentParam !== mp.room.code) {
        url.searchParams.set('join', mp.room.code);
        window.history.replaceState(null, '', url.toString());
      }
    } else if (appMode !== 'multiplayer' || (!mp.room && !inviteCode)) {
      if (currentParam !== null) {
        url.searchParams.delete('join');
        window.history.replaceState(null, '', url.toString());
      }
    }
  }, [appMode, mp.room, inviteCode]);

  // Auto-focus answer box on mount and fresh solo session starts
  useEffect(() => {
    if (appMode !== 'multiplayer' && state.status === 'idle') {
      requestAnimationFrame(() => focusInputToEnd());
    }
  }, [
    appMode,
    state.status,
    state.mode,
    state.difficulty,
    state.region,
    state.customLabel,
    focusInputToEnd,
  ]);

  // 1-second timer tick while playing solo
  useEffect(() => {
    if (appMode === 'multiplayer' || state.status !== 'playing') return;
    const id = window.setInterval(() => {
      dispatch({ type: 'TICK' });
    }, 1000);
    return () => window.clearInterval(id);
  }, [appMode, state.status]);

  // Sound + fleeting toast on correct guess
  useEffect(() => {
    if (!state.lastCorrect || state.lastCorrect.id === prevFeedbackIdRef.current) return;
    prevFeedbackIdRef.current = state.lastCorrect.id;
    playCorrectChime(prefs.soundEnabled);
    setShowHintNotice(false);
    setShowCorrectToast(true);
    const id = window.setTimeout(() => setShowCorrectToast(false), 1700);
    return () => window.clearTimeout(id);
  }, [state.lastCorrect, prefs.soundEnabled]);

  // Fleeting notice for hint triggers / blocked hint feedback
  useEffect(() => {
    if (!state.hintNotice || state.hintNotice.id === prevHintIdRef.current) return;
    prevHintIdRef.current = state.hintNotice.id;
    setShowHintNotice(true);
    const id = window.setTimeout(() => setShowHintNotice(false), 2000);
    return () => window.clearTimeout(id);
  }, [state.hintNotice]);

  // Handle session completion / timeout / give-up transitions
  useEffect(() => {
    const prevStatus = prevStatusRef.current;
    prevStatusRef.current = state.status;

    const ended =
      state.status === 'completed' ||
      state.status === 'timeout' ||
      state.status === 'gave_up';
    const wasActive =
      prevStatus === 'idle' || prevStatus === 'playing' || prevStatus === 'paused';

    if (ended && wasActive) {
      if (state.status === 'completed') {
        playCompleteChord(prefs.soundEnabled);
      } else if (state.status === 'timeout') {
        playTimeUpTone(prefs.soundEnabled);
      }
      if (state.mode === 'quiz' && !state.customLabel) {
        const cleanCount = state.guessed.filter((g) => !g.hintUsed).length;
        const result = recordQuizResult(state.difficulty, {
          score: state.guessed.length,
          total: state.totalCount,
          timeSec: state.elapsedSec,
          cleanCount,
          achievedAt: new Date().toISOString(),
        });
        setBests(result.bests);
        setIsNewBest(result.isNewBest);
      } else {
        setIsNewBest(false);
      }
      if (state.status === 'timeout') {
        setShowSoloTimeUp(true);
      } else {
        setShowResults(true);
      }
    }
  }, [
    state.status,
    state.mode,
    state.difficulty,
    state.customLabel,
    state.guessed,
    state.totalCount,
    state.elapsedSec,
    prefs.soundEnabled,
  ]);

  // Multiplayer timeout overlay trigger
  useEffect(() => {
    const prevPhase = prevMpPhaseRef.current;
    const nextPhase = mp.room?.phase ?? null;
    prevMpPhaseRef.current = nextPhase;

    if (
      prevPhase === 'playing' &&
      nextPhase === 'finished' &&
      mp.room?.endReason === 'timeout'
    ) {
      playTimeUpTone(prefs.soundEnabled);
      setShowMpTimeUp(true);
    } else if (nextPhase !== 'finished') {
      setShowMpTimeUp(false);
    }
  }, [mp.room?.phase, mp.room?.endReason, prefs.soundEnabled]);

  const handleCloseSidebar = useCallback(() => {
    setSidebarOpen(false);
    requestAnimationFrame(() => focusInputToEnd());
  }, [focusInputToEnd]);

  // Global keyboard shortcuts (solo Quiz / Practice): Left/Right flag cycling, Alt hint, Space resume, Escape modals
  useEffect(() => {
    if (appMode === 'multiplayer') {
      const handleMpEscape = (e: KeyboardEvent) => {
        if (showMpTimeUp) return;
        if (e.key === 'Escape') {
          if (pendingSwitch) {
            setPendingSwitch(null);
          } else if (showStats) {
            setShowStats(false);
          }
        }
      };
      window.addEventListener('keydown', handleMpEscape);
      return () => window.removeEventListener('keydown', handleMpEscape);
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showSoloTimeUp) return;
        if (pendingSwitch) {
          setPendingSwitch(null);
          return;
        }
        if (showStats) {
          setShowStats(false);
          return;
        }
        if (showResults) {
          setShowResults(false);
          return;
        }
        if (sidebarOpen) {
          handleCloseSidebar();
          return;
        }
        return;
      }

      const modalOpen =
        showStats || showResults || showSoloTimeUp || pendingSwitch !== null || sidebarOpen;

      if (e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (!modalOpen && (state.status === 'idle' || state.status === 'playing')) {
          e.preventDefault();
          if (!e.repeat) {
            altAloneRef.current = true;
          }
        }
        return;
      }

      if (altAloneRef.current) {
        altAloneRef.current = false;
      }

      if (modalOpen) return;

      if (state.status === 'paused' && e.key === ' ') {
        e.preventDefault();
        dispatch({ type: 'TOGGLE_PAUSE' });
        requestAnimationFrame(() => focusInputToEnd());
        return;
      }

      if (state.status !== 'idle' && state.status !== 'playing') return;

      const target = e.target as HTMLElement | null;
      const isSelect = target?.tagName === 'SELECT';

      if (!isSelect && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          setShowHintNotice(false);
          dispatch({ type: 'NEXT_FLAG' });
          requestAnimationFrame(() => focusInputToEnd());
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setShowHintNotice(false);
          dispatch({ type: 'PREV_FLAG' });
          requestAnimationFrame(() => focusInputToEnd());
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        const shouldTrigger = altAloneRef.current;
        altAloneRef.current = false;
        const modalOpen =
          showStats || showResults || showSoloTimeUp || pendingSwitch !== null || sidebarOpen;
        if (!modalOpen && (state.status === 'idle' || state.status === 'playing')) {
          e.preventDefault();
          if (shouldTrigger) {
            const canPlayHintSound =
              state.mode === 'practice' || QUIZ_DIFFICULTIES[state.difficulty].maxHintsPerFlag > 0;
            dispatch({ type: 'TRIGGER_HINT' });
            if (canPlayHintSound) {
              playHintTick(prefs.soundEnabled);
            }
            requestAnimationFrame(() => focusInputToEnd());
          }
        }
      }
    };

    const handleBlur = () => {
      altAloneRef.current = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [
    appMode,
    state.status,
    state.mode,
    state.difficulty,
    showStats,
    showResults,
    showSoloTimeUp,
    showMpTimeUp,
    pendingSwitch,
    sidebarOpen,
    prefs.soundEnabled,
    focusInputToEnd,
    handleCloseSidebar,
  ]);

  const applySessionSwitch = useCallback(
    (next: {
      mode: AppMode;
      difficulty?: QuizDifficulty;
      region?: PracticeRegion;
      customCodes?: string[];
      customLabel?: string | null;
    }) => {
      setShowResults(false);
      setShowSoloTimeUp(false);
      setShowMpTimeUp(false);
      setShowCorrectToast(false);
      setShowHintNotice(false);
      setIsNewBest(false);
      setPendingSwitch(null);

      if (appMode === 'multiplayer' && next.mode !== 'multiplayer') {
        setInviteCode(null);
        if (mp.room) {
          mp.leaveRoom();
        }
      }

      if (next.mode === 'multiplayer') {
        setAppMode('multiplayer');
        return;
      }

      const soloMode: GameMode = next.mode;
      setAppMode(soloMode);
      dispatch({
        type: 'START_SESSION',
        mode: soloMode,
        difficulty: next.difficulty,
        region: next.region,
        customCodes: next.customCodes,
        customLabel: next.customLabel ?? null,
      });
      requestAnimationFrame(() => focusInputToEnd());
    },
    [appMode, mp, focusInputToEnd],
  );

  const requestSessionSwitch = (next: PendingSessionSwitch) => {
    const hasSoloProgress =
      appMode !== 'multiplayer' &&
      state.guessed.length > 0 &&
      (state.status === 'playing' || state.status === 'paused');
    const hasActiveMpRoom = appMode === 'multiplayer' && mp.room !== null;

    if (hasSoloProgress || hasActiveMpRoom) {
      setPendingSwitch(next);
    } else {
      applySessionSwitch(next);
    }
  };

  const handleSelectMode = (nextMode: AppMode) => {
    if (nextMode === appMode) return;
    requestSessionSwitch({
      mode: nextMode,
      difficulty: state.difficulty,
      region: state.region,
      label:
        nextMode === 'multiplayer'
          ? 'Switch to Multiplayer'
          : nextMode === 'quiz'
            ? 'Switch to Quiz mode'
            : 'Switch to Practice mode',
    });
  };

  const handleLeaveOrCloseMp = (action: 'leave' | 'close') => {
    setInviteCode(null);
    if (action === 'close') {
      mp.closeRoom();
    } else {
      mp.leaveRoom();
    }
  };

  const handleSelectDifficulty = (nextDifficulty: QuizDifficulty) => {
    if (nextDifficulty === state.difficulty && appMode === 'quiz') return;
    requestSessionSwitch({
      mode: 'quiz',
      difficulty: nextDifficulty,
      label: `Start ${QUIZ_DIFFICULTIES[nextDifficulty].label} quiz`,
    });
  };

  const handleSelectRegion = (nextRegion: PracticeRegion) => {
    if (nextRegion === state.region && appMode === 'practice' && !state.customLabel) return;
    requestSessionSwitch({
      mode: 'practice',
      region: nextRegion,
      label: `Switch practice to ${nextRegion}`,
    });
  };

  const handleRestartSession = () => {
    requestSessionSwitch({
      mode: state.mode,
      difficulty: state.difficulty,
      region: state.region,
      label: 'Restart current session',
    });
  };

  const handlePrev = () => {
    setShowHintNotice(false);
    dispatch({ type: 'PREV_FLAG' });
    requestAnimationFrame(() => focusInputToEnd());
  };

  const handleNext = () => {
    setShowHintNotice(false);
    dispatch({ type: 'NEXT_FLAG' });
    requestAnimationFrame(() => focusInputToEnd());
  };

  const handleJumpToCode = (code: string) => {
    setShowHintNotice(false);
    dispatch({ type: 'JUMP_TO_CODE', code });
    requestAnimationFrame(() => focusInputToEnd());
  };

  const handleTriggerHint = () => {
    const canPlayHintSound =
      state.mode === 'practice' || QUIZ_DIFFICULTIES[state.difficulty].maxHintsPerFlag > 0;
    dispatch({ type: 'TRIGGER_HINT' });
    if (canPlayHintSound) {
      playHintTick(prefs.soundEnabled);
    }
    requestAnimationFrame(() => focusInputToEnd());
  };

  const applyThemeTransition = useCallback((nextPrefs: UserPreferences) => {
    const root = document.documentElement;
    if (themeRafRef.current !== null) {
      window.cancelAnimationFrame(themeRafRef.current);
      themeRafRef.current = null;
    }

    root.classList.add('theme-switching');
    root.classList.toggle('dark', nextPrefs.theme === 'dark');
    root.dataset.palette =
      nextPrefs.theme === 'dark' ? nextPrefs.darkPalette : nextPrefs.lightPalette;
    void root.offsetHeight;

    themeRafRef.current = window.requestAnimationFrame(() => {
      themeRafRef.current = window.requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
        themeRafRef.current = null;
      });
    });

    setPrefs(nextPrefs);
  }, []);

  const handleToggleTheme = () => {
    const nextTheme = prefs.theme === 'dark' ? 'light' : 'dark';
    applyThemeTransition({ ...prefs, theme: nextTheme });
  };

  const handleSelectTheme = (nextTheme: 'light' | 'dark') => {
    if (nextTheme === prefs.theme) return;
    applyThemeTransition({ ...prefs, theme: nextTheme });
  };

  const handleSelectLightPalette = (lightPalette: LightPaletteId) => {
    applyThemeTransition({ ...prefs, lightPalette });
  };

  const handleSelectDarkPalette = (darkPalette: DarkPaletteId) => {
    applyThemeTransition({ ...prefs, darkPalette });
  };

  const handleRevealPractice = () => {
    dispatch({ type: 'REVEAL_PRACTICE' });
    requestAnimationFrame(() => focusInputToEnd());
  };

  const handleTogglePause = () => {
    dispatch({ type: 'TOGGLE_PAUSE' });
    if (state.status === 'paused') {
      requestAnimationFrame(() => focusInputToEnd());
    }
  };

  const handlePracticeMissed = (missedCodes: string[]) => {
    applySessionSwitch({
      mode: 'practice',
      region: state.region,
      customCodes: missedCodes,
      customLabel: `Missed Flags (${missedCodes.length})`,
    });
  };

  const handleContinueSoloTimeUp = useCallback(() => {
    setShowSoloTimeUp(false);
    setShowResults(true);
  }, []);

  const handleContinueMpTimeUp = useCallback(() => {
    setShowMpTimeUp(false);
  }, []);

  const activeCode = state.remainingCodes[state.currentIndex];
  const activeCountry = activeCode ? COUNTRY_BY_CODE[activeCode] : undefined;
  const activeHintLevel = activeCode ? (state.hintLevels[activeCode] ?? 0) : 0;
  const mpSelfPlayer = mp.room?.players.find((p) => p.id === mp.playerId);
  const mpTotalFlags = mp.room ? mp.room.deck.length || mp.room.settings.totalFlags : 0;

  const mpReconnectBanner =
    mp.connectionState !== 'open' ? (
      <div
        role="status"
        className="flex shrink-0 items-center justify-center gap-2 border-b border-[var(--danger)]/25 bg-[var(--danger-soft)] px-3 py-1.5 text-xs font-medium text-[var(--danger)]"
      >
        <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          {mp.connectionState === 'connecting'
            ? 'Reconnecting to multiplayer server...'
            : 'Disconnected from multiplayer server.'}
        </span>
        {mp.connectionState !== 'connecting' && (
          <button
            type="button"
            onClick={mp.retryConnection}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] shadow-xs"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>Retry</span>
          </button>
        )}
      </div>
    ) : null;

  return (
    <div className="atlas-canvas flex h-dvh flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <TopBar
        mode={appMode}
        difficulty={state.difficulty}
        region={state.region}
        customLabel={state.customLabel}
        status={state.status}
        remainingSec={state.remainingSec}
        elapsedSec={state.elapsedSec}
        guessedCount={state.guessed.length}
        theme={prefs.theme}
        lightPalette={prefs.lightPalette}
        darkPalette={prefs.darkPalette}
        soundEnabled={prefs.soundEnabled}
        mpRoomCode={mp.room?.code ?? null}
        mpPhase={mp.room?.phase ?? null}
        mpPlayerCount={mp.room?.players.length ?? 0}
        mpMaxPlayers={mp.room?.settings.maxPlayers ?? 0}
        mpRemainingSec={mp.remainingSec}
        mpPlayerFinished={Boolean(mpSelfPlayer?.finishedAll)}
        onSelectMode={handleSelectMode}
        onSelectDifficulty={handleSelectDifficulty}
        onSelectRegion={handleSelectRegion}
        onTogglePause={handleTogglePause}
        onFinishSession={() => dispatch({ type: 'GIVE_UP' })}
        onRestartSession={handleRestartSession}
        onFinishMultiplayer={mp.finishMatchEarly}
        onLeaveMultiplayer={() => handleLeaveOrCloseMp('leave')}
        onOpenStats={() => setShowStats(true)}
        onToggleSound={() =>
          setPrefs((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }))
        }
        onToggleTheme={handleToggleTheme}
        onSelectTheme={handleSelectTheme}
        onSelectLightPalette={handleSelectLightPalette}
        onSelectDarkPalette={handleSelectDarkPalette}
      />

      {appMode === 'multiplayer' ? (
        !mp.room || !mp.playerId ? (
          <MultiplayerHub
            initialName={loadSavedPlayerName()}
            initialJoinCode={inviteCode}
            connectionState={mp.connectionState}
            error={mp.error}
            closedBanner={mp.closedBanner}
            onRetryConnection={mp.retryConnection}
            onClearError={mp.clearError}
            onClearClosedBanner={mp.clearClosedBanner}
            onCreateRoom={mp.createRoom}
            onJoinRoom={mp.joinRoom}
          />
        ) : (
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <MultiplayerToastStack notices={mp.notices} />
            {mp.room.phase === 'lobby' ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {mpReconnectBanner}
                <LobbyRoom
                  room={mp.room}
                  playerId={mp.playerId}
                  error={mp.error}
                  onClearError={mp.clearError}
                  onUpdateSettings={mp.updateSettings}
                  onStartMatch={mp.startMatch}
                  onKickPlayer={mp.kickPlayer}
                  onLeaveRoom={() => handleLeaveOrCloseMp('leave')}
                  onCloseRoom={() => handleLeaveOrCloseMp('close')}
                />
              </div>
            ) : mp.room.phase === 'playing' ? (
              <MultiplayerMatch
                room={mp.room}
                playerId={mp.playerId}
                serverGuessedCodes={mp.serverGuessedCodes}
                soundEnabled={prefs.soundEnabled}
                connectionState={mp.connectionState}
                onRetryConnection={mp.retryConnection}
                onSubmitGuess={mp.submitGuess}
              />
            ) : (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {mpReconnectBanner}
                <MultiplayerResults
                  room={mp.room}
                  playerId={mp.playerId}
                  serverGuessedCodes={mp.serverGuessedCodes}
                  onReturnToLobby={mp.returnToLobby}
                  onLeaveRoom={() => handleLeaveOrCloseMp('leave')}
                  onCloseRoom={() => handleLeaveOrCloseMp('close')}
                />
              </div>
            )}
          </div>
        )
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
        <GuessedSidebar
          guessed={state.guessed}
          totalCount={state.totalCount}
          open={sidebarOpen}
          onClose={handleCloseSidebar}
        />

        <main className="atlas-scroll relative flex min-w-0 flex-1 flex-col items-center justify-center overflow-y-auto py-3 sm:py-4">
          {/* Mobile left-edge 6-dot notch */}
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label={`Open guessed flags panel (${state.guessed.length} of ${state.totalCount})`}
            aria-expanded={sidebarOpen}
            title={`Guessed flags (${state.guessed.length}/${state.totalCount})`}
            className={`guessed-notch group absolute left-0 top-3 z-20 inline-flex flex-col items-center gap-0.5 rounded-r-xl border border-l-0 border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2.5 pl-1.5 pr-2 shadow-sm hover:translate-x-1 hover:border-[var(--border-strong)] sm:hidden ${
              sidebarOpen
                ? 'pointer-events-none -translate-x-full opacity-0'
                : 'translate-x-0 opacity-100'
            }`}
          >
            <GripVertical
              className="h-4 w-4 text-[var(--text-muted)] transition-colors group-hover:text-[var(--text-primary)]"
              aria-hidden="true"
            />
            <span
              className={`font-mono-tabular text-[10px] font-semibold leading-none ${
                state.guessed.length > 0 ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {state.guessed.length}
            </span>
          </button>

          {/* Reserved-height feedback & pass indicator */}
          <div className="mb-2 flex h-7 w-full max-w-[740px] items-center justify-center gap-2 px-3 sm:px-6">
            {showCorrectToast && state.lastCorrect ? (
              <div
                key={state.lastCorrect.id}
                className="animate-toast-pop inline-flex items-center gap-1.5 rounded-full bg-[var(--success-soft)] px-3 py-0.5 text-xs font-semibold text-[var(--success)]"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{state.lastCorrect.name}</span>
              </div>
            ) : (
              <p className="font-mono-tabular text-xs font-medium text-[var(--text-muted)]">
                {state.remainingCodes.length > 0 ? (
                  state.hasCompletedInitialPass ? (
                    <>
                      Reviewing {state.remainingCodes.length} unanswered &middot; Flag{' '}
                      {state.currentIndex + 1} of {state.remainingCodes.length}
                    </>
                  ) : (
                    <>
                      Flag {state.seenCodes.length} of {state.totalCount} seen &middot;{' '}
                      {state.remainingCodes.length} left
                    </>
                  )
                ) : (
                  <>
                    Session complete &middot; {state.guessed.length} / {state.totalCount}
                  </>
                )}
              </p>
            )}
          </div>

          {/* Flag row with desktop/tablet left-edge 6-dot notch vertically centered with the flag */}
          <div className="relative flex w-full items-center justify-center px-3 sm:px-6">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label={`Open guessed flags panel (${state.guessed.length} of ${state.totalCount})`}
              aria-expanded={sidebarOpen}
              title={`Guessed flags (${state.guessed.length}/${state.totalCount})`}
              className={`guessed-notch group absolute left-0 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-center gap-1 rounded-r-2xl border border-l-0 border-[var(--border-subtle)] bg-[var(--bg-surface)] py-4 pl-2 pr-2.5 shadow-sm hover:translate-x-1 hover:border-[var(--border-strong)] sm:inline-flex ${
                sidebarOpen
                  ? 'pointer-events-none -translate-x-full opacity-0'
                  : 'translate-x-0 opacity-100'
              }`}
            >
              <GripVertical
                className="h-5 w-5 text-[var(--text-muted)] transition-colors group-hover:text-[var(--text-primary)]"
                aria-hidden="true"
              />
              <span
                className={`font-mono-tabular text-[11px] font-semibold leading-none ${
                  state.guessed.length > 0 ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {state.guessed.length}
              </span>
            </button>

            <FlagStage
              country={activeCountry}
              status={state.status}
              remainingCount={state.remainingCodes.length}
              onPrev={handlePrev}
              onNext={handleNext}
              onResume={handleTogglePause}
            />
          </div>

          <div className="flex w-full flex-col items-center px-3 sm:px-6">
            <UpcomingTray
              remainingCodes={state.remainingCodes}
              currentIndex={state.currentIndex}
              hasCompletedInitialPass={state.hasCompletedInitialPass}
              isPaused={state.status === 'paused'}
              onJumpToCode={handleJumpToCode}
            />

            <AnswerInput
              ref={inputRef}
              value={state.inputValue}
              mode={state.mode}
              maxQuizHints={
                state.mode === 'quiz' ? QUIZ_DIFFICULTIES[state.difficulty].maxHintsPerFlag : null
              }
              status={state.status}
              activeCountry={activeCountry}
              hintLevel={activeHintLevel}
              revealedCode={state.revealedCode}
              hintNotice={showHintNotice ? state.hintNotice : null}
              lastCorrect={state.lastCorrect}
              onChange={(val) => dispatch({ type: 'SET_INPUT', value: val })}
              onSubmitEnter={() => dispatch({ type: 'SUBMIT_ENTER' })}
              onTriggerHint={handleTriggerHint}
              onRevealPractice={handleRevealPractice}
            />

            {(state.status === 'completed' ||
              state.status === 'timeout' ||
              state.status === 'gave_up') &&
              !showResults && (
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowResults(true)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                  >
                    View Summary
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applySessionSwitch({
                        mode: state.mode,
                        difficulty: state.difficulty,
                        region: state.region,
                      })
                    }
                    className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    Play Again
                  </button>
                </div>
              )}
          </div>
        </main>
        </div>
      )}

      {/* Screen-reader live region */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {state.lastCorrect ? `Correct: ${state.lastCorrect.name}.` : ''}
        {state.hintNotice ? state.hintNotice.text : ''}
      </div>

      {/* Mid-run switch confirmation */}
      {pendingSwitch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-switch-title"
        >
          <div className="w-full max-w-[380px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl">
            <h2
              id="confirm-switch-title"
              className="text-base font-bold text-[var(--text-primary)]"
            >
              {pendingSwitch.label}?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
              {appMode === 'multiplayer' && mp.room
                ? `You are currently inside multiplayer lobby ${mp.room.code}. Leaving will disconnect you from this room.`
                : `You have guessed ${state.guessed.length} of ${state.totalCount} flags in this active session. Starting a new run will reset current progress.`}
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingSwitch(null);
                  if (appMode !== 'multiplayer') {
                    requestAnimationFrame(() => focusInputToEnd());
                  }
                }}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                {appMode === 'multiplayer' ? 'Stay in Room' : 'Keep Playing'}
              </button>
              <button
                type="button"
                onClick={() => applySessionSwitch(pendingSwitch)}
                className="rounded-lg bg-[var(--danger)] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
              >
                {appMode === 'multiplayer' ? 'Leave & Switch' : 'Discard & Switch'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ResultsModal
        open={showResults}
        mode={state.mode}
        difficulty={state.difficulty}
        region={state.region}
        customLabel={state.customLabel}
        status={state.status}
        totalCount={state.totalCount}
        guessed={state.guessed}
        remainingCodes={state.remainingCodes}
        elapsedSec={state.elapsedSec}
        isNewBest={isNewBest}
        onPracticeMissed={handlePracticeMissed}
        onPlayAgain={() =>
          applySessionSwitch({
            mode: state.mode,
            difficulty: state.difficulty,
            region: state.region,
          })
        }
        onClose={() => setShowResults(false)}
      />

      <TimeUpOverlay
        open={showSoloTimeUp && appMode !== 'multiplayer'}
        mode="quiz"
        score={state.guessed.length}
        total={state.totalCount}
        onContinue={handleContinueSoloTimeUp}
      />

      <TimeUpOverlay
        open={showMpTimeUp && appMode === 'multiplayer' && mp.room?.phase === 'finished'}
        mode="multiplayer"
        score={mpSelfPlayer?.score ?? mp.serverGuessedCodes.length}
        total={mpTotalFlags}
        onContinue={handleContinueMpTimeUp}
      />

      <StatsModal
        open={showStats}
        bests={bests}
        onClear={() => setBests(clearBestRecords())}
        onClose={() => setShowStats(false)}
      />
    </div>
  );
}
