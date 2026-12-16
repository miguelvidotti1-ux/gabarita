import React, { useMemo, useState } from 'react';
import {
  Search,
  CheckCircle2,
  ChevronRight,
  Calendar,
  Sparkles,
  BookOpen,
  ExternalLink,
  Layers,
  Globe,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import FuvestAcervoTable from './FuvestAcervoTable';
import EnemAcervoTable from './EnemAcervoTable';
import UnicampAcervoTable from './UnicampAcervoTable';
import ImeAcervoTable from './ImeAcervoTable';
import UnespAcervoTable from './UnespAcervoTable';
import UerjAcervoTable from './UerjAcervoTable';
import UnifespAcervoTable from './UnifespAcervoTable';
import MackenzieAcervoTable from './MackenzieAcervoTable';
import FgvAcervoTable from './FgvAcervoTable';
import { DATABASE } from './ExamAcervoModal';
import {
  ACERVO_COMPLETO_3046,
  CatalogoVestibularNome,
  PORTAIS_OFICIAIS_VESTIBULARES,
  getCatalogoItems,
  getCatalogoStatsByVestibular,
} from '../data/acervo_3046';
import CatalogoVersoesPanel, { TipoFiltroCatalogo } from './CatalogoVersoesPanel';

const VESTIBULAR_TABS: readonly ('Todos' | CatalogoVestibularNome)[] = [
  'Todos',
  'ENEM',
  'Fuvest',
  'Unicamp',
  'Unesp',
  'UERJ',
  'ITA',
  'IME',
  'UNIFESP',
  'Mackenzie',
  'FGV',
  'PUC-SP',
  'Unisinos',
  'Anhembi Morumbi',
  'Estácio de Sá',
];

export default function ProvasAcervoView() {
  const [selectedVestibular, setSelectedVestibular] = useState<'Todos' | CatalogoVestibularNome>('Todos');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [filterTipo, setFilterTipo] = useState<TipoFiltroCatalogo>('todos');
  const [expandedYearKey, setExpandedYearKey] = useState<string | null>(null);

  // Table view states per vestibular
  const [enemViewMode, setEnemViewMode] = useState<'anos' | 'tabela'>('anos');
  const [fuvestViewMode, setFuvestViewMode] = useState<'anos' | 'tabela'>('anos');
  const [unicampViewMode, setUnicampViewMode] = useState<'anos' | 'tabela'>('anos');
  const [imeViewMode, setImeViewMode] = useState<'anos' | 'tabela'>('anos');
  const [unespViewMode, setUnespViewMode] = useState<'anos' | 'tabela'>('anos');
  const [uerjViewMode, setUerjViewMode] = useState<'anos' | 'tabela'>('anos');
  const [unifespViewMode, setUnifespViewMode] = useState<'anos' | 'tabela'>('anos');
  const [mackenzieViewMode, setMackenzieViewMode] = useState<'anos' | 'tabela'>('anos');
  const [fgvViewMode, setFgvViewMode] = useState<'anos' | 'tabela'>('anos');

  const displayEntries = useMemo(
    () =>
      Object.entries(DATABASE).filter(([vest]) => {
        if (selectedVestibular === 'Todos') return vest !== 'USP';
        return vest.toLowerCase() === selectedVestibular.toLowerCase();
      }),
    [selectedVestibular]
  );

  const renderTableToggle = (
    vestName: string,
    mode: 'anos' | 'tabela',
    setMode: (m: 'anos' | 'tabela') => void,
    activeColorClass: string
  ) => {
    if (selectedVestibular !== vestName) return null;
    return (
      <div className="flex items-center gap-1 p-1 bg-[var(--bg-input)] border border-[var(--border-light)] rounded-xl shrink-0">
        <button
          type="button"
          onClick={() => setMode('anos')}
          className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
            mode === 'anos' ? `${activeColorClass} text-white shadow-sm` : 'text-[var(--text-muted)]'
          }`}
        >
          <Calendar size={13} />
          <span>Por Ano e Fase</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('tabela')}
          className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
            mode === 'tabela' ? `${activeColorClass} text-white shadow-sm` : 'text-[var(--text-muted)]'
          }`}
        >
          <Layers size={13} />
          <span>Tabela Oficial</span>
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-8 pb-16 font-sans animate-in fade-in duration-500">
      {/* Hero Header */}
      <div className="bg-slate-950 rounded-[2.5rem] p-8 md:p-12 text-white relative overflow-hidden border border-slate-800 shadow-2xl">
        <div className="absolute top-0 right-0 w-96 h-96 bg-blue-500/10 blur-[120px] rounded-full -mr-48 -mt-48 pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-96 h-96 bg-emerald-500/5 blur-[150px] rounded-full -ml-48 -mb-48 pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
          <div className="space-y-4 max-w-3xl">
            <div className="flex flex-wrap gap-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 bg-blue-500/20 text-blue-300 rounded-full text-[10px] font-black uppercase tracking-widest border border-blue-500/20">
                <BookOpen size={12} className="text-blue-400" />
                14 Instituições · {ACERVO_COMPLETO_3046.length.toLocaleString('pt-BR')} Arquivos Únicos
              </div>
              <div className="inline-flex items-center gap-2 px-3 py-1 bg-emerald-500/20 text-emerald-300 rounded-full text-[10px] font-black uppercase tracking-widest border border-emerald-500/20">
                <CheckCircle2 size={12} className="text-emerald-400" />
                Sem Duplicatas por Dia/Fase
              </div>
              <div className="inline-flex items-center gap-2 px-3 py-1 bg-purple-500/20 text-purple-300 rounded-full text-[10px] font-black uppercase tracking-widest border border-purple-500/20">
                <Sparkles size={12} className="text-purple-400" />
                2006 — 2027
              </div>
            </div>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight leading-none">
              Biblioteca de <span className="text-blue-400">Provas e Gabaritos</span>
            </h1>
            <p className="text-slate-400 font-medium leading-relaxed text-sm md:text-base">
              Catálogo unificado por vestibular, ano e dia/fase — apenas um download oficial por
              prova, caderno ou gabarito nas 14 bancas do aplicativo.
            </p>
          </div>
        </div>
      </div>

      {/* Vestibular Filter Tabs (all 14 institutions) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1.5 scrollbar-none">
        {VESTIBULAR_TABS.map((vest) => {
          const isActive = selectedVestibular === vest;
          const count =
            vest === 'Todos'
              ? ACERVO_COMPLETO_3046.length
              : getCatalogoStatsByVestibular(vest).total;

          return (
            <button
              key={vest}
              type="button"
              onClick={() => setSelectedVestibular(vest)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all shrink-0 cursor-pointer border inline-flex items-center gap-1.5 ${
                isActive
                  ? 'bg-[var(--primary)] text-white border-[var(--primary)] shadow-md shadow-[var(--primary)]/20'
                  : 'bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] border-[var(--border-light)] hover:border-[var(--primary-border)]'
              }`}
            >
              <span>{vest}</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-md ${
                  isActive ? 'bg-white/20 text-white' : 'bg-[var(--bg-hover)] text-[var(--text-label)]'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-[var(--bg-card)] p-4 sm:p-5 rounded-2xl border border-[var(--border-light)] flex flex-col lg:flex-row gap-3 items-stretch lg:items-center shadow-sm">
        <div className="relative flex-1 w-full">
          <Search
            className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-label)]"
            size={18}
          />
          <input
            type="text"
            placeholder="Buscar por vestibular, ano, fase, caderno ou gabarito..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-12 pr-4 py-3 bg-[var(--bg-input)] border border-[var(--border-light)] rounded-xl text-sm font-semibold outline-none focus:border-[var(--primary)] transition-all text-[var(--text-main)] placeholder-[var(--text-label)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'todos', label: 'Todos' },
              { id: 'prova', label: 'Provas' },
              { id: 'gabarito', label: 'Gabaritos & Correções' },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilterTipo(pill.id)}
              className={`px-3 py-2 rounded-xl text-xs font-black transition-all border cursor-pointer ${
                filterTipo === pill.id
                  ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                  : 'bg-[var(--bg-hover)] text-[var(--text-muted)] border-[var(--border-light)] hover:text-[var(--text-main)]'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {renderTableToggle('ENEM', enemViewMode, setEnemViewMode, 'bg-teal-600')}
        {renderTableToggle('Fuvest', fuvestViewMode, setFuvestViewMode, 'bg-[var(--primary)]')}
        {renderTableToggle('Unicamp', unicampViewMode, setUnicampViewMode, 'bg-emerald-600')}
        {renderTableToggle('IME', imeViewMode, setImeViewMode, 'bg-emerald-700')}
        {renderTableToggle('Unesp', unespViewMode, setUnespViewMode, 'bg-amber-600')}
        {renderTableToggle('UERJ', uerjViewMode, setUerjViewMode, 'bg-purple-600')}
        {renderTableToggle('UNIFESP', unifespViewMode, setUnifespViewMode, 'bg-teal-600')}
        {renderTableToggle('Mackenzie', mackenzieViewMode, setMackenzieViewMode, 'bg-rose-600')}
        {renderTableToggle('FGV', fgvViewMode, setFgvViewMode, 'bg-orange-600')}
      </div>

      {/* Render Provas by Vestibular */}
      <div className="space-y-10">
        {displayEntries.map(([vest, items]) => {
          const isEnem = vest.toUpperCase() === 'ENEM';
          const isFuvest = vest.toLowerCase() === 'fuvest';
          const isUnicamp = vest.toLowerCase() === 'unicamp';
          const isIme = vest.toUpperCase() === 'IME';
          const isIta = vest.toUpperCase() === 'ITA';
          const isUnesp = vest.toLowerCase() === 'unesp';
          const isUerj = vest.toUpperCase() === 'UERJ';
          const isUnifesp = vest.toUpperCase() === 'UNIFESP';
          const isMackenzie = vest.toLowerCase() === 'mackenzie';
          const isFgv = vest.toUpperCase() === 'FGV';

          const term = searchTerm.trim().toLowerCase();

          const filteredItems = items.filter((item) => {
            const catalogItems = getCatalogoItems(vest, item.year);
            const matchesTipo =
              filterTipo === 'todos' ||
              catalogItems.some((c) =>
                filterTipo === 'prova'
                  ? c.tipo === 'prova' || c.tipo === 'prova_gabarito'
                  : c.tipo === 'gabarito' || c.tipo === 'correcao' || c.tipo === 'prova_gabarito'
              );

            if (!matchesTipo) return false;
            if (!term) return true;
            if (`${vest} ${item.year}`.toLowerCase().includes(term)) return true;

            return catalogItems.some(
              (c) =>
                c.titulo.toLowerCase().includes(term) ||
                c.versao.toLowerCase().includes(term) ||
                c.origem.toLowerCase().includes(term) ||
                (c.arquivo ? c.arquivo.toLowerCase().includes(term) : false)
            );
          });

          if (filteredItems.length === 0) return null;

          // Table modes
          if (isEnem && enemViewMode === 'tabela') {
            return (
              <div key={vest} className="space-y-4">
                <h2 className="text-xl font-black text-[var(--text-main)] flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-[#00b894]" />
                  ENEM (INEP) — Tabela Oficial
                </h2>
                <EnemAcervoTable />
              </div>
            );
          }
          if (isFuvest && fuvestViewMode === 'tabela') {
            return (
              <div key={vest} className="space-y-4">
                <h2 className="text-xl font-black text-[var(--text-main)] flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-indigo-500" />
                  Fuvest (USP) — Tabela Oficial
                </h2>
                <FuvestAcervoTable />
              </div>
            );
          }
          if (isUnicamp && unicampViewMode === 'tabela') {
            return (
              <div key={vest} className="space-y-4">
                <h2 className="text-xl font-black text-[var(--text-main)] flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-emerald-500" />
                  Unicamp — Tabela Oficial
                </h2>
                <UnicampAcervoTable />
              </div>
            );
          }
          if (isIme && imeViewMode === 'tabela') {
            return (
              <div key={vest} className="space-y-4">
                <h2 className="text-xl font-black text-[var(--text-main)] flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-emerald-700" />
                  IME — Tabela Oficial
                </h2>
                <ImeAcervoTable />
              </div>
            );
          }
          if (isUnesp && unespViewMode === 'tabela') {
            return (
              <div key={vest} className="space-y-4">
                <h2 className="text-xl font-black text-[var(--text-main)] flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-amber-600" />
                  UNESP — Tabela Oficial
                </h2>
                <UnespAcervoTable />
              </div>
            );
          }
          if (isUerj && uerjViewMode === 'tabela') {
            return (
              <div key={vest} className="space-y-4">
                <h2 className="text-xl font-black text-[var(--text-main)] flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-purple-600" />
                  UERJ — Tabela Oficial
                </h2>
                <UerjAcervoTable />
              </div>
            );
          }
          if (isUnifesp && unifespViewMode === 'tabela') {
            return (
              <div key={vest} className="space-y-4">
                <h2 className="text-xl font-black text-[var(--text-main)] flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-teal-600" />
                  UNIFESP — Tabela Oficial
                </h2>
                <UnifespAcervoTable />
              </div>
            );
          }
          if (isMackenzie && mackenzieViewMode === 'tabela') {
            return (
              <div key={vest} className="space-y-4">
                <h2 className="text-xl font-black text-[var(--text-main)] flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-rose-600" />
                  Mackenzie — Tabela Oficial
                </h2>
                <MackenzieAcervoTable />
              </div>
            );
          }
          if (isFgv && fgvViewMode === 'tabela') {
            return (
              <div key={vest} className="space-y-4">
                <h2 className="text-xl font-black text-[var(--text-main)] flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-orange-600" />
                  FGV — Tabela Oficial
                </h2>
                <FgvAcervoTable />
              </div>
            );
          }

          const vestStats =
            vest in PORTAIS_OFICIAIS_VESTIBULARES
              ? getCatalogoStatsByVestibular(vest as CatalogoVestibularNome)
              : null;
          const portalUrl =
            vest in PORTAIS_OFICIAIS_VESTIBULARES
              ? PORTAIS_OFICIAIS_VESTIBULARES[vest as CatalogoVestibularNome]
              : undefined;

          const dotColor = isEnem
            ? 'bg-[#00b894]'
            : isFuvest
              ? 'bg-[#764ba2]'
              : isUnicamp
                ? 'bg-emerald-500'
                : isUnesp
                  ? 'bg-amber-600'
                  : isUerj
                    ? 'bg-purple-600'
                    : isIme
                      ? 'bg-emerald-700'
                      : isIta
                        ? 'bg-blue-600'
                        : isUnifesp
                          ? 'bg-teal-600'
                          : isMackenzie
                            ? 'bg-rose-600'
                            : isFgv
                              ? 'bg-orange-500'
                              : vest === 'PUC-SP'
                                ? 'bg-indigo-500'
                                : vest === 'Unisinos'
                                  ? 'bg-emerald-600'
                                  : vest === 'Anhembi Morumbi'
                                    ? 'bg-cyan-500'
                                    : 'bg-blue-500';

          const vestGradient = isEnem
            ? 'bg-gradient-to-br from-[#00b894] to-[#00cec9]'
            : isFuvest
              ? 'bg-gradient-to-br from-[#667eea] to-[#764ba2]'
              : isUnicamp
                ? 'bg-gradient-to-br from-emerald-500 to-teal-600'
                : isUnesp
                  ? 'bg-gradient-to-br from-amber-600 to-amber-800'
                  : isUerj
                    ? 'bg-gradient-to-br from-purple-700 to-indigo-800'
                    : isIme
                      ? 'bg-gradient-to-br from-emerald-700 to-amber-600'
                      : isIta
                        ? 'bg-gradient-to-br from-blue-600 to-indigo-800'
                        : isUnifesp
                          ? 'bg-gradient-to-br from-teal-700 to-emerald-800'
                          : isMackenzie
                            ? 'bg-gradient-to-br from-rose-600 to-red-800'
                            : isFgv
                              ? 'bg-gradient-to-br from-orange-500 to-amber-600'
                              : vest === 'PUC-SP'
                                ? 'bg-gradient-to-br from-indigo-600 to-violet-700'
                                : vest === 'Unisinos'
                                  ? 'bg-gradient-to-br from-emerald-600 to-teal-700'
                                  : vest === 'Anhembi Morumbi'
                                    ? 'bg-gradient-to-br from-cyan-600 to-sky-700'
                                    : 'bg-gradient-to-br from-blue-600 to-indigo-700';

          return (
            <div key={vest} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl sm:text-2xl font-black text-[var(--text-main)] flex flex-wrap items-center gap-2.5">
                  <span className={`w-3.5 h-3.5 rounded-full ${dotColor}`} />
                  <span>{vest}</span>
                  <span className="text-xs font-bold text-[var(--text-muted)] bg-[var(--bg-hover)] px-2.5 py-1 rounded-full border border-[var(--border-light)]">
                    {filteredItems.length} {filteredItems.length === 1 ? 'edição' : 'edições'}
                  </span>
                  {vestStats && (
                    <span className="text-xs font-bold text-[var(--primary)] bg-[var(--bg-badge)] px-2.5 py-1 rounded-full border border-[var(--primary-border)]">
                      {vestStats.total} itens · {vestStats.provas} provas · {vestStats.gabaritos} gabaritos
                    </span>
                  )}
                </h2>

                {portalUrl && (
                  <a
                    href={portalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-light)] hover:border-[var(--primary)] text-xs font-bold text-[var(--text-muted)] hover:text-[var(--primary)] transition-colors"
                  >
                    <Globe size={13} />
                    <span>Portal Oficial {vest}</span>
                    <ExternalLink size={11} />
                  </a>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredItems.map((item) => {
                  const cardKey = `${vest}-${item.year}`;
                  const isExpanded = expandedYearKey === cardKey;
                  const catalogItems = getCatalogoItems(vest, item.year);
                  const versionsCount = new Set(catalogItems.map((c) => c.versao)).size;

                  return (
                    <div key={cardKey} className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedYearKey(isExpanded ? null : cardKey)}
                        className={`group flex items-center justify-between p-4 rounded-2xl border transition-all duration-300 w-full text-left cursor-pointer ${
                          isExpanded
                            ? 'bg-[var(--primary)] border-[var(--primary)] shadow-lg text-white'
                            : 'bg-[var(--bg-card)] border-[var(--border-light)] hover:bg-[var(--bg-hover)] hover:border-[var(--primary)] text-[var(--text-main)]'
                        }`}
                      >
                        <div className="flex items-center gap-4">
                          <span
                            className={`w-12 h-12 flex items-center justify-center rounded-xl font-black text-sm shadow-md transition-all ${
                              isExpanded ? 'bg-white/20 text-white' : `${vestGradient} text-white`
                            }`}
                          >
                            {item.year.slice(-2)}
                          </span>
                          <div className="flex flex-col items-start">
                            <span className="text-sm font-black">
                              {vest} {item.year}
                            </span>
                            <span
                              className={`text-[10px] font-bold ${
                                isExpanded ? 'text-white/80' : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {catalogItems.length > 0
                                ? `${catalogItems.length} arquivo${catalogItems.length > 1 ? 's' : ''} · ${versionsCount} ${versionsCount > 1 ? 'fases/dias' : 'fase'}`
                                : 'Ver provas e gabaritos'}
                            </span>
                          </div>
                        </div>
                        <ChevronRight
                          size={20}
                          className={`transition-transform duration-300 ${
                            isExpanded ? 'rotate-90' : ''
                          }`}
                        />
                      </button>

                      <AnimatePresence>
                        {isExpanded && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="overflow-hidden space-y-3 ml-2 pl-3 border-l-2 border-[var(--primary)]/30 mt-1"
                          >
                            <CatalogoVersoesPanel
                              vestibular={vest}
                              ano={item.year}
                              filterTipo={filterTipo}
                              searchTerm={searchTerm}
                              accentClassName={isEnem ? 'text-teal-500' : 'text-[var(--primary)]'}
                              compact
                            />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
