/** Theme-aware Sentinel brand shield mark using current accent token. */
export function SentinelMark({
  className = "h-8 w-auto shrink-0 text-accent",
}: {
  className?: string;
}) {
  return (
    <svg
      width={30}
      height={32}
      viewBox="0 0 100 108"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M50 4L94 25V53L80 46V33L50 18L18 34V52L86 81C81 91 67 100 50 104C31 99 16 86 11 71L24 76C29 85 39 91 50 94C62 91 70 86 73 82L10 56V26L50 4Z"
        fill="currentColor"
      />
      <path
        d="M42 40L85 60L75 73L31 52L42 40Z"
        fill="currentColor"
        opacity="0.88"
      />
      <circle cx="50" cy="30" r="6" fill="currentColor" />
    </svg>
  );
}

/** Theme-aware Sentinel brand shield + wordmark using current accent & fg tokens. */
export default function SentinelBrand() {
  return (
    <span className="inline-flex shrink-0 items-center gap-2.5 text-xl font-extrabold tracking-tight text-fg">
      <SentinelMark />
      <span>Sentinel</span>
    </span>
  );
}
