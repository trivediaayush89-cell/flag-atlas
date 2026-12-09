import type { Continent } from '../src/types/flag';

export type LobbySizePreset = '2' | '3-5' | '6-8' | '9-10';

export interface LobbySizeConfig {
  id: LobbySizePreset;
  label: string;
  caption: string;
  maxPlayers: number;
}

export const LOBBY_SIZE_PRESETS: Record<LobbySizePreset, LobbySizeConfig> = {
  '2': { id: '2', label: '2', caption: 'Duel', maxPlayers: 2 },
  '3-5': { id: '3-5', label: '3–5', caption: 'Squad', maxPlayers: 5 },
  '6-8': { id: '6-8', label: '6–8', caption: 'Party', maxPlayers: 8 },
  '9-10': { id: '9-10', label: '9–10', caption: 'Arena', maxPlayers: 10 },
};

export const LOBBY_SIZE_ORDER: readonly LobbySizePreset[] = ['2', '3-5', '6-8', '9-10'] as const;

export const TIMER_PRESET_MINUTES = [1, 2, 3, 5, 10, 18] as const;
export const MIN_TIMER_SEC = 30;
export const MAX_TIMER_SEC = 1800;
export const DEFAULT_TIMER_SEC = 300;
export const DEFAULT_SIZE_PRESET: LobbySizePreset = '3-5';

export type RoomPhase = 'lobby' | 'playing' | 'finished';

export interface RoomSettings {
  sizePreset: LobbySizePreset;
  maxPlayers: number;
  regions: Continent[];
  durationSec: number;
  totalFlags: number;
}

export interface PublicPlayer {
  id: string;
  name: string;
  isHost: boolean;
  connected: boolean;
  score: number;
  finishedAll: boolean;
  finishedAtMs: number | null;
  lastCorrectAtMs: number | null;
  joinedAtMs: number;
}

export interface LeaderboardEntry extends PublicPlayer {
  rank: number;
  accuracyPct: number;
  elapsedSec: number;
}

export interface PublicRoomState {
  code: string;
  phase: RoomPhase;
  hostId: string;
  settings: RoomSettings;
  players: PublicPlayer[];
  deck: string[];
  startedAtMs: number | null;
  endsAtMs: number | null;
  endReason: 'timeout' | 'all_finished' | null;
  leaderboard: LeaderboardEntry[];
}

export type ClientMessage =
  | {
      type: 'create_room';
      playerName: string;
      sizePreset?: LobbySizePreset;
      regions?: Continent[];
      durationSec?: number;
    }
  | {
      type: 'join_room';
      code: string;
      playerName: string;
    }
  | {
      type: 'reconnect_room';
      code: string;
      playerId: string;
      reconnectToken: string;
    }
  | {
      type: 'update_settings';
      sizePreset?: LobbySizePreset;
      regions?: Continent[];
      durationSec?: number;
    }
  | { type: 'start_match' }
  | {
      type: 'submit_guess';
      code: string;
      guess: string;
      viaEnter?: boolean;
    }
  | { type: 'finish_player' }
  | { type: 'return_to_lobby' }
  | { type: 'kick_player'; targetPlayerId: string }
  | { type: 'leave_room' }
  | { type: 'close_room' };

export type ServerMessage =
  | {
      type: 'session_joined';
      playerId: string;
      reconnectToken: string;
      guessedCodes: string[];
      room: PublicRoomState;
      serverNowMs: number;
    }
  | {
      type: 'room_state';
      room: PublicRoomState;
      serverNowMs: number;
      notice?: string;
    }
  | {
      type: 'guess_result';
      code: string;
      accepted: boolean;
      score: number;
    }
  | {
      type: 'room_closed';
      reason: 'host_closed' | 'kicked' | 'expired';
      message: string;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    };
