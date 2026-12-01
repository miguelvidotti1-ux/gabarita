// Read-only reconciliation: only live BRL payments carrying this app's plan metadata.
export async function getAnalyticsPayments() {
 const token=(process.env.MP_ACCESS_TOKEN||process.env.MERCADOPAGO_ACCESS_TOKEN||process.env.MERCADO_PAGO_ACCESS_TOKEN||process.env.MP_TOKEN||'').trim().replace(/^["']|["']$/g,'');
 if(!token.startsWith('APP_USR-'))throw new Error('Configure o token de produção do Mercado Pago no servidor.');
 let offset=0,total=Infinity;const unique=new Map<string,any>();
 while(offset<total){
  if(offset>=10000)throw new Error('Histórico excede o limite desta consulta; total não exibido para evitar soma parcial.');
  const response=await fetch(`https://api.mercadopago.com/v1/payments/search?sort=date_created&criteria=desc&limit=100&offset=${offset}`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('Mercado Pago indisponível. Tente novamente.');
  const data:any=await response.json();
  if(!Array.isArray(data.results)||!Number.isFinite(data.paging?.total))throw new Error('Resposta de pagamentos incompleta.');
  total=data.paging.total;
  if(!data.results.length&&offset<total)throw new Error('Histórico incompleto.');
  for(const p of data.results)if(p.live_mode===true&&p.currency_id==='BRL'&&['mensal','trimestral','semestral','anual'].includes(p.metadata?.plan_id))unique.set(String(p.id),p);
  offset+=data.results.length;
 }
 let gross=0,refunded=0,count=0;
 for(const p of unique.values())if(['approved','refunded','charged_back'].includes(p.status)){
  const cents=Math.round(Number(p.transaction_amount)*100);
  if(!Number.isFinite(cents))throw new Error('Pagamento com valor inválido.');
  gross+=cents;count++;
  refunded+=p.status==='charged_back'||p.status==='refunded'?cents:Math.round(Number(p.transaction_amount_refunded||0)*100);
 }
 return {gross:gross/100,refunded:refunded/100,total:(gross-refunded)/100,count,updatedAt:new Date().toISOString()};
}
