import * as enem from '../../src/data/enem_acervo';
import * as fuvest from '../../src/data/fuvest_acervo';
import * as ime from '../../src/data/ime_acervo';
import * as unicamp from '../../src/data/unicamp_acervo';
import * as outros from '../../src/data/novos_acervos';
import { PROVAS_LINKS } from '../../src/data/provas_links';
export const pages: Record<string, string> = {home:'Início',vestibulares:'Vestibulares',agenda:'Agenda',sisu:'Simulador SISU',treino:'Treino rápido',conquistas:'Conquistas',skillswipe:'SkillSwipe',spotify:'Spotify',gabaritos:'Gabaritos oficiais',redacao:'Redação',conteudos:'Conteúdos',videos:'Vídeos',chat:'VestBot',transcricao:'Transcrição',biblioteca:'Biblioteca',sobre:'Sobre',dashboard:'Progresso',planos:'Planos',quiz:'Simulados'};
export type Resource = {url:string; label:string; tipo:'prova'|'gabarito'};
const entries = new Map<string, Resource>();
function walk(value: unknown, trail: string[], inherited = '') {
  if (!value || typeof value !== 'object') return;
  const obj = value as Record<string, any>;
  const context = [obj.ano || obj.year || '', obj.label || obj.materia || obj.name || ''].filter(Boolean).join(' ');
  const tipo = obj.tipo || inherited;
  for (const [key, item] of Object.entries(obj)) {
    const next = [...trail, context || key];
    if (typeof item === 'string' && /^(https?:\/\/|\/assets\/)/.test(item) && !/pagina|oficial|resolucao/i.test(key)) {
      const kind = /gabarito|gab|answer/i.test(tipo + ' ' + key + ' ' + trail.join(' ') + ' ' + item) ? 'gabarito' : 'prova';
      if (/url|link|prova|gabarito/i.test(key) || /\.pdf(?:$|\?)/i.test(item)) entries.set(item, {url:item,label:next.filter(x=>!/^\d{1,3}$/.test(x)&&!/^.*ACERVO_TABLE$/.test(x)&&!['url','docs','itens','fase1','fase2'].includes(x)).join(' · '),tipo:kind});
    } else if (typeof item === 'object') walk(item, next, tipo);
  }
}
for (const [label, data] of Object.entries({ENEM:enem,FUVEST:fuvest,IME:ime,UNICAMP:unicamp,Acervos:outros,Provas:PROVAS_LINKS})) walk(data,[label]);
export const resources = [...entries.values()];
