import { auth } from "../firebase";
import { authFetch, getClientAuthToken } from "../utils/authFetch";

async function hasActiveSessionContext(): Promise<boolean> {
  try {
    if (auth.currentUser) return true;
    const token = await getClientAuthToken();
    if (token) return true;
    return Boolean(
      localStorage.getItem("usuarioEmail") ||
      localStorage.getItem("gabarita_email")
    );
  } catch {
    return false;
  }
}

// Chama em cada tela aberta (ex.: dentro do useEffect da página de Simulados:
// trackPage("simulados"); )
export async function trackPage(pagina: string) {
  if (!(await hasActiveSessionContext())) return;
  authFetch("/api/track/page", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pagina }),
  }).catch(() => {}); // falha silenciosa: rastreio nunca pode quebrar o app
}

// Chama quando o usuário envia o formulário de avaliação
export async function enviarPesquisa(nota: number, funcionalidade: string, recomendacao: string) {
  if (!(await hasActiveSessionContext())) return Promise.reject("sem login");
  return authFetch("/api/pesquisa", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nota, funcionalidade, recomendacao }),
  });
}