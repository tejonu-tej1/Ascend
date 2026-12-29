import React from 'react';

interface AscendLogoProps {
  size?: number;
  showWordmark?: boolean;
  className?: string;
}

export const AscendLogo: React.FC<AscendLogoProps> = ({
  size = 36,
  showWordmark = true,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <img
        src="/ascend-logo.png"
        alt="Ascend logo"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-lg object-cover ring-1 ring-white/15 shadow-sm"
      />

      {showWordmark && (
        <span className="text-[21px] font-bold tracking-[-0.02em] text-white leading-none">
          Ascend
        </span>
      )}
    </div>
  );
};
