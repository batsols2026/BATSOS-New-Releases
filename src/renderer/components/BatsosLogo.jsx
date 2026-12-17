import React from 'react';

/**
 * Stylised BATSOS logo mark — a geometric "B" inside a rounded square.
 * Use size prop to control dimensions (width = height = size).
 */
export function BatsosLogoMark({ size = 40, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <defs>
        <linearGradient id="bg-grad" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%"   stopColor="#4f46e5" />
          <stop offset="100%" stopColor="#3730a3" />
        </linearGradient>
      </defs>

      {/* Rounded square background */}
      <rect width="40" height="40" rx="10" fill="url(#bg-grad)" />

      {/* Geometric "B" — vertical bar + two bumps */}
      {/* Vertical stroke */}
      <rect x="10" y="9" width="5" height="22" rx="2" fill="white" />

      {/* Top horizontal */}
      <rect x="10" y="9" width="13" height="4.5" rx="1.5" fill="white" />

      {/* Middle horizontal */}
      <rect x="10" y="18.5" width="13" height="4" rx="1.5" fill="white" />

      {/* Bottom horizontal */}
      <rect x="10" y="27" width="14" height="4.5" rx="1.5" fill="white" />

      {/* Top bump (right semicircle) */}
      <path d="M23 9 Q32 9 32 15 Q32 21 23 21" strokeWidth="4.5" stroke="white" fill="none" strokeLinecap="round" />

      {/* Bottom bump (right semicircle, slightly larger) */}
      <path d="M24 18.5 Q34 18.5 34 26 Q34 31.5 24 31.5" strokeWidth="4.5" stroke="white" fill="none" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Full BATSOS wordmark - logo mark + "BATSOS" text.
 * variant: 'horizontal' | 'stacked'
 */
export function BatsosWordmark({ size = 'md', variant = 'horizontal', className = '' }) {
  const sizes = {
    sm:  { mark: 28, title: 'text-sm',  sub: 'text-[9px]'  },
    md:  { mark: 36, title: 'text-lg',  sub: 'text-[10px]' },
    lg:  { mark: 48, title: 'text-2xl', sub: 'text-xs'     },
    xl:  { mark: 64, title: 'text-3xl', sub: 'text-sm'     },
  };
  const s = sizes[size] || sizes.md;

  if (variant === 'stacked') {
    return (
      <div className={`flex flex-col items-center gap-3 ${className}`}>
        <BatsosLogoMark size={s.mark * 1.5} />
        <div className="text-center">
          <span className={`block font-black text-white tracking-widest uppercase ${s.title}`}>BATSOS</span>
          <span className={`block text-indigo-400 font-bold uppercase tracking-[0.2em] ${s.sub}`}>Shop Operating System</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <BatsosLogoMark size={s.mark} />
      <div>
        <span className={`block font-black text-white tracking-widest uppercase leading-tight ${s.title}`}>BATSOS</span>
        <span className={`block text-indigo-400 font-bold uppercase tracking-[0.18em] ${s.sub}`}>Shop Operating System</span>
      </div>
    </div>
  );
}
