// Run only against the local Firebase Auth emulator. Never uses project credentials.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  signInWithEmailAndPassword,
  signOut,
  deleteUser,
} from 'firebase/auth';
const base = 'http://127.0.0.1:9099';
const projectId = 'demo-gabarita';
const app = initializeApp({ projectId, apiKey: 'demo-key' });
const auth = getAuth(app);
connectAuthEmulator(auth, base, { disableWarnings: true });
const email = randomUUID() + '@example.invalid',
  old = randomUUID() + 'A!',
  fresh = randomUUID() + 'B!';
try {
  await createUserWithEmailAndPassword(auth, email, old);
  await signOut(auth);
  await sendPasswordResetEmail(auth, email);
  const response = await fetch(base + '/emulator/v1/projects/' + projectId + '/oobCodes');
  const { oobCode } = (await response.json()).oobCodes.find((v) => v.email === email);
  assert.equal(await verifyPasswordResetCode(auth, oobCode), email);
  await assert.rejects(verifyPasswordResetCode(auth, 'invalid'), { code: 'auth/invalid-action-code' });
  await confirmPasswordReset(auth, oobCode, fresh);
  await assert.rejects(confirmPasswordReset(auth, oobCode, old), { code: 'auth/invalid-action-code' });
  await assert.rejects(signInWithEmailAndPassword(auth, email, old), (e) =>
    ['auth/wrong-password', 'auth/invalid-credential'].includes(e.code),
  );
  const { user } = await signInWithEmailAndPassword(auth, email, fresh);
  assert.equal(user.email, email);
  await deleteUser(user);
  console.log('PASS: reset, invalid and reused links, old password denied, new password accepted');
} finally {
  await deleteApp(app);
}
