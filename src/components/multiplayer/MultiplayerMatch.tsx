import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, GripVertical, RefreshCw, Trophy, WifiOff, X } from 'lucide-react';
import type { PublicRoomState } from '../../../shared/multiplayerTypes';
import { COUNTRY_BY_CODE } from '../../data/countries';
import { useFlagPreload } from '../../hooks/useFlagPreload';
import type { WsConnectionState } from '../../hooks/useMultiplayer';
import { formatClock } from '../../lib/format';
import { matchCountryAnswer } from '../../lib/matching';
import { playCompleteChord, playCorrectChime } from '../../lib/sound';
import type { GuessedEntry } from '../../types/flag';
import { AnswerInput } from '../AnswerInput';
import { FlagStage } from '../FlagStage';
import { GuessedSidebar } from '../GuessedSidebar';
import { UpcomingTray } from '../UpcomingTray';

interface MultiplayerMatchProps {
  room: PublicRoomState;
  playerId: string;
  serverGuessedCodes: readonly string[];
  soundEnabled: boolean;
  connectionState: WsConnectionState;
  notice?: string | null;
  onRetryConnection: () => void;
  onSubmitGuess: (countryCode: string, guess: string, viaEnter: boolean) => boolean;
}

interface LocalMatchState {
  initialTotal: number;
  remainingCodes: string[];
  currentIndex: number;
  seenCodes: string[];
  hasCompletedInitialPass: boolean;
  guessed: GuessedEntry[];
  inputValue: string;
  lastCorrect: { code: string; name: string; id: number; matchedAtMs: number } | null;
  localFinishedAtMs: number | null;
}

function buildInitialMatchState(
  deck: readonly string[],
  serverGuessedCodes: readonly string[],
): LocalMatchState {
  const guessedSet = new Set(serverGuessedCodes);
  const remainingCodes = deck.filter((c) => !guessedSet.has(c));
  const guessed: GuessedEntry[] = [...serverGuessedCodes].reverse().map((code, idx) => ({
    code,
    order: serverGuessedCodes.length - idx,
    hintUsed: false,
    elapsedSec: 0,
  }));
  const firstCode = remainingCodes[0];
  return {
    initialTotal: deck.length,
    remainingCodes,
    currentIndex: 0,
    seenCodes: [...serverGuessedCodes, ...(firstCode ? [firstCode] : [])],
    hasCompletedInitialPass: remainingCodes.length <= 1,
    guessed,
    inputValue: '',
    lastCorrect: null,
    localFinishedAtMs: null,
  };
}

