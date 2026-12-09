import { useEffect, useState } from 'react';
import {
  Clock,
  Flag,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RoomPhase } from '../../shared/multiplayerTypes';
import {
  DIFFICULTY_ORDER,
  PRACTICE_REGIONS,
  QUIZ_DIFFICULTIES,
  getRegionCounts,
} from '../data/countries';
import { formatClock } from '../lib/format';
import type {
  AppMode,
  DarkPaletteId,
  GameStatus,
  LightPaletteId,
  PracticeRegion,
  QuizDifficulty,
} from '../types/flag';
import { PalettePicker } from './PalettePicker';

interface TopBarProps {
  mode: AppMode;
  difficulty: QuizDifficulty;
  region: PracticeRegion;
  customLabel: string | null;
  status: GameStatus;
  remainingSec: number;
  elapsedSec: number;
  guessedCount: number;
  theme: 'light' | 'dark';
  lightPalette: LightPaletteId;
  darkPalette: DarkPaletteId;
  soundEnabled: boolean;
  mpRoomCode?: string | null;
  mpPhase?: RoomPhase | null;
  mpPlayerCount?: number;
  mpMaxPlayers?: number;
  mpRemainingSec?: number;
  mpPlayerFinished?: boolean;
  onSelectMode: (nextMode: AppMode) => void;
  onSelectDifficulty: (nextDifficulty: QuizDifficulty) => void;
  onSelectRegion: (nextRegion: PracticeRegion) => void;
  onTogglePause: () => void;
  onFinishSession: () => void;
  onRestartSession: () => void;
  onFinishMultiplayer?: () => void;
  onLeaveMultiplayer?: () => void;
  onOpenStats: () => void;
  onToggleSound: () => void;
  onToggleTheme: () => void;
  onSelectTheme: (nextTheme: 'light' | 'dark') => void;
  onSelectLightPalette: (next: LightPaletteId) => void;
  onSelectDarkPalette: (next: DarkPaletteId) => void;
}

const REGION_COUNTS = getRegionCounts();

