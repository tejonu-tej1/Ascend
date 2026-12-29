import React from 'react';

interface AscendLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

/**
 * Refined double upward chevron mark inspired by the user's brand reference,
 * with a soft violet inner glow and crisp white outer contours.
 */
export const AscendLogo: React.FC<AscendLogoProps> = ({
  size = 30,
  showWordmark = true,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        {/* Soft ambient violet glow */}
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full blur-md opacity-75"
          style={{
            background:
              'radial-gradient(circle, rgba(139, 92, 246, 0.72) 0%, rgba(99, 102, 241, 0.22) 55%, rgba(0,0,0,0) 78%)',
          }}
        />
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label="Ascend logo mark"
          className="relative z-10"
        >
          <defs>
            <linearGradient id="ascendOuterGrad" x1="32" y1="8" x2="32" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#E4E0FF" />
            </linearGradient>
            <linearGradient id="ascendInnerGrad" x1="32" y1="30" x2="32" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#DDD6FE" />
              <stop offset="100%" stopColor="#8B5CF6" />
            </linearGradient>
            <filter id="ascendVioletGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.6" result="blur" />
              <feColorMatrix
                type="matrix"
                values="0 0 0 0 0.545  0 0 0 0 0.361  0 0 0 0 0.965  0 0 0 0.85 0"
                result="violet"
              />
              <feMerge>
                <feMergeNode in="violet" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Outer swept upward chevron */}
          <path
            d="M32 7C26.5 20.5 19.5 31 8 42.5L11.2 44.6C21.2 35.4 27.6 26.8 32 18.8C36.4 26.8 42.8 35.4 52.8 44.6L56 42.5C44.5 31 37.5 20.5 32 7Z"
            fill="url(#ascendOuterGrad)"
            filter="url(#ascendVioletGlow)"
          />

          {/* Inner echoed chevron */}
          <path
            d="M32 30.5C28.2 39 22.8 45.8 14.8 53L17.4 54.6C24.2 48.6 28.9 43 32 37.8C35.1 43 39.8 48.6 46.6 54.6L49.2 53C41.2 45.8 35.8 39 32 30.5Z"
            fill="url(#ascendInnerGrad)"
          />
        </svg>
      </div>

      {showWordmark && (
        <span className="text-[21px] font-bold tracking-[-0.02em] text-white leading-none">
          Ascend
        </span>
      )}
    </div>
  );
};
