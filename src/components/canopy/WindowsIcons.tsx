export function WindowsFolderFallback({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className + " shrink-0 select-none"} aria-hidden="true">
      <path
        d="M3 8.5A2.5 2.5 0 0 1 5.5 6h6.1c.66 0 1.3.26 1.77.73L15.14 8.5H26.5A2.5 2.5 0 0 1 29 11v13.5a2.5 2.5 0 0 1-2.5 2.5h-21A2.5 2.5 0 0 1 3 24.5v-16Z"
        fill="#E6B422"
      />
      <path
        d="M3 12.2A1.7 1.7 0 0 1 4.7 10.5h22.6a1.7 1.7 0 0 1 1.7 1.7v12.3a2.5 2.5 0 0 1-2.5 2.5h-21A2.5 2.5 0 0 1 3 24.5V12.2Z"
        fill="#F9D55C"
      />
      <rect x="3" y="10.5" width="26" height="1.2" fill="#FDE68A" opacity="0.7" />
    </svg>
  );
}

export function WindowsFileFallback({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className + " shrink-0 select-none"} aria-hidden="true">
      <path
        d="M6.5 4.5A1.5 1.5 0 0 1 8 3h11.5L26 9.5v18a1.5 1.5 0 0 1-1.5 1.5H8a1.5 1.5 0 0 1-1.5-1.5v-23Z"
        fill="#F8FAFC"
        stroke="#CBD5E1"
        strokeWidth="1.2"
      />
      <path d="M19.5 3v5a1.5 1.5 0 0 0 1.5 1.5h5L19.5 3Z" fill="#E2E8F0" />
    </svg>
  );
}

export function WindowsAppFallback({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className + " shrink-0 select-none"} aria-hidden="true">
      <rect x="5" y="6" width="22" height="20" rx="2.5" fill="#F1F5F9" fillOpacity="0.16" stroke="#CBD5E1" strokeOpacity="0.55" strokeWidth="1.3" />
      <path d="M5 10.5h22" stroke="#CBD5E1" strokeOpacity="0.45" strokeWidth="1.2" />
    </svg>
  );
}
