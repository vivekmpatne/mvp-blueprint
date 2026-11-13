import type { Status } from "@/lib/nexus/metrics";
const map: Record<Status, string> = {
  online: "text-online border-online/40",
  offline: "text-offline border-offline/40",
  unknown: "text-unknown border-unknown/40",
  paused: "text-unknown border-unknown/40",
};
export function StatusChip({ status }: { status: Status }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-wider ${map[status]}`}>
      <span className="size-1.5 bg-current" aria-hidden />
      {status}
    </span>
  );
}
export function SimBadge() {
  return <span className="rounded-sm border border-warn/50 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-warn">Simulated data</span>;
}
