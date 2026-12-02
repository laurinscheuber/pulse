export function PulseLogo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient
          id="pulse-mark-bg"
          x1="64"
          y1="32"
          x2="448"
          y2="480"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#18181b" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
        <linearGradient
          id="pulse-mark-wave"
          x1="76"
          y1="256"
          x2="436"
          y2="256"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#0284c7" />
          <stop offset="50%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>
      </defs>
      <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#pulse-mark-bg)" />
      <rect
        x="20"
        y="20"
        width="472"
        height="472"
        rx="108"
        stroke="#27272a"
        strokeWidth="12"
      />
      <path
        d="M84 264 H158 L194 148 L244 374 L298 188 L334 264 H406"
        stroke="url(#pulse-mark-wave)"
        strokeWidth="38"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="408" cy="264" r="32" fill="#10b981" fillOpacity="0.25" />
      <circle cx="408" cy="264" r="18" fill="#34d399" />
    </svg>
  );
}
