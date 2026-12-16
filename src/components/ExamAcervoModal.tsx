import React, { useMemo, useState } from 'react';
import {
  X,
  ExternalLink,
  Library,
  ChevronRight,
  Search,
  Globe,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { PROVAS_LINKS } from '../data/provas_links';
import { getUnespYearItem } from '../data/novos_acervos';
import { getImeYearItem } from '../data/ime_acervo';
import { getFuvestYearItem } from '../data/fuvest_acervo';
import { getEnemYearItem } from '../data/enem_acervo';
import {
  ACERVO_COMPLETO_3046,
  CatalogoVestibularNome,
  PORTAIS_OFICIAIS_VESTIBULARES,
  getCatalogoItems,
  getCatalogoStatsByVestibular,
} from '../data/acervo_3046';
import CatalogoVersoesPanel, { TipoFiltroCatalogo } from './CatalogoVersoesPanel';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  targetVestibular: string | null;
}

const makeYears = (from: number, to: number, baseMb: number): { year: string; size: string }[] =>
  Array.from({ length: from - to + 1 }, (_, i) => ({
    year: String(from - i),
    size: `${(baseMb + ((i * 3) % 7) * 0.1).toFixed(1)} MB`,
  }));

export const DATABASE: Record<string, { year: string; size: string }[]> = {
  ENEM: makeYears(2026, 2009, 2.2),
  USP: makeYears(2026, 2009, 2.2),
  Fuvest: makeYears(2027, 2009, 2.9),
  Unicamp: makeYears(2026, 2009, 2.4),
  Unesp: makeYears(2026, 2009, 2.5),
  UERJ: makeYears(2026, 2007, 2.2),
  ITA: makeYears(2027, 2009, 3.1),
  IME: [
    { year: '2026/2027', size: '2.5 MB' },
    { year: '2025/2026', size: '2.1 MB' },
    { year: '2024/2025', size: '2.8 MB' },
    { year: '2023/2024', size: '2.3 MB' },
    { year: '2022/2023', size: '2.6 MB' },
    { year: '2021/2022', size: '2.2 MB' },
    { year: '2020/2021', size: '2.0 MB' },
    { year: '2019/2020', size: '2.4 MB' },
    { year: '2018/2019', size: '2.5 MB' },
    { year: '2017/2018', size: '2.1 MB' },
    { year: '2016/2017', size: '2.3 MB' },
    { year: '2015/2016', size: '2.4 MB' },
    { year: '2014/2015', size: '2.2 MB' },
    { year: '2013/2014', size: '2.1 MB' },
    { year: '2012/2013', size: '2.3 MB' },
    { year: '2011/2012', size: '2.2 MB' },
    { year: '2010/2011', size: '2.0 MB' },
    { year: '2009/2010', size: '2.1 MB' },
    { year: '2008/2009', size: '2.4 MB' },
    { year: '2007/2008', size: '2.2 MB' },
    { year: '2006/2007', size: '2.5 MB' },
  ],
  UNIFESP: makeYears(2026, 2009, 2.1),
  Mackenzie: makeYears(2026, 2009, 2.0),
  FGV: ['2026', '2025', '2024', '2023', '2022', '2021', '2019'].map((year, i) => ({
    year,
    size: `${(2.1 + (i % 5) * 0.1).toFixed(1)} MB`,
  })),
  'PUC-SP': makeYears(2026, 2009, 2.0),
  Unisinos: makeYears(2026, 2019, 1.9),
  'Anhembi Morumbi': ['2022', '2020', '2019', '2017'].map((year, i) => ({
    year,
    size: `${(1.8 + i * 0.1).toFixed(1)} MB`,
  })),
  'Estácio de Sá': [
    { year: '2021', size: '1.9 MB' },
    { year: '2015', size: '1.8 MB' },
  ],
};

