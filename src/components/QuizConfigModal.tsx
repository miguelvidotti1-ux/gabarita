import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Zap,
  Loader2,
  Minus,
  Plus,
  Check,
  Clock,
  SlidersHorizontal,
  AlertCircle,
  BookOpen,
  Layers,
  GraduationCap,
  Gauge,
} from 'lucide-react';
import { Vestibular } from '../types';
import { VESTIBULARES_DATA } from '../constants';
import { generateQuestions, Question } from '../services/geminiService';

type Difficulty = 'fácil' | 'médio' | 'difícil';

const ALL_VESTIBULARES = Object.values(Vestibular);
const QUESTION_PRESETS = [3, 5, 10, 15, 20];
const MIN_QUESTIONS = 1;
const MAX_QUESTIONS = 20;

const DIFFICULTY_OPTIONS: {
  value: Difficulty;
  label: string;
  hint: string;
  activeClass: string;
}[] = [
  {
    value: 'fácil',
    label: 'Fácil',
    hint: 'Base e revisão rápida',
    activeClass:
      'bg-emerald-600 text-white border-emerald-600 shadow-sm shadow-emerald-600/25',
  },
  {
    value: 'médio',
    label: 'Médio',
    hint: 'Padrão de prova',
    activeClass:
      'bg-amber-500 text-white border-amber-500 shadow-sm shadow-amber-500/25',
  },
  {
    value: 'difícil',
    label: 'Difícil',
    hint: 'Nível aprofundado',
    activeClass:
      'bg-rose-600 text-white border-rose-600 shadow-sm shadow-rose-600/25',
  },
];

interface SubjectOption {
  subject: string;
  topics: { name: string }[];
}

interface QuizConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultVestibular: Vestibular;
  availableSubjects: SubjectOption[];
  initialSubject?: string;
  initialTopic?: string;
  defaultTimeLimit?: number;
  onTimeLimitChange?: (minutes: number) => void;
  onStartQuiz: (questions: Question[], isFull: boolean, timeLimit?: number) => void;
}

