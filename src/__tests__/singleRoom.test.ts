import { describe, expect, it } from 'vitest';
import { SingleRoomEngine } from '../../shared/singleRoom';
import { COUNTRY_BY_CODE } from '../data/countries';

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

  it('immediately removes disconnected players with notices, transfers host mid-match, and terminates empty rooms', () => {
    let now = 5_000;
    const engine = new SingleRoomEngine({
      now: () => now,
      shuffle: (codes) => [...codes],
    });

    const alpha = engine.claimRoom({
      code: 'MIDG',
      playerName: 'Alpha',
      regions: ['South America'],
      durationSec: 120,
      connectImmediately: true,
    });
    if (!alpha.ok) throw new Error('Expected host');
    const beta = engine.joinPlayer('Beta');
    const gamma = engine.joinPlayer('Gamma');
    if (!beta.ok || !gamma.ok) throw new Error('Expected guests');

    // Non-host disconnect in lobby removes them and returns concise 1-line notice
    const betaOut = engine.leavePlayer(beta.playerId, 'disconnected');
    expect(betaOut.terminated).toBe(false);
    expect(betaOut.notice).toBe('Beta disconnected.');
    expect(betaOut.room?.players.map((p) => p.id)).toEqual([alpha.playerId, gamma.playerId]);

    // Start match, then host disconnects mid-game -> host transfers and match stays active
    const started = engine.startMatch(alpha.playerId);
    expect(started.ok).toBe(true);

    const alphaOut = engine.leavePlayer(alpha.playerId, 'disconnected');
    expect(alphaOut.terminated).toBe(false);
    expect(alphaOut.room?.phase).toBe('playing');
    expect(alphaOut.room?.hostId).toBe(gamma.playerId);
    expect(alphaOut.notice).toBe('Alpha disconnected · Gamma is now the host.');
    expect(alphaOut.room?.players.map((p) => p.id)).toEqual([gamma.playerId]);

    // Last player disconnecting mid-game terminates the room immediately
    const gammaOut = engine.leavePlayer(gamma.playerId, 'disconnected');
    expect(gammaOut.terminated).toBe(true);
    expect(gammaOut.room).toBeNull();
    expect(engine.isActive()).toBe(false);

    // Also terminates immediately if last player leaves during finished phase
    const soloHost = engine.claimRoom({
      code: 'ENDR',
      playerName: 'Solo',
      regions: ['South America'],
      durationSec: 60,
      connectImmediately: true,
    });
    if (!soloHost.ok) throw new Error('Expected solo host');
    expect(engine.startMatch(soloHost.playerId).ok).toBe(true);
    expect(engine.finishMatch('timeout')?.phase).toBe('finished');
    const soloOut = engine.leavePlayer(soloHost.playerId, 'left');
    expect(soloOut.terminated).toBe(true);
    expect(engine.isActive()).toBe(false);
  });

  it('announces full clear or early finishPlayer, rejects further guesses, finishes immediately when all done, and returns to lobby', () => {
    let now = 30_000;
    const engine = new SingleRoomEngine({
      now: () => now,
      shuffle: (codes) => [...codes],
    });

    const host = engine.claimRoom({
      code: 'FINN',
      playerName: 'Nadia',
      regions: ['South America'],
      durationSec: 180,
      connectImmediately: true,
    });
    if (!host.ok) throw new Error('Expected host');
    const guest = engine.joinPlayer('Rohan');
    if (!guest.ok) throw new Error('Expected guest');

    const started = engine.startMatch(host.playerId);
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const deck = started.room.deck;
    // Guest solves all flags -> emits "Rohan finished all 12 flags!" notice
    let lastNotice: string | undefined;
    for (const code of deck) {
      now += 500;
      const g = engine.submitGuess(guest.playerId, code, COUNTRY_BY_CODE[code]!.name, true);
      expect(g.ok).toBe(true);
      if (g.ok) lastNotice = g.notice;
    }
    expect(lastNotice).toBe(`Rohan finished all ${deck.length} flags!`);
    expect(engine.getPublicState()?.phase).toBe('playing');

    // Host solves 2 flags then finishes early
    now += 1_000;
    expect(engine.submitGuess(host.playerId, deck[0]!, COUNTRY_BY_CODE[deck[0]!]!.name, true).ok).toBe(true);
    expect(engine.submitGuess(host.playerId, deck[1]!, COUNTRY_BY_CODE[deck[1]!]!.name, true).ok).toBe(true);

    // Finish early while still another flag left -> no wait for timer, returns all_finished
    const earlyFinish = engine.finishPlayer(host.playerId);
    expect(earlyFinish.ok).toBe(true);
    if (!earlyFinish.ok) return;
    expect(earlyFinish.alreadyFinished).toBe(false);
    expect(earlyFinish.notice).toBe(`Nadia finished (2/${deck.length}).`);
    expect(earlyFinish.matchEnded).toBe(true);
    expect(earlyFinish.room.phase).toBe('finished');
    expect(earlyFinish.room.endReason).toBe('all_finished');

    // Start a second match where Host finishes early FIRST while Guest keeps playing
    const rematch = engine.returnToLobby(host.playerId);
    expect(rematch.ok).toBe(true);
    expect(rematch.ok && rematch.room.phase).toBe('lobby');
    expect(rematch.ok && rematch.room.players.every((p) => !p.finishedAll && p.score === 0)).toBe(true);

    const started2 = engine.startMatch(host.playerId);
    expect(started2.ok).toBe(true);
    if (!started2.ok) return;

    const hostFinishFirst = engine.finishPlayer(host.playerId);
    expect(hostFinishFirst.ok).toBe(true);
    if (!hostFinishFirst.ok) return;
    expect(hostFinishFirst.notice).toBe(`Nadia finished (0/${deck.length}).`);
    expect(hostFinishFirst.matchEnded).toBe(false);
    expect(hostFinishFirst.room.phase).toBe('playing');

    // Duplicate finishPlayer is idempotent without duplicate notice
    const repeat = engine.finishPlayer(host.playerId);
    expect(repeat.ok).toBe(true);
    if (repeat.ok) {
      expect(repeat.alreadyFinished).toBe(true);
      expect(repeat.notice).toBeUndefined();
    }

    // Finished player cannot submit further guesses
    const postGuess = engine.submitGuess(host.playerId, deck[0]!, COUNTRY_BY_CODE[deck[0]!]!.name, true);
    expect(postGuess.ok).toBe(true);
    if (postGuess.ok) {
      expect(postGuess.accepted).toBe(false);
      expect(postGuess.score).toBe(0);
    }

    // Last unfinished player finishes -> match ends immediately
    const guestFinishes = engine.finishPlayer(guest.playerId);
    expect(guestFinishes.ok).toBe(true);
    if (guestFinishes.ok) {
      expect(guestFinishes.notice).toBe(`Rohan finished (0/${deck.length}).`);
      expect(guestFinishes.matchEnded).toBe(true);
      expect(guestFinishes.room.phase).toBe('finished');
      expect(guestFinishes.room.endReason).toBe('all_finished');
    }
  });
});
