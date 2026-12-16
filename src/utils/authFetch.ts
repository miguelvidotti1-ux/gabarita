import { auth } from '../firebase';

let inMemorySessionToken: string | null = null;

export function setInMemoryAuthToken(token: string | null): void {
  inMemorySessionToken =
    token && token !== 'null' && token !== 'undefined' ? token : null;
  try {
    localStorage.removeItem('vestibularpro_auth_token');
    sessionStorage.removeItem('auth_token');
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function getClientAuthToken(): Promise<string | null> {
  try {
    if (auth.currentUser) {
      const idToken = await auth.currentUser.getIdToken();
      if (idToken) return idToken;
    }
  } catch {
    // Fallback to in-memory session token or HttpOnly cookie
  }
  return inMemorySessionToken;
}

export async function getAuthHeaders(
  extra: Record<string, string> = {}
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  const token = await getClientAuthToken();
  if (token && !headers.Authorization && !headers.authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const incomingHeaders = new Headers(init.headers || {});
  if (!incomingHeaders.has('Authorization')) {
    const token = await getClientAuthToken();
    if (token) {
      incomingHeaders.set('Authorization', `Bearer ${token}`);
    }
  }
  return fetch(input, {
    ...init,
    headers: incomingHeaders,
    credentials: init.credentials || 'include',
  });
}

if (typeof window !== 'undefined') {
  try {
    localStorage.removeItem('vestibularpro_auth_token');
  } catch {
    // Ignore storage cleanup errors
  }
  (window as any).__getGabaritaAuthHeader = () => getAuthHeaders();
}
