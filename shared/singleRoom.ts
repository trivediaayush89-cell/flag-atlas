import { CONTINENTS, COUNTRIES, COUNTRY_BY_CODE } from '../src/data/countries';
import { matchCountryAnswer } from '../src/lib/matching';
import type { Continent } from '../src/types/flag';
import {
  isBlockedRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  validatePlayerName,
} from './moderation';
import {
  DEFAULT_SIZE_PRESET,
  DEFAULT_TIMER_SEC,
  LOBBY_SIZE_PRESETS,
  MAX_TIMER_SEC,
  MIN_TIMER_SEC,
  type LeaderboardEntry,
  type LobbySizePreset,
  type PublicPlayer,
  type PublicRoomState,
  type RoomPhase,
  type RoomSettings,
} from './multiplayerTypes';

export interface SingleRoomPlayerSnapshot {
  id: string;
  reconnectToken: string;
  name: string;
  connected: boolean;
  disconnectedAtMs: number | null;
  guessedCodes: string[];
  score: number;
  finishedAll: boolean;
  finishedAtMs: number | null;
  lastCorrectAtMs: number | null;
  joinedAtMs: number;
}

export interface SingleRoomSnapshot {
  code: string;
  phase: RoomPhase;
  hostId: string;
  settings: RoomSettings;
  players: SingleRoomPlayerSnapshot[];
  deck: string[];
  startedAtMs: number | null;
  endsAtMs: number | null;
  endReason: 'timeout' | 'all_finished' | null;
  leaderboard: LeaderboardEntry[];
  lastActivityMs: number;
}

interface InternalRoomState {
  code: string;
  phase: RoomPhase;
  hostId: string;
  settings: RoomSettings;
  players: Map<string, SingleRoomPlayerSnapshot>;
  deck: string[];
  deckSet: Set<string>;
  startedAtMs: number | null;
  endsAtMs: number | null;
  endReason: 'timeout' | 'all_finished' | null;
  leaderboard: LeaderboardEntry[];
  lastActivityMs: number;
}

export interface SingleRoomOptions {
  now?: () => number;
  shuffle?: (codes: string[]) => string[];
  idGenerator?: () => string;
  disconnectGraceMs?: number;
  idleTtlMs?: number;
}

export interface ClaimRoomInput {
  code: string;
  playerName: string;
  sizePreset?: LobbySizePreset;
  regions?: Continent[];
  durationSec?: number;
  connectImmediately?: boolean;
}

export interface RoomSettingsPatch {
  sizePreset?: LobbySizePreset;
  regions?: Continent[];
  durationSec?: number;
}

export type SingleRoomError = { ok: false; code: string; message: string };

export interface SingleRoomSweepResult {
  active: boolean;
  expired: boolean;
  terminated: boolean;
  timedOut: boolean;
  updated: boolean;
  notice?: string;
  affectedPlayerIds: string[];
  room: PublicRoomState | null;
}

const VALID_CONTINENT_SET = new Set<string>(CONTINENTS);

/** Unbiased random integer in [0, maxExclusive) using Web Crypto. */
export function cryptoRandomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    return Math.floor(Math.random() * maxExclusive);
  }
  const maxUint32 = 0x1_0000_0000;
  const limit = maxUint32 - (maxUint32 % maxExclusive);
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    crypto.getRandomValues(buf);
    val = buf[0] ?? 0;
  } while (val >= limit);
  return val % maxExclusive;
}

