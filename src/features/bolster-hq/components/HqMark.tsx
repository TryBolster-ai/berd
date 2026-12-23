/** Bolster's mark, to be put on its yellow. */
export function HqMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <path
        fill="#1c1a1b"
        d="M61 10h383v258H330v234H61zm89 82v349h83V170h131V92z"
      />
    </svg>
  );
}
