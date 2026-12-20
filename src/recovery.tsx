import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  validatePassword,
  confirmPasswordReset,
  signOut,
} from 'firebase/auth';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MailCheck,
  Moon,
  Sun,
  TriangleAlert,
} from 'lucide-react';
import config from '../firebase-applet-config.json';
import { TurnstileWidget } from './components/TurnstileWidget';
import { VestibularPro3DMark } from './components/VestibularProLogo';
import { useTheme } from './hooks/useTheme';
import './recovery.css';

const requestPage = location.pathname.replace(/\/$/, '') === '/recuperar-senha';
function readAction() {
  const q = new URLSearchParams(location.search);
  history.replaceState(null, '', location.pathname);
  const mode = q.get('mode'),
    code = q.get('oobCode');
  if (!code || q.getAll('oobCode').length !== 1 || q.getAll('mode').length !== 1) return '';
  // Firebase can share the action URL across verification and recovery templates.
  if (
    mode &&
    ['verifyEmail', 'recoverEmail', 'verifyAndChangeEmail', 'revertSecondFactorAddition'].includes(mode)
  ) {
    const hosted = new URL('/__/auth/action', 'https://' + config.authDomain);
    hosted.search = new URLSearchParams({
      mode,
      oobCode: code,
      apiKey: config.apiKey,
      lang: 'pt-BR',
    }).toString();
    location.replace(hosted.href);
  }
  return mode === 'resetPassword' ? code : '';
}
let code = readAction();
const auth = getAuth(initializeApp(config));
auth.languageCode = 'pt-BR';
const copy = {
  request: [
    'Esqueceu sua senha?',
    'Digite seu e-mail para receber um link e criar uma nova senha.',
    Mail,
  ],
  sent: [
    'Confira seu e-mail',
    'Se houver uma conta elegível vinculada a esse e-mail, você receberá as instruções. Confira também a pasta de spam.',
    MailCheck,
  ],
  checking: ['Validando link…', 'Aguarde um instante.', KeyRound],
  retry: [
    'Sem conexão',
    'Não foi possível validar o link. Confira sua conexão e tente novamente.',
    TriangleAlert,
  ],
  invalid: [
    'Este link não é mais válido',
    'O link está incompleto, expirou ou já foi usado. Solicite outro para continuar.',
    TriangleAlert,
  ],
  change: ['Crie sua nova senha', 'Escolha uma senha segura para proteger sua conta.', KeyRound],
  done: ['Senha alterada com sucesso!', 'Entre novamente com sua nova senha.', CheckCircle2],
} as const;
const requirements: [string, RegExp][] = [
  ['8 caracteres ou mais', /.{8}/u],
  ['Uma letra maiúscula', /\p{Lu}/u],
  ['Uma letra minúscula', /\p{Ll}/u],
  ['Um número', /[0-9]/],
  ['Um caractere especial', /[^\p{L}\p{N}\s]/u],
];
const invalid = (e: any) =>
  [
    'auth/expired-action-code',
    'auth/invalid-action-code',
    'auth/user-disabled',
    'auth/user-not-found',
  ].includes(e?.code);
