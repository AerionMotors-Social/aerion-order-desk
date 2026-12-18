export function CmfSwatch({ hex }: { hex?: string | null }) {
  const color = hex && /^#[\da-f]{6}$/i.test(hex) ? hex : undefined;
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3 shrink-0 rounded-full border border-text-3"
      style={{ backgroundColor: color }}
    />
  );
}
