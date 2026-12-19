import type { Express, RequestHandler } from 'express';
import { requireAdmin } from './authMiddleware';
import { directory, database, getExclusiveAdminUid, getExclusiveAdminEmail } from './owner';
import { PLANOS } from '../shared/planos';
import { revokeAllUserSessions } from './securityMiddleware';

const safe = (handler: RequestHandler): RequestHandler => async (req,res,next) => {
  try { await handler(req,res,next); }
  catch { res.status(503).json({erro:'Operação não confirmada. Atualize os dados antes de tentar novamente.'}); }
};
export function installOwnerRoutes(app: Express) {
  app.get('/api/admin/directory', requireAdmin, safe(async (req,res)=>{
    const db = database();
    const page = await directory().listUsers(100, String(req.query.cursor || '') || undefined);
    const users = page.users.map(u=>({
      uid:u.uid, nome:u.displayName || 'Estudante', email:u.email || '',
      emailVerificado:u.emailVerified, dataCadastro:u.metadata.creationTime,
      ultimoAcesso:u.metadata.lastSignInTime || '', role:u.uid===getExclusiveAdminUid()?'admin':'user',
      statusConta:u.disabled?'bloqueado':'ativo'
    }));
    const logs = await db.collection('adminLogs').orderBy('criadoEm','desc').limit(80).get();
    const refs = users.map(u=>db.collection('subscriptions').doc(u.uid));
    const subs = refs.length ? await db.getAll(...refs) : [];
    res.json({users, cursor:page.pageToken, subscriptions:subs.filter(d=>d.exists).map(d=>({...d.data(),uid:d.id})),
      logs:logs.docs.map(d=>({...d.data(),id:d.id}))});
  }));
  app.post('/api/admin/manage', requireAdmin, safe(async (req,res)=>{
    const {uid,action,plan}=req.body || {};
    if(typeof uid!=='string'|| !/^[\w-]{1,128}$/.test(uid)||uid===getExclusiveAdminUid()||
       !['block','unblock','grant','withdraw','reset'].includes(action))
      return res.sendStatus(400);
    const db=database(), auth=directory(), target=await auth.getUser(uid);
    if(target.email?.toLowerCase()===getExclusiveAdminEmail()) return res.sendStatus(403);
    const log={adminUid:getExclusiveAdminUid(),alvoUid:uid,acao:action,criadoEm:new Date().toISOString()};
    const logs=db.collection('adminLogs');
    if(action==='reset'){
      if(!target.email) return res.sendStatus(409);
      await logs.add({...log,acao:'solicitacao_redefinicao'});
      res.json({email:target.email});
      return;
    }
    if(action==='block'||action==='unblock'){
      const blocked=action==='block', ref=db.collection('accessBlocks').doc(uid);
      if(blocked && target.disabled && !(await ref.get()).get('blocked')) return res.sendStatus(409);
      if(!blocked && !(await ref.get()).get('blocked')) return res.sendStatus(409);
      const after=Math.floor(Date.now()/1000);
      await logs.add({...log,acao:'inicio_'+action});
      if(blocked){
        await ref.set({blocked,after});
        revokeAllUserSessions(uid,target.email);
        await auth.updateUser(uid,{disabled:true});
        await auth.revokeRefreshTokens(uid);
      } else {
        await auth.updateUser(uid,{disabled:false});
        await ref.set({blocked,after});
      }
      await logs.add(log);
    } else {
      const ref=db.collection('subscriptions').doc(uid);
      await db.runTransaction(async tx=>{
        const old=(await tx.get(ref)).data();
        if(old && old.provider!=='manual') throw Error('External subscription');
        if(action==='withdraw'){
          if(!old) throw Error('Missing grant');
          tx.update(ref,{status:'cancelado',pagamentoConfirmado:false});
        } else {
          if(typeof plan!=='string'||!Object.hasOwn(PLANOS,plan)) throw Error('Invalid plan');
          const days=PLANOS[plan as keyof typeof PLANOS].duracao_dias;
          tx.set(ref,{uid,plano:plan,status:'ativo',provider:'manual',pagamentoConfirmado:false,
            inicio:log.criadoEm,vencimento:new Date(Date.now()+days*86400000).toISOString()});
        }
        tx.create(logs.doc(),{...log,detalhes:action==='grant'?plan:'manual'});
      });
    }
    res.json({ok:true});
  }));
}
