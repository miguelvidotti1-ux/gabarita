# Dashboard administrativo do Gabarita

Abra a opção **Painel administrativo** na barra lateral com a conta Google do proprietário, ou `/admin` após entrar. O servidor verifica a identidade Firebase em cada consulta. A chave ADMIN_KEY (mínimo de 24 caracteres) é uma alternativa apenas para chamadas de servidor; nunca deve ser incluída no frontend.

O painel usa as cores, fontes e variáveis de tema existentes. Oferece presença por conta (janela de 2 minutos), total de documentos de usuários no Firebase, acessos por aba, ranking pesquisável de provas/gabaritos com zero acessos, filtro de 7/30/90 dias ou histórico e CSV. Cliques em links do catálogo, inclusive botão central, são medidos; downloads concluídos não são inferidos. Somente sessões autenticadas pelo Firebase entram na coleta. A conta administradora não gera acessos ao consultar o próprio painel.

## Instalação

1. Integrar esta branch e sincronizar os arquivos no projeto do Google AI Studio.
2. Configurar MP_ACCESS_TOKEN de produção no ambiente do servidor (não no código). A leitura financeira não usa o token de fallback existente no módulo de checkout.
3. Configurar ANALYTICS_DATA_DIR em um volume persistente gravável. Sem essa variável é usado `data/`, como nos módulos existentes. Esta implementação exige **uma instância Node**; não usar armazenamento efêmero nem múltiplas réplicas para esses registros. Para esse cenário, migrar o armazenamento e a presença para banco compartilhado antes de ativar a coleta.
4. Publicar pelo processo habitual do projeto. Esta alteração não publica automaticamente o site.

## Definições e limites

- Usuários cadastrados: documentos na coleção `users`. Não é o total bruto de contas no Firebase Authentication nem inclui a base legada JSON. Falhas aparecem como indisponibilidade, nunca zero.
- Online: contas distintas com página visível e atividade nos últimos 120 segundos. Ao reiniciar o servidor, a presença se recompõe com os próximos sinais de 30 segundos.
- Acessos: novos registros desde a instalação, sem reconstruir o passado. O catálogo usa URLs existentes nos arquivos de acervos; documentos com a mesma URL são agrupados. Links gerados fora desses catálogos não são cobertos automaticamente.
- Receita: soma em centavos de pagamentos de produção em BRL com `metadata.plan_id` do Gabarita. Remove estornos e chargebacks; não subtrai taxas. O filtro de período de acessos não altera a receita.
- A API de busca do Mercado Pago retorna os últimos **12 meses**, portanto esse valor não é uma garantia do total desde a criação do negócio. Para histórico anterior, será necessário importar o relatório do provedor e manter um livro de pagamentos durável. PIX externos/manuais sem registro nessa integração não entram na soma.
- Conta Mercado Pago compartilhada: outros produtos que reutilizem os mesmos quatro `plan_id` precisam de um identificador exclusivo antes de usar essa soma como contabilidade.
- Paginação completa (até 10.000 resultados) e deduplicação por ID. Falhas e limites geram indisponibilidade, sem apresentar uma soma parcial.

Referências: https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-pro-preferences/search-payments/get e https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/runAggregationQuery
