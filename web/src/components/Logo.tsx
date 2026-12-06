// Echo mark: a dot with two fading rings, like a sound that keeps returning.
export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <rect width="32" height="32" rx="8" fill="#18181b" />
      <circle cx="16" cy="16" r="3.2" fill="#fff" />
      <circle cx="16" cy="16" r="7.5" fill="none" stroke="#a5b4fc" strokeWidth="1.6" />
      <circle cx="16" cy="16" r="11.5" fill="none" stroke="#6366f1" strokeWidth="1.2" opacity="0.6" />
    </svg>
  );
}
