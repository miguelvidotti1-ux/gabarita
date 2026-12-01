import { useEffect } from 'react';
import { auth } from '../firebase';
import { resources } from '../../shared/analytics/catalog';
const urls = new Set(resources.map(r=>new URL(r.url,window.location.origin).href));
async function send(kind:string,id?:string){
 try{const user=auth.currentUser;if(!user)return;const token=await user.getIdToken();await fetch('/api/analytics/event',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({kind,id}),keepalive:true});}catch{/* Metrics must never interrupt studying. */}
}
export function useAdminAnalytics(tab:string){
 useEffect(()=>{
  if(tab==='admin')return;
  let lastUid='';
  const unsubscribe=auth.onAuthStateChanged(user=>{if(user&&lastUid!==user.uid){lastUid=user.uid;void send('page',tab);}});
  const beat=()=>{if(document.visibilityState==='visible')void send('heartbeat');};
  const timer=setInterval(beat,30000);document.addEventListener('visibilitychange',beat);
  const click=(event:MouseEvent)=>{const a=(event.target as Element)?.closest?.('a[href]') as HTMLAnchorElement|null;if(a&&urls.has(a.href)){const item=resources.find(r=>new URL(r.url,location.origin).href===a.href);if(item)void send('link',item.url);}};
  document.addEventListener('click',click,true);document.addEventListener('auxclick',click,true);
  return()=>{unsubscribe();clearInterval(timer);document.removeEventListener('visibilitychange',beat);document.removeEventListener('click',click,true);document.removeEventListener('auxclick',click,true);};
 },[tab]);
}
