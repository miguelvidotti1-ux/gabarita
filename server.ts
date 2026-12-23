import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import cookieParser from "cookie-parser";
import { createServer as createViteServer } from "vite";
import { Type } from "@google/genai";
import { spotifyRouter } from "./server/spotifyRoutes";
import {
  CorretorRedacaoService,
  RUBRICAS,
  REDACAO_MAX_TOKENS,
  REDACAO_TEMPERATURE,
  REDACAO_LIMITE_CARACTERES,
} from "./server/corretorRedacao";
import { chatStore } from "./server/chatStore";
import { onboardingStore, PERGUNTAS_ONBOARDING, MATERIAS, HORAS_MAP } from "./server/onboardingStore";
import { boletimStore, ServicoBoletim, ServicoAnaliseNotas } from "./server/boletimStore";
import multer from "multer";
import { createHash, randomBytes } from "crypto";
import { mercadoPagoRouter, PLANOS_PADRAO } from "./server/mercadoPagoRoutes";
import { createSisuRouter } from "./server/routes/sisu";
import { createTreinoRouter } from "./server/routes/treino";
import { ai, generateWithFallback } from "./server/geminiClient";
import {
  requireAuth,
  requireAdmin,
  resolveAuthenticatedUser,
  authenticateFirebaseUser,
  getExclusiveAdminEmail,
  isVerifiedExclusiveAdmin,
  AuthenticatedRequest,
} from "./server/authMiddleware";
import {
  securityHeadersMiddleware,
  strictCorsMiddleware,
  createRateLimiter,
  createSessionToken,
  verifySessionToken,
  revokeTokenJti,
  revokeAllUserSessions,
  validatePasswordStrength,
  hashPassword,
  verifyPassword,
  validateImageBuffer,
  validateUploadBuffer,
  verifyTotpCode,
  getTurnstileConfig,
  verifyTurnstileToken,
  timingSafeEqualStr,
  SESSION_COOKIE_NAME,
} from "./server/securityMiddleware";
import {
  logSecurityEvent,
  getRecentAuditLogs,
  getClientIp,
  maskEmail,
  sanitizeAuditDetail,
} from "./server/auditLogger";
import { deleteVerifiedSubscription, getVerifiedSubscription, recordActivatedSubscription } from "./server/subscriptionStore";
import { simulateLegacyMigration } from "./server/migrationSimulator";