export function MultiplayerMatch({
  room,
  playerId,
  serverGuessedCodes,
  soundEnabled,
  connectionState,
  notice,
  onRetryConnection,
  onSubmitGuess,
}: MultiplayerMatchProps) {
  const [matchState, setMatchState] = useState<LocalMatchState>(() =>
    buildInitialMatchState(room.deck, serverGuessedCodes),
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [standingsOpen, setStandingsOpen] = useState(false);
  const [showCorrectToast, setShowCorrectToast] = useState(false);
  const [hintBlockedNotice, setHintBlockedNotice] = useState<{ text: string; id: number } | null>(
    null,
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const altAloneRef = useRef(false);
  const seqRef = useRef(0);
  const prevSoundIdRef = useRef(0);
  const matchKeyRef = useRef<string>(`${room.code}:${room.startedAtMs ?? 0}`);

  useFlagPreload(matchState.remainingCodes, matchState.currentIndex);

  // Reset local play state cleanly when a new match starts
  useEffect(() => {
    const nextKey = `${room.code}:${room.startedAtMs ?? 0}`;
    if (nextKey !== matchKeyRef.current) {
      matchKeyRef.current = nextKey;
      setMatchState(buildInitialMatchState(room.deck, serverGuessedCodes));
      setSidebarOpen(false);
      setStandingsOpen(false);
      setShowCorrectToast(false);
      setHintBlockedNotice(null);
    }
  }, [room.code, room.startedAtMs, room.deck, serverGuessedCodes]);

  const focusInputToEnd = useCallback(() => {
    const el = inputRef.current;
    if (!el || el.disabled) return;
    el.focus({ preventScroll: true });
    const len = el.value.length;
    try {
      el.setSelectionRange(len, len);
    } catch {
      // Ignore selection error
    }
  }, []);

  useEffect(() => {
    requestAnimationFrame(() => focusInputToEnd());
  }, [room.startedAtMs, focusInputToEnd]);

  useEffect(() => {
    if (!matchState.lastCorrect) return;
    if (matchState.lastCorrect.id !== prevSoundIdRef.current) {
      prevSoundIdRef.current = matchState.lastCorrect.id;
      if (matchState.remainingCodes.length === 0) {
        playCompleteChord(soundEnabled);
      } else {
        playCorrectChime(soundEnabled);
      }
    }
    setShowCorrectToast(true);
    const id = window.setTimeout(() => setShowCorrectToast(false), 1600);
    return () => window.clearTimeout(id);
  }, [matchState.lastCorrect, matchState.remainingCodes.length, soundEnabled]);

  useEffect(() => {
    if (!hintBlockedNotice) return;
    const id = window.setTimeout(() => setHintBlockedNotice(null), 2000);
    return () => window.clearTimeout(id);
  }, [hintBlockedNotice?.id]);

  const markSeenCode = (
    seenCodes: string[],
    code: string | undefined,
    totalRemainingStart: number,
    prevDone: boolean,
  ): { seenCodes: string[]; hasCompletedInitialPass: boolean } => {
    if (!code || seenCodes.includes(code)) {
      return {
        seenCodes,
        hasCompletedInitialPass: prevDone || seenCodes.length >= totalRemainingStart,
      };
    }
    const next = [...seenCodes, code];
    return {
      seenCodes: next,
      hasCompletedInitialPass: prevDone || next.length >= totalRemainingStart,
    };
  };

  const applyLocalCorrect = useCallback(
    (matchedCode: string, rawGuess: string, viaEnter: boolean, nowMs: number) => {
      const country = COUNTRY_BY_CODE[matchedCode];
      if (!country) return;

      const sent = onSubmitGuess(matchedCode, rawGuess, viaEnter);
      if (!sent) return;

      setMatchState((prev) => {
        if (!prev.remainingCodes.includes(matchedCode)) return prev;
        const nextRemaining = prev.remainingCodes.filter((c) => c !== matchedCode);
        const entry: GuessedEntry = {
          code: matchedCode,
          order: prev.guessed.length + 1,
          hintUsed: false,
          elapsedSec: room.startedAtMs
            ? Math.max(0, Math.round((nowMs - room.startedAtMs) / 1000))
            : 0,
        };
        const seq = prev.lastCorrect ? prev.lastCorrect.id + 1 : 1;

        if (nextRemaining.length === 0) {
          return {
            ...prev,
            remainingCodes: [],
            currentIndex: 0,
            guessed: [entry, ...prev.guessed],
            inputValue: '',
            lastCorrect: {
              code: matchedCode,
              name: country.name,
              id: seq,
              matchedAtMs: nowMs,
            },
            localFinishedAtMs: nowMs,
          };
        }

        const nextIdx = prev.currentIndex >= nextRemaining.length ? 0 : prev.currentIndex;
        const seen = markSeenCode(
          prev.seenCodes,
          nextRemaining[nextIdx],
          prev.initialTotal,
          prev.hasCompletedInitialPass,
        );

        return {
          ...prev,
          remainingCodes: nextRemaining,
          currentIndex: nextIdx,
          seenCodes: seen.seenCodes,
          hasCompletedInitialPass: seen.hasCompletedInitialPass,
          guessed: [entry, ...prev.guessed],
          inputValue: '',
          lastCorrect: {
            code: matchedCode,
            name: country.name,
            id: seq,
            matchedAtMs: nowMs,
          },
        };
      });
    },
    [onSubmitGuess, room.startedAtMs],
  );

  const handleInputChange = (rawVal: string) => {
    const cleaned = rawVal.trimStart();
    const nowMs = Date.now();
    const activeCode = matchState.remainingCodes[matchState.currentIndex];
    const activeCountry = activeCode ? COUNTRY_BY_CODE[activeCode] : undefined;
    if (!activeCode || !activeCountry) return;

    // Duplicate-echo guard matching solo mode
    if (
      cleaned.length > 0 &&
      matchState.inputValue === '' &&
      matchState.lastCorrect &&
      nowMs - matchState.lastCorrect.matchedAtMs <= 500
    ) {
      const prevCountry = COUNTRY_BY_CODE[matchState.lastCorrect.code];
      if (prevCountry && matchCountryAnswer(cleaned, prevCountry, true)) {
        return;
      }
    }

    if (matchCountryAnswer(cleaned, activeCountry, false)) {
      applyLocalCorrect(activeCode, cleaned, false, nowMs);
      return;
    }

    setMatchState((prev) => ({ ...prev, inputValue: cleaned }));
  };

  const handleSubmitEnter = () => {
    const activeCode = matchState.remainingCodes[matchState.currentIndex];
    const activeCountry = activeCode ? COUNTRY_BY_CODE[activeCode] : undefined;
    if (!activeCode || !activeCountry) return;

    if (matchCountryAnswer(matchState.inputValue, activeCountry, true)) {
      applyLocalCorrect(activeCode, matchState.inputValue, true, Date.now());
    }
  };

  const handlePrev = useCallback(() => {
    setHintBlockedNotice(null);
    setMatchState((prev) => {
      if (prev.remainingCodes.length <= 1) return prev;
      const len = prev.remainingCodes.length;
      const nextIdx = (prev.currentIndex - 1 + len) % len;
      const seen = markSeenCode(
        prev.seenCodes,
        prev.remainingCodes[nextIdx],
        prev.initialTotal,
        prev.hasCompletedInitialPass,
      );
      return {
        ...prev,
        currentIndex: nextIdx,
        seenCodes: seen.seenCodes,
        hasCompletedInitialPass: seen.hasCompletedInitialPass,
        inputValue: '',
      };
    });
    requestAnimationFrame(() => focusInputToEnd());
  }, [focusInputToEnd, room.deck.length]);

  const handleNext = useCallback(() => {
    setHintBlockedNotice(null);
    setMatchState((prev) => {
      if (prev.remainingCodes.length <= 1) return prev;
      const nextIdx = (prev.currentIndex + 1) % prev.remainingCodes.length;
      const seen = markSeenCode(
        prev.seenCodes,
        prev.remainingCodes[nextIdx],
        prev.initialTotal,
        prev.hasCompletedInitialPass,
      );
      return {
        ...prev,
        currentIndex: nextIdx,
        seenCodes: seen.seenCodes,
        hasCompletedInitialPass: seen.hasCompletedInitialPass,
        inputValue: '',
      };
    });
    requestAnimationFrame(() => focusInputToEnd());
  }, [focusInputToEnd, room.deck.length]);

  const handleJumpToCode = useCallback(
    (code: string) => {
      setHintBlockedNotice(null);
      setMatchState((prev) => {
        const idx = prev.remainingCodes.indexOf(code);
        if (idx === -1 || idx === prev.currentIndex) return prev;
        const seen = markSeenCode(
          prev.seenCodes,
          code,
          prev.initialTotal,
          prev.hasCompletedInitialPass,
        );
        return {
          ...prev,
          currentIndex: idx,
          seenCodes: seen.seenCodes,
          hasCompletedInitialPass: seen.hasCompletedInitialPass,
          inputValue: '',
        };
      });
      requestAnimationFrame(() => focusInputToEnd());
    },
    [focusInputToEnd, room.deck.length],
  );

  const showHintsDisabledNotice = useCallback(() => {
    seqRef.current += 1;
    setHintBlockedNotice({
      text: 'Hints are disabled in multiplayer',
      id: seqRef.current,
    });
  }, []);

  const myServerPlayer = room.players.find((p) => p.id === playerId);
  const totalFlags = room.deck.length || room.settings.totalFlags;
  const activeCode = matchState.remainingCodes[matchState.currentIndex];
  const activeCountry = activeCode ? COUNTRY_BY_CODE[activeCode] : undefined;
  const hasFinishedLocally =
    matchState.remainingCodes.length === 0 || Boolean(myServerPlayer?.finishedAll);
  const solvedAllFlags =
    matchState.remainingCodes.length === 0 ||
    (myServerPlayer !== undefined && myServerPlayer.score >= totalFlags);
  const remainingPlayersCount = room.players.filter((p) => !p.finishedAll).length;

  // Keyboard shortcuts: Left/Right flag cycling, Alt blocked hint notice, Escape drawers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (sidebarOpen) {
          setSidebarOpen(false);
          requestAnimationFrame(() => focusInputToEnd());
          return;
        }
        if (standingsOpen) {
          setStandingsOpen(false);
          requestAnimationFrame(() => focusInputToEnd());
          return;
        }
        return;
      }

      const drawerOpen = sidebarOpen || standingsOpen;

      if (e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (!drawerOpen && !hasFinishedLocally) {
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

      if (drawerOpen || hasFinishedLocally) return;

      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'SELECT') return;

      if (!e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleNext();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handlePrev();
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        const trigger = altAloneRef.current;
        altAloneRef.current = false;
        if (!sidebarOpen && !standingsOpen && !hasFinishedLocally) {
          e.preventDefault();
          if (trigger) {
            showHintsDisabledNotice();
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
    sidebarOpen,
    standingsOpen,
    hasFinishedLocally,
    focusInputToEnd,
    handleNext,
    handlePrev,
    showHintsDisabledNotice,
  ]);

  const sortedStandings = useMemo(() => {
    return [...room.players].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const tA = a.finishedAtMs ?? a.lastCorrectAtMs ?? Number.MAX_SAFE_INTEGER;
      const tB = b.finishedAtMs ?? b.lastCorrectAtMs ?? Number.MAX_SAFE_INTEGER;
      if (tA !== tB) return tA - tB;
      return a.joinedAtMs - b.joinedAtMs;
    });
  }, [room.players]);

  const myRank = Math.max(
    1,
    sortedStandings.findIndex((p) => p.id === playerId) + 1,
  );

  const standingsListContent = (
    <ul className="space-y-1.5" aria-label="Live player standings">
      {sortedStandings.map((p, idx) => {
        const pct = totalFlags > 0 ? Math.min(100, Math.round((p.score / totalFlags) * 100)) : 0;
        const isMe = p.id === playerId;
        return (
          <li
            key={p.id}
            className={`rounded-xl border px-2.5 py-2 ${
              isMe
                ? 'border-[var(--accent)]/45 bg-[var(--accent-soft)]/60'
                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="font-mono-tabular w-4 shrink-0 text-[11px] font-bold text-[var(--text-muted)]">
                  #{idx + 1}
                </span>
                <span className="truncate font-semibold text-[var(--text-primary)]">{p.name}</span>
                {p.finishedAll && (
                  <Check
                    className="h-3 w-3 shrink-0 text-[var(--success)]"
                    aria-label="Finished"
                  />
                )}
              </div>
              <span className="font-mono-tabular shrink-0 font-bold text-[var(--text-primary)]">
                {p.score}/{totalFlags}
              </span>
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-mat)]">
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${pct}%`,
                  backgroundColor: p.finishedAll ? 'var(--success)' : 'var(--accent)',
                }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      <GuessedSidebar
        guessed={matchState.guessed}
        totalCount={totalFlags}
        open={sidebarOpen}
        onClose={() => {
          setSidebarOpen(false);
          requestAnimationFrame(() => focusInputToEnd());
        }}
      />

      {/* Right-edge Slide-Over Standings Drawer (< xl screens) */}
      <div
        className={`fixed inset-0 z-40 xl:hidden ${
          standingsOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        role="dialog"
        aria-modal={standingsOpen}
        aria-hidden={!standingsOpen}
        inert={!standingsOpen}
        aria-label="Live standings drawer"
      >
        <div
          className={`guessed-backdrop fixed inset-0 bg-black/30 backdrop-blur-[2px] dark:bg-black/50 ${
            standingsOpen ? 'opacity-100' : 'opacity-0'
          }`}
          onClick={() => {
            setStandingsOpen(false);
            requestAnimationFrame(() => focusInputToEnd());
          }}
          aria-hidden="true"
        />
        <aside
          data-state={standingsOpen ? 'open' : 'closed'}
          className={`guessed-panel fixed bottom-3 right-3 top-[66px] z-10 flex w-[280px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-2xl sm:bottom-4 sm:right-4 sm:top-[70px] ${
            standingsOpen
              ? 'translate-x-0 scale-100 opacity-100'
              : 'translate-x-[calc(100%+24px)] scale-[0.975] opacity-0'
          }`}
        >
          <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-[var(--text-primary)]">
                Live Standings
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setStandingsOpen(false);
                requestAnimationFrame(() => focusInputToEnd());
              }}
              aria-label="Close live standings"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-mat)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="atlas-scroll flex-1 overflow-y-auto">{standingsListContent}</div>
        </aside>
      </div>

      <main className="atlas-scroll relative flex min-w-0 flex-1 flex-col items-center justify-center overflow-y-auto py-3 sm:py-4">
        {/* Mobile top-left 6-dot Guessed notch */}
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          aria-label={`Open guessed flags panel (${matchState.guessed.length} of ${totalFlags})`}
          aria-expanded={sidebarOpen}
          title={`Guessed flags (${matchState.guessed.length}/${totalFlags})`}
          className={`guessed-notch group absolute left-0 top-3 z-20 inline-flex flex-col items-center gap-0.5 rounded-r-xl border border-l-0 border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2.5 pl-1.5 pr-2 shadow-sm hover:border-[var(--border-strong)] hover:pl-2.5 sm:hidden ${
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
              matchState.guessed.length > 0 ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
            }`}
          >
            {matchState.guessed.length}
          </span>
        </button>

        {/* Mobile top-right Live Standings notch */}
        <button
          type="button"
          onClick={() => setStandingsOpen(true)}
          aria-label="Open live standings"
          aria-expanded={standingsOpen}
          className={`guessed-notch group absolute right-0 top-3 z-20 inline-flex flex-col items-center gap-0.5 rounded-l-xl border border-r-0 border-[var(--border-subtle)] bg-[var(--bg-surface)] py-2.5 pl-2 pr-1.5 shadow-sm hover:border-[var(--border-strong)] hover:pr-2.5 sm:hidden ${
            standingsOpen
              ? 'pointer-events-none translate-x-full opacity-0'
              : 'translate-x-0 opacity-100'
          }`}
        >
          <Trophy className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
          <span className="font-mono-tabular text-[10px] font-semibold leading-none text-[var(--text-primary)]">
            #{myRank}
          </span>
        </button>

        {/* Desktop xl+ pinned right-side Live Standings card */}
        <aside
          className="hidden xl:block xl:fixed xl:right-4 xl:top-1/2 xl:z-20 xl:w-[216px] xl:-translate-y-1/2 xl:rounded-2xl xl:border xl:border-[var(--border-subtle)] xl:bg-[var(--bg-surface)] xl:p-3 xl:shadow-sm"
          aria-label="Live player standings"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Trophy className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              <h2 className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-primary)]">
                Standings
              </h2>
            </div>
            <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-muted)]">
              {room.players.length} {room.players.length === 1 ? 'player' : 'players'}
            </span>
          </div>
          <div className="atlas-scroll max-h-[300px] overflow-y-auto">{standingsListContent}</div>
        </aside>

        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute left-1/2 top-3 z-30 w-max max-w-[calc(100%-96px)] -translate-x-1/2 truncate rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-3.5 py-1 text-center text-xs font-medium text-[var(--text-primary)] shadow-sm backdrop-blur-sm"
          >
            {notice}
          </div>
        )}

        {connectionState !== 'open' && (
          <div
            role="status"
            className="mb-2 flex items-center gap-2.5 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-1.5 text-xs font-medium text-[var(--danger)]"
          >
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {connectionState === 'connecting'
                ? 'Reconnecting to match server...'
                : 'Connection lost — guesses paused until reconnected.'}
            </span>
            {connectionState !== 'connecting' && (
              <button
                type="button"
                onClick={onRetryConnection}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] shadow-xs"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {hasFinishedLocally ? (
          <div className="mx-3 w-full max-w-[460px] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center shadow-sm">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--success-soft)] text-[var(--success)]">
              <Check className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
              {solvedAllFlags
                ? `All ${totalFlags} Flags Solved!`
                : `Score Submitted (${myServerPlayer?.score ?? matchState.guessed.length}/${totalFlags})`}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Finished in{' '}
              <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                {formatClock(
                  (myServerPlayer?.finishedAtMs ?? matchState.localFinishedAtMs) &&
                    room.startedAtMs
                    ? Math.max(
                        0,
                        Math.round(
                          ((myServerPlayer?.finishedAtMs ?? matchState.localFinishedAtMs)! -
                            room.startedAtMs) /
                            1000,
                        ),
                      )
                    : 0,
                )}
              </span>
              {remainingPlayersCount > 0 ? (
                <>
                  . Waiting for {remainingPlayersCount} remaining{' '}
                  {remainingPlayersCount === 1 ? 'player' : 'players'}...
                </>
              ) : (
                '.'
              )}
            </p>
            <div className="mt-4 text-left">{standingsListContent}</div>
          </div>
        ) : (
          <>
            {/* Reserved-height feedback & pass indicator */}
            <div className="mb-2 flex h-7 w-full max-w-[740px] items-center justify-center gap-2 px-3 sm:px-6">
              {showCorrectToast && matchState.lastCorrect ? (
                <div
                  key={matchState.lastCorrect.id}
                  className="animate-toast-pop inline-flex items-center gap-1.5 rounded-full bg-[var(--success-soft)] px-3 py-0.5 text-xs font-semibold text-[var(--success)]"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{matchState.lastCorrect.name}</span>
                </div>
              ) : (
                <p className="font-mono-tabular text-xs font-medium text-[var(--text-muted)]">
                  {matchState.hasCompletedInitialPass ? (
                    <>
                      Reviewing {matchState.remainingCodes.length} unanswered &middot; Flag{' '}
                      {matchState.currentIndex + 1} of {matchState.remainingCodes.length}
                    </>
                  ) : (
                    <>
                      Flag {matchState.seenCodes.length} of {totalFlags} seen &middot;{' '}
                      {matchState.remainingCodes.length} left
                    </>
                  )}
                </p>
              )}
            </div>

            {/* Flag stage row with sm+ left 6-dot Guessed notch & sm..xl right Standings notch */}
            <div className="relative flex w-full items-center justify-center px-3 sm:px-6">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label={`Open guessed flags panel (${matchState.guessed.length} of ${totalFlags})`}
                aria-expanded={sidebarOpen}
                title={`Guessed flags (${matchState.guessed.length}/${totalFlags})`}
                className={`guessed-notch group absolute left-0 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-center gap-1 rounded-r-2xl border border-l-0 border-[var(--border-subtle)] bg-[var(--bg-surface)] py-4 pl-2 pr-2.5 shadow-sm hover:border-[var(--border-strong)] hover:pl-3.5 sm:inline-flex ${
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
                    matchState.guessed.length > 0
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {matchState.guessed.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setStandingsOpen(true)}
                aria-label="Open live standings"
                aria-expanded={standingsOpen}
                title="Live standings"
                className={`guessed-notch group absolute right-0 top-1/2 z-20 hidden -translate-y-1/2 flex-col items-center gap-1 rounded-l-2xl border border-r-0 border-[var(--border-subtle)] bg-[var(--bg-surface)] py-4 pl-2.5 pr-2 shadow-sm hover:border-[var(--border-strong)] hover:pr-3.5 sm:inline-flex xl:hidden ${
                  standingsOpen
                    ? 'pointer-events-none translate-x-full opacity-0'
                    : 'translate-x-0 opacity-100'
                }`}
              >
                <Trophy className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <span className="font-mono-tabular text-[11px] font-semibold leading-none text-[var(--text-primary)]">
                  #{myRank}
                </span>
              </button>

              <FlagStage
                country={activeCountry}
                status="playing"
                remainingCount={matchState.remainingCodes.length}
                onPrev={handlePrev}
                onNext={handleNext}
                onResume={() => {}}
              />
            </div>

            <div className="flex w-full flex-col items-center px-3 sm:px-6">
              <UpcomingTray
                remainingCodes={matchState.remainingCodes}
                currentIndex={matchState.currentIndex}
                hasCompletedInitialPass={matchState.hasCompletedInitialPass}
                isPaused={false}
                onJumpToCode={handleJumpToCode}
              />

              <AnswerInput
                ref={inputRef}
                value={matchState.inputValue}
                mode="quiz"
                maxQuizHints={0}
                status="playing"
                activeCountry={activeCountry}
                hintLevel={0}
                revealedCode={null}
                hintNotice={hintBlockedNotice}
                lastCorrect={matchState.lastCorrect}
                onChange={handleInputChange}
                onSubmitEnter={handleSubmitEnter}
                onTriggerHint={showHintsDisabledNotice}
                onRevealPractice={() => {}}
              />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