export default function QuizConfigModal({
  isOpen,
  onClose,
  defaultVestibular,
  availableSubjects,
  initialSubject,
  initialTopic,
  defaultTimeLimit = 0,
  onTimeLimitChange,
  onStartQuiz,
}: QuizConfigModalProps) {
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [selectedTopic, setSelectedTopic] = useState<string>(''); // '' = Todos os tópicos
  const [customTopic, setCustomTopic] = useState<string>('');
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [difficulty, setDifficulty] = useState<Difficulty>('médio');
  const [selectedVestibulares, setSelectedVestibulares] = useState<Vestibular[]>([
    defaultVestibular,
  ]);
  const [timeLimit, setTimeLimit] = useState<number>(defaultTimeLimit);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = React.useRef(false);

  // Sync defaults only when transitioning from closed to open
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const fallbackSubject = availableSubjects[0]?.subject || '';
      const resolvedSubject =
        initialSubject && availableSubjects.some((s) => s.subject === initialSubject)
          ? initialSubject
          : initialSubject || fallbackSubject;

      setSelectedSubject(resolvedSubject);
      setSelectedTopic(initialTopic || '');
      setCustomTopic('');
      setQuestionCount(5);
      setDifficulty('médio');
      setSelectedVestibulares([defaultVestibular]);
      setTimeLimit(defaultTimeLimit);
      setError(null);
      setIsGenerating(false);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialSubject, initialTopic, defaultVestibular, defaultTimeLimit, availableSubjects]);

  // Close with Escape when not generating
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGenerating) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isGenerating, onClose]);

  // Deduplicated subject list across current vestibular + any selected vestibulares
  const allSubjectNames = useMemo(() => {
    const names = new Set<string>();
    availableSubjects.forEach((s) => names.add(s.subject));
    selectedVestibulares.forEach((v) => {
      (VESTIBULARES_DATA[v] || []).forEach((s) => names.add(s.subject));
    });
    if (selectedSubject) names.add(selectedSubject);
    return Array.from(names);
  }, [availableSubjects, selectedVestibulares, selectedSubject]);

  // Topics available for the chosen subject (merged across selected vestibulares)
  const topicsForSubject = useMemo(() => {
    if (!selectedSubject) return [];
    const topicSet = new Set<string>();
    const fromAvailable = availableSubjects.find((s) => s.subject === selectedSubject);
    fromAvailable?.topics.forEach((t) => topicSet.add(t.name));
    selectedVestibulares.forEach((v) => {
      const match = (VESTIBULARES_DATA[v] || []).find(
        (s) => s.subject === selectedSubject
      );
      match?.topics.forEach((t) => topicSet.add(t.name));
    });
    if (initialTopic && initialSubject === selectedSubject) {
      topicSet.add(initialTopic);
    }
    return Array.from(topicSet);
  }, [selectedSubject, availableSubjects, selectedVestibulares, initialTopic, initialSubject]);

  const handleSubjectChange = (nextSubject: string) => {
    setSelectedSubject(nextSubject);
    setSelectedTopic('');
    setCustomTopic('');
    setError(null);
  };

  const toggleVestibular = (vest: Vestibular) => {
    setError(null);
    setSelectedVestibulares((prev) => {
      if (prev.includes(vest)) {
        if (prev.length === 1) {
          setError('Selecione pelo menos um vestibular para gerar o quiz.');
          return prev;
        }
        return prev.filter((v) => v !== vest);
      }
      return [...prev, vest];
    });
  };

  const handleSelectAllVestibulares = () => {
    setError(null);
    setSelectedVestibulares([...ALL_VESTIBULARES]);
  };

  const handleSelectOnlyDefault = () => {
    setError(null);
    setSelectedVestibulares([defaultVestibular]);
  };

  const updateCount = (next: number) => {
    const clamped = Math.max(MIN_QUESTIONS, Math.min(MAX_QUESTIONS, Math.floor(next)));
    setQuestionCount(clamped);
  };

  const updateTimeLimit = (next: number) => {
    const clamped = Math.max(0, Math.min(180, next));
    setTimeLimit(clamped);
    onTimeLimitChange?.(clamped);
  };

  const effectiveTopic = customTopic.trim() || selectedTopic;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isGenerating) return;

    if (!selectedSubject) {
      setError('Escolha uma matéria para criar o quiz.');
      return;
    }
    if (selectedVestibulares.length === 0) {
      setError('Selecione pelo menos um vestibular.');
      return;
    }

    setError(null);
    setIsGenerating(true);

    try {
      const subjectConfig = {
        count: questionCount,
        difficulty,
        ...(effectiveTopic ? { topics: [effectiveTopic] } : {}),
      };

      const questions = await generateQuestions(selectedVestibulares, {
        [selectedSubject]: subjectConfig,
      });

      if (!Array.isArray(questions) || questions.length === 0) {
        throw new Error('Nenhuma questão foi retornada. Tente novamente.');
      }

      const totalTimeSeconds = timeLimit > 0 ? timeLimit * 60 : undefined;
      onClose();
      onStartQuiz(questions, false, totalTimeSeconds);
    } catch (err: any) {
      console.error('Erro ao gerar quiz personalizado:', err);
      setError(
        err?.message ||
          'Não foi possível gerar as questões agora. Verifique sua conexão e tente novamente.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const vestingSummary =
    selectedVestibulares.length <= 3
      ? selectedVestibulares.join(', ')
      : `${selectedVestibulares.slice(0, 2).join(', ')} +${selectedVestibulares.length - 2}`;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => {
            if (!isGenerating) onClose();
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quiz-config-modal-title"
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 14 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[92vh] rounded-3xl bg-white dark:bg-[#10141d] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden flex flex-col font-sans"
          >
            {/* Header */}
            <div className="px-5 py-4 sm:px-7 sm:py-5 border-b border-slate-100 dark:border-white/10 bg-slate-50/80 dark:bg-[#151A26] flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-600/25 shrink-0">
                  <SlidersHorizontal size={19} />
                </div>
                <div className="min-w-0">
                  <h2
                    id="quiz-config-modal-title"
                    className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight truncate"
                  >
                    Configurar Quiz
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                    Escolha matéria, tópico, quantidade, dificuldade e vestibular(es)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={isGenerating}
                aria-label="Fechar configuração do quiz"
                className="p-2 rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer disabled:opacity-40"
              >
                <X size={20} />
              </button>
            </div>

            {/* Body */}
            <form onSubmit={handleGenerate} className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6 space-y-6">
                {/* Inline Error */}
                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-medium"
                  >
                    <AlertCircle size={18} className="shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                {/* 1. Matéria */}
                <div className="space-y-2">
                  <label
                    htmlFor="quiz-subject-select"
                    className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-zinc-300"
                  >
                    <BookOpen size={14} className="text-blue-600 dark:text-blue-400" />
                    <span>Matéria</span>
                  </label>
                  <select
                    id="quiz-subject-select"
                    value={selectedSubject}
                    onChange={(e) => handleSubjectChange(e.target.value)}
                    disabled={isGenerating}
                    className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-[#1A1F2C] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all cursor-pointer disabled:opacity-50"
                  >
                    {allSubjectNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Tópico específico */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-zinc-300">
                      <Layers size={14} className="text-indigo-600 dark:text-indigo-400" />
                      <span>Tópico específico</span>
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                      {effectiveTopic ? effectiveTopic : 'Todos os tópicos'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto pr-1">
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => {
                        setSelectedTopic('');
                        setCustomTopic('');
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                        !selectedTopic && !customTopic.trim()
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-slate-50 dark:bg-[#1A1F2C] text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-white/10 hover:border-indigo-400 dark:hover:border-indigo-400/50'
                      }`}
                    >
                      Todos os tópicos
                    </button>
                    {topicsForSubject.map((topicName) => {
                      const active = !customTopic.trim() && selectedTopic === topicName;
                      return (
                        <button
                          key={topicName}
                          type="button"
                          disabled={isGenerating}
                          onClick={() => {
                            setSelectedTopic(topicName);
                            setCustomTopic('');
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-slate-50 dark:bg-[#1A1F2C] text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-white/10 hover:border-indigo-400 dark:hover:border-indigo-400/50'
                          }`}
                        >
                          {topicName}
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="text"
                    value={customTopic}
                    disabled={isGenerating}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    placeholder="Ou digite um subtópico específico (ex: Reagente limitante)..."
                    aria-label="Tópico específico personalizado"
                    className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1A1F2C] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 text-xs sm:text-sm font-medium outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500 transition-all disabled:opacity-50"
                  />
                </div>

                {/* 3. Quantidade de questões & Tempo */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div className="space-y-2.5">
                    <span className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-zinc-300">
                      <Zap size={14} className="text-blue-600 dark:text-blue-400" />
                      <span>Quantidade de questões</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-[#1A1F2C] border border-slate-200 dark:border-white/10 rounded-xl p-1 shrink-0">
                        <button
                          type="button"
                          disabled={isGenerating || questionCount <= MIN_QUESTIONS}
                          onClick={() => updateCount(questionCount - 1)}
                          aria-label="Diminuir quantidade de questões"
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-35"
                        >
                          <Minus size={14} />
                        </button>
                        <input
                          type="number"
                          min={MIN_QUESTIONS}
                          max={MAX_QUESTIONS}
                          value={questionCount}
                          disabled={isGenerating}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!Number.isNaN(val)) updateCount(val);
                          }}
                          aria-label="Número de questões"
                          className="w-11 text-center bg-transparent text-sm font-black text-slate-900 dark:text-white outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        <button
                          type="button"
                          disabled={isGenerating || questionCount >= MAX_QUESTIONS}
                          onClick={() => updateCount(questionCount + 1)}
                          aria-label="Aumentar quantidade de questões"
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-35"
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {QUESTION_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            disabled={isGenerating}
                            onClick={() => updateCount(preset)}
                            className={`px-2.5 py-2 rounded-xl text-xs font-black border transition-all cursor-pointer disabled:opacity-50 ${
                              questionCount === preset
                                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                : 'bg-slate-50 dark:bg-[#1A1F2C] text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-white/10 hover:border-blue-400'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Tempo opcional */}
                  <div className="space-y-2.5">
                    <span className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-zinc-300">
                      <Clock size={14} className="text-sky-600 dark:text-sky-400" />
                      <span>Tempo limite</span>
                    </span>
                    <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#1A1F2C] border border-slate-200 dark:border-white/10 rounded-xl p-1">
                      <button
                        type="button"
                        disabled={isGenerating || timeLimit <= 0}
                        onClick={() => updateTimeLimit(timeLimit - 5)}
                        aria-label="Diminuir tempo limite"
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-35"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                        {timeLimit === 0 ? 'Ilimitado' : `${timeLimit} min`}
                      </span>
                      <button
                        type="button"
                        disabled={isGenerating || timeLimit >= 180}
                        onClick={() => updateTimeLimit(timeLimit + 5)}
                        aria-label="Aumentar tempo limite"
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-35"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* 4. Dificuldade */}
                <div className="space-y-2.5">
                  <span className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-zinc-300">
                    <Gauge size={14} className="text-amber-500" />
                    <span>Dificuldade</span>
                  </span>
                  <div className="grid grid-cols-3 gap-2.5">
                    {DIFFICULTY_OPTIONS.map((opt) => {
                      const active = difficulty === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={isGenerating}
                          onClick={() => setDifficulty(opt.value)}
                          className={`px-3 py-3 rounded-2xl border text-center transition-all cursor-pointer disabled:opacity-50 ${
                            active
                              ? opt.activeClass
                              : 'bg-slate-50 dark:bg-[#1A1F2C] text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-white/10 hover:border-blue-400/60'
                          }`}
                        >
                          <div className="text-xs sm:text-sm font-black">{opt.label}</div>
                          <div
                            className={`text-[10px] font-medium mt-0.5 ${
                              active
                                ? 'text-white/90'
                                : 'text-slate-500 dark:text-zinc-400'
                            }`}
                          >
                            {opt.hint}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 5. Vestibular(es) */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-zinc-300">
                      <GraduationCap size={14} className="text-blue-600 dark:text-blue-400" />
                      <span>Vestibular(es)</span>
                      <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 text-[10px] font-black">
                        {selectedVestibulares.length} selecionado{selectedVestibulares.length > 1 ? 's' : ''}
                      </span>
                    </span>
                    <div className="flex items-center gap-2 text-[11px] font-bold">
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={handleSelectOnlyDefault}
                        className="text-slate-500 dark:text-zinc-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer disabled:opacity-40"
                      >
                        Apenas {defaultVestibular}
                      </button>
                      <span className="text-slate-300 dark:text-white/15">•</span>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={handleSelectAllVestibulares}
                        className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-40"
                      >
                        Selecionar todos
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {ALL_VESTIBULARES.map((vest) => {
                      const active = selectedVestibulares.includes(vest);
                      return (
                        <button
                          key={vest}
                          type="button"
                          disabled={isGenerating}
                          onClick={() => toggleVestibular(vest)}
                          aria-pressed={active}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer disabled:opacity-50 ${
                            active
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs shadow-blue-600/25'
                              : 'bg-slate-50 dark:bg-[#1A1F2C] text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-white/10 hover:border-blue-400 dark:hover:border-blue-400/60'
                          }`}
                        >
                          {active && <Check size={13} strokeWidth={3} />}
                          <span>{vest}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="px-5 py-4 sm:px-7 sm:py-5 border-t border-slate-100 dark:border-white/10 bg-slate-50/80 dark:bg-[#151A26] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
                <p className="text-xs text-slate-600 dark:text-zinc-300 font-medium text-center sm:text-left truncate">
                  <strong className="font-black text-slate-900 dark:text-white">
                    {questionCount} {questionCount === 1 ? 'questão' : 'questões'}
                  </strong>{' '}
                  • <span className="capitalize">{difficulty}</span> • {vestingSummary}
                </p>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={isGenerating}
                    className="flex-1 sm:flex-none px-4 py-3 rounded-xl border border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-300 text-xs sm:text-sm font-bold hover:bg-white dark:hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isGenerating || selectedVestibulares.length === 0}
                    className="flex-1 sm:flex-none px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-black shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>Gerando quiz...</span>
                      </>
                    ) : (
                      <>
                        <Zap size={16} className="text-amber-300" />
                        <span>Iniciar Quiz</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
