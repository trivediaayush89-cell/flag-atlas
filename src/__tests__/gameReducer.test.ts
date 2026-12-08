import { describe, expect, it } from 'vitest';
import { createInitialGameState, gameReducer } from '../lib/gameReducer';

describe('gameReducer', () => {
  it('auto-starts from idle, records correct answers, and transitions to completed', () => {
    let state = createInitialGameState({
      mode: 'quiz',
      difficulty: 'standard',
      shuffledCodes: ['jp', 'fr', 'br'],
    });

    expect(state.status).toBe('idle');
    expect(state.remainingSec).toBe(1080);
    expect(state.hasCompletedInitialPass).toBe(false);

    state = gameReducer(state, { type: 'SET_INPUT', value: 'japa' });
    expect(state.status).toBe('playing');
    expect(state.inputValue).toBe('japa');
    expect(state.guessed).toHaveLength(0);

    state = gameReducer(state, { type: 'SET_INPUT', value: 'japan' });
    expect(state.guessed).toHaveLength(1);
    expect(state.guessed[0]).toMatchObject({ code: 'jp', order: 1, hintUsed: false });
    expect(state.inputValue).toBe('');
    expect(state.lastCorrect?.name).toBe('Japan');
    expect(state.remainingCodes).toEqual(['fr', 'br']);
    expect(state.seenCodes).toContain('fr');

    state = gameReducer(state, { type: 'TRIGGER_HINT' });
    expect(state.inputValue).toBe('F');
    state = gameReducer(state, { type: 'SET_INPUT', value: 'France' });
    expect(state.guessed[0]).toMatchObject({ code: 'fr', order: 2, hintUsed: true });

    state = gameReducer(state, { type: 'SET_INPUT', value: 'Brazil' });
    expect(state.status).toBe('completed');
    expect(state.remainingCodes).toEqual([]);
    expect(state.guessed).toHaveLength(3);
  });

  it('tracks hasCompletedInitialPass accurately across Prev/Next cycling', () => {
    let state = createInitialGameState({
      mode: 'practice',
      region: 'South America',
      shuffledCodes: ['ar', 'br', 'cl', 'pe'],
    });

    expect(state.hasCompletedInitialPass).toBe(false);
    expect(state.seenCodes).toEqual(['ar']);

    // Pressing Prev immediately wraps to last item without falsely marking full pass complete
    state = gameReducer(state, { type: 'PREV_FLAG' });
    expect(state.remainingCodes[state.currentIndex]).toBe('pe');
    expect(state.seenCodes).toEqual(['ar', 'pe']);
    expect(state.hasCompletedInitialPass).toBe(false);

    state = gameReducer(state, { type: 'NEXT_FLAG' }); // back to ar
    state = gameReducer(state, { type: 'NEXT_FLAG' }); // br
    expect(state.hasCompletedInitialPass).toBe(false);

    state = gameReducer(state, { type: 'NEXT_FLAG' }); // cl — all 4 seen!
    expect(state.seenCodes).toHaveLength(4);
    expect(state.hasCompletedInitialPass).toBe(true);
  });

  it('handles Enter submission for "us" and countdown timeout', () => {
    let state = createInitialGameState({
      mode: 'quiz',
      difficulty: 'speedrun',
      shuffledCodes: ['us', 'ca'],
    });

    state = gameReducer(state, { type: 'SET_INPUT', value: 'us' });
    expect(state.guessed).toHaveLength(0);

    state = gameReducer(state, { type: 'SUBMIT_ENTER' });
    expect(state.guessed).toHaveLength(1);
    expect(state.guessed[0]?.code).toBe('us');

    // Simulate countdown reaching zero
    const nearTimeout = { ...state, remainingSec: 1 };
    const timedOut = gameReducer(nearTimeout, { type: 'TICK' });
    expect(timedOut.remainingSec).toBe(0);
    expect(timedOut.status).toBe('timeout');
  });

  it('supports starting a custom Practice Missed session', () => {
    const state = createInitialGameState({
      mode: 'practice',
      region: 'Globe',
      customCodes: ['bt', 'np', 'ki'],
      customLabel: 'Missed Flags (3)',
      shuffledCodes: ['bt', 'np', 'ki'],
    });

    expect(state.mode).toBe('practice');
    expect(state.totalCount).toBe(3);
    expect(state.customLabel).toBe('Missed Flags (3)');
    expect(state.remainingCodes).toEqual(['bt', 'np', 'ki']);
  });

  it('ignores duplicate SET_INPUT echo of the just-matched country within 500ms', () => {
    let state = createInitialGameState({
      mode: 'quiz',
      difficulty: 'standard',
      shuffledCodes: ['sv', 'ni'],
    });

    state = gameReducer(state, { type: 'SET_INPUT', value: 'El Salvador', nowMs: 1000 });
    expect(state.guessed.map((g) => g.code)).toEqual(['sv']);
    expect(state.inputValue).toBe('');
    expect(state.remainingCodes[state.currentIndex]).toBe('ni');

    // Simulated duplicate change/fill echo arriving 50ms later while inputValue === ''
    state = gameReducer(state, { type: 'SET_INPUT', value: 'El Salvador', nowMs: 1050 });
    expect(state.inputValue).toBe('');
    expect(state.remainingCodes[state.currentIndex]).toBe('ni');
  });

  it('allows sequential prefix-overlapping typing (Niger -> Nigeria) within 500ms', () => {
    let state = createInitialGameState({
      mode: 'quiz',
      difficulty: 'standard',
      shuffledCodes: ['ne', 'ng'],
    });

    state = gameReducer(state, { type: 'SET_INPUT', value: 'Niger', nowMs: 1000 });
    expect(state.guessed.map((g) => g.code)).toEqual(['ne']);
    expect(state.remainingCodes[state.currentIndex]).toBe('ng');

    // Rapid typing for Nigeria immediately after Niger
    let t = 1040;
    for (const partial of ['N', 'Ni', 'Nig', 'Nige', 'Niger', 'Nigeri']) {
      state = gameReducer(state, { type: 'SET_INPUT', value: partial, nowMs: t });
      expect(state.inputValue).toBe(partial);
      t += 30;
    }

    state = gameReducer(state, { type: 'SET_INPUT', value: 'Nigeria', nowMs: t });
    expect(state.status).toBe('completed');
    expect(state.guessed.map((g) => g.code)).toEqual(['ng', 'ne']);
  });

  it('enforces difficulty-based hint limits (Easy 3, Medium 1, Hard 0)', () => {
    // Easy (relaxed): up to 3 letters
    let easy = createInitialGameState({
      mode: 'quiz',
      difficulty: 'relaxed',
      shuffledCodes: ['sv'],
    });
    easy = gameReducer(easy, { type: 'TRIGGER_HINT' });
    expect(easy.inputValue).toBe('E');
    easy = gameReducer(easy, { type: 'TRIGGER_HINT' });
    expect(easy.inputValue).toBe('El');
    easy = gameReducer(easy, { type: 'TRIGGER_HINT' });
    expect(easy.inputValue).toBe('El S');
    easy = gameReducer(easy, { type: 'TRIGGER_HINT' });
    expect(easy.inputValue).toBe('El S');

    // Medium (standard): capped at 1 letter
    let medium = createInitialGameState({
      mode: 'quiz',
      difficulty: 'standard',
      shuffledCodes: ['br'],
    });
    medium = gameReducer(medium, { type: 'TRIGGER_HINT' });
    expect(medium.inputValue).toBe('B');
    medium = gameReducer(medium, { type: 'TRIGGER_HINT' });
    expect(medium.inputValue).toBe('B');

    // Hard (challenge): blocked without starting idle timer
    let hard = createInitialGameState({
      mode: 'quiz',
      difficulty: 'challenge',
      shuffledCodes: ['jp'],
    });
    hard = gameReducer(hard, { type: 'TRIGGER_HINT' });
    expect(hard.status).toBe('idle');
    expect(hard.inputValue).toBe('');
    expect(hard.hintLevels).toEqual({});
    expect(hard.hintNotice?.text).toMatch(/no hints allowed/i);
  });
});
