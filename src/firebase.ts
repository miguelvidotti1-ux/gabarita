import { initializeApp } from 'firebase/app';
import { getAuth, User } from 'firebase/auth';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import {
  getFirestore,
  enableIndexedDbPersistence,
  setLogLevel,
  doc,
  getDoc,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

// Suppress Firestore internal clock-drift/skew warnings in console
setLogLevel('error');

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Optional Firebase App Check when reCAPTCHA site key is explicitly configured
if (typeof window !== 'undefined') {
  const recaptchaSiteKey = (
    (import.meta as any)?.env?.VITE_RECAPTCHA_SITE_KEY ||
    (firebaseConfig as { recaptchaSiteKey?: string }).recaptchaSiteKey ||
    ''
  ).trim();

  if (recaptchaSiteKey) {
    try {
      initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch (err) {
      console.warn('App Check não pôde ser inicializado neste ambiente:', err);
    }
  }
}

// Ativa o cache offline do Firestore
if (typeof window !== 'undefined') {
  enableIndexedDbPersistence(db).catch((err) => {
    if (err.code === 'failed-precondition') {
      console.warn('Persistência offline já ativa em outra aba.');
    } else if (err.code === 'unimplemented') {
      console.warn('Navegador não suporta persistência offline.');
    }
  });
}

export interface UserProfileSyncOptions {
  nome?: string;
  telefone?: string | null;
  objetivoVestibular?: string;
  faixaEtaria?: 'menor_18' | 'maior_18';
  consentimentoResponsavel?: boolean;
  lgpdConsentimentoEm?: string;
}

export async function syncUserProfileToFirestore(
  firebaseUser: User,
  options: UserProfileSyncOptions = {}
): Promise<{ statusConta: string; isNew: boolean; data?: Record<string, unknown> }> {
  const userRef = doc(db, 'users', firebaseUser.uid);
  const nowIso = new Date().toISOString();

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const resolvedNome =
        options.nome?.trim() ||
        firebaseUser.displayName?.trim() ||
        (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'Estudante');

      const newProfile: Record<string, unknown> = {
        uid: firebaseUser.uid,
        email: (firebaseUser.email || '').toLowerCase(),
        nome: resolvedNome,
        displayName: resolvedNome,
        fotoPerfil: firebaseUser.photoURL || null,
        photoUrl: firebaseUser.photoURL || null,
        dataCadastro: nowIso,
        createdAt: nowIso,
        ultimoAcesso: nowIso,
        updatedAt: nowIso,
        emailVerificado: Boolean(firebaseUser.emailVerified),
        statusConta: 'ativo',
        role: 'user',
        dailyGoalMinutes: 60,
        vestibulares: [options.objetivoVestibular || 'ENEM'],
        objetivoVestibular: options.objetivoVestibular || 'ENEM',
        focusAreas: ['Matemática', 'Redação'],
        preferencias: {
          tema: 'escuro',
          notificacoes: true,
        },
        ...(options.telefone ? { telefone: options.telefone } : {}),
        ...(options.faixaEtaria ? { faixaEtaria: options.faixaEtaria } : {}),
        ...(typeof options.consentimentoResponsavel === 'boolean'
          ? { consentimentoResponsavel: options.consentimentoResponsavel }
          : {}),
        ...(options.lgpdConsentimentoEm
          ? { lgpdConsentimentoEm: options.lgpdConsentimentoEm }
          : {}),
      };

      await setDoc(userRef, newProfile);
      return { statusConta: 'ativo', isNew: true, data: newProfile };
    }

    const existing = snap.data() as Record<string, unknown>;
    const statusConta = String(existing.statusConta || 'ativo');
    if (statusConta === 'bloqueado') {
      return { statusConta: 'bloqueado', isNew: false, data: existing };
    }

    const updates: Record<string, unknown> = {
      uid: firebaseUser.uid,
      email: (firebaseUser.email || String(existing.email || '')).toLowerCase(),
      ultimoAcesso: nowIso,
      updatedAt: nowIso,
      emailVerificado: Boolean(firebaseUser.emailVerified),
    };

    if (!existing.nome && (options.nome || firebaseUser.displayName || existing.displayName)) {
      updates.nome = String(
        options.nome || firebaseUser.displayName || existing.displayName
      ).slice(0, 128);
    }
    if (!existing.fotoPerfil && (firebaseUser.photoURL || existing.photoUrl)) {
      updates.fotoPerfil = firebaseUser.photoURL || existing.photoUrl;
    }
    if (!existing.dataCadastro && existing.createdAt) {
      updates.dataCadastro = existing.createdAt;
    }

    await setDoc(userRef, updates, { merge: true });
    return { statusConta, isNew: false, data: { ...existing, ...updates } };
  } catch (err) {
    console.warn('Firestore user profile sync note:', err);
    return { statusConta: 'ativo', isNew: false };
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string;
    email: string;
    emailVerified: boolean;
    isAnonymous: boolean;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || 'anonymous',
      email: auth.currentUser?.email || 'none',
      emailVerified: auth.currentUser?.emailVerified || false,
      isAnonymous: auth.currentUser?.isAnonymous || true,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
