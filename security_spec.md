# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Any unmatched collection/document path under `/databases/{database}/documents` is unconditionally denied (`allow read, write: if false;`).
2. **User PII Isolation**: `/users/{userId}` contains email, biography, and subscription metadata; `get` is restricted strictly to the authenticated owner (`request.auth.uid == userId`) or a verified admin (`isAdmin()`), and `list` is restricted to `isAdmin()`.
3. **Privilege & Subscription Integrity**: Clients cannot assign `role: 'admin'` on creation or mutate `role`, `activePlanId`, `planUpdatedAt`, `paymentStatus`, `paymentProvider`, or `paymentId` on update; payment activation is server/admin-controlled only.
4. **Master Gate & Owner Binding**: Every user-scoped subcollection (`/users/{userId}/...`) verifies `isOwner(userId)` (or `isAdmin()` for read/delete), validates `isValidId()` on document IDs, and binds any embedded `userId` / `usuarioId` field to `userId`.
5. **Admin-Only Global Catalogs & Schedules**: Global exams, questions, essay themes, Sisu courses, `vestibular_events`, and `weekly_challenges` allow public/authenticated reads as needed but restrict all mutations to `isAdmin()` (requiring `email_verified == true` for the bootstrap admin email).
6. **Leaderboard & Shared Submission Isolation**: `weekly_participations`, `quiz_results`, `essays`, and `reportes_questoes` bind writes strictly to `request.auth.uid` so users cannot spoof or overwrite another student's records.
7. **Health Sentinel**: `/test/connection` permits read-only `get` solely for the startup connectivity check (`testId == 'connection'`) and denies all client writes.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated PII Read**: Unauthenticated `GET /users/victimUid`.
2. **Cross-User PII Read**: Authenticated `attackerUid` reading `GET /users/victimUid`.
3. **User Directory Scraping**: Authenticated non-admin `LIST /users`.
4. **Self-Assigned Admin Role on Signup**: `CREATE /users/attackerUid` with `{ uid: "attackerUid", email: "a@b.com", role: "admin" }`.
5. **Client-Side Subscription Tampering**: Owner `UPDATE /users/attackerUid` attempting to set `{ activePlanId: "anual", paymentStatus: "approved" }`.
6. **Unverified Email Admin Spoof**: Token claiming `email: "miguelvidotti1@gmail.com"` with `email_verified: false` attempting `WRITE /exams/e1`.
7. **Shadow Field Injection on Custom Trail**: `CREATE /users/uid/custom_trails/t1` including an undeclared ghost key `{ ..., isOfficial: true }`.
8. **ID Poisoning / Resource Exhaustion**: `CREATE /users/uid/custom_trails/<200-char-invalid$id>` or oversized string/array exceeding `.size()` bounds.
9. **Cross-User Essay Hijack**: `attackerUid` calling `CREATE /essays/e1` with `{ userId: "victimUid", ... }` or `LIST /essays` without `userId == request.auth.uid`.
10. **Weekly Challenge Tampering**: Regular authenticated user attempting `UPDATE /weekly_challenges/c1` to alter questions or deactivate the challenge.
11. **Weekly Leaderboard Forgery**: `attackerUid` attempting `SET /weekly_participations/victimUid_c1` with `{ usuarioId: "victimUid", pontos: 999 }`.
12. **Client Write to `/test/connection`**: Any client attempting `SET /test/connection` or `SET /test/arbitrary`.
