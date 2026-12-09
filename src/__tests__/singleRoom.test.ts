import { describe, expect, it } from 'vitest';
import { SingleRoomEngine } from '../../shared/singleRoom';

describe('SingleRoomEngine (Durable Object state engine)', () => {
  it('claims room atomically, guards CODE_IN_USE, survives snapshot round-trip, and frees on close', () => {
    let now = 10_000;
    const engine = new SingleRoomEngine({
      now: () => now,
      shuffle: (codes) => [...codes],
    });

    expect(engine.isActive()).toBe(false);
    expect(engine.getNextAlarmMs()).toBeNull();

    const claimed = engine.claimRoom({
      code: 'abcd',
      playerName: 'Aayush',
      sizePreset: '3-5',
      regions: ['South America'],
      durationSec: 120,
    });
    expect(claimed.ok).toBe(true);
    if (!claimed.ok) return;
    expect(claimed.room.code).toBe('ABCD');
    expect(claimed.room.players[0]?.connected).toBe(false);

    // Duplicate claim while active is rejected
    const collision = engine.claimRoom({ code: 'ABCD', playerName: 'Maya' });
    expect(collision.ok).toBe(false);
    if (!collision.ok) expect(collision.code).toBe('CODE_IN_USE');

    // Host connects via WS -> reconnectPlayer sets connected = true
    const rec = engine.reconnectPlayer(claimed.playerId, claimed.reconnectToken);
    expect(rec.ok).toBe(true);
    if (rec.ok) expect(rec.room.players[0]?.connected).toBe(true);

    // Hibernation round-trip via JSON snapshot
    const snapshot = engine.toSnapshot();
    expect(snapshot).not.toBeNull();
    const rehydrated = new SingleRoomEngine({
      now: () => now,
      shuffle: (codes) => [...codes],
    });
    rehydrated.loadSnapshot(JSON.parse(JSON.stringify(snapshot)));
    expect(rehydrated.isActive()).toBe(true);
    expect(rehydrated.getCode()).toBe('ABCD');

    // Closing clears snapshot and next alarm so DO storage can be wiped
    const closed = rehydrated.closeRoom(claimed.playerId);
    expect(closed.ok).toBe(true);
    expect(rehydrated.isActive()).toBe(false);
    expect(rehydrated.toSnapshot()).toBeNull();
    expect(rehydrated.getNextAlarmMs()).toBeNull();
  });

  it('computes earliest alarm timestamp and handles match lifecycle, early all_finished, and returnToLobby guard', () => {
    let now = 50_000;
    const engine = new SingleRoomEngine({
      now: () => now,
      shuffle: (codes) => [...codes],
      disconnectGraceMs: 15_000,
      idleTtlMs: 3_600_000,
    });

    const claimed = engine.claimRoom({
      code: 'RACE',
      playerName: 'Host',
      regions: ['South America'],
      durationSec: 300,
      connectImmediately: true,
    });
    if (!claimed.ok) throw new Error('Expected room claim');

    // Idle TTL alarm scheduled when everyone is connected in lobby
    expect(engine.getNextAlarmMs()).toBe(50_000 + 3_600_000);

    const guest = engine.joinPlayer('Guest');
    if (!guest.ok) throw new Error('Expected guest join');

    // Disconnected guest pulls next alarm forward to +15s grace
    now = 55_000;
    engine.markDisconnected(guest.playerId);
    expect(engine.getNextAlarmMs()).toBe(55_000 + 15_000);

    // Guest reconnects cleanly
    now = 56_000;
    expect(engine.reconnectPlayer(guest.playerId, guest.reconnectToken).ok).toBe(true);

    // returnToLobby rejected before finished phase
    const earlyRematch = engine.returnToLobby(claimed.playerId);
    expect(earlyRematch.ok).toBe(false);
    if (!earlyRematch.ok) expect(earlyRematch.code).toBe('MATCH_NOT_FINISHED');

    // Start match pulls alarm to endsAtMs (now + 300_000)
    const started = engine.startMatch(claimed.playerId);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(engine.getNextAlarmMs()).toBe(56_000 + 300_000);

    // Host scores 1 valid flag
    now = 66_000;
    const g1 = engine.submitGuess(claimed.playerId, 'br', 'Brasil', false);
    expect(g1.ok).toBe(true);
    if (g1.ok) {
      expect(g1.accepted).toBe(true);
      expect(g1.score).toBe(1);
    }

    // Finish early (all_finished) at 15s elapsed -> 0-score guest gets 15s elapsed, not 300s
    now = 71_000;
    const finished = engine.finishMatch('all_finished');
    expect(finished).not.toBeNull();
    const guestEntry = finished?.leaderboard.find((p) => p.id === guest.playerId);
    expect(guestEntry?.score).toBe(0);
    expect(guestEntry?.elapsedSec).toBe(15);

    // returnToLobby allowed now
    expect(engine.returnToLobby(claimed.playerId).ok).toBe(true);
  });

  it('handles sweep() disconnect grace host transfer, timeout, empty termination, and idle expiration', () => {
    let now = 1_000;
    const engine = new SingleRoomEngine({
      now: () => now,
      shuffle: (codes) => [...codes],
      disconnectGraceMs: 15_000,
      idleTtlMs: 60_000,
    });

    const host = engine.claimRoom({
      code: 'ALRM',
      playerName: 'Leader',
      regions: ['South America'],
      durationSec: 40,
      connectImmediately: true,
    });
    if (!host.ok) throw new Error('Expected host');
    const guest = engine.joinPlayer('Follower');
    if (!guest.ok) throw new Error('Expected guest');

    // Leader disconnects -> 15s later sweep transfers host to Follower
    now = 2_000;
    engine.markDisconnected(host.playerId);
    now = 17_000;
    const transferSweep = engine.sweep(now);
    expect(transferSweep.active).toBe(true);
    expect(transferSweep.updated).toBe(true);
    expect(transferSweep.room?.hostId).toBe(guest.playerId);
    expect(transferSweep.notice).toContain('Follower');

    // Start match and let timer expire
    engine.startMatch(guest.playerId);
    now = 17_000 + 40_000;
    const timeoutSweep = engine.sweep(now);
    expect(timeoutSweep.timedOut).toBe(true);
    expect(timeoutSweep.room?.endReason).toBe('timeout');

    // Idle expiration notifies affected player IDs and resets engine
    now += 61_000;
    const expiredSweep = engine.sweep(now);
    expect(expiredSweep.expired).toBe(true);
    expect(expiredSweep.terminated).toBe(true);
    expect(expiredSweep.affectedPlayerIds).toEqual([guest.playerId]);
    expect(engine.isActive()).toBe(false);
  });
});