export const getItaExamLink = (
  year: string,
  fase?: '1' | '2' | 'unica' | 'gabarito',
  materia?: string
): string => {
  const y = parseInt(year, 10);
  if (fase === 'gabarito' || materia?.toLowerCase() === 'gabarito') {
    const keyGab = `ITA_${year}_Gabarito`;
    if (PROVAS_LINKS[keyGab]) return PROVAS_LINKS[keyGab];
    const keyUnicaGab = `ITA_${year}_unica_Gabarito`;
    if (PROVAS_LINKS[keyUnicaGab]) return PROVAS_LINKS[keyUnicaGab];
    return `https://www.vestibular.ita.br/provas/gabarito_${year}.pdf`;
  }
  if (materia) {
    const key2 = `ITA_${year}_2_${materia}`;
    if (PROVAS_LINKS[key2]) return PROVAS_LINKS[key2];
    const keyUnica = `ITA_${year}_unica_${materia}`;
    if (PROVAS_LINKS[keyUnica]) return PROVAS_LINKS[keyUnica];
    const keyDirect = `ITA_${year}_${materia}`;
    if (PROVAS_LINKS[keyDirect]) return PROVAS_LINKS[keyDirect];
  }
  if (y >= 2019) {
    if (fase === '2') {
      if (materia) {
        const matSlug = materia.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return `https://www.vestibular.ita.br/provas/${year}_fase2_${matSlug}.pdf`;
      }
      const key = `ITA_${year}_2_Prova`;
      if (PROVAS_LINKS[key]) return PROVAS_LINKS[key];
      return `https://www.vestibular.ita.br/provas/${year}_fase2.pdf`;
    }
    const key = `ITA_${year}_1_Prova`;
    if (PROVAS_LINKS[key]) return PROVAS_LINKS[key];
    return `https://www.vestibular.ita.br/provas/${year}_fase1.pdf`;
  } else {
    if (materia) {
      const keyUnica = `ITA_${year}_unica_${materia}`;
      if (PROVAS_LINKS[keyUnica]) return PROVAS_LINKS[keyUnica];
      const keyDirect = `ITA_${year}_${materia}`;
      if (PROVAS_LINKS[keyDirect]) return PROVAS_LINKS[keyDirect];
      const matSlug = materia.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return `https://www.vestibular.ita.br/provas/${matSlug}_${year}.pdf`;
    }
    const key = `ITA_${year}_unica_Prova`;
    if (PROVAS_LINKS[key]) return PROVAS_LINKS[key];
    return `https://www.vestibular.ita.br/provas/${year}_prova.pdf`;
  }
};

