export function EmptyPanel({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-border-dashed bg-surface px-6 py-10 text-center text-text-2">
      {children}
    </div>
  );
}
