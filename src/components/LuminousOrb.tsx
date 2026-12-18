import React from 'react';

export interface LuminousOrbProps {
  size?: 'sm' | 'md' | 'lg';
  isProcessing?: boolean;
  className?: string;
  label?: string;
}

export const LuminousOrb: React.FC<LuminousOrbProps> = ({
  size = 'md',
  isProcessing = true,
  className = '',
  label,
}) => {
  const pixelSize = size === 'sm' ? 32 : size === 'lg' ? 96 : 48;
  const animState = isProcessing ? 'running' : 'paused';

  return (
    <div
      className={`relative inline-flex flex-col items-center justify-center select-none ${className}`}
      style={{ width: pixelSize, height: pixelSize }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 120 120"
        width={pixelSize}
        height={pixelSize}
        className="overflow-visible"
      >
        <defs>
          {/* Radial Gradient for Core Glow */}
          <radialGradient id="orbCoreGrad" cx="42%" cy="40%" r="58%">
            <stop offset="0%" stopColor="#c4b5fd" />
            <stop offset="25%" stopColor="#818cf8" />
            <stop offset="65%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#1e3a8a" />
          </radialGradient>

          {/* Radial Gradient for Atmosphere Halo */}
          <radialGradient id="orbAtmosphere" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.45" />
            <stop offset="60%" stopColor="#3b82f6" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0" />
          </radialGradient>

          {/* Ring 1 Gradient */}
          <linearGradient id="orbRingGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.85" />
            <stop offset="50%" stopColor="#a78bfa" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.9" />
          </linearGradient>

          {/* Ring 2 Gradient */}
          <linearGradient id="orbRingGrad2" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#c084fc" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#6366f1" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#93c5fd" stopOpacity="0.85" />
          </linearGradient>

          {/* Ring 3 Gradient */}
          <linearGradient id="orbRingGrad3" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#818cf8" stopOpacity="0.8" />
            <stop offset="50%" stopColor="#38bdf8" stopOpacity="0.2" />
            <stop offset="100%" stopColor="#e879f9" stopOpacity="0.8" />
          </linearGradient>

          {/* Glow Filter */}
          <filter id="orbGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        <style>{`
          @keyframes orbCorePulse {
            0%, 100% {
              transform: scale(1);
              opacity: 0.92;
            }
            50% {
              transform: scale(1.08);
              opacity: 1;
            }
          }

          @keyframes orbRingSpin1 {
            from {
              transform: rotate(0deg);
            }
            to {
              transform: rotate(360deg);
            }
          }

          @keyframes orbRingSpin2 {
            from {
              transform: rotate(0deg);
            }
            to {
              transform: rotate(-360deg);
            }
          }

          @keyframes orbRingSpin3 {
            from {
              transform: rotate(0deg);
            }
            to {
              transform: rotate(360deg);
            }
          }

          .orb-core-pulse {
            transform-origin: 60px 60px;
            animation: orbCorePulse 3.4s ease-in-out infinite alternate;
            animation-play-state: ${animState};
          }

          .orb-ring-group-1 {
            transform-origin: 60px 60px;
            animation: orbRingSpin1 7.2s linear infinite;
            animation-play-state: ${animState};
          }

          .orb-ring-group-2 {
            transform-origin: 60px 60px;
            animation: orbRingSpin2 9.5s linear infinite;
            animation-play-state: ${animState};
          }

          .orb-ring-group-3 {
            transform-origin: 60px 60px;
            animation: orbRingSpin3 12.8s linear infinite;
            animation-play-state: ${animState};
          }

          @media (prefers-reduced-motion: reduce) {
            .orb-core-pulse,
            .orb-ring-group-1,
            .orb-ring-group-2,
            .orb-ring-group-3 {
              animation: none !important;
            }
          }
        `}</style>

        {/* Outer Atmosphere Glow */}
        <circle cx="60" cy="60" r="48" fill="url(#orbAtmosphere)" />

        {/* Orbital Ring 3 (Deep Tilt) & Satellite */}
        <g className="orb-ring-group-3">
          <ellipse
            cx="60"
            cy="60"
            rx="46"
            ry="13"
            transform="rotate(-55 60 60)"
            fill="none"
            stroke="url(#orbRingGrad3)"
            strokeWidth={size === 'sm' ? '1.5' : '1.3'}
            strokeDasharray={size === 'sm' ? 'none' : '4 3'}
          />
          {/* Satellite on Ring 3 */}
          <g transform="rotate(-55 60 60)">
            <circle
              cx="106"
              cy="60"
              r={size === 'sm' ? 2 : 3}
              fill="#c084fc"
              filter="url(#orbGlow)"
            />
            <circle cx="106" cy="60" r={size === 'sm' ? 1 : 1.5} fill="#ffffff" />
          </g>
        </g>

        {/* Orbital Ring 2 (Counter-tilted) & Satellite */}
        <g className="orb-ring-group-2">
          <ellipse
            cx="60"
            cy="60"
            rx="50"
            ry="16"
            transform="rotate(40 60 60)"
            fill="none"
            stroke="url(#orbRingGrad2)"
            strokeWidth={size === 'sm' ? '1.6' : '1.5'}
          />
          {/* Satellite on Ring 2 */}
          <g transform="rotate(40 60 60)">
            <circle
              cx="110"
              cy="60"
              r={size === 'sm' ? 2.2 : 3.6}
              fill="#60a5fa"
              filter="url(#orbGlow)"
            />
            <circle cx="110" cy="60" r={size === 'sm' ? 1.2 : 1.8} fill="#ffffff" />
          </g>
        </g>

        {/* Central Luminous Core with Pulse and Internal Reflection */}
        <g className="orb-core-pulse">
          {/* Glow layer */}
          <circle
            cx="60"
            cy="60"
            r={size === 'sm' ? 15 : 23}
            fill="#6366f1"
            opacity="0.4"
            filter="url(#orbGlow)"
          />
          {/* Main sphere */}
          <circle
            cx="60"
            cy="60"
            r={size === 'sm' ? 13 : 21}
            fill="url(#orbCoreGrad)"
          />
          {/* 3D Glass Specular Highlight */}
          <ellipse
            cx="54"
            cy="53"
            rx={size === 'sm' ? 5 : 8}
            ry={size === 'sm' ? 3 : 5}
            transform="rotate(-25 54 53)"
            fill="#ffffff"
            opacity="0.55"
          />
        </g>

        {/* Orbital Ring 1 (Foreground Tilt) & Satellite */}
        <g className="orb-ring-group-1">
          <ellipse
            cx="60"
            cy="60"
            rx="52"
            ry="18"
            transform="rotate(-20 60 60)"
            fill="none"
            stroke="url(#orbRingGrad1)"
            strokeWidth={size === 'sm' ? '1.7' : '1.6'}
          />
          {/* Satellite on Ring 1 */}
          <g transform="rotate(-20 60 60)">
            <circle
              cx="112"
              cy="60"
              r={size === 'sm' ? 2.5 : 4}
              fill="#38bdf8"
              filter="url(#orbGlow)"
            />
            <circle cx="112" cy="60" r={size === 'sm' ? 1.2 : 2} fill="#ffffff" />
          </g>
        </g>
      </svg>

      {label && (
        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1">
          {label}
        </span>
      )}
    </div>
  );
};

export default LuminousOrb;
