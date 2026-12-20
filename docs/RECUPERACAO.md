# Recuperação de senha do Gabarita

## Publicação

1. Preserve as mudanças ainda exclusivas do AI Studio ao integrar esta branch. Mantenha as duas entradas do Vite. Se a versão de produção usa uma lista de rotas, permita /recuperar-senha e /redefinir-senha. Sirva recovery.html antes do fallback da SPA. O backend usa o limitador e Turnstile existentes. Restrinja também os envios no Firebase e ative a proteção contra enumeração de e-mails.
2. Confirme no Firebase Authentication se o provedor E-mail/senha está habilitado para as contas desejadas. Não habilite novos métodos inadvertidamente. Para contas exclusivamente Google, oriente o login pelo Google. Configure a política do Firebase com no mínimo oito caracteres, maiúscula, minúscula, número e símbolo. Antes de aplicar essa política à produção, alinhe também cadastro e alteração de senha do perfil. Verifique a lista de domínios autorizados e o idioma pt-BR.
3. Após publicar, valide o acesso direto às duas rotas e a ausência de cache e analytics. Sem código, /redefinir-senha deve oferecer outro link. Evite registrar parâmetros de consulta nos logs do proxy, CDN e servidor. Teste pelo navegador privado e por um navegador com o service worker atualizado.
4. Somente depois, em Firebase Authentication → Modelos → Redefinição de senha → Personalizar URL de ação, defina https://gabarita.ai.studio/redefinir-senha. Não use a URL de continuação para esse fim. Guarde o valor anterior para reversão. Confira os demais modelos que compartilham a URL. A página encaminha verificações de e-mail e recuperação da identidade ao manipulador padrão do próprio projeto.
5. Teste a caixa de entrada de uma conta de homologação autorizada, sem compartilhar links, códigos ou credenciais. Confira expiração, login com MFA e manutenção do plano. A página encerra a sessão local no dispositivo que abriu o link. A revogação global de cookies próprios do servidor exige controle adicional de sessões.

## Modelo sugerido

Assunto — Redefina sua senha | Gabarita

Olá!

Recebemos uma solicitação para redefinir a senha da sua conta Gabarita.

Use o link abaixo para criar uma nova senha.

%LINK%

Por segurança, este link tem validade limitada e só pode ser usado uma vez.

Se você não solicitou a alteração, ignore esta mensagem. Sua senha permanecerá a mesma.

Bons estudos!
Equipe Gabarita

Use o marcador dinâmico do editor Firebase. Se a edição de HTML for limitada, mantenha o modelo nativo. Para um botão personalizado seria possível gerar o link pelo Admin SDK no servidor e enviá-lo por um provedor transacional autorizado.

## Teste local

Inicie o Firebase Authentication Emulator para demo-gabarita em 127.0.0.1 na porta 9099. Execute `node scripts/test-password-reset.mjs`. O teste usa apenas o emulador e não envia mensagens externas. Não publique logs do emulador.
