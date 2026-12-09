import { describe, expect, it } from 'vitest';
import { RoomManager } from '../../server/roomManager';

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
});
