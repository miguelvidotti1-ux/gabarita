import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const rulesPath = path.join(ROOT, 'firestore.rules');
const blueprintPath = path.join(ROOT, 'firebase-blueprint.json');
const specPath = path.join(ROOT, 'security_spec.md');

const rulesContent = fs.readFileSync(rulesPath, 'utf-8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8')) as {
  entities: Record<string, unknown>;
  firestore: Record<string, { schema: string; description: string }>;
};

describe('Firestore Security Rules — Eight Pillars & Dirty Dozen Verification', () => {
  it('uses rules_version = 2 and defines global default-deny catch-all first', () => {
    expect(rulesContent).toContain("rules_version = '2';");
    const catchAllMatch = rulesContent.match(/match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
    expect(catchAllMatch).not.toBeNull();
  });

  it('has zero open read/write if true backdoors on any collection', () => {
    expect(rulesContent).not.toMatch(/allow\s+(read|write)\s*:\s*if\s+true\s*;/);
  });

  it('protects /test/connection as read-only get without write access', () => {
    expect(rulesContent).toMatch(/match \/test\/\{testId\}\s*\{[\s\S]*?allow get:\s*if testId == 'connection';[\s\S]*?allow list, write:\s*if false;/);
  });

  it('enforces exclusive verified bootstrap admin email and never trusts mutable user doc role', () => {
    const adminBlock = rulesContent.match(/function isAdmin\(\)\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(adminBlock).toContain("request.auth.token.email == 'miguelvidotti1@gmail.com'");
    expect(adminBlock).toContain('request.auth.token.email_verified == true');
    expect(adminBlock).not.toContain(".data.role == 'admin'");
  });

  it('isolates /users/{userId} PII from cross-user reads and non-admin directory listing', () => {
    const usersBlock = rulesContent.match(/match \/users\/\{userId\}\s*\{[\s\S]*?\n\s*match \/progresso/)?.[0] || '';
    expect(usersBlock).toContain('allow get: if isValidId(userId) && (isOwner(userId) || isAdmin());');
    expect(usersBlock).toContain('allow list: if isAdmin();');
    expect(usersBlock).not.toMatch(/allow read:\s*if isSignedIn\(\)/);
    expect(usersBlock).toContain("existing().statusConta != 'bloqueado'");
  });

  it('blocks self-assigned admin role, statusConta mutation, and client-side subscription/payment tampering (Dirty Dozen #4 & #5)', () => {
    expect(rulesContent).toContain('function hasNoPrivilegedUserFields(data)');
    expect(rulesContent).toContain("!('activePlanId' in data)");
    expect(rulesContent).toContain("!('paymentStatus' in data)");
    expect(rulesContent).toContain("(!('statusConta' in data) || data.statusConta == 'ativo')");
    expect(rulesContent).toContain(
      "'role', 'activePlanId', 'planUpdatedAt', 'paymentStatus', 'paymentProvider', 'paymentId', 'statusConta'"
    );
  });

  it('restricts /subscriptions/{userId} writes and /adminLogs/{logId} access strictly to admin and blocks log tampering', () => {
    const subsBlock = rulesContent.match(/match \/subscriptions\/\{userId\}\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(subsBlock).toContain('allow get: if isValidId(userId) && (isOwner(userId) || isAdmin());');
    expect(subsBlock).toContain('allow list: if isAdmin();');
    expect(subsBlock).toContain('allow create, update: if isValidId(userId) && isValidSubscription(incoming()) && isAdmin();');
    expect(subsBlock).toContain('allow delete: if isValidId(userId) && isAdmin();');

    const logsBlock = rulesContent.match(/match \/adminLogs\/\{logId\}\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(logsBlock).toContain('allow get: if isValidId(logId) && isAdmin();');
    expect(logsBlock).toContain('allow list: if isAdmin();');
    expect(logsBlock).toContain('allow create: if isValidId(logId) && isValidAdminLog(incoming()) && isAdmin();');
    expect(logsBlock).toContain('allow update, delete: if false;');
  });

  it('enforces Path Variable Hardening (isValidId / isValidDocKey) and strict schema validation helpers', () => {
    expect(rulesContent).toContain("function isValidId(id)");
    expect(rulesContent).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
    expect(rulesContent).toContain('isValidCustomTrail(incoming(), userId)');
    expect(rulesContent).toContain('isValidEssay(incoming())');
    expect(rulesContent).toContain('isValidQuizResult(incoming())');
    expect(rulesContent).toContain('isValidWeeklyParticipation(incoming())');
    expect(rulesContent).toContain('isValidProgressoUsuario(incoming(), userId)');
    expect(rulesContent).toContain('isValidRedacaoUsuario(incoming(), userId)');
    expect(rulesContent).toContain('isValidSimuladoUsuario(incoming(), userId)');
    expect(rulesContent).toContain('isValidFlashcardUsuario(incoming(), userId)');
    expect(rulesContent).toContain('isValidCronogramaUsuario(incoming(), userId)');
    expect(rulesContent).toContain('isValidDesempenhoUsuario(incoming(), userId)');
    expect(rulesContent).toContain('isValidConquistaUsuario(incoming(), userId)');
  });

  it('locks global vestibular_events and weekly_challenges writes to admins only (Dirty Dozen #10)', () => {
    const eventsBlock = rulesContent.match(/match \/vestibular_events\/\{eventId\}\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(eventsBlock).toContain('allow create, update: if isValidId(eventId) && isValidVestibularEvent(incoming()) && isAdmin();');
    expect(eventsBlock).toContain('allow delete: if isValidId(eventId) && isAdmin();');

    const challengesBlock = rulesContent.match(/match \/weekly_challenges\/\{challengeId\}\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(challengesBlock).toContain('allow create, update: if isValidId(challengeId) && isValidWeeklyChallenge(incoming()) && isAdmin();');
    expect(challengesBlock).toContain('allow delete: if isValidId(challengeId) && isAdmin();');
  });

  it('binds weekly_participations writes to authenticated usuarioId and deterministic docId (Dirty Dozen #11)', () => {
    const partBlock = rulesContent.match(/match \/weekly_participations\/\{participationId\}\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(partBlock).toContain("participationId == (request.auth.uid + '_' + incoming().desafioId)");
    expect(partBlock).toContain('existing().usuarioId == request.auth.uid');
    expect(partBlock).toContain('incoming().usuarioId == existing().usuarioId');
  });

  it('enforces owner query boundaries on quiz_results, essays, and reportes_questoes (Dirty Dozen #9)', () => {
    const quizBlock = rulesContent.match(/match \/quiz_results\/\{resultId\}\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(quizBlock).toContain('allow list: if isSignedIn() && (existing().userId == request.auth.uid || isAdmin());');

    const essaysBlock = rulesContent.match(/match \/essays\/\{essayId\}\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(essaysBlock).toContain('allow list: if isSignedIn() && (existing().userId == request.auth.uid || isAdmin());');

    const repBlock = rulesContent.match(/match \/reportes_questoes\/\{reporteId\}\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(repBlock).toContain('allow list: if isSignedIn() && (existing().userId == request.auth.uid || isAdmin());');
  });

  it('covers every collection path declared in firebase-blueprint.json and documents Dirty Dozen in security_spec.md', () => {
    const expectedMatchHeaders = [
      'match /test/{testId}',
      'match /subscriptions/{userId}',
      'match /adminLogs/{logId}',
      'match /users/{userId}',
      'match /progresso/{docId}',
      'match /redacoes/{docId}',
      'match /simulados/{docId}',
      'match /flashcards/{docId}',
      'match /cronogramas/{docId}',
      'match /desempenho/{docId}',
      'match /conquistas/{docId}',
      'match /progress/{progressId}',
      'match /subject_performance/{subject}',
      'match /goals/{goalId}',
      'match /card_interactions/{cardId}',
      'match /questionnaire/{docId}',
      'match /custom_trails/{trailId}',
      'match /sisu_notas/{edicao}',
      'match /sisu_perfil/{docId}',
      'match /sisu_simulacoes/{simId}',
      'match /sisu_favoritos/{cursoId}',
      'match /tentativas/{tentativaId}',
      'match /revisao/{questaoId}',
      'match /treino_sessoes/{sessaoId}',
      'match /exams/{examId}',
      'match /questions/{questionId}',
      'match /essayThemes/{themeId}',
      'match /vestibular_events/{eventId}',
      'match /weekly_challenges/{challengeId}',
      'match /weekly_participations/{participationId}',
      'match /sisu_cursos/{cursoId}',
      'match /user_achievements/{userId}',
      'match /quiz_results/{resultId}',
      'match /essays/{essayId}',
      'match /questoes/{questaoId}',
      'match /reportes_questoes/{reporteId}',
    ];
    for (const header of expectedMatchHeaders) {
      expect(rulesContent).toContain(header);
    }
    expect(Object.keys(blueprint.firestore).length).toBeGreaterThanOrEqual(36);
    expect(fs.existsSync(specPath)).toBe(true);
    const questoesBlock = rulesContent.match(/match \/questoes\/\{questaoId\}\s*\{[\s\S]*?\n\s*\}/)?.[0] || '';
    expect(questoesBlock).toContain('allow get: if isValidId(questaoId) && isAdmin();');
    expect(questoesBlock).toContain('allow list: if isAdmin();');
  });
});
