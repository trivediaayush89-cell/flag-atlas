import {
  isBlockedRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  validatePlayerName,
} from '../shared/moderation';
import type { LobbySizePreset } from '../shared/multiplayerTypes';
import { cryptoRandomInt } from '../shared/singleRoom';
import type { Continent } from '../src/types/flag';
import { FlagRoom } from './flagRoom';

export { FlagRoom };

export interface WorkerEnv {
  FLAG_ROOMS: DurableObjectNamespace<FlagRoom>;
}

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const MAX_CREATE_ATTEMPTS = 25;
const MAX_BODY_BYTES = 4096;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonWithCors(body: unknown, status = 200): Response {
  return withCors(Response.json(body, { status }));
}

function generateCandidateCode(): string {
  for (let i = 0; i < 40; i += 1) {
    let code = '';
    for (let j = 0; j < 4; j += 1) {
      code += CODE_ALPHABET.charAt(cryptoRandomInt(CODE_ALPHABET.length));
    }
    if (!isBlockedRoomCode(code)) {
      return code;
    }
  }
  return 'FLAG';
}

interface CreateRoomPayload {
  playerName?: unknown;
  sizePreset?: unknown;
  regions?: unknown;
  durationSec?: unknown;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonWithCors({ ok: true, runtime: 'cloudflare-workers' });
    }

    if (request.method === 'POST' && url.pathname === '/api/rooms') {
      let rawText: string;
      try {
        rawText = await request.text();
      } catch {
        return jsonWithCors({ code: 'INVALID_JSON', message: 'Malformed request body.' }, 400);
      }

      if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
        return jsonWithCors({ code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large.' }, 413);
      }

      let payload: CreateRoomPayload;
      try {
        payload = JSON.parse(rawText) as CreateRoomPayload;
      } catch {
        return jsonWithCors({ code: 'INVALID_JSON', message: 'Malformed JSON body.' }, 400);
      }

      if (!payload || typeof payload !== 'object' || typeof payload.playerName !== 'string') {
        return jsonWithCors({ code: 'INVALID_NAME', message: 'Enter a valid display name.' }, 400);
      }

      const nameCheck = validatePlayerName(payload.playerName);
      if (!nameCheck.ok) {
        return jsonWithCors({ code: 'INVALID_NAME', message: nameCheck.error }, 400);
      }

      if (payload.regions !== undefined && !Array.isArray(payload.regions)) {
        return jsonWithCors({ code: 'INVALID_MESSAGE', message: 'Invalid region list.' }, 400);
      }

      for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt += 1) {
        const candidateCode = generateCandidateCode();
        const stub = env.FLAG_ROOMS.get(env.FLAG_ROOMS.idFromName(candidateCode));
        const res = await stub.fetch('https://room/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: candidateCode,
            playerName: nameCheck.name,
            sizePreset: payload.sizePreset as LobbySizePreset | undefined,
            regions: payload.regions as Continent[] | undefined,
            durationSec:
              typeof payload.durationSec === 'number' ? payload.durationSec : undefined,
          }),
        });

        if (res.status === 409) {
          continue;
        }

        const body = (await res.json()) as unknown;
        return jsonWithCors(body, res.status);
      }

      return jsonWithCors(
        { code: 'CODE_EXHAUSTED', message: 'Unable to allocate lobby code. Please retry.' },
        503,
      );
    }

    const wsRoomMatch = /^\/ws\/room\/([^/]+)$/.exec(url.pathname);
    if (request.method === 'GET' && wsRoomMatch) {
      const upgradeHeader = request.headers.get('Upgrade');
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
        return withCors(new Response('Expected WebSocket upgrade', { status: 426 }));
      }

      const rawCode = wsRoomMatch[1] ?? '';
      const normalized = normalizeRoomCode(rawCode);
      if (!isValidRoomCode(normalized) || rawCode.toUpperCase() !== normalized) {
        return jsonWithCors({ code: 'INVALID_CODE', message: 'Invalid 4-letter room code.' }, 400);
      }

      const stub = env.FLAG_ROOMS.get(env.FLAG_ROOMS.idFromName(normalized));
      return stub.fetch(new Request('https://room/ws', request));
    }

    return jsonWithCors({ code: 'NOT_FOUND', message: 'Route not found.' }, 404);
  },
};
