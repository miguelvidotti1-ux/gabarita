export interface FirebaseUserEmailLike {
  email?: string | null;
  providerData?: Array<{ email?: string | null } | null> | null;
}

/**
 * Extracts a usable email address from a Firebase Auth user object,
 * falling back to linked provider data when the top-level field is empty.
 */
export function extractFirebaseUserEmail(
  user: FirebaseUserEmailLike | null | undefined
): string {
  if (!user) return '';
  const primary = typeof user.email === 'string' ? user.email.trim() : '';
  if (primary) return primary;

  if (Array.isArray(user.providerData)) {
    for (const provider of user.providerData) {
      const candidate = typeof provider?.email === 'string' ? provider.email.trim() : '';
      if (candidate) return candidate;
    }
  }
  return '';
}

export interface MappedAuthError {
  message: string;
  silent: boolean;
}

/**
 * Translates Firebase Auth Google popup errors into clear PT-BR messages
 * without exposing raw internal Firebase error strings to users.
 */
export function mapGoogleAuthError(err: unknown): MappedAuthError {
  const code = String((err as { code?: unknown } | null)?.code || '');

  switch (code) {
    case 'auth/popup-closed-by-user':
      return {
        message: 'Login cancelado antes da conclusão.',
        silent: false,
      };
    case 'auth/cancelled-popup-request':
      return {
        message: '',
        silent: true,
      };
    case 'auth/popup-blocked':
      return {
        message:
          'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente novamente.',
        silent: false,
      };
    case 'auth/unauthorized-domain':
      return {
        message:
          'Este domínio ainda não está autorizado para login com Google. Tente acessar pelo endereço oficial do Gabarita ou entre com e-mail e senha.',
        silent: false,
      };
    case 'auth/operation-not-allowed':
      return {
        message:
          'O login com Google está temporariamente indisponível. Entre com e-mail e senha ou tente novamente mais tarde.',
        silent: false,
      };
    case 'auth/account-exists-with-different-credential':
      return {
        message:
          'Já existe uma conta cadastrada com este e-mail usando outro método de acesso. Entre com e-mail e senha.',
        silent: false,
      };
    case 'auth/network-request-failed':
      return {
        message:
          'Falha de conexão ao tentar entrar com o Google. Verifique sua internet e tente novamente.',
        silent: false,
      };
    case 'auth/web-storage-unsupported':
      return {
        message:
          'Seu navegador está com armazenamento/cookies bloqueados. Ative cookies para concluir o login com o Google.',
        silent: false,
      };
    case 'auth/user-disabled':
      return {
        message: 'Esta conta foi desativada. Entre em contato com o suporte.',
        silent: false,
      };
    case 'auth/too-many-requests':
      return {
        message:
          'Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.',
        silent: false,
      };
    case 'auth/invalid-credential':
    case 'auth/internal-error':
      return {
        message:
          'Não foi possível autenticar com o Google agora. Recarregue a página e tente novamente.',
        silent: false,
      };
    default: {
      const customMessage = String((err as { message?: unknown } | null)?.message || '').trim();
      if (customMessage && !customMessage.startsWith('Firebase:')) {
        return { message: customMessage, silent: false };
      }
      return {
        message: 'Não foi possível concluir o login com o Google. Tente novamente.',
        silent: false,
      };
    }
  }
}
