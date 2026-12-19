import React from 'react';
import {multiFactor, TotpMultiFactorGenerator as TOTP, type TotpSecret, type User} from 'firebase/auth';

export default function AuthenticatorSetup({user}:{user:User}) {
  const [secret,setSecret]=React.useState<TotpSecret>();
  const [message,setMessage]=React.useState('');
  const [busy,setBusy]=React.useState(false);
  const factor=multiFactor(user);
  const enrolled=factor.enrolledFactors.some(f=>f.factorId===TOTP.FACTOR_ID);
  async function begin(){
    setBusy(true);
    try{
      setMessage('');
      setSecret(await TOTP.generateSecret(await factor.getSession()));
    }catch{setMessage('Entre novamente e confira se o autenticador está habilitado no Firebase.');}
    finally{setBusy(false);}
  }
  async function confirm(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!secret)return;
    const code=String(new FormData(event.currentTarget).get('otp'));
    setBusy(true);
    try{
      await factor.enroll(TOTP.assertionForEnrollment(secret,code),'Autenticador');
      setSecret(undefined);
      setMessage('Autenticador ativado. Saia e entre novamente.');
    }catch{setMessage('Confira o código e tente novamente.');}
    finally{setBusy(false);}
  }
  return <section className="space-y-2 py-4 text-sm border-b border-[var(--border-light)]">
    <h3 className="font-semibold">Aplicativo autenticador</h3>
    {enrolled ? <p>Segundo fator cadastrado</p> : !secret ?
      <button type="button" disabled={busy} onClick={begin} className="text-blue-500">Configurar verificação em duas etapas</button> :
      <form onSubmit={confirm} className="space-y-3">
        <p>Insira esta chave somente no seu autenticador. Não a compartilhe.</p>
        <code className="block break-all select-all">{secret.secretKey}</code>
        <label>Código de seis dígitos <input required name="otp" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" className="p-2 bg-[var(--bg-hover)] rounded-lg"/></label>
        <button disabled={busy} className="rounded-lg bg-blue-700 text-white px-3 py-2">Confirmar</button>
        <button type="button" disabled={busy} onClick={()=>setSecret(undefined)}>Cancelar</button>
      </form>}
    <p role="status">{message}</p>
  </section>;
}
