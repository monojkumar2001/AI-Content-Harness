export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading-state" role="status">
      {label}
    </div>
  );
}
