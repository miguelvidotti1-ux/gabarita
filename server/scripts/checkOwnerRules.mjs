// Local emulator only. No accounts, production credentials or external network.
import assert from 'node:assert/strict';
import {initializeApp} from 'firebase/app';
import {connectFirestoreEmulator,getFirestore,doc,setDoc,updateDoc,getDoc,terminate} from 'firebase/firestore';
const db=getFirestore(initializeApp({projectId:'demo-gabarita'}));
connectFirestoreEmulator(db,'127.0.0.1',8791,{mockUserToken:{sub:'rules_check',admin:true,email_verified:true}});
const denied=p=>assert.rejects(p,e=>e.code==='permission-denied');
try {
  const user=doc(db,'users/rules_check');
  await setDoc(user,{uid:'rules_check',role:'user'});
  await updateDoc(user,{nome:'Teste'});
  await denied(updateDoc(user,{role:'admin'}));
  await denied(updateDoc(user,{activePlanId:'anual'}));
  await denied(updateDoc(user,{revokedBefore:0}));
  await denied(getDoc(doc(db,'users/other')));
  await denied(setDoc(doc(db,'accessBlocks/rules_check'),{blocked:false}));
  await denied(setDoc(doc(db,'subscriptions/rules_check'),{uid:'rules_check',plano:'anual',status:'ativo',pagamentoConfirmado:true}));
  await denied(getDoc(doc(db,'adminLogs/record')));
  console.log('2 allowed, 7 denied as expected');
} finally {await terminate(db);}
