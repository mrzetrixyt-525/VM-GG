interface RgLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES = {
  sm: 'w-8 h-8 rounded-lg',
  md: 'w-10 h-10 rounded-xl',
  lg: 'w-12 h-12 rounded-xl',
};

export function RgLogo({ size = 'md', className = '' }: RgLogoProps) {
  return (
    <div
      className={`${SIZE_CLASSES[size]} bg-[#050507] border border-amber-500/30 shadow-[0_0_16px_rgba(245,158,11,0.16)] flex items-center justify-center overflow-hidden shrink-0 ${className}`}
    >
      <img
        src="/rg-logo.svg"
        alt="RGNODES™ Logo"
        className="w-full h-full object-contain"
        draggable={false}
      />
    </div>
  );
}
