interface LivsyLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<LivsyLogoProps['size']>, string> = {
  sm: 'w-7 h-7 rounded-md',
  md: 'w-9 h-9 rounded-lg',
  lg: 'w-11 h-11 rounded-xl',
};

export function LivsyLogo({ size = 'md', className = '' }: LivsyLogoProps) {
  return (
    <span
      className={`inline-flex items-center justify-center overflow-hidden bg-black border border-black/15 shadow-xs shrink-0 ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src="/assets/aistudio/WhatsApp_Image_2026-12-25_at_18.14.05_31b50aa8.jpeg"
        alt="Livsy logo"
        className="w-full h-full object-cover object-center scale-[2.15] select-none pointer-events-none"
      />
    </span>
  );
}
