import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken, type UserRecord } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import config from '../firebase-applet-config.json';

const app = getApps().find(a => a.name === 'gabarita-server') ??
  initializeApp({ projectId: config.projectId }, 'gabarita-server');
export const directory = () => getAuth(app);
export const database = () => getFirestore(app, config.firestoreDatabaseId || '(default)');
export const getExclusiveAdminEmail = () => (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
export const getExclusiveAdminUid = () => (process.env.ADMIN_UID || '').trim();

// Pin the approved identity independently of mutable deployment configuration.
export function configured(email: string) {
  return createHash('sha256').update(email).digest('hex') === '1eb3231e253fe1807bd75fee5508d4360139ac83187401d166007fa55fbf2b33';
}
export function matchesOwner(t: DecodedIdToken, u: UserRecord) {
  const email = getExclusiveAdminEmail(), uid = getExclusiveAdminUid();
  const epoch = Date.parse(u.tokensValidAfterTime || '');
  return !!uid && configured(email) && uid === t.uid && uid === u.uid &&
    t.email?.toLowerCase() === email && u.email?.toLowerCase() === email &&
    t.email_verified === true && u.emailVerified === true && !u.disabled &&
    t.admin === true && u.customClaims?.admin === true &&
    Number.isFinite(epoch) && t.ownerEpoch === epoch && u.customClaims.ownerEpoch === epoch &&
    t.firebase?.sign_in_second_factor === 'totp' && ['password','google.com'].includes(t.firebase.sign_in_provider) &&
    !!u.multiFactor?.enrolledFactors.some(f => f.factorId === t.firebase.sign_in_second_factor);
}
export async function verifyOwner(token: string) {
  try {
    const auth = directory();
    const decoded = await auth.verifyIdToken(token, true);
    if (!getExclusiveAdminUid() || decoded.uid !== getExclusiveAdminUid()) return false;
    return matchesOwner(decoded, await auth.getUser(decoded.uid));
  } catch { return false; }
}

export async function accessAllowed(uid: string, atMs: number) {
  if (!/^[\w-]{1,128}$/.test(uid)) return false;
  const record = await database().collection('accessBlocks').doc(uid).get();
  return !record.exists || (record.get('blocked') === false && atMs > record.get('after') * 1000);
}