export const getExamLink = (vest: string, year: string, day?: string, color?: string) => {
  if (vest.toUpperCase() === 'ITA') {
    return getItaExamLink(year);
  }

  if (vest.toUpperCase() === 'ENEM' && day && color) {
    const enemItem = getEnemYearItem(year);
    if (enemItem) {
      const provas = day === '1' ? enemItem.dia1.provas : enemItem.dia2.provas;
      const match = provas.find(
        (d) =>
          d.aplicacao === 'Regular' &&
          !d.acessibilidade &&
          d.cor?.toLowerCase() === color.toLowerCase()
      );
      if (match) return match.url;
    }

    const key = `ENEM_${year}_${day}_${color}`;
    if (PROVAS_LINKS[key]) {
      return PROVAS_LINKS[key];
    }
    const cdMapDay1: Record<string, string> = {
      Azul: 'CD1',
      Amarelo: 'CD2',
      Branco: 'CD3',
      Verde: 'CD4',
      Rosa: 'CD4',
    };
    const cdMapDay2: Record<string, string> = {
      Amarelo: 'CD5',
      Cinza: 'CD6',
      Azul: 'CD7',
      Verde: 'CD8',
      Rosa: 'CD8',
    };

    const yearNum = parseInt(year, 10);
    if (yearNum >= 2015 && yearNum <= 2026) {
      const cd = day === '1' ? cdMapDay1[color] : cdMapDay2[color];
      if (cd) {
        return `https://download.inep.gov.br/enem/provas_e_gabaritos/${year}_PV_impresso_D${day}_${cd}.pdf`;
      }
    }
    return `https://www.google.com/search?q=prova+enem+${year}+dia+${day}+caderno+${color.toLowerCase()}+pdf`;
  }

  if (vest.toLowerCase() === 'fuvest' && year === '2025-dia1-V1') {
    return 'https://www.fuvest.br/wp-content/uploads/fuvest2025_primeira_fase_prova_V1.pdf';
  }
  if (vest.toLowerCase() === 'fuvest' && year === '2025-dia1-V2') {
    return 'https://www.fuvest.br/wp-content/uploads/fuvest2025_primeira_fase_prova_V2.pdf';
  }
  if (vest.toLowerCase() === 'fuvest' && year === '2025-dia1-V3') {
    return 'https://www.fuvest.br/wp-content/uploads/fuvest2025_primeira_fase_prova_V3.pdf';
  }
  if (vest.toLowerCase() === 'fuvest' && year === '2026-dia1-V1') {
    return 'https://www.fuvest.br/wp-content/uploads/fuvest2026-fase1-prova-V1.pdf';
  }
  if (vest.toLowerCase() === 'fuvest' && year === '2026-dia1-V2') {
    return 'https://www.fuvest.br/wp-content/uploads/fuvest2026-fase1-prova-V2.pdf';
  }
  if (vest.toLowerCase() === 'fuvest' && year === '2026-dia1-V3') {
    return 'https://www.fuvest.br/wp-content/uploads/fuvest2026-fase1-prova-V3.pdf';
  }
  if (vest.toLowerCase() === 'fuvest' && year === '2026-dia1-V4') {
    return 'https://www.fuvest.br/wp-content/uploads/fuvest2026-fase1-prova-V4.pdf';
  }
  if (vest.toLowerCase() === 'fuvest') {
    const fuvestItem = getFuvestYearItem(year);
    if (fuvestItem?.fase1.provaUrl) return fuvestItem.fase1.provaUrl;
  }
  if (vest.toLowerCase() === 'unesp') {
    if (year === '2020') {
      return '/assets/aistudio/unesp_caderno_de_questoes_prova_de_conhecimentos_gerais_15_nov_2019__v1_6f85d56a.pdf';
    }
    if (year === '2019') {
      return '/assets/aistudio/caderno-cg-1a-fase-versao-1-2019_dbeba965.pdf';
    }
    const item = getUnespYearItem(year);
    if (item?.fase1ProvaUrl) return item.fase1ProvaUrl;
    if (item?.pacoteZipUrl) return item.pacoteZipUrl;
  }
  if (vest.toUpperCase() === 'IME') {
    const imeData = getImeYearItem(year);
    if (imeData?.fase1.provaUrl) return imeData.fase1.provaUrl;
    const cleanYear = year.replace('/', '_');
    if (PROVAS_LINKS[`IME_${cleanYear}_1_Prova`]) return PROVAS_LINKS[`IME_${cleanYear}_1_Prova`];
    if (PROVAS_LINKS[`IME_${cleanYear}_Prova`]) return PROVAS_LINKS[`IME_${cleanYear}_Prova`];
    if (PROVAS_LINKS[`IME_${year}_1_Prova`]) return PROVAS_LINKS[`IME_${year}_1_Prova`];
    if (PROVAS_LINKS[`IME_${year}_Prova`]) return PROVAS_LINKS[`IME_${year}_Prova`];
  }

  const catalogVerified = getCatalogoItems(vest, year).find(
    (item) => item.urlVerificada && (item.tipo === 'prova' || item.tipo === 'prova_gabarito')
  );
  if (catalogVerified) return catalogVerified.url;

  return `https://www.google.com/search?q=prova+${vest.toLowerCase()}+${year}+pdf`;
};

function getVestBadgeGradient(vest: string): string {
  switch (vest) {
    case 'ENEM':
      return 'bg-gradient-to-br from-[#00b894] to-[#00cec9]';
    case 'Fuvest':
      return 'bg-gradient-to-br from-[#667eea] to-[#764ba2]';
    case 'Unicamp':
      return 'bg-gradient-to-br from-emerald-500 to-teal-600';
    case 'Unesp':
      return 'bg-gradient-to-br from-amber-500 to-amber-700';
    case 'UERJ':
      return 'bg-gradient-to-br from-purple-700 to-indigo-800';
    case 'ITA':
      return 'bg-gradient-to-br from-blue-600 to-indigo-800';
    case 'IME':
      return 'bg-gradient-to-br from-emerald-600 to-teal-700';
    case 'UNIFESP':
      return 'bg-gradient-to-br from-teal-700 to-emerald-800';
    case 'Mackenzie':
      return 'bg-gradient-to-br from-rose-600 to-red-800';
    case 'FGV':
      return 'bg-gradient-to-br from-orange-500 to-amber-600';
    case 'PUC-SP':
      return 'bg-gradient-to-br from-indigo-600 to-violet-700';
    case 'Unisinos':
      return 'bg-gradient-to-br from-emerald-600 to-teal-700';
    case 'Anhembi Morumbi':
      return 'bg-gradient-to-br from-cyan-600 to-sky-700';
    default:
      return 'bg-gradient-to-br from-blue-600 to-indigo-700';
  }
}

