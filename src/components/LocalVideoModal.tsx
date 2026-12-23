import { useEffect } from 'react';
import { X, Clock, GraduationCap, CheckCircle2 } from 'lucide-react';

interface LocalVideoModalProps {
  title: string;
  materia: string;
  vestibular: string;
  duracao: string;
  descricao?: string;
  videoSrc: string;
  poster?: string;
  onClose: () => void;
  onCompleted?: () => void;
}

export default function LocalVideoModal({
  title,
  materia,
  vestibular,
  duracao,
  descricao,
  videoSrc,
  poster,
  onClose,
  onCompleted,
}: LocalVideoModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="local-video-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl max-h-[94vh] bg-[#0B101A] border border-white/10 rounded-3xl shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 sm:px-7 border-b border-white/10 bg-[#101624] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30 uppercase tracking-wider">
                {vestibular}
              </span>
              <span className="inline-flex items-center gap-1 text-slate-300">
                <GraduationCap size={13} className="text-blue-400" />
                {materia}
              </span>
              <span className="inline-flex items-center gap-1 text-slate-400">
                <Clock size={12} />
                {duracao}
              </span>
            </div>
            <h2
              id="local-video-modal-title"
              className="text-base sm:text-xl font-black text-white tracking-tight truncate"
            >
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar vídeo-aula"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Video Player */}
        <div className="relative bg-black flex-1 min-h-0 flex items-center justify-center">
          <video
            src={videoSrc}
            poster={poster}
            controls
            autoPlay
            playsInline
            preload="metadata"
            onEnded={() => onCompleted?.()}
            className="w-full max-h-[68vh] object-contain bg-black outline-none"
          >
            Seu navegador não suporta a reprodução de vídeo.
          </video>
        </div>

        {/* Footer */}
        <div className="px-5 py-4 sm:px-7 border-t border-white/10 bg-[#101624] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
          {descricao ? (
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
              {descricao}
            </p>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => {
              onCompleted?.();
              onClose();
            }}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shadow-lg shadow-blue-600/25 transition-colors cursor-pointer shrink-0"
          >
            <CheckCircle2 size={16} />
            <span>Concluir Aula</span>
          </button>
        </div>
      </div>
    </div>
  );
}
