import React, { useRef, useState, useEffect } from 'react';

interface TiltVestibularCardProps {
  children: React.ReactNode;
  className?: string;
  isActive?: boolean;
}

/**
 * TiltVestibularCard
 * - 3D Tilt for Gabarita Vestibular cards
 * - Max 6° tilt on X and Y axis based on relative cursor position
 * - Perspective 950px
 * - Subtle localized glare and soft dynamic shadow
 * - Smooth return to center on mouseleave or blur
 * - Isolated layer to avoid conflict with existing framer-motion animations
 * - Pointer-events: none on glare layer (no interference with clicks, hitbox, or keyboard focus)
 * - Only enabled for fine pointer devices (disabled on touch and prefers-reduced-motion)
 */
export const TiltVestibularCard: React.FC<TiltVestibularCardProps> = ({
  children,
  className = '',
  isActive = false,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const glareRef = useRef<HTMLDivElement>(null);
  const [canTilt, setCanTilt] = useState(false);

  useEffect(() => {
    const isFine = window.matchMedia('(pointer: fine)').matches;
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || isCoarse;

    setCanTilt(isFine && !isTouch && !isReduced);
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canTilt || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const width = rect.width;
    const height = rect.height;

    // Calculate rotation between -6deg and +6deg
    const xPct = x / width;
    const yPct = y / height;
    const rotX = -((yPct - 0.5) * 12).toFixed(2);
    const rotY = (((xPct - 0.5) * 12)).toFixed(2);

    cardRef.current.style.transform = `perspective(950px) rotateX(${rotX}deg) rotateY(${rotY}deg) scale3d(1.008, 1.008, 1.008)`;
    cardRef.current.style.transition = 'transform 0.08s ease-out, box-shadow 0.08s ease-out';
    cardRef.current.style.boxShadow = `${-Number(rotY) * 1.5}px ${Number(rotX) * 1.5}px 24px -4px rgba(0, 0, 0, 0.45)`;

    if (glareRef.current) {
      glareRef.current.style.opacity = '1';
      glareRef.current.style.background = `radial-gradient(circle 280px at ${x}px ${y}px, rgba(255, 255, 255, 0.08), rgba(56, 189, 248, 0.04) 40%, transparent 80%)`;
    }
  };

  const handleReset = () => {
    if (!cardRef.current) return;
    cardRef.current.style.transform = 'perspective(950px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
    cardRef.current.style.transition = 'transform 0.5s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.5s ease';
    cardRef.current.style.boxShadow = '';

    if (glareRef.current) {
      glareRef.current.style.opacity = '0';
      glareRef.current.style.transition = 'opacity 0.4s ease';
    }
  };

  return (
    <div style={{ perspective: '950px' }} className="h-full">
      <div
        ref={cardRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleReset}
        onBlur={handleReset}
        className={`relative h-full rounded-2xl will-change-transform ${className}`}
        style={{ transformStyle: 'preserve-3d' }}
      >
        {children}

        {/* Localized subtle glare layer with pointer-events: none */}
        <div
          ref={glareRef}
          aria-hidden="true"
          className="absolute inset-0 rounded-2xl pointer-events-none opacity-0 transition-opacity duration-300 z-20 overflow-hidden"
        />
      </div>
    </div>
  );
};

export default TiltVestibularCard;