/** Fisher-Yates shuffle backed by Web Crypto. */
export function shuffleCodesCrypto(codes: readonly string[]): string[] {
  const arr = [...codes];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = cryptoRandomInt(i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function getCodesForContinents(regions: readonly Continent[]): string[] {
  const regionSet = new Set<Continent>(regions);
  return COUNTRIES.filter((c) => regionSet.has(c.continent)).map((c) => c.code);
}

function normalizeRegions(regions: readonly Continent[] | undefined): Continent[] | null {
  if (!regions || regions.length === 0) return null;
  const valid = new Set<Continent>();
  for (const r of regions) {
    if (VALID_CONTINENT_SET.has(r)) {
      valid.add(r);
    }
  }
  if (valid.size === 0) return null;
  return CONTINENTS.filter((c) => valid.has(c));
}

function clampDurationSec(raw: number | undefined, fallback: number): number | null {
  if (raw === undefined) return fallback;
  if (!Number.isFinite(raw)) return null;
  const rounded = Math.round(raw);
  return Math.max(MIN_TIMER_SEC, Math.min(MAX_TIMER_SEC, rounded));
}

/**
 * Runtime-agnostic state engine for a single multiplayer FlagAtlas room.
 * Designed for JSON persistence inside Cloudflare SQLite Durable Objects.
 */
export class SingleRoomEngine {
  private room: InternalRoomState | null = null;
  private readonly now: () => number;
  private readonly shuffle: (codes: string[]) => string[];
  private readonly idGenerator: () => string;
  private readonly disconnectGraceMs: number;
  private readonly idleTtlMs: number;

  constructor(options: SingleRoomOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.shuffle = options.shuffle ?? shuffleCodesCrypto;
    this.idGenerator = options.idGenerator ?? (() => crypto.randomUUID());
    this.disconnectGraceMs = options.disconnectGraceMs ?? 15_000;
    this.idleTtlMs = options.idleTtlMs ?? 2 * 60 * 60 * 1000;
  }

  isActive(): boolean {
    return this.room !== null;
  }

  getCode(): string | null {
    return this.room?.code ?? null;
  }

  loadSnapshot(snapshot: SingleRoomSnapshot | null | undefined): void {
    if (!snapshot) {
      this.room = null;
      return;
    }
    const players = new Map<string, SingleRoomPlayerSnapshot>();
    for (const p of snapshot.players) {
      players.set(p.id, {
        ...p,
        guessedCodes: [...p.guessedCodes],
      });
    }
    this.room = {
      code: snapshot.code,
      phase: snapshot.phase,
      hostId: snapshot.hostId,
      settings: {
        ...snapshot.settings,
        regions: [...snapshot.settings.regions],
      },
      players,
      deck: [...snapshot.deck],
      deckSet: new Set(snapshot.deck),
      startedAtMs: snapshot.startedAtMs,
      endsAtMs: snapshot.endsAtMs,
      endReason: snapshot.endReason,
      leaderboard: [...snapshot.leaderboard],
      lastActivityMs: snapshot.lastActivityMs,
    };
  }

  toSnapshot(): SingleRoomSnapshot | null {
    if (!this.room) return null;
    return {
      code: this.room.code,
      phase: this.room.phase,
      hostId: this.room.hostId,
      settings: {
        ...this.room.settings,
        regions: [...this.room.settings.regions],
      },
      players: [...this.room.players.values()].map((p) => ({
        ...p,
        guessedCodes: [...p.guessedCodes],
      })),
      deck: [...this.room.deck],
      startedAtMs: this.room.startedAtMs,
      endsAtMs: this.room.endsAtMs,
      endReason: this.room.endReason,
      leaderboard: [...this.room.leaderboard],
      lastActivityMs: this.room.lastActivityMs,
    };
  }

  private toPublicPlayer(player: SingleRoomPlayerSnapshot, hostId: string): PublicPlayer {
    return {
      id: player.id,
      name: player.name,
      isHost: player.id === hostId,
      connected: player.connected,
      score: player.score,
      finishedAll: player.finishedAll,
      finishedAtMs: player.finishedAtMs,
      lastCorrectAtMs: player.lastCorrectAtMs,
      joinedAtMs: player.joinedAtMs,
    };
  }

  getPublicState(): PublicRoomState | null {
    if (!this.room) return null;
    const room = this.room;
    return {
      code: room.code,
      phase: room.phase,
      hostId: room.hostId,
      settings: {
        ...room.settings,
        regions: [...room.settings.regions],
      },
      players: [...room.players.values()].map((p) => this.toPublicPlayer(p, room.hostId)),
      deck: room.phase === 'lobby' ? [] : [...room.deck],
      startedAtMs: room.startedAtMs,
      endsAtMs: room.endsAtMs,
      endReason: room.endReason,
      leaderboard: [...room.leaderboard],
    };
  }

  private buildLeaderboard(
    room: InternalRoomState,
    finishedAtWallMs: number,
  ): LeaderboardEntry[] {
    const total = room.deck.length;
    const startedAt = room.startedAtMs ?? finishedAtWallMs;
    const sorted = [...room.players.values()].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const timeA = a.finishedAtMs ?? a.lastCorrectAtMs ?? Number.MAX_SAFE_INTEGER;
      const timeB = b.finishedAtMs ?? b.lastCorrectAtMs ?? Number.MAX_SAFE_INTEGER;
      if (timeA !== timeB) return timeA - timeB;
      return a.joinedAtMs - b.joinedAtMs;
    });

    const fallbackEndMs =
      room.endsAtMs !== null ? Math.min(room.endsAtMs, finishedAtWallMs) : finishedAtWallMs;

    return sorted.map((player, idx) => {
      const refTimeMs = player.finishedAtMs ?? player.lastCorrectAtMs ?? fallbackEndMs;
      const rawElapsed = Math.max(0, Math.round((refTimeMs - startedAt) / 1000));
      const elapsedSec = Math.min(room.settings.durationSec, rawElapsed);
      const accuracyPct = total > 0 ? Math.round((player.score / total) * 100) : 0;

      return {
        ...this.toPublicPlayer(player, room.hostId),
        rank: idx + 1,
        accuracyPct,
        elapsedSec,
      };
    });
  }

  private finishMatchInternal(
    room: InternalRoomState,
    reason: 'timeout' | 'all_finished',
    nowMs: number,
  ): void {
    if (room.phase === 'finished') return;
    room.phase = 'finished';
    room.endReason = reason;
    room.lastActivityMs = nowMs;
    room.leaderboard = this.buildLeaderboard(room, nowMs);
  }

  claimRoom(
    input: ClaimRoomInput,
  ): { ok: true; playerId: string; reconnectToken: string; room: PublicRoomState } | SingleRoomError {
    if (this.room !== null) {
      return {
        ok: false,
        code: 'CODE_IN_USE',
        message: 'Lobby code is already active.',
      };
    }

    const code = normalizeRoomCode(input.code);
    if (!isValidRoomCode(code) || isBlockedRoomCode(code)) {
      return { ok: false, code: 'INVALID_CODE', message: 'Invalid 4-letter lobby code.' };
    }

    const nameResult = validatePlayerName(input.playerName);
    if (!nameResult.ok) {
      return { ok: false, code: 'INVALID_NAME', message: nameResult.error };
    }

    const sizePreset =
      input.sizePreset && input.sizePreset in LOBBY_SIZE_PRESETS
        ? input.sizePreset
        : DEFAULT_SIZE_PRESET;
    const regions = normalizeRegions(input.regions) ?? [...CONTINENTS];
    const durationSec = clampDurationSec(input.durationSec, DEFAULT_TIMER_SEC);
    if (durationSec === null) {
      return { ok: false, code: 'INVALID_TIMER', message: 'Invalid timer duration.' };
    }

    const nowMs = this.now();
    const playerId = this.idGenerator();
    const reconnectToken = this.idGenerator();
    const totalFlags = getCodesForContinents(regions).length;
    const connected = Boolean(input.connectImmediately);

    const host: SingleRoomPlayerSnapshot = {
      id: playerId,
      reconnectToken,
      name: nameResult.name,
      connected,
      disconnectedAtMs: connected ? null : nowMs,
      guessedCodes: [],
      score: 0,
      finishedAll: false,
      finishedAtMs: null,
      lastCorrectAtMs: null,
      joinedAtMs: nowMs,
    };

    this.room = {
      code,
      phase: 'lobby',
      hostId: playerId,
      settings: {
        sizePreset,
        maxPlayers: LOBBY_SIZE_PRESETS[sizePreset].maxPlayers,
        regions,
        durationSec,
        totalFlags,
      },
      players: new Map([[playerId, host]]),
      deck: [],
      deckSet: new Set(),
      startedAtMs: null,
      endsAtMs: null,
      endReason: null,
      leaderboard: [],
      lastActivityMs: nowMs,
    };

    return {
      ok: true,
      playerId,
      reconnectToken,
      room: this.getPublicState()!,
    };
  }

  joinPlayer(
    rawPlayerName: string,
  ): { ok: true; playerId: string; reconnectToken: string; room: PublicRoomState } | SingleRoomError {
    if (!this.room) {
      return {
        ok: false,
        code: 'ROOM_NOT_FOUND',
        message: 'Lobby was not found or has ended.',
      };
    }

    const room = this.room;
    if (room.phase !== 'lobby') {
      return {
        ok: false,
        code: 'MATCH_ALREADY_STARTED',
        message: `Lobby ${room.code} is already in progress.`,
      };
    }

    if (room.players.size >= room.settings.maxPlayers) {
      return {
        ok: false,
        code: 'ROOM_FULL',
        message: `Lobby ${room.code} is full (${room.players.size}/${room.settings.maxPlayers} players).`,
      };
    }

    const nameResult = validatePlayerName(rawPlayerName);
    if (!nameResult.ok) {
      return { ok: false, code: 'INVALID_NAME', message: nameResult.error };
    }

    const lower = nameResult.name.toLowerCase();
    for (const existing of room.players.values()) {
      if (existing.name.toLowerCase() === lower) {
        return {
          ok: false,
          code: 'DUPLICATE_NAME',
          message: 'That name is already taken in this lobby.',
        };
      }
    }

    const nowMs = this.now();
    const playerId = this.idGenerator();
    const reconnectToken = this.idGenerator();

    room.players.set(playerId, {
      id: playerId,
      reconnectToken,
      name: nameResult.name,
      connected: true,
      disconnectedAtMs: null,
      guessedCodes: [],
      score: 0,
      finishedAll: false,
      finishedAtMs: null,
      lastCorrectAtMs: null,
      joinedAtMs: nowMs,
    });
    room.lastActivityMs = nowMs;

    return {
      ok: true,
      playerId,
      reconnectToken,
      room: this.getPublicState()!,
    };
  }

  reconnectPlayer(
    playerId: string,
    reconnectToken: string,
  ): { ok: true; room: PublicRoomState; guessedCodes: string[] } | SingleRoomError {
    if (!this.room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Lobby has ended.' };
    }
    const player = this.room.players.get(playerId);
    if (!player || player.reconnectToken !== reconnectToken) {
      return { ok: false, code: 'INVALID_SESSION', message: 'Session expired.' };
    }

    player.connected = true;
    player.disconnectedAtMs = null;
    this.room.lastActivityMs = this.now();

    return {
      ok: true,
      room: this.getPublicState()!,
      guessedCodes: [...player.guessedCodes],
    };
  }

  updateSettings(
    requesterId: string,
    patch: RoomSettingsPatch,
  ): { ok: true; room: PublicRoomState } | SingleRoomError {
    if (!this.room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Lobby not found.' };
    }
    const room = this.room;
    if (room.hostId !== requesterId) {
      return {
        ok: false,
        code: 'HOST_ONLY',
        message: 'Only the host can change lobby settings.',
      };
    }
    if (room.phase !== 'lobby') {
      return {
        ok: false,
        code: 'MATCH_IN_PROGRESS',
        message: 'Settings cannot be changed after the match starts.',
      };
    }

    let nextSizePreset = room.settings.sizePreset;
    let nextMaxPlayers = room.settings.maxPlayers;
    if (patch.sizePreset !== undefined) {
      if (!(patch.sizePreset in LOBBY_SIZE_PRESETS)) {
        return { ok: false, code: 'INVALID_SIZE', message: 'Invalid lobby size.' };
      }
      const preset = LOBBY_SIZE_PRESETS[patch.sizePreset];
      if (preset.maxPlayers < room.players.size) {
        return {
          ok: false,
          code: 'SIZE_TOO_SMALL',
          message: `Cannot shrink lobby below current ${room.players.size} players.`,
        };
      }
      nextSizePreset = preset.id;
      nextMaxPlayers = preset.maxPlayers;
    }

    let nextRegions = room.settings.regions;
    if (patch.regions !== undefined) {
      const normalized = normalizeRegions(patch.regions);
      if (!normalized) {
        return {
          ok: false,
          code: 'EMPTY_REGIONS',
          message: 'Select at least one continent.',
        };
      }
      nextRegions = normalized;
    }

    const nextDuration = clampDurationSec(patch.durationSec, room.settings.durationSec);
    if (nextDuration === null) {
      return { ok: false, code: 'INVALID_TIMER', message: 'Invalid timer duration.' };
    }

    const totalFlags = getCodesForContinents(nextRegions).length;
    room.settings = {
      sizePreset: nextSizePreset,
      maxPlayers: nextMaxPlayers,
      regions: nextRegions,
      durationSec: nextDuration,
      totalFlags,
    };
    room.lastActivityMs = this.now();

    return { ok: true, room: this.getPublicState()! };
  }

  startMatch(requesterId: string): { ok: true; room: PublicRoomState } | SingleRoomError {
    if (!this.room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Lobby not found.' };
    }
    const room = this.room;
    if (room.hostId !== requesterId) {
      return { ok: false, code: 'HOST_ONLY', message: 'Only the host can start the match.' };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, code: 'ALREADY_STARTED', message: 'Match already started.' };
    }

    const regionCodes = getCodesForContinents(room.settings.regions);
    if (regionCodes.length === 0) {
      return { ok: false, code: 'EMPTY_REGIONS', message: 'Select at least one continent.' };
    }

    const nowMs = this.now();
    const deck = this.shuffle(regionCodes);
    room.deck = deck;
    room.deckSet = new Set(deck);
    room.settings.totalFlags = deck.length;
    room.phase = 'playing';
    room.startedAtMs = nowMs;
    room.endsAtMs = nowMs + room.settings.durationSec * 1000;
    room.endReason = null;
    room.leaderboard = [];
    room.lastActivityMs = nowMs;

    for (const player of room.players.values()) {
      player.guessedCodes = [];
      player.score = 0;
      player.finishedAll = false;
      player.finishedAtMs = null;
      player.lastCorrectAtMs = null;
    }

    return { ok: true, room: this.getPublicState()! };
  }

  private areAllPlayersFinished(room: InternalRoomState): boolean {
    if (room.players.size === 0) return false;
    for (const p of room.players.values()) {
      if (!p.finishedAll) return false;
    }
    return true;
  }

  submitGuess(
    playerId: string,
    countryCode: string,
    rawGuess: string,
    viaEnter = false,
  ):
    | {
        ok: true;
        accepted: boolean;
        score: number;
        matchEnded: boolean;
        notice?: string;
        room: PublicRoomState;
      }
    | (SingleRoomError & { timedOutRoom?: PublicRoomState }) {
    if (!this.room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Lobby not found.' };
    }
    const room = this.room;
    const player = room.players.get(playerId);
    if (!player) {
      return { ok: false, code: 'PLAYER_NOT_FOUND', message: 'Player not in room.' };
    }
    if (room.phase !== 'playing') {
      return { ok: false, code: 'NOT_PLAYING', message: 'Match is not active.' };
    }

    const nowMs = this.now();
    if (room.endsAtMs !== null && nowMs > room.endsAtMs + 400) {
      this.finishMatchInternal(room, 'timeout', nowMs);
      return {
        ok: false,
        code: 'MATCH_TIMEOUT',
        message: 'Time expired — match auto-submitted.',
        timedOutRoom: this.getPublicState()!,
      };
    }

    const normalizedCode = countryCode.toLowerCase();
    if (
      player.finishedAll ||
      !room.deckSet.has(normalizedCode) ||
      player.guessedCodes.includes(normalizedCode)
    ) {
      return {
        ok: true,
        accepted: false,
        score: player.score,
        matchEnded: false,
        room: this.getPublicState()!,
      };
    }

    const country = COUNTRY_BY_CODE[normalizedCode];
    if (!country || !matchCountryAnswer(rawGuess, country, viaEnter)) {
      return {
        ok: true,
        accepted: false,
        score: player.score,
        matchEnded: false,
        room: this.getPublicState()!,
      };
    }

    player.guessedCodes.push(normalizedCode);
    player.score = player.guessedCodes.length;
    player.lastCorrectAtMs = nowMs;
    room.lastActivityMs = nowMs;

    let notice: string | undefined;
    if (player.score >= room.deck.length) {
      player.finishedAll = true;
      player.finishedAtMs = nowMs;
      notice = `${player.name} finished all ${room.deck.length} flags!`;
    }

    const allFinished = this.areAllPlayersFinished(room);
    if (allFinished) {
      this.finishMatchInternal(room, 'all_finished', nowMs);
    }

    return {
      ok: true,
      accepted: true,
      score: player.score,
      matchEnded: allFinished,
      notice,
      room: this.getPublicState()!,
    };
  }

  finishPlayer(
    playerId: string,
  ):
    | {
        ok: true;
        alreadyFinished: boolean;
        matchEnded: boolean;
        notice?: string;
        room: PublicRoomState;
      }
    | (SingleRoomError & { timedOutRoom?: PublicRoomState }) {
    if (!this.room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Lobby not found.' };
    }
    const room = this.room;
    const player = room.players.get(playerId);
    if (!player) {
      return { ok: false, code: 'PLAYER_NOT_FOUND', message: 'Player not in room.' };
    }
    if (room.phase !== 'playing') {
      return { ok: false, code: 'NOT_PLAYING', message: 'Match is not active.' };
    }

    const nowMs = this.now();
    if (room.endsAtMs !== null && nowMs > room.endsAtMs + 400) {
      this.finishMatchInternal(room, 'timeout', nowMs);
      return {
        ok: false,
        code: 'MATCH_TIMEOUT',
        message: 'Time expired — match auto-submitted.',
        timedOutRoom: this.getPublicState()!,
      };
    }

    if (player.finishedAll) {
      return {
        ok: true,
        alreadyFinished: true,
        matchEnded: false,
        room: this.getPublicState()!,
      };
    }

    player.finishedAll = true;
    player.finishedAtMs = nowMs;
    room.lastActivityMs = nowMs;

    const notice =
      player.score >= room.deck.length
        ? `${player.name} finished all ${room.deck.length} flags!`
        : `${player.name} finished (${player.score}/${room.deck.length}).`;

    const allFinished = this.areAllPlayersFinished(room);
    if (allFinished) {
      this.finishMatchInternal(room, 'all_finished', nowMs);
    }

    return {
      ok: true,
      alreadyFinished: false,
      matchEnded: allFinished,
      notice,
      room: this.getPublicState()!,
    };
  }

  finishMatch(reason: 'timeout' | 'all_finished'): PublicRoomState | null {
    if (!this.room || this.room.phase !== 'playing') return null;
    this.finishMatchInternal(this.room, reason, this.now());
    return this.getPublicState();
  }

  returnToLobby(requesterId: string): { ok: true; room: PublicRoomState } | SingleRoomError {
    if (!this.room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Lobby not found.' };
    }
    const room = this.room;
    if (room.hostId !== requesterId) {
      return {
        ok: false,
        code: 'HOST_ONLY',
        message: 'Only the host can return the lobby for a rematch.',
      };
    }
    if (room.phase !== 'finished') {
      return {
        ok: false,
        code: 'MATCH_NOT_FINISHED',
        message: 'Match must finish before returning to the lobby.',
      };
    }

    const nowMs = this.now();
    room.phase = 'lobby';
    room.deck = [];
    room.deckSet = new Set();
    room.startedAtMs = null;
    room.endsAtMs = null;
    room.endReason = null;
    room.leaderboard = [];
    room.lastActivityMs = nowMs;

    for (const [id, player] of room.players.entries()) {
      if (!player.connected && id !== room.hostId) {
        room.players.delete(id);
        continue;
      }
      player.guessedCodes = [];
      player.score = 0;
      player.finishedAll = false;
      player.finishedAtMs = null;
      player.lastCorrectAtMs = null;
    }

    return { ok: true, room: this.getPublicState()! };
  }

  kickPlayer(
    requesterId: string,
    targetPlayerId: string,
  ): { ok: true; kickedPlayerName: string; room: PublicRoomState } | SingleRoomError {
    if (!this.room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Lobby not found.' };
    }
    const room = this.room;
    if (room.hostId !== requesterId) {
      return { ok: false, code: 'HOST_ONLY', message: 'Only the host can remove players.' };
    }
    if (room.phase !== 'lobby') {
      return {
        ok: false,
        code: 'MATCH_IN_PROGRESS',
        message: 'Players cannot be kicked during an active match.',
      };
    }
    if (targetPlayerId === requesterId) {
      return { ok: false, code: 'INVALID_TARGET', message: 'Host cannot kick themselves.' };
    }

    const target = room.players.get(targetPlayerId);
    if (!target) {
      return { ok: false, code: 'PLAYER_NOT_FOUND', message: 'Player not found.' };
    }

    room.players.delete(targetPlayerId);
    room.lastActivityMs = this.now();
    return {
      ok: true,
      kickedPlayerName: target.name,
      room: this.getPublicState()!,
    };
  }

  private removePlayerInternal(
    room: InternalRoomState,
    playerId: string,
    nowMs: number,
    reason: 'left' | 'disconnected' = 'left',
  ): { terminated: boolean; notice?: string; room: PublicRoomState | null } {
    const removed = room.players.get(playerId);
    if (!removed) {
      return { terminated: false, room: this.getPublicState() };
    }

    room.players.delete(playerId);
    room.lastActivityMs = nowMs;

    if (room.players.size === 0) {
      this.room = null;
      return { terminated: true, room: null };
    }

    const reasonLabel = reason === 'disconnected' ? 'disconnected' : 'left';
    let notice: string;
    if (room.hostId === playerId) {
      const remaining = [...room.players.values()];
      const connectedOrdered = remaining
        .filter((p) => p.connected)
        .sort((a, b) => a.joinedAtMs - b.joinedAtMs);
      const fallbackOrdered = [...remaining].sort((a, b) => a.joinedAtMs - b.joinedAtMs);
      const nextHost = connectedOrdered[0] ?? fallbackOrdered[0]!;
      room.hostId = nextHost.id;
      notice = `${removed.name} ${reasonLabel} · ${nextHost.name} is now the host.`;
    } else if (reason === 'disconnected') {
      notice = `${removed.name} disconnected.`;
    } else if (room.phase === 'playing') {
      notice = `${removed.name} left the match.`;
    } else {
      notice = `${removed.name} left the lobby.`;
    }

    if (room.phase === 'playing') {
      let allFinished = true;
      for (const p of room.players.values()) {
        if (!p.finishedAll) {
          allFinished = false;
          break;
        }
      }
      if (allFinished) {
        this.finishMatchInternal(room, 'all_finished', nowMs);
      }
    }

    return { terminated: false, notice, room: this.getPublicState() };
  }

  leavePlayer(
    playerId: string,
    reason: 'left' | 'disconnected' = 'left',
  ): { terminated: boolean; notice?: string; room: PublicRoomState | null } {
    if (!this.room) {
      return { terminated: true, room: null };
    }
    return this.removePlayerInternal(this.room, playerId, this.now(), reason);
  }

  closeRoom(
    requesterId: string,
  ): { ok: true; affectedPlayerIds: string[]; code: string } | SingleRoomError {
    if (!this.room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Lobby not found.' };
    }
    if (this.room.hostId !== requesterId) {
      return { ok: false, code: 'HOST_ONLY', message: 'Only the host can close this lobby.' };
    }

    const code = this.room.code;
    const affectedPlayerIds = [...this.room.players.keys()];
    this.room = null;
    return { ok: true, affectedPlayerIds, code };
  }

  markDisconnected(playerId: string): PublicRoomState | null {
    if (!this.room) return null;
    const player = this.room.players.get(playerId);
    if (!player) return null;

    player.connected = false;
    player.disconnectedAtMs = this.now();
    return this.getPublicState();
  }

  getNextAlarmMs(): number | null {
    if (!this.room) return null;
    const room = this.room;
    let earliest = room.lastActivityMs + this.idleTtlMs;

    if (room.phase === 'playing' && room.endsAtMs !== null) {
      earliest = Math.min(earliest, room.endsAtMs);
    }

    for (const player of room.players.values()) {
      if (!player.connected && player.disconnectedAtMs !== null) {
        earliest = Math.min(earliest, player.disconnectedAtMs + this.disconnectGraceMs);
      }
    }

    return earliest;
  }

  sweep(nowMs: number = this.now()): SingleRoomSweepResult {
    if (!this.room) {
      return {
        active: false,
        expired: false,
        terminated: false,
        timedOut: false,
        updated: false,
        affectedPlayerIds: [],
        room: null,
      };
    }

    const room = this.room;
    if (nowMs - room.lastActivityMs >= this.idleTtlMs) {
      const affectedPlayerIds = [...room.players.keys()];
      this.room = null;
      return {
        active: false,
        expired: true,
        terminated: true,
        timedOut: false,
        updated: false,
        affectedPlayerIds,
        room: null,
      };
    }

    let timedOutThisTick = false;
    let updated = false;
    let latestNotice: string | undefined;

    if (room.phase === 'playing' && room.endsAtMs !== null && nowMs >= room.endsAtMs) {
      this.finishMatchInternal(room, 'timeout', nowMs);
      timedOutThisTick = true;
    }

    for (const [playerId, player] of [...room.players.entries()]) {
      if (
        !player.connected &&
        player.disconnectedAtMs !== null &&
        nowMs - player.disconnectedAtMs >= this.disconnectGraceMs
      ) {
        const outcome = this.removePlayerInternal(room, playerId, nowMs, 'disconnected');
        if (outcome.terminated) {
          return {
            active: false,
            expired: false,
            terminated: true,
            timedOut: false,
            updated: false,
            affectedPlayerIds: [],
            room: null,
          };
        }
        updated = true;
        if (outcome.notice) {
          latestNotice = outcome.notice;
        }
      }
    }

    return {
      active: true,
      expired: false,
      terminated: false,
      timedOut: timedOutThisTick,
      updated: updated && !timedOutThisTick,
      notice: latestNotice,
      affectedPlayerIds: [...room.players.keys()],
      room: this.getPublicState(),
    };
  }
}
