import { describe, expect, it } from 'vitest';
import { createVideoCompletionTracker } from './videoCompletion';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

describe('videoCompletionTracker', () => {
  it('registra somente o primeiro evento de conclusão da aula', () => {
    const tracker = createVideoCompletionTracker(memoryStorage);
    expect(tracker.claim('aluno', 'aula-1')).toBe(true);
    expect(tracker.claim('aluno', 'aula-1')).toBe(false);
  });

  it('não repete a mesma conclusão ao reabrir ou recarregar neste navegador', () => {
    const storage = memoryStorage();
    expect(createVideoCompletionTracker(() => storage).claim('aluno', 'aula-1')).toBe(true);
    expect(createVideoCompletionTracker(() => storage).claim('aluno', 'aula-1')).toBe(false);
  });

  it('separa aulas e contas diferentes', () => {
    const storage = memoryStorage();
    const tracker = createVideoCompletionTracker(() => storage);
    expect(tracker.claim('a', 'aula-1')).toBe(true);
    expect(tracker.claim('a', 'aula-2')).toBe(true);
    expect(tracker.claim('b', 'aula-1')).toBe(true);
    expect(tracker.claim(null, 'aula-1')).toBe(true);
    expect(tracker.claim('a', 'aula-1')).toBe(false);
  });

  it('evita duplicidade mesmo com armazenamento bloqueado', () => {
    const tracker = createVideoCompletionTracker(() => { throw new Error('blocked'); });
    expect(tracker.claim('aluno', 'aula-1')).toBe(true);
    expect(tracker.claim('aluno', 'aula-1')).toBe(false);
    expect(tracker.claim('aluno', 'aula-2')).toBe(true);
  });
});
