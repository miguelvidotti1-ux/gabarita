# Gabarita — Runbook Operacional de Segurança, Firebase e LGPD

Este documento descreve a arquitetura de autenticação centralizada, regras de segurança, operação do Painel Administrativo, procedimento de migração segura (dry-run + rollback) e configurações externas necessárias no console Firebase / Google Cloud para produção.

---

## 1. Arquitetura de Autenticação & Banco Privado

- **Fonte oficial de autenticação:** Firebase Authentication (`projectId: gen-lang-client-0419353985`).
- **Banco principal de usuários:** Cloud Firestore (`databaseId: ai-studio-3d01f784-f9a0-4b61-9088-c18ded4b2e78`).
- **Armazenamento proibido:** nenhuma senha ou credencial é gravada em texto puro, `localStorage`, `sessionStorage`, Firestore ou arquivos JSON.
- **Novos cadastros:** realizados exclusivamente via Firebase Auth (`createUserWithEmailAndPassword` ou Google Sign-In) com sincronização imediata do perfil para `/users/{uid}` e estabelecimento de cookie `HttpOnly; SameSite=None; Secure; Partitioned` via `POST /api/auth/session`.
- **Legado (`data/usuarios_credenciais.json`):** `POST /api/auth/register` está bloqueado (`403 CENTRALIZED_AUTH_REQUIRED`). `POST /api/auth/login` opera apenas como ponte temporária **somente leitura** para contas legadas de estudantes existentes (nunca para o e-mail de administrador e sem conceder privilégio administrativo).

### Estrutura no Cloud Firestore
- `users/{uid}`: dados do usuário (`uid`, `nome`, `email`, `telefone`, `fotoPerfil`, `dataCadastro`, `ultimoAcesso`, `emailVerificado`, `statusConta`, `preferencias`, `objetivoVestibular`, `faixaEtaria`, `consentimentoResponsavel`, `lgpdConsentimentoEm`). Campos de faturamento/privilégio (`role`, `statusConta`, `activePlanId`, `paymentStatus`, `paymentProvider`, `paymentId`) são protegidos contra alteração direta pelo cliente nas `firestore.rules`.
- Subcoleções isoladas por dono (`isOwner(uid)`): `progresso`, `redacoes`, `simulados`, `flashcards`, `cronogramas`, `desempenho`, `conquistas`, além das coleções já existentes (`sisu_notas`, `sisu_simulacoes`, `sisu_favoritos`, `tentativas`, `revisao`, etc.).
- `subscriptions/{uid}`: controle de plano (`plano`, `status`, `inicio`, `vencimento`, `pagamentoConfirmado`, `provider`).
- `adminLogs/{logId}`: trilha imutável (`update, delete: if false`) de ações administrativas.

---

## 2. Acesso Exclusivo de Administrador

- **Administrador exclusivo:** definido por `ADMIN_EMAIL` (padrão `miguelvidotti1@gmail.com`) com verificação obrigatória de `email_verified == true` no token Firebase JWT e opcionalmente fixado por `ADMIN_UID` no ambiente do servidor.
- **Bloqueio de escalação:** nem o Firestore (`users/{uid}.role`) nem payloads do cliente podem promover outro usuário a administrador.
- **2FA Administrativo:** defina `ADMIN_2FA_SECRET` (chave Base32 para RFC 6238 TOTP) no servidor para exigir código de 6 dígitos (`X-Admin-TOTP`) em todas as operações de `/api/admin/*` e no desbloqueio do Painel Administrativo.
- **Chaves VIP Institucionais:** configuradas exclusivamente via variável `VIP_KEYS` ou pelo Painel Administrativo (`/api/admin/vip-keys`), nunca por chaves padrão previsíveis em repositório.

---

## 3. Simulação de Migração e Rollback

Nunca execute migração destrutiva diretamente contra usuários reais.

1. **Simulação (Dry-Run + Backup Redigido):**
   ```bash
   npx tsx server/scripts/migrateLocalUsersToFirebase.ts --backup
   ```
   - Gera snapshot somente leitura dos arquivos não-credenciais (`usuarios.json`, `subscriptions.json`, `cronogramas.json`) em `data/backups/migration-sim-<timestamp>/`.
   - Para `usuarios_credenciais.json`, grava **apenas índice redigido** (`usuarios_credenciais.redacted.json`) sem copiar `salt` ou `hash`.
   - Detecta conflitos (`duplicate_uid`, `reserved_admin_collision`, `invalid_email`, `missing_password_hash`, `role_downgraded`) e preserva planos e cronogramas vinculados.
