> Historical notes. For the new Firebase owner policy see docs/OWNER.md. Legacy admin headers and email-only authorization are retired.

# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Any unmatched collection/document path under `/databases/{database}/documents` is unconditionally denied (`allow read, write: if false;`).
2. **User PII Isolation**: `/users/{userId}` contains private profile fields (`nome`, `email`, `telefone`, `fotoPerfil`, `dataCadastro`, `ultimoAcesso`, `emailVerificado`, `statusConta`, `preferencias`, `objetivoVestibular`) and legacy compatibility fields; `get` is restricted strictly to the authenticated owner (`request.auth.uid == userId`) or the verified exclusive admin (`isAdmin()`), and `list` is restricted solely to `isAdmin()`.
3. **Exclusive Admin & Privilege Integrity**: `isAdmin()` requires an authenticated Firebase Auth token whose `email == 'ADMIN_EMAIL'` AND `email_verified == true`. Storing `role: 'admin'` inside `/users/{uid}` does NOT grant admin privileges. Clients cannot assign `role: 'admin'` or `statusConta: 'bloqueado'` on creation, nor mutate `role`, `statusConta`, `activePlanId`, `planUpdatedAt`, `paymentStatus`, `paymentProvider`, `paymentId`, `createdAt`, or `dataCadastro` on update.
4. **Account Suspension Enforcement**: Users whose `/users/{uid}` record has `statusConta == 'bloqueado'` are denied client updates on `/users/{uid}`.
5. **Master Gate & Owner Binding**: Every user-scoped subcollection (`/users/{userId}/...`, including `progresso`, `redacoes`, `simulados`, `flashcards`, `cronogramas`, `desempenho`, `conquistas`, plus legacy subcollections) verifies `isOwner(userId)` (or `isAdmin()` for read/delete), validates `isValidId()`/`isValidDocKey()` on document IDs, and binds any embedded `userId`/`usuarioId` field to `userId`.
6. **Billing & Admin Audit Isolation**: `/subscriptions/{userId}` allows owner `get` and admin `get`/`list`, while all client writes (`create`, `update`, `delete`) are restricted strictly to `isAdmin()` (or authorized backend). `/adminLogs/{logId}` is strictly read/create by `isAdmin()` and immutable (`update, delete: if false`).
7. **Admin-Only Global Catalogs & Schedules**: Global exams, questions, essay themes, Sisu courses, `vestibular_events`, and `weekly_challenges` allow public/authenticated reads as needed but restrict all mutations to `isAdmin()`.
8. **Health Sentinel**: `/test/connection` permits read-only `get` solely for the startup connectivity check (`testId == 'connection'`) and denies all client writes.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated PII Read**: Unauthenticated `GET /users/victimUid`.
2. **Cross-User PII Read**: Authenticated `attackerUid` reading `GET /users/victimUid` or `GET /subscriptions/victimUid`.
3. **User Directory Scraping**: Authenticated non-admin `LIST /users`, `LIST /subscriptions`, or `LIST /adminLogs`.
4. **Self-Assigned Admin Role / Spoofed Role Fallback**: `CREATE /users/attackerUid` with `{ uid: "attackerUid", email: "a@b.com", role: "admin" }`, or reading `/exams` as an unrelated account that somehow carries `{ role: "admin" }` in Firestore.
5. **Client-Side Subscription / Status Tampering**: Owner `UPDATE /users/attackerUid` attempting to set `{ activePlanId: "anual", paymentStatus: "approved" }` or `{ statusConta: "ativo" }`, OR owner `CREATE /subscriptions/attackerUid`.
6. **Unverified Email Admin Spoof**: Token claiming `email: "ADMIN_EMAIL"` with `email_verified: false` attempting `WRITE /exams/e1` or `LIST /adminLogs`.
7. **Shadow Field Injection on Custom Trail or Progresso**: `CREATE /users/uid/custom_trails/t1` or `/users/uid/progresso/p1` including an undeclared ghost key `{ ..., isOfficial: true }`.
8. **ID Poisoning / Resource Exhaustion**: `CREATE /users/uid/custom_trails/<200-char-invalid$id>` or oversized string/array exceeding `.size()` bounds.
9. **Cross-User Essay Hijack**: `attackerUid` calling `CREATE /essays/e1` with `{ userId: "victimUid", ... }` or `LIST /essays` without `userId == request.auth.uid`.
10. **Weekly Challenge & AdminLog Tampering**: Regular authenticated user attempting `UPDATE /weekly_challenges/c1`, or even admin attempting `UPDATE`/`DELETE /adminLogs/log1` (audit logs are append-only).
11. **Weekly Leaderboard Forgery**: `attackerUid` attempting `SET /weekly_participations/victimUid_c1` with `{ usuarioId: "victimUid", pontos: 999 }`.
12. **Client Write to `/test/connection`**: Any client attempting `SET /test/connection` or `SET /test/arbitrary`.
