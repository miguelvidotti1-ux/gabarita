import { getAnalyticsPayments } from './analyticsPayments';
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { authenticateFirebaseUser, getFirestoreRestBase } from './authMiddleware';
import { pages, resources } from '../shared/analytics/catalog';

type Event = {ts:number; kind:'page'|'link'; id:string};
type State = {since:number; events:Event[]};
export function aggregate(state:State, days:number, now=Date.now()) {
 const cutoff=days ? now-days*86400000 : 0;
 const events=state.events.filter(e=>e.ts>=cutoff);
 const counts=new Map<string,number>();
 for(const e of events){const key=e.kind+'|'+e.id;counts.set(key,(counts.get(key)||0)+1);}
 const count=(kind:string,id:string)=>counts.get(kind+'|'+id)||0;
 const daily=new Map<string,number>();
 for(const e of events.filter(e=>e.kind==='page')) {const day=new Date(e.ts).toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'});daily.set(day,(daily.get(day)||0)+1);}
 return {since:state.since, views:events.filter(e=>e.kind==='page').length,pages:Object.entries(pages).map(([id,label])=>({id,label,count:count('page',id)})),links:resources.map(r=>({...r,count:count('link',r.url)})),daily:[...daily].sort().map(([day,views])=>({day,views}))};
}
export function createAdminAnalyticsRouter() {
 const router=Router();
 const file=path.join(process.env.ANALYTICS_DATA_DIR || path.join(process.cwd(),'data'),'admin-analytics.json');
 const read=():State=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e:any){if(e.code==='ENOENT')return {since:Date.now(),events:[]};throw e;}};
 const presence=new Map<string,number>();
 const throttle=new Map<string,number>();
 const urls=new Set(resources.map(r=>r.url));
 router.post('/event',async(req,res)=>{
  try {
   const user=await authenticateFirebaseUser(req);
   if(!user)return res.status(401).json({error:'Faça login para registrar atividade.'});
   const now=Date.now();
   for(const [key,ts] of presence)if(now-ts>120000)presence.delete(key);
   for(const [key,ts] of throttle)if(now-ts>60000)throttle.delete(key);
   const uid=createHash('sha256').update(user.uid).digest('hex');
   presence.set(uid,now);
   const {kind,id}=req.body;
   if(kind==='heartbeat')return res.json({ok:true});
   if(!((kind==='page'&&Object.hasOwn(pages,id))||(kind==='link'&&urls.has(id))))return res.status(400).json({error:'Evento inválido.'});
   const key=uid+kind+id;
   if(now-(throttle.get(key)||0)<1500)return res.status(202).json({ok:true});
   throttle.set(key,now);
   const state=read();state.events.push({ts:now,kind,id});
   fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(state));fs.renameSync(file+'.tmp',file);
   res.json({ok:true});
  }catch{res.status(503).json({error:'Registro temporariamente indisponível.'});}
 });
 router.use(async(req,res,next)=>{
  res.set('Cache-Control','no-store');
  try {
   const user=await authenticateFirebaseUser(req);
   // Verify owner identity, never trust a role or email sent by the browser.
   const adminEmail=(process.env.ANALYTICS_ADMIN_EMAIL||'miguelvidotti1@gmail.com').toLowerCase();
   const supplied=Buffer.from(String(req.headers['x-admin-key']||''));const expected=Buffer.from(process.env.ADMIN_KEY||'');
   const keyOk=expected.length>=24&&supplied.length===expected.length&&timingSafeEqual(supplied,expected);
   if(!keyOk&&!(user?.email===adminEmail&&user.emailVerified===true))return res.status(403).json({error:'Acesso exclusivo do administrador. Entre com sua conta Google de administrador.'});
   next();
  }catch{res.status(503).json({error:'Não foi possível verificar o acesso.'});}
 });
 router.get('/payments',async(_req,res)=>{try{res.json(await getAnalyticsPayments());}catch(e:any){res.status(503).json({error:e.message});}});
 router.get('/dashboard',async(req,res)=>{try{
   const user=await authenticateFirebaseUser(req);
   const days=Number(req.query.days||30);if(![0,7,30,90].includes(days))return res.status(400).json({error:'Período inválido.'});
   const state=read();
   let users:number|null=null;
   if(user){try{
    const response=await fetch(getFirestoreRestBase()+':runAggregationQuery',{method:'POST',headers:{Authorization:`Bearer ${user.idToken}`,'Content-Type':'application/json'},body:JSON.stringify({structuredAggregationQuery:{structuredQuery:{from:[{collectionId:'users'}]},aggregations:[{alias:'total',count:{}}]}}),signal:AbortSignal.timeout(10000)});
    if(response.ok){const result:any=await response.json();const n=result[0]?.result?.aggregateFields?.total?.integerValue;if(n!==undefined)users=Number(n);}
   }catch{}}
   res.json({...aggregate(state,days),online:[...presence.values()].filter(ts=>Date.now()-ts<120000).length,users,updatedAt:new Date().toISOString()});
  }catch{res.status(503).json({error:'Não foi possível carregar as métricas.'});}
 });
 return router;
}