2. **Importação real em produção (`firebase-admin`):**
   - O projeto atual utiliza um ambiente gerenciado (`Starter Tier`) sem permissões IAM administrativas confirmadas para gravação de Custom Claims ou criação de contas no Firebase Auth pelo servidor.
   - Caso confirme propriedade do projeto GCP e habilite `Service Account` com `roles/firebaseauth.admin` e `roles/datastore.user`, provisione os usuários sem UID do Firebase e aplique os backups gerados na pasta `data/backups/`.
3. **Procedimento de Rollback:**
   - Restaure os arquivos JSON a partir de `data/backups/migration-sim-<timestamp>/`.
   - Re-implante a versão anterior das `firestore.rules` se necessário e solicite reautenticação via `POST /api/auth/logout-all`.

---

## 4. Checklist de Configurações Externas (Console Firebase / GCP)

Execute manualmente no Console do Firebase (`gen-lang-client-0419353985`):

1. **Authentication > Sign-in method:**
   - Habilitar **E-mail/senha** e **Google**.
   - Ativar **Email enumeration protection** (Proteção contra enumeração de e-mail) em Authentication > Settings > User actions.
   - Definir domínios autorizados em Authentication > Settings > Authorized domains (domínio de produção e ambiente preview).
   - Configurar política de senha (mínimo 8 caracteres, letras maiúsculas/minúsculas e números).
2. **App Check:**
   - Registrar o app Web com **reCAPTCHA v3** no Firebase App Check.
   - Definir `VITE_RECAPTCHA_SITE_KEY` no ambiente do cliente para ativar automaticamente o `initializeAppCheck` em `src/firebase.ts`.
   - Após validar tráfego legítimo, ativar enforcement para Firestore e Authentication.
3. **Cloud Firestore Backups & Monitoramento:**
   - Ativar **Point-in-Time Recovery (PITR)** e backups agendados diários no banco `ai-studio-3d01f784-f9a0-4b61-9088-c18ded4b2e78`.
   - Configurar alertas de orçamento (GCP Billing Budgets) e métricas de leitura/escrita anômalas.
4. **Anti-Robô e Variáveis de Ambiente de Produção:**
   - Substituir qualquer valor inválido em `VITE_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` por chaves válidas do Cloudflare Turnstile (`0x...`).
   - Provisionar `AUTH_SECRET`, `ADMIN_KEY`, `ADMIN_2FA_SECRET`, `ADMIN_UID`, `MP_WEBHOOK_SECRET`, e `APP_URL` no cofre de segredos do provedor.

---

## 5. Matriz de Privacidade e LGPD

| Item LGPD | Implementação |
|---|---|
| **Consentimento Explícito e Menores (Art. 14)** | Cadastro exige aceite explícito da Política de Privacidade/Termos e seleção de faixa etária; menores de 18 anos devem confirmar ciência/consentimento do responsável legal antes do envio ao Firebase Auth (`lgpdConsentimentoEm`, `faixaEtaria`, `consentimentoResponsavel`). |
| **Cookies & Analytics** | Google Analytics só é carregado após consentimento explícito em `CookieConsentBanner.tsx`. |
| **Portabilidade (Acesso aos Dados)** | `GET /api/privacy/export` gera download JSON autenticado dos dados mantidos no servidor. |
| **Exclusão / Eliminação** | `DELETE /api/privacy/account` remove registros do usuário, revoga sessões globais e orienta exclusão da conta no Firebase Auth. |
| **Revogação Global de Sessões** | `POST /api/auth/logout-all` invalida tokens de sessão e aplica corte temporal (`userRevokedBefore`) verificado também em tokens Firebase no backend. |
| **Monitoramento Sanitizado** | `server/auditLogger.ts` mascara e-mails e remove tokens/senhas; `POST /api/telemetry/client-error` registra apenas mensagem resumida e origem para visualização exclusiva no Painel Admin. |

---

## 6. Dependências Transitivas Conhecidas

Auditoria via `bun audit` apontou alertas em dependências transitivas/de build (`vite`, `express` v4, `jspdf`, `firebase` SDK). O código cliente compilado não contém segredos do servidor. Atualizações de versão major dessas bibliotecas devem ser planejadas em janela de regressão dedicada.