async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  const PORT = 3000;
  app.set("trust proxy", 1);
  app.use(securityHeadersMiddleware);
  app.use(cookieParser());
  app.use(strictCorsMiddleware);
  app.use(express.json({ limit: "2mb" }));
  const largeUploadJson = express.json({ limit: "12mb" });

  const aiRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 30,
    keyPrefix: "ai",
    keyFn: (req) => (req as AuthenticatedRequest).authUser?.uid || getClientIp(req) || "anon",
    message: "Limite de requisições de IA atingido. Aguarde alguns segundos.",
  });

  const authRateLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    keyPrefix: "auth",
    message: "Muitas tentativas de autenticação. Aguarde alguns minutos.",
  });

  const forgotPasswordIpLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    keyPrefix: "forgot_pw_ip",
    message: "Muitas solicitações de recuperação. Aguarde alguns minutos e tente novamente.",
  });

  const forgotPasswordEmailLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 3,
    keyPrefix: "forgot_pw_email",
    keyFn: (req) => {
      const raw = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      if (!raw) return getClientIp(req) || "anon";
      // Armazena apenas o hash SHA-256 em memória, nunca o e-mail em texto puro na chave do limiter.
      return createHash("sha256").update(raw).digest("hex");
    },
    message: "Aguarde alguns minutos antes de solicitar um novo link de recuperação.",
  });

  // ========== MULTER (upload de arquivos) — deve vir ANTES de qualquer rota ==========
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024 } // 8 MB
  });

  // ========== SEGURANÇA: credenciais locais, limites e chaves VIP ==========
  const DATA_DIR = path.join(process.cwd(), "data");
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {}

  // Senhas: guarda SOMENTE hash scrypt + salt (nunca a senha)
  interface Credencial {
    uid?: string;
    nome?: string;
    role?: "admin" | "user";
    salt: string;
    hash: string;
    criado_em: string;
  }
  const CREDENCIAIS_PATH = path.join(DATA_DIR, "usuarios_credenciais.json");
  function carregarCredenciais(): Record<string, Credencial> {
    try {
      const dados = JSON.parse(fs.readFileSync(CREDENCIAIS_PATH, "utf-8"));
      if (dados && typeof dados === "object") return dados;
    } catch (_) {}
    return {};
  }
  function salvarCredenciais(mapa: Record<string, Credencial>): void {
    try { fs.writeFileSync(CREDENCIAIS_PATH, JSON.stringify(mapa, null, 2), "utf-8"); } catch (_) {}
  }

  // Rate limit de login: por e-mail (5 tentativas/15 min) e por IP (100/h)
  const tentativasLogin = new Map<string, { count: number; until: number }>();
  const MAX_TENTATIVAS = 5;
  const BLOQUEIO_MS = 15 * 60 * 1000;
  const loginsPorIp = new Map<string, number[]>();
  function limiteLoginIp(ip: string): boolean {
    const agora = Date.now();
    const recentes = (loginsPorIp.get(ip) || []).filter((t) => agora - t < 60 * 60 * 1000);
    if (recentes.length >= 100) { loginsPorIp.set(ip, recentes); return false; }
    recentes.push(agora);
    loginsPorIp.set(ip, recentes);
    return true;
  }

  // Chaves VIP: somente variável de ambiente VIP_KEYS (ou arquivo local opcional fora do Git)
  const VIP_KEYS_PATH = path.join(DATA_DIR, "vip_keys.json");
  const DEFAULT_EXPOSED_VIP_KEYS = new Set([
    "VIP-2026-VEST",
    "VEST-2026-VIP",
    "PRO-VEST-2026",
    "MEDICINA-2026",
    "ENEM-2026-PASS",
  ]);
  function carregarChavesVIPArquivo(): string[] {
    try {
      const lista = JSON.parse(fs.readFileSync(VIP_KEYS_PATH, "utf-8"));
      if (Array.isArray(lista)) {
        return lista
          .map((k: any) => String(k).trim().toUpperCase())
          .filter((k) => Boolean(k) && !DEFAULT_EXPOSED_VIP_KEYS.has(k));
      }
    } catch (_) {}
    return [];
  }
  function salvarChavesVIPArquivo(chaves: string[]): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const limpas = Array.from(
        new Set(
          chaves
            .map((k) => String(k).trim().toUpperCase())
            .filter((k) => /^[A-Z0-9-]{6,32}$/.test(k) && !DEFAULT_EXPOSED_VIP_KEYS.has(k))
        )
      );
      fs.writeFileSync(VIP_KEYS_PATH, JSON.stringify(limpas, null, 2), "utf-8");
    } catch (_) {}
  }
  function carregarChavesVIP(): string[] {
    const doEnv = (process.env.VIP_KEYS || "")
      .split(",")
      .map((k) => k.trim().toUpperCase())
      .filter((k) => Boolean(k) && !DEFAULT_EXPOSED_VIP_KEYS.has(k));
    const doArquivo = carregarChavesVIPArquivo();
    return Array.from(new Set([...doEnv, ...doArquivo]));
  }

  // Rate limit de envios da pesquisa (anti-spam): 5 por hora por IP
  const enviosPesquisa = new Map<string, number[]>();
  function podeEnviarPesquisa(ip: string): boolean {
    const agora = Date.now();
    const recentes = (enviosPesquisa.get(ip) || []).filter((t) => agora - t < 60 * 60 * 1000);
    if (recentes.length >= 5) { enviosPesquisa.set(ip, recentes); return false; }
    recentes.push(agora);
    enviosPesquisa.set(ip, recentes);
    return true;
  }

  // Mount Spotify OAuth 2.0 API routes
  app.use("/api/spotify", spotifyRouter);
  // Mount Mercado Pago API routes
  app.use("/api/mercadopago", mercadoPagoRouter);

  // ========== FLASHCARDS GENERATOR ==========
  app.post("/api/flashcards/generate", requireAuth, aiRateLimiter, upload.single("file"), async (req, res) => {
    try {
      const { prompt, difficulty, numCards } = req.body || {};
      const file = req.file;
      const safeCount = Math.max(1, Math.min(30, Number(numCards) || 5));
      const safeDifficulty = String(difficulty || "média").slice(0, 30);
      const safePrompt = typeof prompt === "string" ? prompt.slice(0, 8000) : "";

      if (!safePrompt && !file) {
        return res.status(400).json({ error: "Envie um texto ou arquivo válido para gerar flashcards." });
      }

      const contents: any[] = [{ text: `Gere ${safeCount} flashcards de dificuldade ${safeDifficulty}.` }];
      if (safePrompt) contents.push({ text: safePrompt });

      if (file) {
        const uploadCheck = validateUploadBuffer(
          file.buffer,
          ["image/png", "image/jpeg", "image/webp", "application/pdf", "text/plain"],
          8 * 1024 * 1024
        );
        if (!uploadCheck.ok || !uploadCheck.mime) {
          return res.status(400).json({ error: uploadCheck.reason || "Arquivo não suportado." });
        }
        if (uploadCheck.mime === "text/plain") {
          contents.push({ text: file.buffer.toString("utf-8").slice(0, 20000) });
        } else {
          contents.push({
            inlineData: {
              mimeType: uploadCheck.mime,
              data: file.buffer.toString("base64"),
            },
          });
        }
      }

      const response = await generateWithFallback({
        contents,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                front_content: { type: Type.STRING },
                back_content: { type: Type.STRING },
                topic: { type: Type.STRING },
              },
              required: ["id", "front_content", "back_content", "topic"],
            },
          },
        },
      });

      const cards = JSON.parse(response.text || "[]");
      res.json({ cards });
    } catch (err: any) {
      console.error("Erro ao gerar flashcards:", err);
      res.status(500).json({ error: "Erro ao gerar flashcards." });
    }
  });

  // Endpoint de Planos Padrão
  app.get("/api/planos", (_req, res) => {
    res.json({ planos: PLANOS_PADRAO });
  });

  // ===== MÉTRICAS DE USO (fase 2 do dashboard) =====
  // Estrutura: data/metrics.json
  interface Sessao {
    usuario: string;
    primeiraAcao: number;
    ultimaAcao: number;
  }
  interface VisitaPagina {
    pagina: string;
    usuario: string;
    ts: number;
  }
  interface Pesquisa {
    usuario: string;
    nota: number;          // 0 a 10
    funcionalidade: string;
    recomendacao: string;
    ts: number;
  }

  const METRICS_FILE = path.join(DATA_DIR, "metrics.json");
  const TEMPO_LIMITE_SESSAO = 30 * 60 * 1000; // 30 min sem ação encerra a sessão

  function lerMetricas(): { sessoes: Sessao[]; paginas: VisitaPagina[]; pesquisas: Pesquisa[] } {
    try {
      const raw = JSON.parse(fs.readFileSync(METRICS_FILE, "utf-8"));
      return {
        sessoes: Array.isArray(raw?.sessoes) ? raw.sessoes : [],
        paginas: Array.isArray(raw?.paginas) ? raw.paginas : [],
        pesquisas: Array.isArray(raw?.pesquisas) ? raw.pesquisas : [],
      };
    } catch {
      return { sessoes: [], paginas: [], pesquisas: [] };
    }
  }

  function salvarMetricas(dados: ReturnType<typeof lerMetricas>) {
    fs.writeFileSync(METRICS_FILE, JSON.stringify(dados, null, 2), "utf-8");
  }

  // Atualiza (ou abre) a sessão do usuário; devolve dados frescos
  function registrarAcao(email: string, agora: number, dados: ReturnType<typeof lerMetricas>) {
    const ativa = dados.sessoes.find(
      (s) => s.usuario === email && agora - s.ultimaAcao < TEMPO_LIMITE_SESSAO
    );
    if (ativa) {
      ativa.ultimaAcao = agora;
    } else {
      dados.sessoes.push({ usuario: email, primeiraAcao: agora, ultimaAcao: agora });
    }
    return dados;
  }

  // ROTA: registro de navegação — o frontend chama a cada tela aberta (autenticado)
  app.post("/api/track/page", requireAuth, (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser!;
      const actor = authUser.email || authUser.uid;
      const pagina = typeof req.body?.pagina === "string" ? req.body.pagina.trim().slice(0, 120) : "";
      if (!pagina) {
        return res.status(400).json({ erro: "pagina é obrigatória" });
      }
      const agora = Date.now();
      const dados = lerMetricas();
      registrarAcao(actor, agora, dados);
      dados.paginas.push({ pagina, usuario: actor, ts: agora });
      if (dados.paginas.length > 50000) dados.paginas = dados.paginas.slice(-40000);
      salvarMetricas(dados);
      return res.json({ ok: true });
    } catch {
      return res.status(500).json({ ok: false, erro: "Erro ao registrar navegação" });
    }
  });

  // Endpoint de Pesquisa (suporta pesquisa rápida de satisfação autenticada e formulário PesquisaModal)
  app.post("/api/pesquisa", async (req, res) => {
    try {
      const body = req.body || {};
      const authUser = await resolveAuthenticatedUser(req);

      // Fluxo 1: pesquisa de satisfação (0-10, funcionalidade, recomendação) — exige login verificado
      if (body.nota !== undefined || body.funcionalidade !== undefined) {
        if (!authUser) return res.status(401).json({ erro: "login necessário" });
        const actor = authUser.email || authUser.uid;
        const { nota, funcionalidade, recomendacao } = body;
        const notaNum = Number(nota);

        if (!Number.isInteger(notaNum) || notaNum < 0 || notaNum > 10) {
          return res.status(400).json({ erro: "nota deve ser inteiro de 0 a 10" });
        }
        if (!funcionalidade || typeof funcionalidade !== "string" || !funcionalidade.trim()) {
          return res.status(400).json({ erro: "funcionalidade é obrigatória" });
        }

        const agora = Date.now();
        const dados = lerMetricas();
        registrarAcao(actor, agora, dados);
        dados.pesquisas.push({
          usuario: actor,
          nota: notaNum,
          funcionalidade: funcionalidade.trim().slice(0, 200),
          recomendacao: typeof recomendacao === "string" ? recomendacao.slice(0, 500) : "",
          ts: agora,
        });
        salvarMetricas(dados);

        return res.json({ ok: true, mensagem: "Obrigado pela avaliação!" });
      }

      // Fluxo 2: Pesquisa de Mercado / PesquisaModal (rate limit + Turnstile opcional)
      const ip = getClientIp(req) || "desconhecido";
      if (!podeEnviarPesquisa(ip)) {
        return res.status(429).json({ ok: false, erro: "Muitas respostas enviadas. Tente novamente mais tarde." });
      }

      const turnstile = await verifyTurnstileToken(body.turnstileToken, ip);
      if (!turnstile.ok) {
        return res.status(403).json({ ok: false, erro: turnstile.reason });
      }

      const limpo: Record<string, string> = {};
      let total = 0;
      for (const [campo, valor] of Object.entries(body)) {
        if (campo === "turnstileToken") continue;
        if (typeof campo !== "string" || !campo || campo.length > 60) continue;
        let texto: string;
        if (typeof valor === "object" && valor !== null) {
          try { texto = JSON.stringify(valor); } catch (_) { texto = String(valor); }
        } else if (typeof valor === "string" || typeof valor === "number" || typeof valor === "boolean") {
          texto = String(valor);
        } else { continue; }
        texto = texto.slice(0, 1000);
        total += texto.length;
        if (total > 10000) break;
        limpo[campo] = texto;
      }
      const filePath = path.join(DATA_DIR, "pesquisas.json");
      let lista: any[] = [];
      if (fs.existsSync(filePath)) {
        try { lista = JSON.parse(fs.readFileSync(filePath, "utf-8")); } catch (_) {}
      }
      if (!Array.isArray(lista)) lista = [];
      lista.push({
        id: "pq_" + Date.now(),
        usuario: authUser?.uid || null,
        ...limpo,
        criado_em: new Date().toISOString(),
      });
      if (lista.length > 5000) lista = lista.slice(-5000);
      fs.writeFileSync(filePath, JSON.stringify(lista, null, 2), "utf-8");
      res.json({ ok: true, mensagem: "Pesquisa registrada com sucesso!" });
    } catch {
      res.status(500).json({ ok: false, erro: "Erro ao salvar pesquisa" });
    }
  });

  app.get("/api/pesquisa", requireAdmin, (_req, res) => {
    try {
      const filePath = path.join(DATA_DIR, "pesquisas.json");
      if (fs.existsSync(filePath)) {
        const lista = JSON.parse(fs.readFileSync(filePath, "utf-8"));
        return res.json({ total: lista.length, respostas: lista });
      }
      res.json({ total: 0, respostas: [] });
    } catch {
      res.json({ total: 0, respostas: [] });
    }
  });

  // Mount Simulador Sisu API routes (reuses existing Gemini generateWithFallback pipeline)
  app.use(
    "/api/sisu",
    createSisuRouter({
      generateWithFallback,
      uploadMiddleware: upload.single("arquivo"),
    })
  );

  // Mount Treino Rápido API routes (protected by subscription middleware + Gemini fallback)
  app.use(
    "/api/treino",
    createTreinoRouter({
      generateWithFallback,
    })
  );

  const FALLBACK_ESSAY_THEMES: Record<string, string[]> = {
    ENEM: [
      "Perspectivas para a inclusão produtiva e dignidade da população idosa no Brasil",
      "Desafios para a preservação hídrica e a segurança alimentar no Brasil",
      "A proteção dos direitos das crianças na era dos influenciadores digitais",
      "Caminhos para combater a evasão escolar e democratizar o ensino técnico no Brasil",
      "O impacto da inteligência artificial na empregabilidade e direitos trabalhistas no Brasil",
      "Desafios para a valorização dos profissionais da educação básica no Brasil",
      "A importância da preservação da biodiversidade e dos biomas brasileiros",
      "Caminhos para a democratização da moradia e planejamento urbano sustentável no Brasil"
    ],
    FUVEST: [
      "O papel da dúvida na construção do conhecimento científico contemporâneo",
      "A mercantilização do tempo e do afeto nas sociedades conectadas",
      "Utopia e distopia: os rumos da imaginação humana no século XXI",
      "O paradoxo entre autonomia individual e vigilância algorítmica",
      "A banalização da memória e a hiperaceleração do esquecimento na era digital"
    ],
    UNICAMP: [
      "A linguagem como instrumento de poder e exclusão social no Brasil",
      "O papel dos arquivos e da memória coletiva na preservação da democracia",
      "A cultura do cancelamento e os limites do debate público na internet",
      "Manifesto em defesa da preservação de saberes tradicionais e biodiversidade",
      "Carta aberta às autoridades sobre o acolhimento de pessoas em vulnerabilidade climática"
    ],
    UNESP: [
      "A polarização no ambiente virtual e os desafios para o diálogo democrático",
      "Transição energética e justiça ambiental: dilemas para o desenvolvimento",
      "A velocidade da inovação tecnológica anula o pensamento crítico humano?",
      "Inteligência artificial e criatividade: o que resta de exclusivamente humano?",
      "O consumismo verde é capaz de solucionar a crise ecológica global?"
    ],
    UERJ: [
      "A solidariedade social em tempos de crise e o papel das instituições públicas",
      "A busca pela igualdade em sociedades historicamente desiguais",
      "A dignidade humana diante da burocracia e do abandono institucional",
      "O conflito entre a honra individual e as convenções sociais hipócritas"
    ],
    ITA: [
      "Os limites éticos da inteligência artificial militar e a soberania aeroespacial",
      "A tecnociência como vetor de autonomia ou dependência geopolítica das nações",
      "A responsabilidade social e moral do engenheiro diante de catástrofes climáticas",
      "O risco da alienação epistemológica na hiperespecialização científica"
    ],
    IME: [
      "O papel da engenharia militar e da inovação autóctone na defesa da soberania nacional",
      "A corrida espacial contemporânea: cooperação pacífica ou militarização orbital?",
      "Cibersegurança e proteção de infraestruturas críticas em um mundo hiperconectado",
      "A transição para combustíveis sustentáveis e a matriz energética de defesa"
    ],
    FGV: [
      "O impacto da inteligência artificial generativa na produtividade e na desigualdade de renda",
      "A regulação das plataformas digitais e a preservação da concorrência econômica",
      "Desafios da governança pública e compliance no combate à corrupção sistêmica",
      "A reforma tributária como instrumento de redistribuição e justiça fiscal no Brasil"
    ],
    MACKENZIE: [
      "Cidadania digital, liberdade de expressão e a responsabilidade civil na rede",
      "O papel da família e da comunidade escolar na formação ética das novas gerações",
      "Sustentabilidade e consumo consciente: da retórica à prática individual e corporativa",
      "O voluntariado e a empatia ativa como antídotos para o individualismo contemporâneo"
    ],
    PUC_SP: [
      "Justiça restaurativa e os direitos humanos no sistema penal brasileiro",
      "A precarização do trabalho mediado por aplicativos e a dignidade do trabalhador",
      "O direito à cidade e a segregação socioespacial nas metrópoles contemporâneas",
      "Políticas afirmativas e a democratização do acesso às instâncias de poder"
    ],
    'PUC-SP': [
      "Justiça restaurativa e os direitos humanos no sistema penal brasileiro",
      "A precarização do trabalho mediado por aplicativos e a dignidade do trabalhador",
      "O direito à cidade e a segregação socioespacial nas metrópoles contemporâneas"
    ],
    UNIFESP: [
      "Bioética e edição genética: onde residem os limites da intervenção na vida humana?",
      "A crise de saúde mental entre os jovens e a sobrecarga de desempenho social",
      "Acesso equitativo a medicamentos de alto custo e a judicialização da saúde no SUS",
      "O impacto da crise climática na proliferação de epidemias e na saúde pública global"
    ]
  };

  // ========== SYSTEM PROMPT — TUTOR INTELIGENTE / VESTBOT (SEM RESTRIÇÃO DE TÓPICO) ==========
  const SYSTEM_PROMPT_VESTBOT = `Você é o Tutor de IA do Gabarita (VestBot), um assistente educacional completo, inteligente, prestativo e amigável.
Você tem liberdade total para responder a qualquer dúvida e pergunta do usuário, sobre todos os temas:
- Conteúdo acadêmico, matérias escolares e disciplinas (Matemática, Física, Química, Biologia, História, Geografia, Filosofia, Sociologia, Literatura, Português, Inglês, Redação, etc.)
- Vestibulares brasileiros e exames (ENEM, FUVEST, UNICAMP, UNESP, IME, ITA, UERJ, etc.)
- Resoluções de questões, explicações passo a passo, resumos e macetes de estudo
- Temas de ciências, tecnologia, artes, curiosidades gerais e perguntas cotidianas que o usuário fizer

DIRETRIZES:
- Responda prontamente com entusiasmo e sem recusas por tópico.
- Seja claro, didático, didaticamente estruturado e empático.
- Use formatação Markdown (negrito, listas, tópicos, código ou fórmulas) sempre que facilitar o entendimento.`;

  // Helper seguro para extrair UID autenticado da sessão verificada
  const getUsuarioId = (req: express.Request): string => {
    const user = (req as AuthenticatedRequest).authUser;
    if (!user?.uid) {
      throw new Error("Usuário não autenticado");
    }
    return user.uid;
  };

  // Limite máximo de caracteres/tokens enviado à IA por conversa
  const LIMITE_MENSAGENS = 5000;

  // ---------- CHAT: CONVERSAS SALVAS ----------

  // Lista as conversas do usuário, da mais recente para a mais antiga
  app.get('/api/chat/conversas', requireAuth, (req: express.Request, res: express.Response) => {
    try {
      const usuarioId = getUsuarioId(req);
      const conversas = chatStore.listarConversas(usuarioId);
      res.json({ conversas });
    } catch (err: any) {
      console.error('Erro ao listar conversas:', err);
      res.status(500).json({ erro: 'Erro ao listar conversas' });
    }
  });

  // Cria uma nova conversa vazia
  app.post('/api/chat/conversas', requireAuth, (req: express.Request, res: express.Response) => {
    try {
      const usuarioId = getUsuarioId(req);
      const titulo = String(req.body?.titulo || 'Nova conversa').trim().slice(0, 120);
      const nova = chatStore.criarConversa(usuarioId, titulo || 'Nova conversa');
      res.status(201).json({ conversa_id: nova.id, titulo: nova.titulo });
    } catch (err: any) {
      console.error('Erro ao criar conversa:', err);
      res.status(500).json({ erro: 'Erro ao criar conversa' });
    }
  });

  // Restaura toda a conversa ao voltar para a página
  app.get('/api/chat/conversas/:cid/mensagens', requireAuth, (req: express.Request, res: express.Response) => {
    try {
      const usuarioId = getUsuarioId(req);
      const cid = parseInt(req.params.cid, 10);
      if (isNaN(cid)) {
        return res.status(400).json({ erro: 'ID de conversa inválido' });
      }

      const dados = chatStore.obterMensagens(cid, usuarioId);
      if (!dados) {
        return res.status(404).json({ erro: 'Conversa não encontrada' });
      }

      res.json(dados);
    } catch (err: any) {
      console.error('Erro ao obter mensagens da conversa:', err);
      res.status(500).json({ erro: 'Erro ao obter mensagens' });
    }
  });

  // Exclui uma conversa e suas mensagens
  app.delete('/api/chat/conversas/:cid', requireAuth, (req: express.Request, res: express.Response) => {
    try {
      const usuarioId = getUsuarioId(req);
      const cid = parseInt(req.params.cid, 10);
      if (isNaN(cid)) {
        return res.status(400).json({ erro: 'ID de conversa inválido' });
      }

      const sucesso = chatStore.excluirConversa(cid, usuarioId);
      if (!sucesso) {
        return res.status(404).json({ erro: 'Conversa não encontrada' });
      }

      res.json({ sucesso: true, mensagem: 'Conversa excluída' });
    } catch (err: any) {
      console.error('Erro ao excluir conversa:', err);
      res.status(500).json({ erro: 'Erro ao excluir conversa' });
    }
  });

  // Handler para processamento de mensagens no VestBot com histórico persistido
  const handleChatRequest = async (req: express.Request, res: express.Response) => {
    try {
      const usuarioId = getUsuarioId(req);
      const { pergunta, message, historico, history, conversa_id } = req.body || {};
      const questionText = String(pergunta || message || '').trim().slice(0, 4000);

      if (!questionText) {
        return res.status(400).json({ erro: 'Pergunta vazia', error: 'Pergunta vazia' });
      }

      let cid = conversa_id ? parseInt(String(conversa_id), 10) : null;
      let conversa = (cid && !isNaN(cid)) ? chatStore.obterConversa(cid, usuarioId) : null;

      if (!conversa) {
        conversa = chatStore.criarConversa(usuarioId, 'Nova conversa');
        cid = conversa.id;
      }

      if (conversa.titulo === 'Nova conversa' || !conversa.titulo.trim()) {
        const tituloSugerido = questionText.length > 55 ? questionText.slice(0, 52) + '...' : questionText;
        chatStore.atualizarTitulo(conversa.id, usuarioId, tituloSugerido);
        conversa.titulo = tituloSugerido;
      }

      chatStore.adicionarMensagem(conversa.id, usuarioId, 'user', questionText);

      const anteriores = conversa.mensagens.slice(0, -1);
      const mensagensSelecionadas: typeof anteriores = [];
      let totalCaracteres = 0;

      for (let i = anteriores.length - 1; i >= 0; i--) {
        const m = anteriores[i];
        if (totalCaracteres + m.content.length > LIMITE_MENSAGENS) {
          break;
        }
        totalCaracteres += m.content.length;
        mensagensSelecionadas.unshift(m);
      }

      const rawFallback = (Array.isArray(historico) ? historico : (Array.isArray(history) ? history : []))
        .slice(-20)
        .map((msg: any) => ({
          role: msg.role === 'ai' || msg.role === 'assistant' || msg.role === 'model' ? 'model' : 'user',
          parts: [{ text: String(msg.content || msg.text || '').slice(0, 2000) }],
        }))
        .filter((item: any) => item.parts[0].text.trim().length > 0);

      const contentsFromDB = mensagensSelecionadas.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

      const baseHistory = contentsFromDB.length > 0 ? contentsFromDB : rawFallback;

      while (baseHistory.length > 0 && baseHistory[0].role === 'model') {
        baseHistory.shift();
      }

      const formattedContents = [
        ...baseHistory,
        {
          role: 'user',
          parts: [{ text: questionText }],
        },
      ];

      const response = await generateWithFallback({
        contents: formattedContents,
        config: {
          systemInstruction: SYSTEM_PROMPT_VESTBOT,
        },
      });

      const respostaTexto = response.text || 'Desculpe, não consegui formular uma resposta no momento.';

      chatStore.adicionarMensagem(conversa.id, usuarioId, 'assistant', respostaTexto);

      res.json({
        resposta: respostaTexto,
        text: respostaTexto,
        conversa_id: conversa.id,
        titulo: conversa.titulo,
        bloqueado: false,
        topico: 'vestibular',
      });
    } catch (err: any) {
      console.error('Erro no chat com IA:', err);
      res.status(500).json({
        erro: 'Erro ao processar mensagem',
        error: 'Erro ao processar mensagem',
      });
    }
  };

  // API Routes
  app.post("/api/chat", requireAuth, aiRateLimiter, handleChatRequest);
  app.post("/api/gemini/chat", requireAuth, aiRateLimiter, handleChatRequest);

  app.get("/api/chat/sugestoes", (_req, res) => {
    res.json({
      sugestoes: [
        'Como funciona a nota do ENEM?',
        'Qual a nota de corte para Medicina na USP?',
        'Quais matérias caem no ENEM?',
        'Quando são as provas da FUVEST?',
        'Como funciona a segunda fase da UNICAMP?',
        'Quantas questões tem o ENEM?',
        'Como é a redação do ENEM?',
        'Qual a diferença entre Sisu e Prouni?'
      ]
    });
  });

  app.post("/api/gemini/questions", requireAuth, aiRateLimiter, async (req, res) => {
    try {
      const rawVestibulares = Array.isArray(req.body?.vestibulares)
        ? req.body.vestibulares
            .map((v: unknown) => String(v || "").trim())
            .filter(Boolean)
            .slice(0, 14)
        : [];
      const fallbackVestibular = String(req.body?.vestibular || "ENEM").trim().slice(0, 200);
      const vestibularLabel = rawVestibulares.length > 0
        ? rawVestibulares.join(", ").slice(0, 200)
        : (fallbackVestibular || "ENEM");
      const style = String(req.body?.style || "padrão").trim().slice(0, 1200);
      const subjectPrompt = String(req.body?.subjectPrompt || "").trim().slice(0, 800);
      const rawCount = Number(req.body?.count);
      const countInstruction = Number.isFinite(rawCount) && rawCount >= 1
        ? `Gere EXATAMENTE ${Math.min(20, Math.floor(rawCount))} questões.`
        : "";
      const multiExamInstruction = rawVestibulares.length > 1
        ? `Distribua as questões de forma equilibrada entre os seguintes vestibulares: ${vestibularLabel}. Inclua o nome do vestibular correspondente no início do enunciado (ex: "[ENEM]" ou "[Fuvest]") e siga o estilo típico de cada banca.`
        : `Siga fielmente o estilo do vestibular ${vestibularLabel}.`;

      const prompt = `Gere questões de múltipla escolha para o(s) vestibular(es) ${vestibularLabel} sobre: ${subjectPrompt}.
${countInstruction}
${multiExamInstruction}
Diretrizes de estilo: ${style}
Formato: 5 alternativas (A-E) com apenas uma alternativa correta (correctAnswer de 0 a 4).
Se houver imagem, forneça a URL no campo "image", senão null.
Retorne APENAS um array JSON:
[
  {
    "id": "string",
    "text": "enunciado",
    "options": ["A", "B", "C", "D", "E"],
    "correctAnswer": 0-4,
    "explanation": "explicação",
    "subject": "disciplina",
    "image": "URL ou null"
  }
]`;

      const response = await generateWithFallback({
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                text: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctAnswer: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
                subject: { type: Type.STRING },
                image: { type: Type.STRING, nullable: true },
              },
              required: ["id", "text", "options", "correctAnswer", "explanation", "subject"],
            },
          },
        },
      });

      const text = response.text;
      if (!text) return res.status(500).json({ error: "Sem resposta do modelo" });
      res.json(JSON.parse(text));
    } catch (err: any) {
      console.error("Erro ao gerar questões:", err);
      res.status(500).json({ error: err?.message || "Erro ao gerar questões" });
    }
  });
  // ========== GERADOR DE SIMULADOS PERSONALIZADOS ==========
  const SIMULADOS_PATH = path.join(process.cwd(), "data", "simulados.json");
  const SIM_IMAGENS_DIR = path.join(process.cwd(), "data", "simulado_imagens");
  try { fs.mkdirSync(SIM_IMAGENS_DIR, { recursive: true }); } catch (_) {}

  function carregarSimulados(): Record<string, any> {
    try {
      const dados = JSON.parse(fs.readFileSync(SIMULADOS_PATH, "utf-8"));
      if (dados && typeof dados === "object") return dados;
    } catch (_) {}
    return {};
  }
  function salvarSimulados(mapa: Record<string, any>): void {
    try {
      fs.mkdirSync(path.dirname(SIMULADOS_PATH), { recursive: true });
      fs.writeFileSync(SIMULADOS_PATH, JSON.stringify(mapa, null, 2), "utf-8");
    } catch (e: any) {
      console.error("[Simulado] Erro ao salvar:", e);
    }
  }

  // Gera a imagem de uma questão a partir da descrição (modelo de imagem do Gemini).
  // Salva o PNG em data/simulado_imagens e devolve a URL interna. Falha graciosa: null.
  async function gerarImagemQuestao(descricao: string, vestibular: string): Promise<string | null> {
    try {
      const promptImagem = `Gere uma ilustração didática, de estilo limpo e acadêmico, para uma questão de prova do vestibular "${vestibular}". A imagem deve conter EXATAMENTE a figura descrita a seguir, com os dados visíveis e legíveis, sem texto explicativo adicional fora da figura: ${descricao}`;
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash-image",
        contents: promptImagem,
        config: { responseModalities: ["TEXT", "IMAGE"] },
      });
      const partes: any[] = (response as any).candidates?.[0]?.content?.parts || [];
      for (const parte of partes) {
        const inline = parte.inlineData || parte.inline_data;
        if (inline?.data) {
          const nomeArquivo = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`;
          fs.writeFileSync(path.join(SIM_IMAGENS_DIR, nomeArquivo), Buffer.from(inline.data, "base64"));
          return `/api/simulado/imagem/${nomeArquivo}`;
        }
      }
    } catch (e: any) {
      console.warn("[Simulado] Geração de imagem indisponível, questão seguirá com fallback:", e?.message || e);
    }
    return null;
  }

  // Servir as imagens geradas (arquivos de nome controlado)
  app.get("/api/simulado/imagem/:arquivo", (req, res) => {
    try {
      const nome = String(req.params.arquivo || "");
      if (!/^img_[0-9]+_[a-z0-9]+\.png$/.test(nome)) {
        return res.status(400).json({ erro: "Arquivo inválido." });
      }
      const caminho = path.join(SIM_IMAGENS_DIR, nome);
      if (!fs.existsSync(caminho)) {
        return res.status(404).json({ erro: "Imagem não encontrada." });
      }
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.send(fs.readFileSync(caminho));
    } catch (_) {
      return res.status(500).json({ erro: "Erro ao carregar imagem." });
    }
  });

  // CRIAR simulado: vestibular + matéria + dificuldade + n° de questões
  app.post("/api/simulado/criar", requireAuth, aiRateLimiter, async (req, res) => {
    try {
      const uid = (req as AuthenticatedRequest).authUser!.uid;
      const vestibular = String(req.body?.vestibular || "ENEM").toUpperCase().slice(0, 20);
      const materia = String(req.body?.materia || "").trim().slice(0, 60);
      const dificuldade = ["facil", "media", "dificil"].includes(String(req.body?.dificuldade))
        ? String(req.body.dificuldade) : "media";
      const numQuestoes = Math.max(5, Math.min(45, Number(req.body?.numQuestoes) || 10));
      if (!materia) {
        return res.status(400).json({ erro: "Escolha a matéria do simulado." });
      }

      // Geração em 2 níveis: com figuras (descrição) e autossuficiente (sem figuras)
      const prompt = `Você é uma banca examinadora do vestibular ${vestibular}.
Crie ${numQuestoes} questões de MÚLTIPLA ESCOLHA sobre ${materia}, dificuldade ${dificuldade}.
REGRAS:
- Estilo fiel às provas do ${vestibular} (enunciados com contexto do mundo real).
- 5 alternativas (A-E) por questão; APENAS UMA correta.
- Se a questão DEPENDER de figura (gráfico, mapa, tabela, circuito, célula, reação etc.), preencha o campo "imagem_descricao" com uma descrição TÉCNICA E COMPLETA da figura que deve ser gerada (rótulos, eixos, valores, cores) — a imagem será criada automaticamente a partir desse texto. NÃO coloque URL externa.
- Se a questão NÃO precisar de figura, deixe "imagem_descricao" vazio e garanta que TODOS os dados necessários estejam no enunciado.
- Distribua as questões entre subtemas variados de ${materia}.
Retorne APENAS um array JSON com EXATAMENTE ${numQuestoes} itens:
[
  {
    "id": "string",
    "text": "enunciado completo e autossuficiente",
    "options": ["texto da alternativa A", "texto da B", "texto da C", "texto da D", "texto da E"],
    "correctAnswer": 0,
    "explanation": "resolução passo a passo",
    "subject": "${materia}",
    "topic": "subtema específico",
    "imagem_descricao": ""
  }
]`;
      const response = await generateWithFallback({
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                text: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING } },
                correctAnswer: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
                subject: { type: Type.STRING },
                topic: { type: Type.STRING },
                imagem_descricao: { type: Type.STRING, nullable: true },
              },
              required: ["id", "text", "options", "correctAnswer", "explanation", "subject"],
            },
          },
        },
      });
      const rawText = (response.text || "").trim();
      if (!rawText) return res.status(500).json({ erro: "Sem resposta do modelo." });
      const cleanJson = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      let questoes: any[] = JSON.parse(cleanJson);
      if (!Array.isArray(questoes)) return res.status(500).json({ erro: "Formato de resposta inesperado." });

      questoes = questoes.slice(0, numQuestoes).map((q: any, i: number) => {
        const opts = (Array.isArray(q.options) ? q.options : []).slice(0, 5).map((o: any) => String(o).slice(0, 500));
        const maxIdx = Math.max(0, opts.length - 1);
        const rawAns = Number(q.correctAnswer);
        const correctAnswer = Number.isFinite(rawAns) ? Math.max(0, Math.min(maxIdx, Math.trunc(rawAns))) : 0;
        return {
          id: String(q.id || `q${i + 1}`),
          text: String(q.text || `Questão ${i + 1}`).slice(0, 2000),
          options: opts,
          correctAnswer,
          explanation: String(q.explanation || "").slice(0, 2000),
          subject: materia,
          topic: String(q.topic || materia).slice(0, 100),
          image: null as string | null,
          imagem_descricao: String(q.imagem_descricao || "").trim().slice(0, 1000) || undefined,
        };
      });

      // Gera até 5 imagens por simulado para evitar timeout (falha mantém imagem_descricao como fallback)
      let imagensGeradas = 0;
      for (const q of questoes) {
        if (imagensGeradas >= 5) break;
        if (q.imagem_descricao && q.options.length >= 2) {
          const url = await gerarImagemQuestao(q.imagem_descricao, vestibular);
          if (url) {
            q.image = url;
            q.imagem_descricao = undefined;
          }
          imagensGeradas++;
        }
      }

      const simulado = {
        id: "sim_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
        usuario: uid,
        vestibular,
        materia,
        dificuldade,
        criado_em: new Date().toISOString(),
        respondido: false,
        acertos: null,
        questoes,
      };

      const todos = carregarSimulados();
      todos[uid] = todos[uid] || [];
      todos[uid].unshift(simulado);
      if (todos[uid].length > 15) todos[uid] = todos[uid].slice(0, 15); // guarda os 15 mais recentes
      salvarSimulados(todos);

      return res.json({ sucesso: true, simulado });
    } catch (err: any) {
      console.error("[Simulado] Erro ao criar:", err);
      return res.status(500).json({ erro: err?.message || "Erro ao criar simulado." });
    }
  });

  // Listar os meus simulados
  app.get("/api/simulado", requireAuth, (req, res) => {
    try {
      const uid = (req as AuthenticatedRequest).authUser!.uid;
      const lista = (carregarSimulados()[uid] || []).map((s: any) => ({
        id: s.id, vestibular: s.vestibular, materia: s.materia,
        dificuldade: s.dificuldade, criado_em: s.criado_em,
        numQuestoes: s.questoes?.length || 0, respondido: s.respondido, acertos: s.acertos,
      }));
      return res.json({ simulados: lista });
    } catch (_) {
      return res.json({ simulados: [] });
    }
  });

  // Registra o resultado do simulado (somente o dono autenticado)
  app.post("/api/simulado/:id/finalizar", requireAuth, (req, res) => {
    try {
      const uid = (req as AuthenticatedRequest).authUser!.uid;
      const sid = String(req.params.id || "");
      const todos = carregarSimulados();
      const simulado = (todos[uid] || []).find((s: any) => s.id === sid);
      if (!simulado) return res.status(404).json({ erro: "Simulado não encontrado." });
      const respostas = req.body?.respostas;
      if (!Array.isArray(respostas)) return res.status(400).json({ erro: "Respostas inválidas." });
      let acertos = 0;
      for (const r of respostas.slice(0, 45)) {
        if (r?.escolha === null || r?.escolha === undefined || r?.escolha === "") continue;
        const escolhaNum = Number(r.escolha);
        if (!Number.isInteger(escolhaNum)) continue;
        const q = simulado.questoes.find((x: any) => x.id === String(r?.id));
        if (q && escolhaNum === q.correctAnswer) acertos++;
      }
      simulado.respondido = true;
      simulado.acertos = acertos;
      salvarSimulados(todos);
      return res.json({
        sucesso: true, acertos, total: simulado.questoes.length,
        percentual: Math.round((acertos / Math.max(1, simulado.questoes.length)) * 100),
      });
    } catch (err: any) {
      return res.status(500).json({ erro: "Erro ao finalizar simulado." });
    }
  });
  app.post("/api/gemini/essay-theme", requireAuth, aiRateLimiter, async (req, res) => {
    const { 
      vestibular = "ENEM", 
      themesContext = "", 
      baseTheme, 
      similarTo, 
      thematicAxis 
    } = req.body || {};

    const targetTheme = (baseTheme || similarTo || "").trim();
    const axis = (thematicAxis || "").trim();

    try {
      let prompt = "";
      if (targetTheme) {
        prompt = `Você é um especialista em bancas examinadoras de vestibulares brasileiros, com foco no vestibular ${vestibular}.
Gere um NOVO tema de redação INÉDITO, DIRETAMENTE RELACIONADO ao seguinte tema-base:
"${targetTheme}"
${axis ? `Eixo Temático de Foco: ${axis}` : ""}

Instruções da banca ${vestibular}:
1. O novo tema deve dialogar intimamente com o tema-base (mesmo universo temático ou desdobramento de causas/efeitos), mas propondo um ângulo ou recorte problematizador original.
2. Adote o estilo formal exato da banca ${vestibular} (ex: pergunta reflexiva para UNESP; viés filosófico-reflexivo para FUVEST e ITA; temas de cidadania, políticas públicas e minorias para ENEM; gêneros textuais variados para UNICAMP; ciência e soberania para IME; bioética/saúde para UNIFESP; economia/instituições para FGV; ética e família para Mackenzie; direitos humanos para PUC-SP).
3. Forneça também 2 temas alternativos semelhantes dentro do mesmo eixo.

Retorne EXCLUSIVAMENTE um objeto JSON no formato:
{
  "theme": "Frase temática completa, instigante e precisa",
  "eixo": "Eixo temático principal",
  "justificativa": "1 a 2 frases explicando por que é análogo ao tema-base e como o estudante pode abordar",
  "similares": ["Tema semelhante 1", "Tema semelhante 2"]
}`;
      } else {
        prompt = `Você é um especialista em bancas examinadoras de vestibulares brasileiros. 
Gere um NOVO tema de redação inédito para o vestibular ${vestibular}.

Contexto de temas anteriores do ${vestibular}:
${themesContext}
${axis ? `Eixo Temático Prioritário: ${axis}` : ""}

Instruções:
1. O tema deve seguir o estilo e a complexidade típicos do ${vestibular}.
2. Considere eventos contemporâneos, debates sociais e desafios éticos atuais.
3. Retorne EXCLUSIVAMENTE um objeto JSON no formato:
{
  "theme": "Frase temática principal objetiva e precisa",
  "eixo": "Eixo temático principal (ex: Tecnologia, Cidadania, Meio Ambiente)",
  "justificativa": "1 frase contextualizando a relevância contemporânea da proposta",
  "similares": ["Sugestão relacionada 1", "Sugestão relacionada 2"]
}`;
      }

      const response = await generateWithFallback({
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          temperature: 0.7,
        }
      });

      const text = response.text || "";
      let parsed: any = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        const m = text.match(/\{[\s\S]*\}/);
        if (m) parsed = JSON.parse(m[0]);
      }

      if (parsed && parsed.theme && String(parsed.theme).trim().length > 5) {
        return res.json({
          theme: String(parsed.theme).trim().replace(/^["']|["']$/g, "").replace(/^Tema:\s*/i, ""),
          eixo: parsed.eixo || axis || "Atualidades",
          justificativa: parsed.justificativa || "Tema formulado segundo as diretrizes da banca.",
          similares: Array.isArray(parsed.similares) ? parsed.similares : []
        });
      }

      const cleaned = text.trim().replace(/^["']|["']$/g, "").replace(/^Tema:\s*/i, "");
      if (cleaned.length > 5) {
        return res.json({ 
          theme: cleaned,
          eixo: axis || "Geral",
          justificativa: "Tema inédito gerado para treino.",
          similares: []
        });
      }
      throw new Error("Tema gerado inválido");
    } catch (err: any) {
      console.warn("Erro ao gerar tema com IA, utilizando tema curado de contingência:", err?.message);
      const normalizedKey = CorretorRedacaoService.normalizarBancaKey(vestibular);
      const keyUpper = vestibular.toUpperCase();
      const fallbackList = FALLBACK_ESSAY_THEMES[keyUpper] || 
        FALLBACK_ESSAY_THEMES[normalizedKey.toUpperCase()] || 
        FALLBACK_ESSAY_THEMES["ENEM"];
      const randomFallback = fallbackList[Math.floor(Math.random() * fallbackList.length)];
      return res.json({ 
        theme: randomFallback, 
        eixo: axis || "Eixo Temático Transversal",
        justificativa: "Tema curricular oficial selecionado do banco da banca.",
        similares: fallbackList.filter(t => t !== randomFallback).slice(0, 2),
        isFallback: true 
      });
    }
  });

  app.post("/api/gemini/study-material", requireAuth, aiRateLimiter, async (req, res) => {
    try {
      const vestibular = String(req.body?.vestibular || "ENEM").slice(0, 40);
      const subject = String(req.body?.subject || "").slice(0, 80);
      const topics = req.body?.topics;
      const prompt = `Você é um professor especialista em vestibulares brasileiros. 
Gere materiais de estudo (resumo e mapa mental) para a disciplina de ${subject} do vestibular ${vestibular}.
Foque nos seguintes tópicos: ${Array.isArray(topics) ? topics.join(", ") : topics}.

Para CADA tópico, forneça:
1. Um resumo explicativo de 3 a 5 parágrafos, ORGANIZADO EM TÓPICOS (use subtítulos, listas com marcadores e negrito para destacar conceitos-chave).
SE O TÓPICO FOR "Funções", explique todos os tipos de funções (afim, quadrática, exponencial, logarítmica, etc.) e INCLUA EXEMPLOS COM LINKS DE IMAGENS (use markdown: ![alt](url)) para cada tipo de função.
2. Um mapa mental estruturado com um nó central e 4 a 6 ramificações (nós filhos), cada um com uma breve descrição.

Retorne um array de objetos JSON seguindo este esquema:
{
  "topicName": "nome do tópico",
  "summary": "resumo em markdown",
  "mindMap": {
    "label": "nó central",
    "children": [
      { "label": "subtópico 1", "description": "explicação curta" }
    ]
  }
}`;

      const response = await generateWithFallback({
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                topicName: { type: Type.STRING },
                summary: { type: Type.STRING },
                mindMap: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    children: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          label: { type: Type.STRING },
                          description: { type: Type.STRING },
                        },
                        required: ["label", "description"],
                      },
                    },
                  },
                  required: ["label", "children"],
                },
              },
              required: ["topicName", "summary", "mindMap"],
            },
          },
        },
      });

      const text = response.text;
      if (!text) return res.status(500).json({ error: "Sem resposta do modelo" });
      res.json(JSON.parse(text));
    } catch (err: any) {
      console.error("Erro ao gerar material de estudo:", err);
      res.status(500).json({ error: err?.message || "Erro ao gerar material" });
    }
  });

  app.post("/api/gemini/study-plan", requireAuth, aiRateLimiter, async (req, res) => {
    try {
      const { weakSubjects = [], upcomingExams = [], weeks = 4 } = req.body || {};
      const prompt = `Você é um mentor de estudos especialista em vestibulares.
Com base nos pontos fracos do aluno: ${weakSubjects.join(", ")}
E nos próximos exames: ${upcomingExams.join(", ")}

Gere um plano de estudos detalhado de ${weeks} semanas (semana a semana).

Retorne um array de objetos JSON seguindo este esquema:
{
  "week": number (1-${weeks}),
  "topic": "tópico principal da semana",
  "focus": "foco principal da semana",
  "estimatedHours": number (horas estimadas)
}`;

      const response = await generateWithFallback({
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                week: { type: Type.INTEGER },
                topic: { type: Type.STRING },
                focus: { type: Type.STRING },
                estimatedHours: { type: Type.INTEGER },
              },
              required: ["week", "topic", "focus", "estimatedHours"],
            },
          },
        },
      });

      const text = response.text;
      if (!text) return res.status(500).json({ error: "Sem resposta do modelo" });
      res.json(JSON.parse(text));
    } catch (err: any) {
      console.error("Erro ao gerar plano de estudos:", err);
      res.status(500).json({ error: err?.message || "Erro ao gerar plano de estudos" });
    }
  });

  // ========== CORRIGEBOT — ROTAS OFICIAIS DE REDAÇÃO ==========

  // 1. Listar bancas com suas rubricas e regras oficiais
  app.get("/api/redacao/bancas", (req, res) => {
    try {
      const bancas = CorretorRedacaoService.listarBancas();
      res.json({ bancas });
    } catch (err: any) {
      console.error("Erro ao listar bancas de redação:", err);
      res.status(500).json({ error: "Erro ao listar bancas de redação" });
    }
  });

  // Armazenamento em memória para histórico do servidor
  const serverEssayHistory: Array<{
    id: string;
    usuario_id: string;
    banca: string;
    banca_nome: string;
    tema: string;
    nota_final?: number;
    conceito_geral?: string;
    zerada: boolean;
    data: string;
  }> = [];

  // 2. Corrigir redação conforme a banca selecionada
  app.post("/api/redacao/corrigir", requireAuth, aiRateLimiter, async (req, res) => {
    try {
      const usuario_id = (req as AuthenticatedRequest).authUser!.uid;
      const { banca = "enem", tema, texto, proposta_numero } = req.body || {};

      if (!tema || typeof tema !== 'string' || !tema.trim()) {
        return res.status(400).json({ erro: "Tema da redação é obrigatório" });
      }

      if (!texto || typeof texto !== 'string' || !texto.trim()) {
        return res.status(400).json({ erro: "Texto da redação é obrigatório" });
      }

      // Validação mecânica pré-IA
      const erros = CorretorRedacaoService.validarSubmissao(banca, texto);
      if (erros.length > 0) {
        return res.status(400).json({ erro: erros });
      }

      const prompt = CorretorRedacaoService.construirPrompt(
        banca,
        tema.trim(),
        texto.trim(),
        proposta_numero ? Number(proposta_numero) : undefined
      );

      const response = await generateWithFallback({
        contents: prompt,
        config: {
          temperature: REDACAO_TEMPERATURE,
          maxOutputTokens: REDACAO_MAX_TOKENS,
          responseMimeType: "application/json",
        },
      });

      const responseText = response?.text;
      if (!responseText) {
        return res.status(500).json({ erro: "Sem resposta do modelo de IA para a correção" });
      }

      let resultado: any;
      try {
        resultado = JSON.parse(responseText);
      } catch (parseErr) {
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          resultado = JSON.parse(jsonMatch[0]);
        } else {
          throw new Error("Formato de resposta inesperado retornado pela IA");
        }
      }

      const normBanca = CorretorRedacaoService.normalizarBancaKey(banca || 'enem');
      const rubrica = RUBRICAS[normBanca] || RUBRICAS.enem;

      resultado.banca = normBanca;
      resultado.banca_nome = rubrica.nome;
      resultado.tema = tema.trim();
      resultado.usuario_id = usuario_id || null;
      resultado.linhas_estimadas = Math.max(1, Math.floor(texto.trim().length / 72));

      // Garantir retrocompatibilidade com campos de nota e parecer
      if (resultado.nota_final !== undefined && resultado.grade === undefined) {
        resultado.grade = resultado.nota_final;
      }
      if (resultado.generalCorrection === undefined && resultado.parecer_geral) {
        resultado.generalCorrection = resultado.parecer_geral;
      }

      // Registrar no histórico em memória isolado por usuário
      const historyItem = {
        id: `red_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        usuario_id,
        banca: normBanca,
        banca_nome: rubrica.nome,
        tema: tema.trim(),
        nota_final: resultado.nota_final,
        conceito_geral: resultado.conceito_geral,
        zerada: Boolean(resultado.zerada),
        data: new Date().toISOString(),
      };
      serverEssayHistory.unshift(historyItem);
      if (serverEssayHistory.length > 100) serverEssayHistory.pop();

      resultado.redacao_id = historyItem.id;

      return res.status(200).json({ correcao: resultado });
    } catch (err: any) {
      console.error("Erro na correção da redação pelo CorrigeBot:", err);
      return res.status(500).json({ erro: "Erro interno ao corrigir redação" });
    }
  });

  // 3. Histórico de redações (somente do usuário autenticado)
  app.get("/api/redacao/historico", requireAuth, (req, res) => {
    const uid = (req as AuthenticatedRequest).authUser!.uid;
    res.json({
      redacoes: serverEssayHistory.filter((item) => item.usuario_id === uid).slice(0, 20),
    });
  });

  app.post("/api/gemini/analyze-essay", requireAuth, aiRateLimiter, async (req, res) => {
    try {
      const { vestibular, theme, essay, criteria, proposta_numero } = req.body || {};
      if (!essay || typeof essay !== "string" || essay.length > 20000) {
        return res.status(400).json({ error: "Texto da redação inválido." });
      }
      const bancaKey = CorretorRedacaoService.normalizarBancaKey(vestibular || 'enem');

      // Se for uma das bancas oficiais do CorrigeBot, usar a rubrica completa
      if (RUBRICAS[bancaKey]) {
        const prompt = CorretorRedacaoService.construirPrompt(
          bancaKey,
          theme || "Tema livre",
          essay,
          proposta_numero
        );

        const response = await generateWithFallback({
          contents: prompt,
          config: {
            temperature: REDACAO_TEMPERATURE,
            maxOutputTokens: REDACAO_MAX_TOKENS,
            responseMimeType: "application/json",
          },
        });

        const text = response.text;
        if (!text) return res.status(500).json({ error: "Sem resposta do modelo" });
        
        let resultado: any;
        try {
          resultado = JSON.parse(text);
        } catch {
          const m = text.match(/\{[\s\S]*\}/);
          resultado = m ? JSON.parse(m[0]) : {};
        }

        // Mapeia para o formato esperado pelo frontend legacy caso necessário
        if (resultado.nota_final !== undefined && resultado.grade === undefined) {
          resultado.grade = resultado.nota_final;
        }
        if (!resultado.generalCorrection && resultado.parecer_geral) {
          resultado.generalCorrection = resultado.parecer_geral;
        }

        return res.json(resultado);
      }

      const prompt = `Você é um corretor de redação experiente e rigoroso do vestibular ${vestibular}.
Analise a redação abaixo com base no tema: "${theme}".

Critérios específicos do ${vestibular}: ${criteria}

Sua análise deve conter:
1. Nota final (conforme a escala do ${vestibular}).
2. Análise detalhada por competências/critérios.
   Para cada critério, forneça: 
   - nome: Nome do critério.
   - score: Nota atribuída.
   - strengths: Onde o estudante foi bem neste critério.
   - weaknesses: Onde o estudante pode melhorar neste critério.
   - improvementExample: Exemplo prático e técnico de como melhorar.
3. Feedback geral e sugestões práticas de como melhorar a nota final.

Retorne um JSON seguindo este esquema:
{
  "grade": number,
  "competencies": [
    {
      "name": "string",
      "score": number,
      "strengths": "string",
      "weaknesses": "string",
      "improvementExample": "string"
    }
  ],
  "generalCorrection": "string"
}

Redação:
${essay}`;

      const response = await generateWithFallback({
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              grade: { type: Type.NUMBER },
              competencies: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    score: { type: Type.NUMBER },
                    strengths: { type: Type.STRING },
                    weaknesses: { type: Type.STRING },
                    improvementExample: { type: Type.STRING },
                  },
                  required: ["name", "score", "strengths", "weaknesses", "improvementExample"],
                },
              },
              generalCorrection: { type: Type.STRING },
            },
            required: ["grade", "competencies", "generalCorrection"],
          },
          systemInstruction: `Você é um corretor de redação profissional do ${vestibular}, focado em fornecer feedback construtivo, técnico e detalhado para estudantes.`
        }
      });

      const text = response.text;
      if (!text) return res.status(500).json({ error: "Sem resposta do modelo" });
      res.json(JSON.parse(text));
    } catch (err: any) {
      console.error("Erro na análise da redação:", err);
      res.status(500).json({ error: err?.message || "Erro ao analisar redação" });
    }
  });

  app.post("/api/gemini/analyze-essay-image", largeUploadJson, requireAuth, aiRateLimiter, async (req, res) => {
    try {
      const { vestibular, theme, base64Image, mimeType = "image/jpeg", criteria } = req.body || {};
      if (!base64Image || typeof base64Image !== "string") {
        return res.status(400).json({ error: "Imagem não fornecida." });
      }
      const cleanImgB64 = base64Image.includes(",") ? base64Image.split(",")[1] : base64Image;
      const imgBuf = Buffer.from(cleanImgB64, "base64");
      const imgCheck = validateImageBuffer(imgBuf, 8 * 1024 * 1024);
      if (!imgCheck.ok || !imgCheck.mime) {
        return res.status(400).json({ error: imgCheck.reason || "Imagem inválida." });
      }
      const prompt = `Você é um corretor de redação experiente e rigoroso do vestibular ${vestibular}.
Analise a imagem da redação abaixo com base no tema: "${theme}".

Passo 1: Transcreva o texto da imagem da redação.
Passo 2: Analise o texto transcrito seguindo os critérios abaixo.

Critérios específicos do ${vestibular}: ${criteria}

Sua análise deve conter:
1. Nota final (conforme a escala do ${vestibular}).
2. Análise detalhada por competências/critérios.
   Para cada critério, forneça: 
   - nome: Nome do critério.
   - score: Nota atribuída.
   - strengths: Onde o estudante foi bem neste critério.
   - weaknesses: Onde o estudante pode melhorar neste critério.
   - improvementExample: Exemplo prático e técnico de como melhorar.
3. Feedback geral e sugestões práticas de como melhorar a nota final.

Retorne um JSON seguindo este esquema:
{
  "grade": number,
  "competencies": [
    {
      "name": "string",
      "score": number,
      "strengths": "string",
      "weaknesses": "string",
      "improvementExample": "string"
    }
  ],
  "generalCorrection": "string"
}`;

      const response = await generateWithFallback({
        contents: [
          { text: prompt },
          { inlineData: { data: cleanImgB64, mimeType: imgCheck.mime } }
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              grade: { type: Type.NUMBER },
              competencies: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    score: { type: Type.NUMBER },
                    strengths: { type: Type.STRING },
                    weaknesses: { type: Type.STRING },
                    improvementExample: { type: Type.STRING },
                  },
                  required: ["name", "score", "strengths", "weaknesses", "improvementExample"],
                },
              },
              generalCorrection: { type: Type.STRING },
            },
            required: ["grade", "competencies", "generalCorrection"],
          },
        }
      });

      const text = response.text;
      if (!text) return res.status(500).json({ error: "Sem resposta do modelo" });
      res.json(JSON.parse(text));
    } catch (err: any) {
      console.error("Erro na análise da redação por imagem:", err);
      res.status(500).json({ error: err?.message || "Erro ao analisar imagem da redação" });
    }
  });

  app.post("/api/gemini/recommendation", requireAuth, async (req, res) => {
    res.json({ plan: "Estude Matemática e Física." });
  });

  app.post("/api/gemini/study-tip", requireAuth, aiRateLimiter, async (req, res) => {
    try {
      const vestibular = String(req.body?.vestibular || "ENEM").slice(0, 40);
      const prompt = `Você é um mentor especialista em aprovação nos principais vestibulares do Brasil (ENEM, FUVEST, UNICAMP, UNESP, UERJ, ITA, FGV, etc.).
Gere uma "Dica de Estudo do Dia" altamente estratégica, prática e motivadora focada nas especificidades do vestibular: ${vestibular}.

Retorne exclusivamente um JSON com este formato:
{
  "title": "Título chamativo e objetivo da dica de estudo",
  "category": "Estratégia de Prova | Gestão de Tempo | Técnica de Estudo | Redação | Revisão e Memorização",
  "content": "Texto detalhado e explicativo de 2 a 3 parágrafos curtos com dicas valiosas especificamente adaptadas ao estilo e cobrança do vestibular ${vestibular}.",
  "actionableSteps": [
    "Passo prático 1 para aplicar hoje nos estudos",
    "Passo prático 2 para aplicar hoje nos estudos",
    "Passo prático 3 para aplicar hoje nos estudos"
  ],
  "recommendedSubjects": ["Matemática", "Redação"],
  "quote": "Frase motivadora curta focada na jornada até a aprovação"
}`;

      const response = await generateWithFallback({
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              category: { type: Type.STRING },
              content: { type: Type.STRING },
              actionableSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              recommendedSubjects: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              quote: { type: Type.STRING },
            },
            required: ["title", "category", "content", "actionableSteps", "recommendedSubjects"],
          },
        },
      });

      const text = response.text;
      if (!text) {
        return res.status(500).json({ error: "Sem resposta do modelo Gemini" });
      }

      const tip = JSON.parse(text);
      res.json(tip);
    } catch (err: any) {
      console.error("Erro ao gerar dica de estudo no servidor:", err);
      res.status(500).json({ error: err?.message || "Erro ao processar dica de estudo" });
    }
  });

  // ============================================================
  // TRANSCRIÇÃO DE ÁUDIO (MICROFONE) COM MODELO gemini-3.5-transcribe
  // ============================================================
  app.post("/api/gemini/transcribe", largeUploadJson, requireAuth, aiRateLimiter, async (req, res) => {
    try {
      const { audioData, mimeType = "audio/webm", prompt } = req.body || {};
      if (!audioData || typeof audioData !== "string" || audioData.length > 10_000_000) {
        return res.status(400).json({ error: "Dados de áudio inválidos ou ausentes" });
      }

      const ALLOWED_AUDIO_MIMES = new Set([
        "audio/webm",
        "audio/ogg",
        "audio/mp3",
        "audio/mpeg",
        "audio/mp4",
        "audio/wav",
        "audio/aac",
        "audio/flac",
      ]);
      const rawAudioMime = String(mimeType || "audio/webm").split(";")[0].trim().toLowerCase();
      if (!ALLOWED_AUDIO_MIMES.has(rawAudioMime)) {
        return res.status(400).json({ error: "Formato de áudio não suportado." });
      }

      // Remover prefixo data:audio/...;base64, se presente
      const cleanBase64 = audioData.includes(",") ? audioData.split(",")[1] : audioData;

      const audioPart = {
        inlineData: {
          mimeType: rawAudioMime,
          data: cleanBase64,
        },
      };

      const instruction = prompt || "Transcreva este áudio com precisão no idioma original falado (português do Brasil). Retorne apenas o texto transcrito, sem introduções ou explicações.";

      const response = await generateWithFallback({
        candidateModels: ['gemini-3.1-flash-lite', 'gemini-3.5-transcribe'],
        contents: {
          parts: [audioPart, { text: instruction }],
        },
      });

      const transcription = response.text?.trim() || "";
      return res.json({ text: transcription });
    } catch (err: any) {
      console.warn("Aviso na transcrição de áudio por IA:", err?.message || err);
      const isQuota = String(err?.message || '').includes('429') || String(err?.message || '').includes('RESOURCE_EXHAUSTED');
      return res.json({ 
        text: "", 
        error: isQuota 
          ? "Cota de transcrição por IA temporariamente atingida. O áudio foi capturado pelo microfone do navegador ou você pode digitar sua mensagem."
          : (err?.message || "Erro ao transcrever áudio por IA.")
      });
    }
  });

  // ========== CONFIGURAÇÃO PÚBLICA DE SEGURANÇA (TURNSTILE) ==========
  app.get("/api/security/config", (_req, res) => {
    res.json(getTurnstileConfig());
  });

  // ========== ROTAS DE AUTENTICAÇÃO CENTRALIZADA (FIREBASE), SESSÃO, 2FA E VIP ==========
  function buildSessionCookieOptions(req: express.Request, lembrar: boolean) {
    const isHttps =
      req.secure ||
      req.headers["x-forwarded-proto"] === "https" ||
      process.env.NODE_ENV === "production";
    return {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? "none" : "lax",
      ...(isHttps ? { partitioned: true } : {}),
      maxAge: lembrar ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000,
    } as any;
  }

  // Pré-validação anti-bot e proteção do e-mail reservado do administrador antes do signup no Firebase Auth
  app.post("/api/auth/precheck", authRateLimiter, async (req, res) => {
    const { email, turnstileToken } = req.body || {};
    const ip = getClientIp(req) || "desconhecido";
    const cleanEmail = String(email || "").trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!cleanEmail || !emailRegex.test(cleanEmail) || cleanEmail.length > 160) {
      return res.status(400).json({ ok: false, error: "Informe um e-mail válido." });
    }
    const turnstile = await verifyTurnstileToken(turnstileToken, ip);
    if (!turnstile.ok) {
      return res.status(403).json({ ok: false, error: turnstile.reason });
    }
    if (cleanEmail === getExclusiveAdminEmail()) {
      logSecurityEvent({
        level: "warn",
        event: "auth_reserved_admin_signup_blocked",
        actor: maskEmail(cleanEmail),
        ip,
        path: req.path,
        method: req.method,
        status: 409,
      });
      return res.status(409).json({
        ok: false,
        error: "Não foi possível concluir o cadastro com este e-mail.",
      });
    }
    return res.json({ ok: true });
  });

  // Verificação prévia contra brute-force e anti-bot antes da chamada Firebase signInWithEmailAndPassword
  app.post("/api/auth/login-guard", authRateLimiter, async (req, res) => {
    const { email, turnstileToken } = req.body || {};
    const ip = getClientIp(req) || "desconhecido";
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!limiteLoginIp(ip)) {
      return res.status(429).json({ allowed: false, error: "Muitas tentativas. Aguarde alguns minutos." });
    }
    const turnstile = await verifyTurnstileToken(turnstileToken, ip);
    if (!turnstile.ok) {
      return res.status(403).json({ allowed: false, error: turnstile.reason });
    }
    if (cleanEmail) {
      const registro = tentativasLogin.get(cleanEmail);
      if (registro && Date.now() < registro.until) {
        const segundos = Math.ceil((registro.until - Date.now()) / 1000);
        return res.status(429).json({
          allowed: false,
          error: `Muitas tentativas de login. Tente novamente em ${segundos}s.`,
        });
      }
    }
    return res.json({ allowed: true });
  });

  // Registro de falha de login Firebase para aplicar bloqueio progressivo por e-mail/IP
  app.post("/api/auth/login-failure", authRateLimiter, (req, res) => {
    const cleanEmail = String(req.body?.email || "").trim().toLowerCase();
    const ip = getClientIp(req) || "desconhecido";
    if (!cleanEmail) return res.json({ recorded: false });

    const registro = tentativasLogin.get(cleanEmail);
    const count = (registro?.count || 0) + 1;
    let lockedUntil = 0;
    if (count >= MAX_TENTATIVAS) {
      lockedUntil = Date.now() + BLOQUEIO_MS;
      tentativasLogin.set(cleanEmail, { count: 0, until: lockedUntil });
    } else {
      tentativasLogin.set(cleanEmail, { count, until: 0 });
    }

    logSecurityEvent({
      level: count >= MAX_TENTATIVAS ? "critical" : "warn",
      event: count >= MAX_TENTATIVAS ? "auth_bruteforce_lockout" : "auth_login_failed",
      actor: maskEmail(cleanEmail),
      ip,
      path: req.path,
      method: req.method,
      status: count >= MAX_TENTATIVAS ? 429 : 401,
    });

    return res.json({
      recorded: true,
      locked: lockedUntil > 0,
      remainingAttempts: lockedUntil > 0 ? 0 : Math.max(0, MAX_TENTATIVAS - count),
    });
  });

  // Sincronização oficial de sessão Firebase Auth -> cookie HttpOnly assinado
  app.post("/api/auth/session", authRateLimiter, async (req, res) => {
    const ip = getClientIp(req) || "desconhecido";
    const fbUser = await authenticateFirebaseUser(req);
    if (!fbUser) {
      return res.status(401).json({
        success: false,
        error: "Token Firebase inválido, revogado ou conta bloqueada.",
      });
    }

    if (fbUser.email) {
      tentativasLogin.delete(fbUser.email.toLowerCase());
    }

    const lembrar = Boolean(req.body?.lembrar);
    const { token } = createSessionToken({
      uid: fbUser.uid,
      email: fbUser.email,
      role: fbUser.role,
      lembrar,
    });

    res.cookie(SESSION_COOKIE_NAME, token, buildSessionCookieOptions(req, lembrar));

    logSecurityEvent({
      level: "info",
      event: "firebase_session_established",
      actor: fbUser.email || fbUser.uid,
      ip,
      path: req.path,
      method: req.method,
      status: 200,
      detail: {
        role: fbUser.role,
        emailVerified: Boolean(fbUser.emailVerified),
      },
    });

    return res.json({
      success: true,
      user: {
        uid: fbUser.uid,
        email: fbUser.email,
        role: fbUser.role,
        emailVerified: Boolean(fbUser.emailVerified),
        statusConta: fbUser.statusConta || "ativo",
        isExclusiveAdmin: isVerifiedExclusiveAdmin({
          uid: fbUser.uid,
          email: fbUser.email,
          emailVerified: fbUser.emailVerified,
        }),
        twoFactorConfigured: Boolean((process.env.ADMIN_2FA_SECRET || "").trim()),
      },
    });
  });

  // Novos cadastros locais em JSON foram descontinuados em favor do Firebase Authentication
  app.post("/api/auth/register", authRateLimiter, async (req, res) => {
    const { email, senha, turnstileToken } = req.body || {};
    const ip = getClientIp(req) || "desconhecido";
    if (!email || !senha) {
      return res.status(400).json({ error: "E-mail e senha são obrigatórios." });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(cleanEmail) || cleanEmail.length > 160) {
      return res.status(400).json({ error: "E-mail inválido." });
    }
    const pwCheck = validatePasswordStrength(String(senha));
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.reason });
    }
    const turnstile = await verifyTurnstileToken(turnstileToken, ip);
    if (!turnstile.ok) {
      return res.status(403).json({ error: turnstile.reason });
    }

    if (cleanEmail === getExclusiveAdminEmail()) {
      return res.status(409).json({ error: "Não foi possível concluir o cadastro com este e-mail." });
    }

    logSecurityEvent({
      level: "warn",
      event: "legacy_local_register_blocked",
      actor: maskEmail(cleanEmail),
      ip,
      path: req.path,
      method: req.method,
      status: 403,
    });

    return res.status(403).json({
      error: "Cadastros são realizados exclusivamente pelo Firebase Authentication.",
      code: "CENTRALIZED_AUTH_REQUIRED",
    });
  });

  // Ponte somente leitura para contas legadas em usuarios_credenciais.json (se o arquivo existir)
  app.post("/api/auth/login", authRateLimiter, async (req, res) => {
    const { email, senha, lembrar, turnstileToken } = req.body || {};
    const ip = getClientIp(req) || "desconhecido";
    if (!email || !senha) {
      return res.status(400).json({ error: "E-mail e senha são obrigatórios." });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ error: "E-mail inválido." });
    }
    if (typeof senha !== "string" || senha.length < 6) {
      return res.status(401).json({ error: "E-mail ou senha incorretos." });
    }
    if (!limiteLoginIp(ip)) {
      return res.status(429).json({ error: "Muitas tentativas. Aguarde alguns minutos." });
    }

    const turnstile = await verifyTurnstileToken(turnstileToken, ip);
    if (!turnstile.ok) {
      return res.status(403).json({ error: turnstile.reason });
    }

    // Conta exclusiva de administrador nunca autentica por JSON local
    if (cleanEmail === getExclusiveAdminEmail()) {
      return res.status(401).json({ error: "E-mail ou senha incorretos." });
    }

    const registro = tentativasLogin.get(cleanEmail);
    if (registro && Date.now() < registro.until) {
      const segundos = Math.ceil((registro.until - Date.now()) / 1000);
      return res.status(429).json({ error: `Muitas tentativas. Tente novamente em ${segundos}s.` });
    }

    const credenciais = carregarCredenciais();
    const existente = credenciais[cleanEmail];
    const ok = Boolean(existente && verifyPassword(senha, existente.salt, existente.hash));

    if (!ok) {
      const count = (registro?.count || 0) + 1;
      if (count >= MAX_TENTATIVAS) {
        tentativasLogin.set(cleanEmail, { count: 0, until: Date.now() + BLOQUEIO_MS });
      } else {
        tentativasLogin.set(cleanEmail, { count, until: 0 });
      }
      logSecurityEvent({
        level: "warn",
        event: "auth_login_failed",
        actor: maskEmail(cleanEmail),
        ip,
        path: req.path,
        method: req.method,
        status: 401,
      });
      return res.status(401).json({ error: "E-mail ou senha incorretos." });
    }

    tentativasLogin.delete(cleanEmail);

    const uid = existente.uid || "user_" + randomBytes(8).toString("hex");
    // Nunca conceder admin a partir de arquivo JSON legado
    const role: "user" = "user";
    const username = cleanEmail.split("@")[0];
    const displayName = existente.nome || username.charAt(0).toUpperCase() + username.slice(1);

    const { token } = createSessionToken({
      uid,
      email: cleanEmail,
      role,
      lembrar: Boolean(lembrar),
    });

    res.cookie(SESSION_COOKIE_NAME, token, buildSessionCookieOptions(req, Boolean(lembrar)));

    logSecurityEvent({
      level: "info",
      event: "legacy_bridge_login_success",
      actor: maskEmail(cleanEmail),
      ip,
      path: req.path,
      method: req.method,
      status: 200,
    });

    return res.json({
      success: true,
      token,
      legacyMigrationNotice: true,
      user: { uid, email: cleanEmail, displayName, role, lembrar: Boolean(lembrar) },
    });
  });

  app.post("/api/auth/forgot-password", forgotPasswordIpLimiter, forgotPasswordEmailLimiter, async (req, res) => {
    const { email, turnstileToken } = req.body || {};
    const ip = getClientIp(req) || "desconhecido";
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!cleanEmail || cleanEmail.length > 160 || !emailRegex.test(cleanEmail)) {
      return res.status(400).json({ error: "Digite um e-mail válido para receber o link de recuperação." });
    }
    const turnstile = await verifyTurnstileToken(turnstileToken, ip);
    if (!turnstile.ok) {
      return res.status(403).json({ error: turnstile.reason });
    }
    logSecurityEvent({
      level: "info",
      event: "auth_password_reset_requested",
      actor: maskEmail(cleanEmail),
      ip,
      path: req.path,
      method: req.method,
      status: 200,
    });
    // Resposta uniforme para nunca vazar se o e-mail existe ou qual provedor utiliza.
    return res.json({
      success: true,
      message: "Se houver uma conta elegível vinculada a esse e-mail, você receberá as instruções para redefinir sua senha.",
    });
  });

  app.post("/api/auth/logout", (req, res) => {
    const authHeader = req.headers.authorization;
    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const payload = verifySessionToken(authHeader || cookieToken);
    if (payload?.jti) {
      revokeTokenJti(payload.jti, payload.exp);
    }
    const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.NODE_ENV === "production";
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? "none" : "lax",
      ...(isHttps ? { partitioned: true } : {}),
    } as any);
    return res.json({ success: true });
  });

  app.post("/api/auth/logout-all", requireAuth, (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    revokeAllUserSessions(authUser.uid, authUser.email);
    const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.NODE_ENV === "production";
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? "none" : "lax",
      ...(isHttps ? { partitioned: true } : {}),
    } as any);
    logSecurityEvent({
      level: "info",
      event: "auth_logout_all_devices",
      actor: authUser.email || authUser.uid,
      ip: getClientIp(req),
      path: req.path,
      method: req.method,
      status: 200,
    });
    return res.json({ success: true, mensagem: "Todas as sessões foram encerradas." });
  });

  app.post("/api/auth/admin/2fa/verify", requireAuth, (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    if (authUser.role !== "admin") {
      return res.status(403).json({ erro: "Acesso restrito a administradores." });
    }
    const totpSecret = (process.env.ADMIN_2FA_SECRET || "").trim();
    if (!totpSecret) {
      return res.json({ verified: true, twoFactorConfigured: false });
    }
    const code = String(req.body?.code || "");
    if (!verifyTotpCode(totpSecret, code)) {
      logSecurityEvent({
        level: "warn",
        event: "admin_2fa_verify_failed",
        actor: authUser.email || authUser.uid,
        ip: getClientIp(req),
        path: req.path,
        method: req.method,
        status: 401,
      });
      return res.status(401).json({ verified: false, erro: "Código 2FA inválido." });
    }
    return res.json({ verified: true, twoFactorConfigured: true });
  });

  app.post("/api/vip/resgatar", requireAuth, authRateLimiter, (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const rawKey = req.body?.chave ?? req.body?.codigo ?? "";
    const chave = String(rawKey).trim().toUpperCase();
    if (!chave) {
      return res.status(400).json({ success: false, erro: "Digite a chave de acesso.", mensagem: "Digite a chave de acesso." });
    }
    const regexChave = /^[A-Z0-9-]{6,32}$/;
    if (!regexChave.test(chave)) {
      return res.status(400).json({
        success: false,
        erro: "Formato de chave VIP inválido.",
        mensagem: "Formato de chave VIP inválido.",
      });
    }
    const chavesValidas = carregarChavesVIP();
    const valida = chavesValidas.some((k) => timingSafeEqualStr(k, chave));
    if (!valida) {
      logSecurityEvent({
        level: "warn",
        event: "vip_key_invalid",
        actor: authUser.email || authUser.uid,
        ip: getClientIp(req),
        path: req.path,
        method: req.method,
        status: 400,
      });
      return res.status(400).json({
        success: false,
        erro: "Chave inválida ou expirada.",
        mensagem: "Chave inválida ou expirada.",
      });
    }

    const redemption = recordActivatedSubscription({
      paymentId: `vip_${chave}_${authUser.uid}`,
      uid: authUser.uid,
      email: authUser.email,
      planId: "vip_pro",
      provider: "vip",
    });

    if (redemption.alreadyActivated) {
      return res.status(409).json({
        success: false,
        erro: "Esta chave VIP já foi resgatada nesta conta.",
        mensagem: "Esta chave VIP já foi resgatada nesta conta.",
      });
    }

    logSecurityEvent({
      level: "info",
      event: "vip_key_redeemed",
      actor: authUser.email || authUser.uid,
      ip: getClientIp(req),
      path: req.path,
      method: req.method,
      status: 200,
    });

    return res.json({
      success: true,
      mensagem: "Chave VIP resgatada com sucesso! Acesso Pro ativado.",
      nivel: "vip_pro",
    });
  });

  // 1. Obter perguntas estruturadas do questionário
  const handleGetPerguntas = (_req: express.Request, res: express.Response) => {
    return res.json({ perguntas: PERGUNTAS_ONBOARDING });
  };
  app.get("/api/auth/onboarding/perguntas", handleGetPerguntas);
  app.get("/api/onboarding/perguntas", handleGetPerguntas);

  // 2. Salvar respostas do onboarding e calcular resumo
  const handlePostOnboarding = (req: express.Request, res: express.Response) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser!;
      const respostas = req.body?.respostas || req.body || {};
      const uid = authUser.uid;
      const email = authUser.email || undefined;
      const nome = typeof req.body?.nome === "string" ? req.body.nome.slice(0, 80) : undefined;

      const requiredFields = ["etapa", "vestibulares", "prazo", "piores_materias", "autoavaliacao", "horas_semana", "horas_fds"];
      const missing = requiredFields.filter((field) => {
        const val = respostas[field];
        if (val === undefined || val === null || val === "") return true;
        if (Array.isArray(val) && val.length === 0) return true;
        return false;
      });

      if (missing.length > 0) {
        return res.status(400).json({
          sucesso: false,
          erro: `Campos obrigatórios não preenchidos: ${missing.join(", ")}`
        });
      }

      const result = onboardingStore.salvarOnboarding(uid, respostas, { email, nome });
      return res.json(result);
    } catch (err: any) {
      console.error("[Onboarding API] Erro ao salvar respostas:", err);
      return res.status(500).json({ sucesso: false, erro: "Erro interno ao salvar onboarding." });
    }
  };
  app.post("/api/auth/onboarding", requireAuth, handlePostOnboarding);
  app.post("/api/onboarding", requireAuth, handlePostOnboarding);

  // 3. Obter perfil e status de onboarding do usuário logado
  app.get("/api/auth/me", requireAuth, (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const user = onboardingStore.getOrCreateUser(authUser.uid, authUser.email);
    let parsedPerfil = null;
    if (user.perfil_json) {
      try {
        parsedPerfil = JSON.parse(user.perfil_json);
      } catch {}
    }
    const subscription = getVerifiedSubscription(authUser.uid, authUser.email);
    const isExclusiveAdmin = isVerifiedExclusiveAdmin({
      uid: authUser.uid,
      email: authUser.email,
      emailVerified: authUser.emailVerified,
    });
    return res.json({
      uid: user.uid,
      nome: user.nome,
      email: user.email,
      role: authUser.role,
      emailVerified: Boolean(authUser.emailVerified),
      statusConta: authUser.statusConta || "ativo",
      isExclusiveAdmin,
      twoFactorConfigured: Boolean((process.env.ADMIN_2FA_SECRET || "").trim()),
      hasActiveSubscription: authUser.hasActiveSubscription,
      subscription,
      onboarding_completo: user.onboarding_completo,
      perfil: parsedPerfil,
      piores_materias: user.piores_materias,
      vestibulares_alvo: user.vestibulares_alvo,
      resumo_plano: user.resumo_plano || null
    });
  });

  // 4. Relatório administrativo do usuário (restrito a administradores)
  app.get("/api/admin/usuario/:uid/relatorio", requireAdmin, (req, res) => {
    const uid = String(req.params.uid || "");
    const user = onboardingStore.obterUsuario(uid);
    if (!user) {
      return res.status(404).json({ erro: "Usuário não encontrado." });
    }
    let parsedRelatorio = null;
    if (user.perfil_json) {
      try {
        parsedRelatorio = JSON.parse(user.perfil_json);
      } catch {}
    }
    return res.json({
      uid: user.uid,
      nome: user.nome,
      email: user.email,
      onboarding_completo: user.onboarding_completo,
      relatorio: parsedRelatorio,
      resumo: user.resumo_plano || null,
      piores_materias: user.piores_materias,
      vestibulares_alvo: user.vestibulares_alvo,
      atualizado_em: user.atualizado_em
    });
  });

  // ========== ROTAS DE BOLETIM ESCOLAR E CALIBRAÇÃO DE NOTAS ==========

  // 1. Extração de notas a partir da foto do boletim com IA
  app.post("/api/onboarding/notas/foto", largeUploadJson, requireAuth, aiRateLimiter, upload.single("boletim"), async (req, res) => {
    try {
      let fileBuffer: Buffer | null = null;

      if (req.file) {
        fileBuffer = req.file.buffer;
      } else if (req.body?.foto || req.body?.boletim) {
        const raw = String(req.body.foto || req.body.boletim);
        const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        fileBuffer = match ? Buffer.from(match[2], "base64") : Buffer.from(raw, "base64");
      }

      if (!fileBuffer || fileBuffer.length === 0) {
        return res.status(400).json({ erro: "Envie a foto do boletim" });
      }

      const imgCheck = validateImageBuffer(fileBuffer, 8 * 1024 * 1024);
      if (!imgCheck.ok || !imgCheck.mime) {
        return res.status(400).json({ erro: imgCheck.reason || "Formato inválido. Use PNG, JPG ou WEBP" });
      }

      const resultado = await ServicoBoletim.extrairDaFoto(fileBuffer, imgCheck.mime, ai);
      if (resultado.erro) {
        return res.status(422).json(resultado);
      }

      const extraidas: { materia: string; nome: string; nota: number }[] = [];
      const nao: string[] = [];

      for (const [nome, nota] of Object.entries(resultado.notas || {})) {
        const chave = ServicoBoletim.mapear(nome);
        if (chave && MATERIAS[chave]) {
          try {
            extraidas.push({
              materia: chave,
              nome: MATERIAS[chave],
              nota: ServicoAnaliseNotas.normalizar(nota)
            });
          } catch {}
        } else {
          nao.push(nome);
        }
      }

      return res.json({
        notas_extraidas: extraidas,
        nao_identificadas: nao.slice(0, 8),
        media_boletim: resultado.media_boletim
      });
    } catch (err: any) {
      console.error("[Boletim Foto] Erro:", err);
      return res.status(500).json({ erro: "Falha ao processar boletim. Tente digitar manualmente.", fallback: "manual" });
    }
  });

  // 2. Salvar notas confirmadas (da foto ou digitadas) e calcular análise
  app.post("/api/onboarding/notas", requireAuth, (req, res) => {
    try {
      const uid = (req as AuthenticatedRequest).authUser!.uid;
      const d = req.body || {};
      const origem = d.origem === "foto" ? "foto" : "manual";
      let me: number | null = null;
      if (d.media_escola !== undefined && d.media_escola !== null && d.media_escola !== "") {
        me = ServicoAnaliseNotas.normalizar(d.media_escola);
      }

      const notas: Record<string, number> = {};
      for (const [k, v] of Object.entries(d.notas || {})) {
        if (!MATERIAS[k]) continue;
        try {
          const val = ServicoAnaliseNotas.normalizar(v);
          if (val >= 0) notas[k] = val;
        } catch {}
      }

      if (Object.keys(notas).length < 3) {
        return res.status(400).json({ erro: "Informe notas de pelo menos 3 matérias (escala 0–10)" });
      }

      const usuario = onboardingStore.obterUsuario(uid);
      const analise = ServicoAnaliseNotas.analisar(notas, me, usuario);

      if (!analise) {
        return res.status(400).json({ erro: "Nenhuma matéria válida analisada." });
      }

      boletimStore.salvarBoletim(uid, origem, me, notas, analise);
      return res.json({ sucesso: true, analise });
    } catch {
      return res.status(500).json({ erro: "Erro ao salvar notas do boletim." });
    }
  });

  // 3. Ver última análise do boletim do usuário
  app.get("/api/onboarding/notas/analise", requireAuth, (req, res) => {
    const uid = (req as AuthenticatedRequest).authUser!.uid;
    const b = boletimStore.obterUltimoBoletim(uid);
    if (!b) {
      return res.json({ existe: false });
    }
    let parsedAnalise = null;
    try {
      parsedAnalise = JSON.parse(b.analise_json);
    } catch {}
    return res.json({
      existe: true,
      origem: b.origem,
      media_geral: b.media_geral,
      media_escola: b.media_escola,
      analise: parsedAnalise
    });
  });

  // ========== CRONOGRAMA PERSONALIZADO PELO USUÁRIO ==========
  const CRONOGRAMA_PATH = path.join(process.cwd(), "data", "cronogramas.json");
  function carregarCronogramas(): Record<string, any> {
    try {
      const dados = JSON.parse(fs.readFileSync(CRONOGRAMA_PATH, "utf-8"));
      if (dados && typeof dados === "object") return dados;
    } catch (_) {}
    return {};
  }
  function salvarCronogramas(mapa: Record<string, any>): void {
    try {
      fs.mkdirSync(path.dirname(CRONOGRAMA_PATH), { recursive: true });
      fs.writeFileSync(CRONOGRAMA_PATH, JSON.stringify(mapa, null, 2), "utf-8");
    } catch (e: any) {
      console.error("Erro ao salvar cronograma:", e);
    }
  }

  app.get("/api/cronograma", requireAuth, (req, res) => {
    try {
      const uid = (req as AuthenticatedRequest).authUser!.uid;
      const todos = carregarCronogramas();
      if (todos[uid]) {
        return res.json({ existe: true, cronograma: todos[uid] });
      }
      return res.json({ existe: false, cronograma: null });
    } catch {
      return res.status(500).json({ erro: "Erro ao carregar cronograma." });
    }
  });

  app.post("/api/cronograma", requireAuth, (req, res) => {
    try {
      const uid = (req as AuthenticatedRequest).authUser!.uid;
      const lista = req.body?.cronograma;
      if (!Array.isArray(lista) || lista.length === 0 || lista.length > 52) {
        return res.status(400).json({ erro: "Cronograma inválido (1 a 52 semanas)." });
      }
      const semanas = lista.slice(0, 52).map((sem: any, indice: number) => ({
        week: Number(sem?.week) || indice + 1,
        topic: String(sem?.topic || "").slice(0, 200),
        focus: String(sem?.focus || "").slice(0, 300),
        estimatedHours: Math.max(0, Math.min(80, Number(sem?.estimatedHours) || 0))
      }));
      const todos = carregarCronogramas();
      todos[uid] = { semanas, atualizado_em: new Date().toISOString() };
      salvarCronogramas(todos);
      return res.json({ sucesso: true, mensagem: "Cronograma salvo com sucesso!" });
    } catch {
      return res.status(500).json({ erro: "Erro ao salvar cronograma." });
    }
  });

  app.post("/api/cronograma/regenerar-semana", requireAuth, aiRateLimiter, async (req, res) => {
    try {
      const { week, weakSubjects = [], upcomingExams = [] } = req.body || {};
      if (!week || Number(week) < 1 || Number(week) > 52) {
        return res.status(400).json({ erro: "Número da semana inválido." });
      }
      const safeWeak = (Array.isArray(weakSubjects) ? weakSubjects : []).slice(0, 10).map((s: any) => String(s).slice(0, 60));
      const safeExams = (Array.isArray(upcomingExams) ? upcomingExams : []).slice(0, 10).map((s: any) => String(s).slice(0, 60));
      const prompt = `Você é um mentor de estudos especialista em vestibulares.
Gere o conteúdo de UMA única semana (semana ${Number(week)}) de um plano de estudos.
Pontos fracos do aluno: ${safeWeak.join(", ") || "não especificados"}
Próximos exames: ${safeExams.join(", ") || "não especificados"}
Retorne APENAS um objeto JSON no formato:
{ "week": ${Number(week)}, "topic": "tópico principal da semana", "focus": "foco principal da semana", "estimatedHours": number }`;
      const response = await generateWithFallback({
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              week: { type: Type.INTEGER },
              topic: { type: Type.STRING },
              focus: { type: Type.STRING },
              estimatedHours: { type: Type.INTEGER }
            },
            required: ["week", "topic", "focus", "estimatedHours"]
          }
        }
      });
      const text = response.text;
      if (!text) return res.status(500).json({ erro: "Sem resposta do modelo" });
      return res.json(JSON.parse(text));
    } catch {
      return res.status(500).json({ erro: "Erro ao regenerar semana." });
    }
  });

  // ========== PRIVACIDADE E LGPD (EXPORTAÇÃO E EXCLUSÃO DE CONTA) ==========
  app.get("/api/privacy/export", requireAuth, (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const uid = authUser.uid;

    const perfil = onboardingStore.obterUsuario(uid);
    const boletins = boletimStore.listarBoletinsUsuario(uid);
    const conversas = chatStore.exportarUsuario(uid);
    const simulados = carregarSimulados()[uid] || [];
    const cronograma = carregarCronogramas()[uid] || null;
    let treino: unknown = null;
    try {
      const treinoPath = path.join(DATA_DIR, "treino_usuario.json");
      if (fs.existsSync(treinoPath)) {
        const allTreino = JSON.parse(fs.readFileSync(treinoPath, "utf-8"));
        treino = allTreino?.[uid] || null;
      }
    } catch {}

    logSecurityEvent({
      level: "info",
      event: "lgpd_data_exported",
      actor: authUser.email || uid,
      ip: getClientIp(req),
      path: req.path,
      method: req.method,
      status: 200,
    });

    res.setHeader("Content-Disposition", `attachment; filename="gabarita-dados-${uid.slice(0, 12)}.json"`);
    return res.json({
      exportado_em: new Date().toISOString(),
      controlador: "Gabarita Vestibulares",
      usuario: { uid, email: authUser.email, role: authUser.role },
      perfil,
      boletins,
      conversas,
      simulados,
      cronograma,
      treino,
    });
  });

  app.delete("/api/privacy/account", requireAuth, (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser!;
    const uid = authUser.uid;
    const email = authUser.email;

    onboardingStore.removerUsuario(uid, email);
    boletimStore.removerUsuario(uid);
    chatStore.excluirUsuario(uid);
    deleteVerifiedSubscription(uid, email);

    const simulados = carregarSimulados();
    if (simulados[uid]) {
      delete simulados[uid];
      salvarSimulados(simulados);
    }

    const cronogramas = carregarCronogramas();
    if (cronogramas[uid]) {
      delete cronogramas[uid];
      salvarCronogramas(cronogramas);
    }

    try {
      const treinoPath = path.join(DATA_DIR, "treino_usuario.json");
      if (fs.existsSync(treinoPath)) {
        const allTreino = JSON.parse(fs.readFileSync(treinoPath, "utf-8"));
        if (allTreino && allTreino[uid]) {
          delete allTreino[uid];
          fs.writeFileSync(treinoPath, JSON.stringify(allTreino, null, 2), "utf-8");
        }
      }
    } catch {}

    if (email) {
      const credenciais = carregarCredenciais();
      if (credenciais[email]) {
        delete credenciais[email];
        salvarCredenciais(credenciais);
      }
    }

    revokeAllUserSessions(uid, email);
    const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.NODE_ENV === "production";
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? "none" : "lax",
      ...(isHttps ? { partitioned: true } : {}),
    } as any);

    logSecurityEvent({
      level: "info",
      event: "lgpd_account_deleted",
      actor: email || uid,
      ip: getClientIp(req),
      path: req.path,
      method: req.method,
      status: 200,
    });

    return res.json({
      sucesso: true,
      mensagem: "Seus dados pessoais armazenados no servidor foram excluídos conforme a LGPD.",
    });
  });

  // ===== TELEMETRIA DE ERROS & PAINEL ADMINISTRATIVO (ADMIN ONLY) =====
  const PRECO_MENSAL = 29.9;
  const clientErrorLogs: Array<{
    ts: string;
    message: string;
    source?: string;
    uid?: string;
  }> = [];

  const telemetryRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 15,
    keyPrefix: "telemetry",
  });

  app.post("/api/telemetry/client-error", telemetryRateLimiter, async (req, res) => {
    const authUser = await resolveAuthenticatedUser(req);
    const rawMsg = typeof req.body?.message === "string" ? req.body.message.slice(0, 280) : "Erro desconhecido";
    const rawSource = typeof req.body?.source === "string" ? req.body.source.slice(0, 120) : "client";
    const sanitized = sanitizeAuditDetail({ message: rawMsg, source: rawSource }) as {
      message?: string;
      source?: string;
    };

    clientErrorLogs.unshift({
      ts: new Date().toISOString(),
      message: sanitized?.message || "Erro registrado",
      source: sanitized?.source || "client",
      uid: authUser?.uid ? authUser.uid.slice(0, 16) : undefined,
    });
    if (clientErrorLogs.length > 100) clientErrorLogs.length = 100;

    return res.json({ ok: true });
  });

  app.get("/api/admin/audit-logs", requireAdmin, (req, res) => {
    const limit = Number(req.query.limit) || 100;
    return res.json({ logs: getRecentAuditLogs(limit) });
  });

  app.get("/api/admin/overview", requireAdmin, (_req, res) => {
    let usuariosServer: Record<string, any> = {};
    try {
      const rawUsers = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "usuarios.json"), "utf-8"));
      if (rawUsers && typeof rawUsers === "object") usuariosServer = rawUsers;
    } catch {}

    let subsMap: Record<string, any> = {};
    try {
      const rawSubs = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "subscriptions.json"), "utf-8"));
      if (rawSubs && typeof rawSubs === "object") subsMap = rawSubs;
    } catch {}

    let paymentsMap: Record<string, any> = {};
    try {
      const rawPay = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "mp_payments.json"), "utf-8"));
      if (rawPay && typeof rawPay === "object") paymentsMap = rawPay;
    } catch {}

    const uniqueSubs = new Map<string, any>();
    for (const [k, s] of Object.entries(subsMap)) {
      if (!s || typeof s !== "object") continue;
      const uid = s.uid || k;
      if (!uniqueSubs.has(uid)) uniqueSubs.set(uid, s);
    }

    const now = Date.now();
    const subscriptionsList = Array.from(uniqueSubs.values());
    const activeSubs = subscriptionsList.filter(
      (s) => s.status === "approved" && (!s.expiresAt || new Date(s.expiresAt).getTime() > now)
    );
    const expiredSubs = subscriptionsList.filter(
      (s) => s.expiresAt && new Date(s.expiresAt).getTime() <= now
    );

    const recentAudit = getRecentAuditLogs(50);
    const securityAlerts = recentAudit.filter((l) => l.level === "critical" || l.level === "warn");

    return res.json({
      serverUsersCount: Object.keys(usuariosServer).length,
      activeSubscriptionsCount: activeSubs.length,
      expiredSubscriptionsCount: expiredSubs.length,
      paymentsCount: Object.keys(paymentsMap).length,
      vipKeysConfiguredCount: carregarChavesVIP().length,
      recentAuditCount: recentAudit.length,
      securityAlertsCount: securityAlerts.length,
      clientErrors: clientErrorLogs.slice(0, 30),
      subscriptions: subscriptionsList.slice(0, 100),
      payments: Object.values(paymentsMap).slice(-50).reverse(),
      twoFactorConfigured: Boolean((process.env.ADMIN_2FA_SECRET || "").trim()),
    });
  });

  app.get("/api/admin/vip-keys", requireAdmin, (_req, res) => {
    const fileKeys = carregarChavesVIPArquivo();
    const envKeysCount = (process.env.VIP_KEYS || "")
      .split(",")
      .map((k) => k.trim())
      .filter((k) => Boolean(k) && !DEFAULT_EXPOSED_VIP_KEYS.has(k.toUpperCase())).length;
    return res.json({
      fileKeys,
      envKeysCount,
      totalActive: carregarChavesVIP().length,
    });
  });

  app.post("/api/admin/vip-keys", requireAdmin, (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser;
    const chave = String(req.body?.chave || "").trim().toUpperCase();
    if (!/^[A-Z0-9-]{6,32}$/.test(chave)) {
      return res.status(400).json({ erro: "Use de 6 a 32 caracteres (A-Z, 0-9 ou hífen)." });
    }
    if (DEFAULT_EXPOSED_VIP_KEYS.has(chave)) {
      return res.status(400).json({ erro: "Chave padrão insegura rejeitada." });
    }
    const existing = carregarChavesVIPArquivo();
    if (existing.includes(chave)) {
      return res.status(409).json({ erro: "Esta chave VIP já está cadastrada." });
    }
    salvarChavesVIPArquivo([...existing, chave]);
    logSecurityEvent({
      level: "info",
      event: "admin_vip_key_added",
      actor: authUser?.email || "admin_key",
      ip: getClientIp(req),
      path: req.path,
      method: req.method,
      status: 201,
      detail: { keyPrefix: chave.slice(0, 4) },
    });
    return res.status(201).json({ success: true, fileKeys: carregarChavesVIPArquivo() });
  });

  app.delete("/api/admin/vip-keys/:key", requireAdmin, (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser;
    const target = String(req.params.key || "").trim().toUpperCase();
    const existing = carregarChavesVIPArquivo();
    const updated = existing.filter((k) => k !== target);
    salvarChavesVIPArquivo(updated);
    logSecurityEvent({
      level: "warn",
      event: "admin_vip_key_removed",
      actor: authUser?.email || "admin_key",
      ip: getClientIp(req),
      path: req.path,
      method: req.method,
      status: 200,
      detail: { keyPrefix: target.slice(0, 4) },
    });
    return res.json({ success: true, fileKeys: updated });
  });

  app.post("/api/admin/security/revoke-user", requireAdmin, (req, res) => {
    const authUser = (req as AuthenticatedRequest).authUser;
    const targetUid = String(req.body?.uid || "").trim();
    const targetEmail = String(req.body?.email || "").trim().toLowerCase();
    const action = req.body?.action === "unblock" ? "unblock" : "revoke_or_block";

    if (!targetUid && !targetEmail) {
      return res.status(400).json({ erro: "Informe uid ou email do usuário." });
    }
    if (targetEmail && targetEmail === getExclusiveAdminEmail()) {
      return res.status(400).json({ erro: "A conta do administrador exclusivo não pode ser bloqueada." });
    }

    if (action === "revoke_or_block") {
      revokeAllUserSessions(targetUid, targetEmail || undefined);
    }

    logSecurityEvent({
      level: "warn",
      event: action === "unblock" ? "admin_user_unblocked" : "admin_user_revoked_or_blocked",
      actor: authUser?.email || "admin_key",
      ip: getClientIp(req),
      path: req.path,
      method: req.method,
      status: 200,
      detail: { targetUid, targetEmail: targetEmail || undefined },
    });

    return res.json({ success: true, action });
  });

  app.get("/api/admin/migration-simulation", requireAdmin, (_req, res) => {
    const report = simulateLegacyMigration({
      dataDir: DATA_DIR,
      createBackupSnapshot: false,
    });
    return res.json(report);
  });

  app.get("/api/admin/metrics", requireAdmin, (_req, res) => {
    const dados = lerMetricas();

    let assinantes = 0;
    try {
      const raw = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), "data", "subscriptions.json"), "utf-8")
      );
      const subs: any[] = Array.isArray(raw) ? raw : Object.values(raw || {});
      assinantes = subs.filter((s) => s?.status === "approved").length;
    } catch {}

    const duracoes = dados.sessoes
      .map((s) => s.ultimaAcao - s.primeiraAcao)
      .filter((d) => d > 0);
    const tempoMedioMs = duracoes.length
      ? duracoes.reduce((a, b) => a + b, 0) / duracoes.length
      : 0;

    const contagemPaginas: Record<string, number> = {};
    for (const p of dados.paginas) contagemPaginas[p.pagina] = (contagemPaginas[p.pagina] || 0) + 1;
    const ranking = Object.entries(contagemPaginas).sort((a, b) => b[1] - a[1]);

    const notas = dados.pesquisas;
    const media = notas.length ? notas.reduce((a, p) => a + p.nota, 0) / notas.length : null;

    const porFuncionalidade: Record<string, number[]> = {};
    for (const p of notas) {
      porFuncionalidade[p.funcionalidade] = porFuncionalidade[p.funcionalidade] || [];
      porFuncionalidade[p.funcionalidade].push(p.nota);
    }
    const mediasFunc = Object.entries(porFuncionalidade)
      .filter(([, arr]) => arr.length >= 3)
      .map(([f, arr]) => ({
        funcionalidade: f,
        media: Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)),
        respostas: arr.length,
      }))
      .sort((a, b) => b.media - a.media);

    const promotores = notas.filter((p) => p.nota >= 9).length;
    const detratores = notas.filter((p) => p.nota <= 6).length;
    const nps = notas.length
      ? Math.round(((promotores - detratores) / notas.length) * 100)
      : null;

    const agora = Date.now();
    const usuariosOnline = dados.sessoes.filter(
      (s) => agora - s.ultimaAcao < 5 * 60 * 1000
    ).length;

    res.json({
      usuariosOnline,
      assinantes,
      receitaTotal: Number((assinantes * PRECO_MENSAL).toFixed(2)),
      tempoMedioSessaoMin: Number((tempoMedioMs / 60000).toFixed(1)),
      paginasMaisAcessadas: ranking.slice(0, 10),
      paginasMenosAcessadas: ranking.slice(-5).reverse(),
      avaliacaoMedia: media ? Number(media.toFixed(1)) : null,
      distribuicaoNotas: Array.from({ length: 11 }, (_, i) => ({
        nota: i,
        quantidade: notas.filter((p) => p.nota === i).length,
      })),
      maisGostadas: mediasFunc.slice(0, 5),
      menosGostadas: [...mediasFunc].reverse().slice(0, 5),
      nps,
      depoimentos: notas
        .filter((p) => p.recomendacao)
        .slice(-20)
        .reverse()
        .map((p) => ({ usuario: p.usuario.split("@")[0], nota: p.nota, texto: p.recomendacao })),
    });
  });

  // ===== FIM DAS MÉTRICAS =====
  app.use("/api", (_req, res) => {
    return res.status(404).json({ erro: "Endpoint da API não encontrado." });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    const validSpaRoutes = new Set([
      "/", "/landing", "/login", "/redefinir-senha", "/app", "/redacao", "/simulador",
      "/cronograma", "/materiais", "/sobre", "/sisu", "/treino",
      "/quiz", "/planos", "/spotify", "/gabaritos", "/conteudos",
      "/videos", "/admin", "/conquistas", "/skillswipe", "/transcricao",
      "/biblioteca", "/dashboard"
    ]);

    app.use(express.static(distPath));

    app.get('*', (req, res) => {
      const p = req.path;
      const hasExtension = /\.[a-zA-Z0-9]+$/.test(p);
      const isStaticAsset = p.startsWith('/assets') || p.startsWith('/icons') || p === '/favicon.ico' || p === '/robots.txt' || p === '/sitemap.xml' || p === '/manifest.json' || p === '/sw.js';

      if (p === '/redefinir-senha') {
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
        res.setHeader("Pragma", "no-cache");
        res.setHeader("X-Robots-Tag", "noindex, nofollow");
        return res.sendFile(path.join(distPath, 'index.html'));
      }

      if (hasExtension || isStaticAsset || validSpaRoutes.has(p)) {
        return res.sendFile(path.join(distPath, 'index.html'));
      }

      return res.status(404).send(`<!doctype html>
<html lang="pt-BR" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Página não encontrada — Gabarita</title>
  <meta name="robots" content="noindex, nofollow" />
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #07090E; color: #FAFAFA; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .card { max-width: 480px; padding: 40px; border-radius: 20px; background: #111827; border: 1px solid #1F2937; box-shadow: 0 20px 50px rgba(0,0,0,0.5); }
    h1 { font-size: 64px; margin: 0 0 12px; font-weight: 800; color: #3B82F6; }
    h2 { font-size: 22px; margin: 0 0 12px; font-weight: 700; color: #FAFAFA; }
    p { font-size: 14px; color: #9CA3AF; margin: 0 0 24px; line-height: 1.5; }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; background: #3B82F6; color: #FFFFFF; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 12px; text-decoration: none; transition: background 0.2s; }
    .btn:hover { background: #2563EB; }
  </style>
</head>
<body>
  <div class="card">
    <h1>404</h1>
    <h2>Página não encontrada</h2>
    <p>A página que você tentou acessar não existe ou foi movida. Retorne à página inicial para continuar seus estudos.</p>
    <a href="/" class="btn">Voltar para a Página Inicial</a>
  </div>
</body>
</html>`);
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