function getVestAccentClass(vest: string): string {
  switch (vest) {
    case 'ENEM':
      return 'text-teal-500';
    case 'Fuvest':
      return 'text-indigo-500';
    case 'ITA':
      return 'text-blue-500';
    case 'Unesp':
      return 'text-amber-500';
    case 'IME':
      return 'text-emerald-500';
    default:
      return 'text-[var(--primary)]';
  }
}

export default function ExamAcervoModal({ isOpen, onClose, targetVestibular }: Props) {
  const [expandedYearKey, setExpandedYearKey] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterTipo, setFilterTipo] = useState<TipoFiltroCatalogo>('todos');

  const filteredDatabase = useMemo(() => {
    if (targetVestibular) {
      return { [targetVestibular]: DATABASE[targetVestibular] || [] };
    }
    const { USP: _usp, ...rest } = DATABASE;
    return rest;
  }, [targetVestibular]);

  const targetStats = useMemo(() => {
    if (!targetVestibular) return null;
    if (targetVestibular in PORTAIS_OFICIAIS_VESTIBULARES) {
      return getCatalogoStatsByVestibular(targetVestibular as CatalogoVestibularNome);
    }
    return null;
  }, [targetVestibular]);

  const handleClose = () => {
    setExpandedYearKey(null);
    setSearchTerm('');
    setFilterTipo('todos');
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-6 overflow-hidden">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-md"
          />

          <motion.div
            initial={{ scale: 0.9, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.9, opacity: 0, y: 20 }}
            className="relative w-full max-w-4xl bg-[var(--card-bg)] border border-[var(--card-border)] rounded-[2.5rem] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="p-6 md:p-8 border-b border-[var(--card-border)] space-y-4 bg-gradient-to-r from-[var(--bg-secondary)] to-[var(--card-bg)]">
              <div className="flex justify-between items-center gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="p-3.5 md:p-4 bg-gradient-to-br from-[#667eea] to-[#764ba2] rounded-2xl text-white shadow-xl shrink-0">
                    <Library size={26} />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-xl md:text-3xl font-black text-[var(--text-primary)] truncate">
                      Acervo de Provas
                    </h2>
                    <p className="text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-[0.14em] truncate">
                      {targetVestibular
                        ? `${targetVestibular} — ${DATABASE[targetVestibular]?.length || 0} Edições${targetStats ? ` · ${targetStats.total} arquivos únicos` : ''}`
                        : `Acervo Histórico (14 Vestibulares · ${ACERVO_COMPLETO_3046.length.toLocaleString('pt-BR')} arquivos únicos)`}
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleClose}
                  aria-label="Fechar acervo"
                  className="p-3 rounded-full hover:bg-red-500 hover:text-white transition-all duration-300 text-[var(--text-secondary)] shadow-sm hover:shadow-lg hover:shadow-red-500/20 shrink-0 cursor-pointer"
                >
                  <X size={24} />
                </button>
              </div>

              {/* Search & Type Filter Bar */}
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                <div className="relative flex-1">
                  <Search
                    size={15}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]"
                  />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Filtrar por ano, versão, fase ou gabarito..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--card-border)] focus:border-[var(--primary)] outline-none text-xs font-semibold text-[var(--text-primary)] placeholder-[var(--text-secondary)]"
                  />
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'todos', label: 'Todos' },
                      { id: 'prova', label: 'Provas' },
                      { id: 'gabarito', label: 'Gabaritos' },
                    ] as const
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setFilterTipo(pill.id)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all border cursor-pointer ${
                        filterTipo === pill.id
                          ? 'bg-[var(--primary)] text-white border-[var(--primary)]'
                          : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] border-[var(--card-border)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                  {targetVestibular &&
                    targetVestibular in PORTAIS_OFICIAIS_VESTIBULARES && (
                      <a
                        href={
                          PORTAIS_OFICIAIS_VESTIBULARES[
                            targetVestibular as CatalogoVestibularNome
                          ]
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black bg-[var(--bg-secondary)] text-[var(--text-primary)] border border-[var(--card-border)] hover:border-[var(--primary)] transition-all"
                      >
                        <Globe size={12} />
                        <span>Site Oficial</span>
                        <ExternalLink size={10} />
                      </a>
                    )}
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-10 custom-scrollbar">
              {Object.entries(filteredDatabase).map(([vest, items]) => {
                const term = searchTerm.trim().toLowerCase();
                const filteredItems = items.filter((item) => {
                  const catalogItems = getCatalogoItems(vest, item.year);
                  const passesType =
                    filterTipo === 'todos' ||
                    catalogItems.some((c) =>
                      filterTipo === 'prova'
                        ? c.tipo === 'prova' || c.tipo === 'prova_gabarito'
                        : c.tipo === 'gabarito' ||
                          c.tipo === 'correcao' ||
                          c.tipo === 'prova_gabarito'
                    );

                  if (!passesType) return false;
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

                const vestStats =
                  vest in PORTAIS_OFICIAIS_VESTIBULARES
                    ? getCatalogoStatsByVestibular(vest as CatalogoVestibularNome)
                    : null;

                return (
                  <div key={vest} className="space-y-5">
                    <div className="flex items-center gap-3">
                      <div className="px-4 py-1.5 bg-[var(--text-accent)] text-white text-sm font-black rounded-lg shadow-lg shadow-[var(--text-accent)]/20">
                        {vest}
                      </div>
                      {vestStats && (
                        <span className="text-[11px] font-bold text-[var(--text-secondary)]">
                          {vestStats.total} arquivos · {vestStats.provas} provas · {vestStats.gabaritos} gabaritos
                        </span>
                      )}
                      <div className="h-px flex-1 bg-gradient-to-r from-[var(--card-border)] to-transparent" />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {filteredItems.map((item) => {
                        const cardKey = `${vest}-${item.year}`;
                        const isExpanded = expandedYearKey === cardKey;
                        const catalogItems = getCatalogoItems(vest, item.year);
                        const catalogVersionsCount = new Set(catalogItems.map((c) => c.versao)).size;

                        return (
                          <div key={cardKey} className="flex flex-col gap-2">
                            <button
                              type="button"
                              onClick={() => setExpandedYearKey(isExpanded ? null : cardKey)}
                              className={`group flex items-center justify-between p-4 rounded-2xl border transition-all duration-300 cursor-pointer ${
                                isExpanded
                                  ? 'bg-[var(--text-accent)] border-[var(--text-accent)] shadow-lg text-white'
                                  : 'bg-[var(--bg-secondary)] border-[var(--card-border)] hover:bg-white dark:hover:bg-[var(--card-border)] hover:border-[var(--text-accent)] text-[var(--text-primary)]'
                              }`}
                            >
                              <div className="flex items-center gap-4">
                                <span
                                  className={`w-12 h-12 flex items-center justify-center rounded-xl font-black text-sm shadow-md transition-all ${
                                    isExpanded
                                      ? 'bg-white/20 text-white'
                                      : `${getVestBadgeGradient(vest)} text-white`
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
                                      isExpanded ? 'text-white/80' : 'text-[var(--text-secondary)]'
                                    }`}
                                  >
                                    {catalogItems.length > 0
                                      ? `${catalogItems.length} arquivo${catalogItems.length > 1 ? 's' : ''} · ${catalogVersionsCount} ${catalogVersionsCount > 1 ? 'fases/dias' : 'fase'}`
                                      : `${item.size} · Ver acervo`}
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
                                    accentClassName={getVestAccentClass(vest)}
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
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
