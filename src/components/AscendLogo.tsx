import { useState } from 'react';

interface AscendLogoProps {
  size?: number;
  logoUrl?: string | null;
  className?: string;
}

/**
 * Renders the exact supplied Ascend upward-arrow logo without modification
 * whenever provided via Settings -> Brand Identity or /assets/ascend-logo.{svg,png}.
 * Falls back to a minimal neutral upward-arrow mark until the supplied file is uploaded.
 */
export function AscendLogo({ size = 28, logoUrl, className = '' }: AscendLogoProps) {
  const [failedStatic, setFailedStatic] = useState(false);

  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt="ASCEND"
        width={size}
        height={size}
        className={`object-contain select-none ${className}`}
        draggable={false}
      />
    );
  }

  if (!failedStatic) {
    return (
      <img
        src="/assets/ascend-logo.png"
        alt="ASCEND"
        width={size}
        height={size}
        onError={() => setFailedStatic(true)}
        className={`object-contain select-none ${className}`}
        draggable={false}
      />
    );
  }

  // Minimal unmodified geometric upward-arrow placeholder until the user supplies the official asset
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="ASCEND"
    >
      <path
        d="M16 4L27 25H21.2L16 14.6L10.8 25H5L16 4Z"
        fill="url(#ascend-arrow-grad)"
      />
      <path d="M16 18.2L19.4 25H12.6L16 18.2Z" fill="#06b6d4" fillOpacity="0.9" />
      <defs>
        <linearGradient id="ascend-arrow-grad" x1="16" y1="4" x2="16" y2="25" gradientUnits="userSpaceOnUse">
          <stop stopColor="#a78bfa" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
    </svg>
  );
}
