import { useId } from 'react';

export function PulseLogo({ className = 'h-7 w-7' }: { className?: string }) {
  const rawId = useId();
  const gradId = `pulse-mark-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="36"
          y1="256"
          x2="476"
          y2="256"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="var(--accent-sky, #38bdf8)" />
          <stop offset="100%" stopColor="var(--accent-harmony, #2dd4bf)" />
        </linearGradient>
      </defs>
      <path
        d="M44 266 H134 L184 116 L248 396 L314 168 L358 266 H468"
        stroke={`url(#${gradId})`}
        strokeWidth="46"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
