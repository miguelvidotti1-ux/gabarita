import {configured,directory,database,getExclusiveAdminEmail,getExclusiveAdminUid} from '../owner';
import type {UserRecord} from 'firebase-admin/auth';
const mode=process.argv[2] || 'audit';
const candidate=(u:UserRecord)=> u.customClaims?.admin===true || u.customClaims?.role==='admin' || u.customClaims?.isAdmin===true;
async function main(){
  const email=getExclusiveAdminEmail();
  if(!configured(email)) throw Error('email');
  const auth=directory(), db=database();
  const owner=await auth.getUserByEmail(email);
  if(owner.disabled || !owner.emailVerified || owner.email?.toLowerCase()!==email) throw Error('verified');
  const uid=owner.uid, epoch=Date.parse(owner.tokensValidAfterTime || '');
  if(mode==='audit'){
    console.log({uid,verified:true,mfa:!!owner.multiFactor?.enrolledFactors.length,pinned:uid===getExclusiveAdminUid()});
    let pageToken:string|undefined;
    do {
      const page=await auth.listUsers(500,pageToken);
      for(const u of page.users) if(u.uid!==uid && candidate(u)) console.log('review claim',u.uid);
      pageToken=page.pageToken;
    } while(pageToken);
    const rows=await db.collection('users').where('role','==','admin').select('role').get();
    for(const row of rows.docs) console.log('review legacy role',row.id);
    return;
  }
  if(uid!==getExclusiveAdminUid() || !Number.isFinite(epoch) || !owner.multiFactor?.enrolledFactors.some(f=>f.factorId==='totp') ||
      process.env.CONFIRM_OWNER_CHANGE!==mode) throw Error('preflight');
  if(mode==='assign'){
    await auth.setCustomUserClaims(uid,{...owner.customClaims,admin:true,ownerEpoch:epoch});
    return;
  }
  const target=process.argv[3];
  if(mode!=='revoke' || !target || target===uid || process.env.REVIEWED_UID!==target ||
    owner.customClaims?.admin!==true || owner.customClaims.ownerEpoch!==epoch) throw Error('target');
  const u=await auth.getUser(target);
  if(u.email?.toLowerCase()===email) throw Error('reserved');
  const claims={...u.customClaims};
  delete claims.admin; delete claims.isAdmin; delete claims.ownerEpoch;
  if(claims.role==='admin') delete claims.role;
  if(candidate(u)) await auth.setCustomUserClaims(target,claims);
  await auth.revokeRefreshTokens(target);
  const ref=db.collection('users').doc(target);
  await db.runTransaction(async tx=>{
    if((await tx.get(ref)).get('role')==='admin') tx.update(ref,{role:'user'});
  });
}
main().catch(e=>{ console.error('Operação interrompida',e.code || (e.message?.includes('default credentials')?'ADC indisponível':'verificar credenciais e pré-requisitos')); process.exitCode=1; });
