type CompletionStorage = Pick<Storage, 'getItem' | 'setItem'>;

// Registro idempotente por conta/aula neste navegador. A memória também protege
// os eventos de fim do vídeo e do botão se o armazenamento estiver indisponível.
export function createVideoCompletionTracker(getStorage: () => CompletionStorage) {
  const claimed = new Set<string>();

  return {
    claim(ownerId: string | null, lessonId: string): boolean {
      const key = 'gabarita:video-completed:v1:' + JSON.stringify([ownerId, lessonId]);
      if (claimed.has(key)) return false;

      try {
        if (getStorage().getItem(key) === '1') {
          claimed.add(key);
          return false;
        }
      } catch {
        // Navegação privada ou armazenamento bloqueado: mantém a proteção em memória.
      }

      // Marca antes de creditar; eventos quase simultâneos não geram duas chamadas.
      claimed.add(key);
      try {
        getStorage().setItem(key, '1');
      } catch {
        // A proteção em memória continua funcionando.
      }
      return true;
    },
  };
}

export const videoCompletionTracker = createVideoCompletionTracker(() => window.localStorage);
