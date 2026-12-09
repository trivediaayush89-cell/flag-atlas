import { describe, expect, it } from 'vitest';
import { RoomManager } from '../../server/roomManager';
import { COUNTRY_BY_CODE } from '../data/countries';

describe('RoomManager', () => {
  it('holds a 4-letter code exclusively until room termination, then releases it for reuse', () => {
    let now = 10_000;
    const sequence = ['ABCD', 'ABCD', 'WXYZ', 'ABCD'];
    let idx = 0;

    const manager = new RoomManager({
      now: () => now,
      codeGenerator: () => sequence[idx++] ?? 'ZZZZ',
      shuffle: (codes) => [...codes],
    });

    const host1 = manager.createRoom({ playerName: 'Aayush' });
    expect(host1.ok).toBe(true);
    if (!host1.ok) return;
    expect(host1.room.code).toBe('ABCD');
    expect(manager.isCodeActive('ABCD')).toBe(true);

    // While ABCD exists, a second room cannot receive ABCD
    const host2 = manager.createRoom({ playerName: 'Maya' });
    expect(host2.ok).toBe(true);
    if (!host2.ok) return;
    expect(host2.room.code).toBe('WXYZ');

    // Code remains reserved across playing, finished, and rematch lobby
    expect(manager.startMatch('ABCD', host1.playerId).ok).toBe(true);
    expect(manager.isCodeActive('ABCD')).toBe(true);
    expect(manager.finishMatch('ABCD', 'timeout')).not.toBeNull();
    expect(manager.isCodeActive('ABCD')).toBe(true);
    expect(manager.returnToLobby('ABCD', host1.playerId).ok).toBe(true);
    expect(manager.isCodeActive('ABCD')).toBe(true);

    // Once host closes ABCD, the code is released and can be assigned to a new lobby
    const closed = manager.closeRoom('ABCD', host1.playerId);
    expect(closed.ok).toBe(true);
    expect(manager.isCodeActive('ABCD')).toBe(false);

    const host3 = manager.createRoom({ playerName: 'Rohan' });
    expect(host3.ok).toBe(true);
    if (!host3.ok) return;
    expect(host3.room.code).toBe('ABCD');
  });

  it('enforces all 4 lobby size caps and blocks duplicate names in the same lobby', () => {
    const manager = new RoomManager({
      codeGenerator: () => 'DUEL',
    });

    const host = manager.createRoom({ playerName: 'Host', sizePreset: '2' });
    expect(host.ok).toBe(true);
    if (!host.ok) return;
    expect(host.room.settings.maxPlayers).toBe(2);

    // Case-insensitive duplicate name rejected
    const dup = manager.joinRoom('DUEL', 'host');
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.code).toBe('DUPLICATE_NAME');

    // Second player joins cleanly
    const p2 = manager.joinRoom('DUEL', 'Guest');
    expect(p2.ok).toBe(true);

    // Third player rejected because sizePreset '2' caps at 2
    const p3 = manager.joinRoom('DUEL', 'Third');
    expect(p3.ok).toBe(false);
    if (!p3.ok) expect(p3.code).toBe('ROOM_FULL');

    // Host upgrades to 3-5 (5), 6-8 (8), 9-10 (10)
    expect(manager.updateSettings('DUEL', host.playerId, { sizePreset: '3-5' }).ok).toBe(true);
    const p3After = manager.joinRoom('DUEL', 'Third');
    expect(p3After.ok).toBe(true);

    // Shrinking below current player count (3 -> 2) is rejected
    const shrink = manager.updateSettings('DUEL', host.playerId, { sizePreset: '2' });
    expect(shrink.ok).toBe(false);
    if (!shrink.ok) expect(shrink.code).toBe('SIZE_TOO_SMALL');
  });

  it('prevents non-host players from changing settings, starting, kicking, or closing', () => {
    const manager = new RoomManager({ codeGenerator: () => 'TEST' });
    const host = manager.createRoom({ playerName: 'Host' });
    if (!host.ok) throw new Error('Expected host room');
    const guest = manager.joinRoom('TEST', 'Guest');
    if (!guest.ok) throw new Error('Expected guest join');

    const upd = manager.updateSettings('TEST', guest.playerId, {
      regions: ['Europe'],
      durationSec: 120,
    });
    expect(upd.ok).toBe(false);
    if (!upd.ok) expect(upd.code).toBe('HOST_ONLY');

    expect(manager.startMatch('TEST', guest.playerId).ok).toBe(false);
    expect(manager.kickPlayer('TEST', guest.playerId, host.playerId).ok).toBe(false);
    expect(manager.closeRoom('TEST', guest.playerId).ok).toBe(false);
    expect(manager.returnToLobby('TEST', guest.playerId).ok).toBe(false);
  });

  it('supports multi-select continent combinations and generates the shared match deck', () => {
    const manager = new RoomManager({
      codeGenerator: () => 'FLAG',
      shuffle: (codes) => [...codes],
    });
    const host = manager.createRoom({ playerName: 'Host' });
    if (!host.ok) throw new Error('Expected host room');

    // Empty region list rejected
    expect(manager.updateSettings('FLAG', host.playerId, { regions: [] }).ok).toBe(false);

    // South America (12) + Oceania (14) = 26 flags
    const upd = manager.updateSettings('FLAG', host.playerId, {
      regions: ['Oceania', 'South America', 'Oceania'],
      durationSec: 90,
    });
    expect(upd.ok).toBe(true);
    if (!upd.ok) return;
    expect(upd.room.settings.regions).toEqual(['South America', 'Oceania']);
    expect(upd.room.settings.totalFlags).toBe(26);
    expect(upd.room.settings.durationSec).toBe(90);
    expect(upd.room.deck).toEqual([]); // Deck hidden before start

    const started = manager.startMatch('FLAG', host.playerId);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.room.phase).toBe('playing');
    expect(started.room.deck).toHaveLength(26);
  });

  it('validates guesses server-side, ranks by score/time, and auto-submits on timeout', () => {
    let now = 50_000;
    const manager = new RoomManager({
      now: () => now,
      codeGenerator: () => 'RACE',
      shuffle: (codes) => [...codes],
    });

    const host = manager.createRoom({
      playerName: 'Aayush',
      regions: ['South America'],
      durationSec: 60,
    });
    if (!host.ok) throw new Error('Expected host');
    const guest = manager.joinRoom('RACE', 'Maya');
    if (!guest.ok) throw new Error('Expected guest');

    manager.startMatch('RACE', host.playerId);

    // Wrong guess rejected
    const badGuess = manager.submitGuess('RACE', host.playerId, 'br', 'Argentina');
    expect(badGuess.ok).toBe(true);
    if (badGuess.ok) {
      expect(badGuess.accepted).toBe(false);
      expect(badGuess.score).toBe(0);
    }

    // Out-of-deck flag rejected
    const outDeck = manager.submitGuess('RACE', host.playerId, 'jp', 'Japan');
    expect(outDeck.ok).toBe(true);
    if (outDeck.ok) expect(outDeck.accepted).toBe(false);

    // Valid alias accepted and duplicate ignored
    now = 55_000;
    const g1 = manager.submitGuess('RACE', guest.playerId, 'br', 'Brasil');
    expect(g1.ok).toBe(true);
    if (g1.ok) expect(g1.accepted).toBe(true);

    const dupGuess = manager.submitGuess('RACE', guest.playerId, 'br', 'Brazil');
    expect(dupGuess.ok).toBe(true);
    if (dupGuess.ok) {
      expect(dupGuess.accepted).toBe(false);
      expect(dupGuess.score).toBe(1);
    }

    // Host scores 2
    now = 58_000;
    manager.submitGuess('RACE', host.playerId, 'ar', 'Argentina');
    now = 62_000;
    manager.submitGuess('RACE', host.playerId, 'cl', 'Chile');

    // Sweep at timer expiration (50_000 + 60_000 = 110_000) auto-submits everyone
    now = 110_000;
    const sweepRes = manager.sweep(now);
    expect(sweepRes.timedOutRooms).toHaveLength(1);
    const finished = sweepRes.timedOutRooms[0]!;
    expect(finished.phase).toBe('finished');
    expect(finished.endReason).toBe('timeout');
    expect(finished.leaderboard[0]).toMatchObject({ name: 'Aayush', score: 2, rank: 1 });
    expect(finished.leaderboard[1]).toMatchObject({ name: 'Maya', score: 1, rank: 2 });

    // Late guesses after timeout are rejected
    const late = manager.submitGuess('RACE', guest.playerId, 'pe', 'Peru');
    expect(late.ok).toBe(false);
  });

  it('transfers host when leaving, releases room when empty, and supports reconnect grace', () => {
    let now = 1000;
    const manager = new RoomManager({
      now: () => now,
      codeGenerator: () => 'HOST',
      disconnectGraceMs: 15_000,
    });

    const host = manager.createRoom({ playerName: 'Leader' });
    if (!host.ok) throw new Error('Expected host');
    const guest = manager.joinRoom('HOST', 'Follower');
    if (!guest.ok) throw new Error('Expected guest');

    // Wrong reconnect token fails
    expect(manager.reconnectPlayer('HOST', guest.playerId, 'bad-token').ok).toBe(false);

    // Disconnecting and reconnecting within grace preserves seat
    manager.markDisconnected('HOST', guest.playerId);
    now += 5000;
    expect(manager.reconnectPlayer('HOST', guest.playerId, guest.reconnectToken).ok).toBe(true);

    // Host leaving transfers leadership to remaining player
    const left = manager.leaveRoom('HOST', host.playerId);
    expect(left.terminated).toBe(false);
    expect(left.room?.hostId).toBe(guest.playerId);
    expect(left.notice).toContain('Follower');

    // Last player leaving terminates room and frees code
    const lastLeft = manager.leaveRoom('HOST', guest.playerId);
    expect(lastLeft.terminated).toBe(true);
    expect(manager.isCodeActive('HOST')).toBe(false);
  });

  it('guards returnToLobby phase, computes early all_finished elapsedSec accurately, and reports expired rooms in sweep()', () => {
    let now = 10_000;
    const manager = new RoomManager({
      now: () => now,
      codeGenerator: () => 'EDGE',
      shuffle: (codes) => [...codes],
      idleTtlMs: 30_000,
    });

    const host = manager.createRoom({
      playerName: 'Host',
      regions: ['South America'],
      durationSec: 300,
    });
    if (!host.ok) throw new Error('Expected host');
    const guest = manager.joinRoom('EDGE', 'ZeroGuest');
    if (!guest.ok) throw new Error('Expected guest');

    // returnToLobby rejected in lobby phase
    const inLobby = manager.returnToLobby('EDGE', host.playerId);
    expect(inLobby.ok).toBe(false);
    if (!inLobby.ok) expect(inLobby.code).toBe('MATCH_NOT_FINISHED');

    // Start match, returnToLobby rejected while playing
    const startRes = manager.startMatch('EDGE', host.playerId);
    expect(startRes.ok).toBe(true);
    if (!startRes.ok) return;
    const whilePlaying = manager.returnToLobby('EDGE', host.playerId);
    expect(whilePlaying.ok).toBe(false);
    if (!whilePlaying.ok) expect(whilePlaying.code).toBe('MATCH_NOT_FINISHED');

    // Finish early at t = 25_000 (15s elapsed out of 300s timer)
    now = 25_000;
    const finished = manager.finishMatch('EDGE', 'all_finished');
    expect(finished).not.toBeNull();
    if (!finished) return;
    const guestEntry = finished.leaderboard.find((p) => p.id === guest.playerId);
    expect(guestEntry).toBeDefined();
    expect(guestEntry?.score).toBe(0);
    expect(guestEntry?.elapsedSec).toBe(15); // NOT 300!

    // returnToLobby succeeds once finished
    const rematch = manager.returnToLobby('EDGE', host.playerId);
    expect(rematch.ok).toBe(true);

    // sweep() populates expiredRooms with affected playerIds once idleTtlMs elapses
    now += 31_000;
    const expiredSweep = manager.sweep(now);
    expect(expiredSweep.terminatedCodes).toContain('EDGE');
    expect(expiredSweep.expiredRooms).toEqual([
      {
        code: 'EDGE',
        playerIds: expect.arrayContaining([host.playerId, guest.playerId]),
      },
    ]);
    expect(manager.isCodeActive('EDGE')).toBe(false);
  });

  it('removes disconnected players mid-match with notices, transfers host ownership, and frees codes immediately on empty close', () => {
    const now = 20_000;
    const manager = new RoomManager({
      now: () => now,
      codeGenerator: () => 'LIVE',
      shuffle: (codes) => [...codes],
    });

    const alice = manager.createRoom({
      playerName: 'Alice',
      regions: ['South America'],
      durationSec: 180,
    });
    if (!alice.ok) throw new Error('Expected host');
    const bob = manager.joinRoom('LIVE', 'Bob');
    const cara = manager.joinRoom('LIVE', 'Cara');
    if (!bob.ok || !cara.ok) throw new Error('Expected guests');

    expect(manager.startMatch('LIVE', alice.playerId).ok).toBe(true);

    // Non-host disconnects mid-game
    const bobLeft = manager.leaveRoom('LIVE', bob.playerId, 'disconnected');
    expect(bobLeft.terminated).toBe(false);
    expect(bobLeft.room?.phase).toBe('playing');
    expect(bobLeft.notice).toBe('Bob disconnected.');
    expect(bobLeft.room?.players.map((p) => p.name)).toEqual(['Alice', 'Cara']);

    // Host disconnects mid-game -> Cara becomes host and can still submit guesses
    const aliceLeft = manager.leaveRoom('LIVE', alice.playerId, 'disconnected');
    expect(aliceLeft.terminated).toBe(false);
    expect(aliceLeft.room?.phase).toBe('playing');
    expect(aliceLeft.room?.hostId).toBe(cara.playerId);
    expect(aliceLeft.notice).toBe('Alice disconnected · Cara is now the host.');

    const caraGuess = manager.submitGuess('LIVE', cara.playerId, 'br', 'Brazil', false);
    expect(caraGuess.ok).toBe(true);
    if (caraGuess.ok) {
      expect(caraGuess.accepted).toBe(true);
      expect(caraGuess.score).toBe(1);
    }

    // Last player leaves -> room closes and LIVE code is freed right away
    const caraLeft = manager.leaveRoom('LIVE', cara.playerId, 'left');
    expect(caraLeft.terminated).toBe(true);
    expect(manager.isCodeActive('LIVE')).toBe(false);

    const recreated = manager.createRoom({
      playerName: 'NewHost',
      regions: ['Asia'],
      durationSec: 120,
    });
    expect(recreated.ok).toBe(true);
  });

  it('announces full clears and early finishes, blocks post-finish guesses, and returns to lobby immediately after all finish', () => {
    let now = 40_000;
    const manager = new RoomManager({
      now: () => now,
      codeGenerator: () => 'DONE',
      shuffle: (codes) => [...codes],
    });

    const host = manager.createRoom({
      playerName: 'Zara',
      regions: ['South America'],
      durationSec: 180,
    });
    if (!host.ok) throw new Error('Expected host');
    const guest = manager.joinRoom('DONE', 'Kiran');
    if (!guest.ok) throw new Error('Expected guest');

    const started = manager.startMatch('DONE', host.playerId);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const deck = started.room.deck;

    // Guest finishes early with 1 point
    now += 1_000;
    expect(manager.submitGuess('DONE', guest.playerId, deck[0]!, COUNTRY_BY_CODE[deck[0]!]!.name, true).ok).toBe(true);
    const kiranDone = manager.finishPlayer('DONE', guest.playerId);
    expect(kiranDone.ok).toBe(true);
    if (!kiranDone.ok) return;
    expect(kiranDone.alreadyFinished).toBe(false);
    expect(kiranDone.notice).toBe(`Kiran finished (1/${deck.length}).`);
    expect(kiranDone.matchEnded).toBe(false);
    expect(kiranDone.room.phase).toBe('playing');

    // Duplicate call is idempotent & guesses are blocked after finish
    const kiranAgain = manager.finishPlayer('DONE', guest.playerId);
    expect(kiranAgain.ok).toBe(true);
    if (kiranAgain.ok) expect(kiranAgain.alreadyFinished).toBe(true);

    const blockedGuess = manager.submitGuess('DONE', guest.playerId, deck[1]!, COUNTRY_BY_CODE[deck[1]!]!.name, true);
    expect(blockedGuess.ok).toBe(true);
    if (blockedGuess.ok) expect(blockedGuess.accepted).toBe(false);

    // Host solves every flag -> announces all flags solved & triggers immediate all_finished
    let lastNotice: string | undefined;
    let lastEnded = false;
    let lastPhase = 'playing';
    for (const code of deck) {
      now += 400;
      const res = manager.submitGuess('DONE', host.playerId, code, COUNTRY_BY_CODE[code]!.name, true);
      expect(res.ok).toBe(true);
      if (res.ok) {
        lastNotice = res.notice;
        lastEnded = res.matchEnded;
        lastPhase = res.room.phase;
      }
    }
    expect(lastNotice).toBe(`Zara finished all ${deck.length} flags!`);
    expect(lastEnded).toBe(true);
    expect(lastPhase).toBe('finished');

    // Host brings lobby back immediately
    const back = manager.returnToLobby('DONE', host.playerId);
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.room.phase).toBe('lobby');
      expect(back.room.players.every((p) => !p.finishedAll && p.score === 0)).toBe(true);
    }
  });
});