export function TopBar({
  mode,
  difficulty,
  region,
  customLabel,
  status,
  remainingSec,
  elapsedSec,
  guessedCount,
  theme,
  lightPalette,
  darkPalette,
  soundEnabled,
  mpRoomCode,
  mpPhase,
  mpPlayerCount = 0,
  mpMaxPlayers = 0,
  mpRemainingSec = 0,
  mpPlayerFinished = false,
  onSelectMode,
  onSelectDifficulty,
  onSelectRegion,
  onTogglePause,
  onFinishSession,
  onRestartSession,
  onFinishMultiplayer,
  onLeaveMultiplayer,
  onOpenStats,
  onToggleSound,
  onToggleTheme,
  onSelectTheme,
  onSelectLightPalette,
  onSelectDarkPalette,
}: TopBarProps) {
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [confirmFinishMp, setConfirmFinishMp] = useState(false);
  const [confirmLeaveMp, setConfirmLeaveMp] = useState(false);

  useEffect(() => {
    if (!confirmFinish) return;
    const id = window.setTimeout(() => setConfirmFinish(false), 3200);
    return () => window.clearTimeout(id);
  }, [confirmFinish]);

  useEffect(() => {
    if (!confirmFinishMp) return;
    const id = window.setTimeout(() => setConfirmFinishMp(false), 3200);
    return () => window.clearTimeout(id);
  }, [confirmFinishMp]);

  useEffect(() => {
    if (!confirmLeaveMp) return;
    const id = window.setTimeout(() => setConfirmLeaveMp(false), 3200);
    return () => window.clearTimeout(id);
  }, [confirmLeaveMp]);

  useEffect(() => {
    setConfirmFinish(false);
    setConfirmFinishMp(false);
    setConfirmLeaveMp(false);
  }, [mode, status, mpPhase, mpPlayerFinished]);

  const isRunningOrPaused = status === 'playing' || status === 'paused';
  const isEnded = status === 'completed' || status === 'timeout' || status === 'gave_up';

  const timerTone =
    mode === 'quiz' && remainingSec <= 60
      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
      : mode === 'quiz' && remainingSec <= 180
        ? 'bg-[var(--hint-soft)] text-[var(--hint)]'
        : 'bg-[var(--bg-mat)] text-[var(--text-primary)]';

  const mpTimerTone =
    mpRemainingSec <= 20
      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
      : mpRemainingSec <= 60
        ? 'bg-[var(--hint-soft)] text-[var(--hint)]'
        : 'bg-[var(--bg-mat)] text-[var(--text-primary)]';

  const handleFinishClick = () => {
    if (guessedCount === 0 || confirmFinish) {
      setConfirmFinish(false);
      onFinishSession();
    } else {
      setConfirmFinish(true);
    }
  };

  return (
    <header className="relative shrink-0 border-b border-t-2 border-b-[var(--border-subtle)] border-t-[var(--accent-trim)] bg-[var(--bg-surface)] px-2.5 py-2 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-2 sm:gap-x-3">
        {/* Left: Brand, Mode Switch */}
        <div className="flex items-center gap-1.5 sm:gap-3">
          <div className="flex items-center gap-1.5 sm:gap-2" title="FlagAtlas">
            <span
              className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--accent-contrast)]"
              aria-label="FlagAtlas"
            >
              <Flag className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="hidden text-[14px] font-semibold tracking-tight text-[var(--text-primary)] min-[430px]:inline sm:text-[15px]">
              FlagAtlas
            </span>
          </div>

          <div
            className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5"
            role="group"
            aria-label="Game mode"
          >
            <button
              type="button"
              onClick={() => onSelectMode('quiz')}
              aria-pressed={mode === 'quiz'}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors sm:px-2.5 sm:text-xs ${
                mode === 'quiz'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Quiz
            </button>
            <button
              type="button"
              onClick={() => onSelectMode('practice')}
              aria-pressed={mode === 'practice'}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors sm:px-2.5 sm:text-xs ${
                mode === 'practice'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Practice
            </button>
            <button
              type="button"
              onClick={() => onSelectMode('multiplayer')}
              aria-pressed={mode === 'multiplayer'}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors sm:px-2.5 sm:text-xs ${
                mode === 'multiplayer'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="sm:hidden">Multi</span>
              <span className="hidden sm:inline">Multiplayer</span>
            </button>
          </div>
        </div>

        {/* Utility Buttons (Right on mobile row 1, pushed right on lg) */}
        <div className="flex items-center gap-0.5 sm:gap-1 md:order-3">
          <button
            type="button"
            onClick={onOpenStats}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-mat)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
            aria-label="Personal best scores"
            title="Personal best scores"
          >
            <Trophy className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-mat)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
            aria-label={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
            title={soundEnabled ? 'Sound on' : 'Sound muted'}
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <PalettePicker
            theme={theme}
            lightPalette={lightPalette}
            darkPalette={darkPalette}
            onSelectTheme={onSelectTheme}
            onSelectLightPalette={onSelectLightPalette}
            onSelectDarkPalette={onSelectDarkPalette}
          />

          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-mat)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Center Contextual Mode Controls */}
        {(mode !== 'multiplayer' || Boolean(mpRoomCode)) && (
          <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 md:order-2 md:w-auto md:flex-1 md:justify-center md:border-t-0 md:pt-0">
            {mode === 'multiplayer' ? (
              <div className="flex w-full items-center justify-between gap-2 md:w-auto md:justify-center">
                <div className="flex items-center gap-2">
                  <span className="font-mono-tabular inline-flex h-8 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-bold tracking-[0.12em] text-[var(--text-primary)]">
                    {mpRoomCode}
                  </span>
                  {mpPhase !== 'playing' && (
                    <span className="font-mono-tabular rounded-lg bg-[var(--bg-mat)] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)]">
                      {mpPlayerCount}/{mpMaxPlayers} players
                    </span>
                  )}
                </div>

                {mpPhase === 'playing' && (
                  <div className="flex items-center gap-1.5">
                    <div
                      className={`font-mono-tabular inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold transition-colors ${mpTimerTone}`}
                      aria-label={`Match time remaining ${formatClock(mpRemainingSec)}`}
                    >
                      <Clock className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                      <span>{formatClock(mpRemainingSec)}</span>
                    </div>

                    {onFinishMultiplayer && !mpPlayerFinished && (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmLeaveMp(false);
                          if (confirmFinishMp) {
                            setConfirmFinishMp(false);
                            onFinishMultiplayer();
                          } else {
                            setConfirmFinishMp(true);
                          }
                        }}
                        className={`inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                          confirmFinishMp
                            ? 'bg-[var(--danger)] text-white'
                            : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {confirmFinishMp ? 'Confirm Finish?' : 'Finish'}
                      </button>
                    )}

                    {onLeaveMultiplayer && (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmFinishMp(false);
                          if (confirmLeaveMp) {
                            setConfirmLeaveMp(false);
                            onLeaveMultiplayer();
                          } else {
                            setConfirmLeaveMp(true);
                          }
                        }}
                        className={`inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                          confirmLeaveMp
                            ? 'bg-[var(--danger)] text-white'
                            : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {confirmLeaveMp ? 'Confirm Leave?' : 'Leave'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : mode === 'quiz' ? (
            <>
              {/* Mobile difficulty select */}
              <select
                value={difficulty}
                onChange={(e) => onSelectDifficulty(e.target.value as QuizDifficulty)}
                aria-label="Quiz difficulty"
                className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs font-medium text-[var(--text-primary)] sm:hidden"
              >
                {DIFFICULTY_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {QUIZ_DIFFICULTIES[id].label}
                  </option>
                ))}
              </select>

              {/* Desktop / Tablet difficulty pills */}
              <div
                className="hidden items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 sm:inline-flex"
                role="group"
                aria-label="Quiz difficulty"
              >
                {DIFFICULTY_ORDER.map((id) => {
                  const cfg = QUIZ_DIFFICULTIES[id];
                  const active = difficulty === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectDifficulty(id)}
                      aria-pressed={active}
                      title={cfg.description}
                      className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="xl:hidden">{cfg.shortLabel}</span>
                      <span className="hidden xl:inline">{cfg.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <div
                  className={`font-mono-tabular inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold transition-colors ${timerTone}`}
                  aria-label={`Remaining time ${formatClock(remainingSec)}`}
                  title={
                    status === 'idle'
                      ? 'Timer begins automatically when you type, skip, or take a hint'
                      : 'Time remaining'
                  }
                >
                  <Clock className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                  <span>{formatClock(remainingSec)}</span>
                  {status === 'idle' && (
                    <span className="hidden text-[10px] font-medium uppercase tracking-wider opacity-70 sm:inline">
                      Ready
                    </span>
                  )}
                </div>

                {isRunningOrPaused && (
                  <button
                    type="button"
                    onClick={onTogglePause}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                    aria-label={status === 'paused' ? 'Resume quiz' : 'Pause quiz'}
                  >
                    {status === 'paused' ? (
                      <>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">Resume</span>
                      </>
                    ) : (
                      <>
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">Pause</span>
                      </>
                    )}
                  </button>
                )}

                {!isEnded ? (
                  <button
                    type="button"
                    onClick={handleFinishClick}
                    className={`inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                      confirmFinish
                        ? 'bg-[var(--danger)] text-white'
                        : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {confirmFinish ? 'Confirm Finish?' : 'Finish'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onRestartSession}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 text-xs font-semibold text-[var(--accent-contrast)] transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>New Quiz</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                {customLabel && (
                  <span className="rounded-md bg-[var(--hint-soft)] px-2 py-1 text-xs font-semibold text-[var(--hint)]">
                    {customLabel}
                  </span>
                )}
                <select
                  value={customLabel ? '' : region}
                  onChange={(e) => {
                    const val = e.target.value as PracticeRegion;
                    if (val) onSelectRegion(val);
                  }}
                  aria-label="Practice region"
                  className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)]"
                >
                  {customLabel && (
                    <option value="" disabled>
                      Switch region...
                    </option>
                  )}
                  {PRACTICE_REGIONS.map((r) => (
                    <option key={r} value={r}>
                      {r} ({REGION_COUNTS[r]})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <div
                  className="font-mono-tabular inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-mat)] px-2.5 text-sm font-medium text-[var(--text-primary)]"
                  aria-label={`Elapsed time ${formatClock(elapsedSec)}`}
                >
                  <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                  <span>{formatClock(elapsedSec)}</span>
                </div>

                <button
                  type="button"
                  onClick={onRestartSession}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                  title="Shuffle and restart practice"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Shuffle</span>
                </button>

                {!isEnded && guessedCount > 0 && (
                  <button
                    type="button"
                    onClick={onFinishSession}
                    className="inline-flex h-8 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    Review
                  </button>
                )}
              </div>
            </>
          )}
        </div>
        )}
      </div>
    </header>
  );
}