function Password({
  name,
  label,
  value,
  set,
}: {
  name: string;
  label: string;
  value: string;
  set: (v: string) => void;
}) {
  const [visible, toggle] = useState(false);
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <div className="field">
        <input
          id={name}
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          required
          value={value}
          onChange={(e) => set(e.target.value)}
        />
        <button
          type="button"
          aria-label={(visible ? 'Ocultar ' : 'Mostrar ') + label}
          onClick={() => toggle(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  );
}
function Recovery() {
  const { theme, toggleTheme } = useTheme();
  const [step, go] = useState<keyof typeof copy>(
    requestPage ? 'request' : code ? 'checking' : 'invalid',
  );
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [repeat, setRepeat] = useState('');
  const [token, setToken] = useState<string | null>(null),
    [reset, restart] = useState(0);
  const [busy, loading] = useState(false),
    [error, warn] = useState(''),
    [seconds, count] = useState(0);
  const [title, description, Icon] = copy[step];
  const score = requirements.filter(([, re]) => re.test(password)).length;
  useEffect(() => {
    document.title = title + ' · Gabarita';
    if (step !== 'checking') return;
    verifyPasswordResetCode(auth, code)
      .then(() => go('change'))
      .catch((e) => go(invalid(e) ? 'invalid' : 'retry'));
  }, [step]);
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => count(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy || seconds) return;
    loading(true);
    warn('');
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), turnstileToken: token }),
      });
      if (!response.ok) throw Error();
      try {
        await sendPasswordResetEmail(auth, email.trim());
      } catch (err: any) {
        if (!['auth/user-not-found', 'auth/user-disabled'].includes(err.code)) throw err;
      }
      count(60);
      go('sent');
    } catch (err: any) {
      warn(
        err?.code === 'auth/invalid-email'
          ? 'Confira o endereço de e-mail.'
          : 'Não foi possível concluir o envio. Aguarde e tente novamente.',
      );
    } finally {
      loading(false);
      setToken(null);
      restart((n) => n + 1);
    }
  }
  async function change(e: React.FormEvent) {
    e.preventDefault();
    if (busy || password !== repeat || score !== 5) return;
    loading(true);
    warn('');
    try {
      if (!(await validatePassword(auth, password)).isValid) {
        warn('Esta senha não atende à política da conta. Tente uma senha mais longa e variada.');
        return;
      }
      await confirmPasswordReset(auth, code, password);
      code = '';
      setPassword('');
      setRepeat('');
      const results = await Promise.allSettled([
        signOut(auth),
        fetch('/api/auth/logout', { method: 'POST' }).then((r) => {
          if (!r.ok) throw Error();
        }),
      ]);
      if (results.some((r) => r.status === 'rejected'))
        warn('Não foi possível confirmar o encerramento da sessão. Saia da conta neste dispositivo.');
      go('done');
    } catch (err: any) {
      if (invalid(err)) {
        code = '';
        setPassword('');
        setRepeat('');
        go('invalid');
      } else
        warn(
          err?.code === 'auth/weak-password'
            ? 'Escolha uma senha mais forte.'
            : 'Não foi possível confirmar a alteração. Tente novamente.',
        );
    } finally {
      loading(false);
    }
  }
  return (
    <main
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse') {
          e.currentTarget.style.setProperty('--x', e.clientX + 'px');
          e.currentTarget.style.setProperty('--y', e.clientY + 'px');
        }
      }}
    >
      <section>
        <header>
          <VestibularPro3DMark className="mark" />
          gabarita<span>.</span>
          <button onClick={toggleTheme} aria-label="Alternar tema">
            {theme === 'dark' ? <Sun /> : <Moon />}
          </button>
        </header>
        <div key={step} className="content">
          <Icon className="symbol" />
          <h1>{title}</h1>
          <p>{description}</p>
          {(step === 'request' || step === 'sent') && (
            <form onSubmit={send}>
              {step === 'request' && (
                <div>
                  <label htmlFor="email">E-mail</label>
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="voce@exemplo.com"
                    required
                    pattern=".+@.+[.].+"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              )}
              {!seconds && <TurnstileWidget onToken={setToken} resetSignal={reset} />}
              <button className="primary" disabled={busy || seconds > 0}>
                {busy
                  ? 'Enviando…'
                  : seconds
                    ? 'Reenviar em ' + seconds + ' s'
                    : step === 'sent'
                      ? 'Reenviar e-mail'
                      : 'Enviar link de recuperação'}
              </button>
              <small>Usa sua conta Google? Escolha “Continuar com Google” no login.</small>
            </form>
          )}
          {step === 'change' && (
            <form onSubmit={change}>
              <Password name="new" label="Nova senha" value={password} set={setPassword} />
              <meter min={0} max={5} value={score} aria-label="Requisitos atendidos" />
              <ul>
                {requirements.map(([text, re]) => (
                  <li key={text} className={re.test(password) ? 'met' : ''}>
                    {re.test(password) ? '✓ ' : '○ '}
                    {text}
                  </li>
                ))}
              </ul>
              <Password name="confirm" label="Confirmar nova senha" value={repeat} set={setRepeat} />
              {repeat && password !== repeat && <small role="alert">As senhas não coincidem.</small>}
              <button className="primary" disabled={busy || score !== 5 || password !== repeat}>
                {busy ? 'Alterando…' : 'Alterar minha senha'}
              </button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
          {step === 'invalid' && (
            <a className="primary" href="/recuperar-senha">
              Solicitar novo link
            </a>
          )}
          {step === 'retry' && (
            <button className="primary" onClick={() => go('checking')}>
              Tentar novamente
            </button>
          )}
          <a className={step === 'done' ? 'primary' : 'back'} href="/?login=1">
            {step === 'done' ? 'Ir para o login' : '← Voltar para o login'}
          </a>
        </div>
      </section>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Recovery />);
