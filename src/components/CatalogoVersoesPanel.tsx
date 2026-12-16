import React, { useMemo } from 'react';
import {
  FileText,
  CheckCircle2,
  ExternalLink,
  Search,
  AlertTriangle,
  Layers,
  Globe,
} from 'lucide-react';
import {
  AcervoCatalogoItem,
  CatalogoVestibularNome,
  PORTAIS_OFICIAIS_VESTIBULARES,
  getCatalogoItems,
} from '../data/acervo_3046';

export type TipoFiltroCatalogo = 'todos' | 'prova' | 'gabarito';

interface CatalogoVersoesPanelProps {
  vestibular: string;
  ano: string;
  filterTipo?: TipoFiltroCatalogo;
  searchTerm?: string;
  sectionTitle?: string;
  accentClassName?: string;
  compact?: boolean;
}

interface VersaoGroup {
  versao: string;
  provas: AcervoCatalogoItem[];
  gabaritos: AcervoCatalogoItem[];
}

export default function CatalogoVersoesPanel({
  vestibular,
  ano,
  filterTipo = 'todos',
  searchTerm = '',
  sectionTitle,
  accentClassName = 'text-[var(--primary)]',
  compact = false,
}: CatalogoVersoesPanelProps) {
  const portalUrl =
    PORTAIS_OFICIAIS_VESTIBULARES[vestibular as CatalogoVestibularNome] || undefined;

  const { groups, totalFiltered } = useMemo(() => {
    const rawItems = getCatalogoItems(vestibular, ano);
    const term = searchTerm.trim().toLowerCase();

    const filtered = rawItems.filter((item) => {
      if (filterTipo === 'prova') {
        if (item.tipo !== 'prova' && item.tipo !== 'prova_gabarito') return false;
      } else if (filterTipo === 'gabarito') {
        if (
          item.tipo !== 'gabarito' &&
          item.tipo !== 'correcao' &&
          item.tipo !== 'prova_gabarito'
        ) {
          return false;
        }
      }

      if (!term) return true;
      return (
        item.titulo.toLowerCase().includes(term) ||
        item.versao.toLowerCase().includes(term) ||
        item.origem.toLowerCase().includes(term) ||
        item.ano.toLowerCase().includes(term) ||
        (item.arquivo ? item.arquivo.toLowerCase().includes(term) : false)
      );
    });

    const map = new Map<string, VersaoGroup>();
    for (const item of filtered) {
      let grp = map.get(item.versao);
      if (!grp) {
        grp = { versao: item.versao, provas: [], gabaritos: [] };
        map.set(item.versao, grp);
      }
      if (item.tipo === 'prova') {
        grp.provas.push(item);
      } else if (item.tipo === 'gabarito' || item.tipo === 'correcao') {
        grp.gabaritos.push(item);
      } else {
        // 'prova_gabarito' — aparece na seção de Provas com badge de Gabarito incluso
        grp.provas.push(item);
        if (filterTipo === 'gabarito') {
          grp.gabaritos.push(item);
        }
      }
    }

    const sortWeight = (versao: string) => {
      const vl = versao.toLowerCase();
      if (vl.startsWith('1º dia') || vl.startsWith('1ª fase') || vl.startsWith('1º exame')) return 1;
      if (vl.startsWith('2º dia') || vl.startsWith('2ª fase') || vl.startsWith('2º exame')) return 2;
      if (vl.startsWith('3º dia') || vl.startsWith('3ª fase')) return 3;
      if (vl.includes('redação')) return 4;
      return 10;
    };

    const sortedGroups = Array.from(map.values()).sort((a, b) => {
      const wa = sortWeight(a.versao);
      const wb = sortWeight(b.versao);
      if (wa !== wb) return wa - wb;
      return a.versao.localeCompare(b.versao, 'pt-BR');
    });

    return {
      groups: sortedGroups,
      totalFiltered: filtered.length,
    };
  }, [vestibular, ano, filterTipo, searchTerm]);

  if (totalFiltered === 0) {
    return null;
  }

  return (
    <div className="space-y-3 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Layers size={12} className={accentClassName} />
          <span className={`text-[10px] font-black uppercase tracking-wider ${accentClassName}`}>
            {sectionTitle || `Provas e Gabaritos (${totalFiltered})`}
          </span>
        </div>
        {portalUrl && (
          <a
            href={portalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[10px] font-bold text-[var(--text-muted)] hover:text-[var(--primary)] transition-colors"
          >
            <Globe size={11} />
            <span>Portal Oficial</span>
            <ExternalLink size={9} />
          </a>
        )}
      </div>

      <div className="space-y-3">
        {groups.map((grp) => (
          <div
            key={`${vestibular}-${ano}-${grp.versao}`}
            className="rounded-xl border border-[var(--border-light)] bg-[var(--bg-hover)]/50 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-light)] pb-1.5">
              <span className="text-[11px] font-extrabold text-[var(--text-main)]">
                {grp.versao}
              </span>
              <span className="text-[10px] font-bold text-[var(--text-muted)]">
                {grp.provas.length > 0 && `${grp.provas.length} prova${grp.provas.length > 1 ? 's' : ''}`}
                {grp.provas.length > 0 && grp.gabaritos.length > 0 && ' · '}
                {grp.gabaritos.length > 0 &&
                  `${grp.gabaritos.length} gabarito${grp.gabaritos.length > 1 ? 's' : ''}`}
              </span>
            </div>

            {grp.provas.length > 0 && filterTipo !== 'gabarito' && (
              <div className="space-y-1.5">
                <span className="block text-[9px] font-black uppercase tracking-wider text-blue-500 dark:text-blue-400">
                  Provas {grp.provas.some((p) => p.tipo === 'prova_gabarito') ? '& Cadernos' : ''}
                </span>
                <div className={`grid grid-cols-1 ${compact ? '' : 'gap-1.5'}`}>
                  {grp.provas.map((item) => (
                    <CatalogoItemLink key={item.id} item={item} />
                  ))}
                </div>
              </div>
            )}

            {grp.gabaritos.length > 0 && filterTipo !== 'prova' && (
              <div className="space-y-1.5">
                <span className="block text-[9px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Gabaritos & Correções
                </span>
                <div className={`grid grid-cols-1 ${compact ? '' : 'gap-1.5'}`}>
                  {grp.gabaritos.map((item) => (
                    <CatalogoItemLink key={`${item.id}-gab`} item={item} />
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function getEnemColorDotClass(titulo: string): string | null {
  const tl = titulo.toLowerCase();
  if (/\bazul\b/.test(tl)) return 'bg-blue-500';
  if (/\bamarel[ao]\b/.test(tl)) return 'bg-yellow-400';
  if (/\bbranc[ao]\b/.test(tl)) return 'bg-slate-200 border border-slate-400';
  if (/\brosa\b/.test(tl)) return 'bg-pink-500';
  if (/\bverde\b/.test(tl)) return 'bg-emerald-500';
  if (/\bcinza\b/.test(tl)) return 'bg-gray-400';
  return null;
}

function CatalogoItemLink({ item }: { item: AcervoCatalogoItem }) {
  const isGab = item.tipo === 'gabarito' || item.tipo === 'correcao';
  const isCombo = item.tipo === 'prova_gabarito';
  const colorDot = item.vestibular === 'ENEM' && !isGab ? getEnemColorDotClass(item.titulo) : null;

  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`flex items-start justify-between gap-2 p-2.5 rounded-xl border text-xs transition-all group/cat ${
        isGab
          ? 'bg-emerald-500/10 border-emerald-500/30 hover:border-emerald-500 text-emerald-700 dark:text-emerald-300'
          : isCombo
            ? 'bg-indigo-500/10 border-indigo-500/30 hover:border-indigo-500 text-[var(--text-main)]'
            : 'bg-[var(--bg-card)] border-[var(--border-light)] hover:border-[var(--primary)] text-[var(--text-main)]'
      }`}
    >
      <div className="flex items-start gap-2 min-w-0 flex-1">
        {isGab ? (
          <CheckCircle2 size={13} className="shrink-0 mt-0.5 text-emerald-500" />
        ) : colorDot ? (
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 mt-1 ${colorDot}`} />
        ) : (
          <FileText size={13} className="shrink-0 mt-0.5 text-blue-500" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-bold leading-snug break-words">{item.titulo}</p>
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-[var(--text-muted)]">
            <span>{item.origem}</span>
            {item.urlVerificada ? (
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                Link direto
              </span>
            ) : (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-500/15 text-[var(--text-muted)]">
                <Search size={9} />
                Buscar na fonte
              </span>
            )}
            {isCombo && (
              <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-500 dark:text-indigo-300">
                Prova + Gabarito
              </span>
            )}
            {item.downloadNaoConfirmado && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <AlertTriangle size={9} />
                Download não confirmado
              </span>
            )}
          </div>
        </div>
      </div>
      <ExternalLink
        size={12}
        className="opacity-50 group-hover/cat:opacity-100 shrink-0 mt-0.5"
      />
    </a>
  );
}
