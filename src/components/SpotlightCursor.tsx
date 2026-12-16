import React, { useEffect, useRef, useState } from 'react';

/**
 * Gabarita - Spotlight Cursor Overlay
 * - Radial soft halo in brand highlight (blue/sky), radius ~240px
 * - Follows pointer with gentle inertia smoothing via requestAnimationFrame
 * - Fades out on mouseleave
 * - Preserves native cursor
 * - Overlay pointer-events: none, z-index behind modals
 * - Disabled on touch, prefers-reduced-motion, and light mode
 * - Real-time reaction to theme toggles via MutationObserver
 * - Zero React re-renders on mousemove
 */
export const SpotlightCursor: React.FC = () => {
  const spotlightRef = useRef<HTMLDivElement>(null);
  const [isEnabled, setIsEnabled] = useState(false);

  useEffect(() => {
    // 1. Check if device supports fine pointer (mouse/trackpad) and not reduced motion
    const hasFinePointer = window.matchMedia('(pointer: fine)').matches;
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || isCoarse;

    if (!hasFinePointer || isTouch || prefersReducedMotion) {
      setIsEnabled(false);
      return;
    }

    // 2. Check site dark mode (real dark mode of the app)
    const checkIsDarkMode = () => {
      const root = document.documentElement;
      const hasDarkClass = root.classList.contains('dark');
      const hasLightClass = root.classList.contains('light');
      const dataTheme = root.getAttribute('data-theme');
      
      if (hasLightClass || dataTheme === 'light') return false;
      if (hasDarkClass || dataTheme === 'dark') return true;
      // Default to dark since Gabarita landing is intrinsically dark
      return true;
    };

    setIsEnabled(checkIsDarkMode());

    // 3. React in real time to theme changes
    const observer = new MutationObserver(() => {
      setIsEnabled(checkIsDarkMode());
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'theme' || e.key === 'vestibular-theme') {
        setIsEnabled(checkIsDarkMode());
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      observer.disconnect();
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useEffect(() => {
    if (!isEnabled) return;

    let targetX = -500;
    let targetY = -500;
    let currentX = -500;
    let currentY = -500;
    let isVisible = false;
    let rafId: number | null = null;

    const onMouseMove = (e: MouseEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
      if (!isVisible) {
        isVisible = true;
        if (spotlightRef.current) {
          spotlightRef.current.style.opacity = '1';
        }
      }
    };

    const onMouseLeave = () => {
      isVisible = false;
      if (spotlightRef.current) {
        spotlightRef.current.style.opacity = '0';
      }
    };

    const onMouseEnter = (e: MouseEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
      isVisible = true;
      if (spotlightRef.current) {
        spotlightRef.current.style.opacity = '1';
      }
    };

    const loop = () => {
      // Gentle smoothing (inertia / lerp)
      currentX += (targetX - currentX) * 0.16;
      currentY += (targetY - currentY) * 0.16;

      if (spotlightRef.current) {
        // Shift by radius (240px) to center the 480px halo
        spotlightRef.current.style.transform = `translate3d(${currentX - 240}px, ${currentY - 240}px, 0)`;
      }

      rafId = requestAnimationFrame(loop);
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeave);
    document.addEventListener('mouseenter', onMouseEnter);
    rafId = requestAnimationFrame(loop);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseleave', onMouseLeave);
      document.removeEventListener('mouseenter', onMouseEnter);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isEnabled]);

  if (!isEnabled) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-10 overflow-hidden"
    >
      <div
        ref={spotlightRef}
        className="absolute top-0 left-0 w-[480px] h-[480px] rounded-full pointer-events-none transition-opacity duration-300 ease-out opacity-0 will-change-transform"
        style={{
          background:
            'radial-gradient(circle 240px at center, rgba(37, 99, 235, 0.16) 0%, rgba(56, 189, 248, 0.08) 38%, rgba(99, 102, 241, 0.02) 62%, transparent 74%)',
          filter: 'blur(16px)',
        }}
      />
    </div>
  );
};
