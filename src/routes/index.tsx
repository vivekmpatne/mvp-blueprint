import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, RefreshCw, Pause, Play, Pencil, Trash2 } from "lucide-react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ParticleWave } from "@/components/nexus/ParticleWave";
import { ThemeToggle } from "@/components/nexus/ThemeToggle";
import { StatusChip, SimBadge } from "@/components/nexus/StatusChip";
import { EndpointForm } from "@/components/nexus/EndpointForm";
import { getDashboard, saveEndpoint, setEnabled, deleteEndpoint, runNow, resolveAlert } from "@/lib/nexus/nexus.functions";
import { availability, classify, failureRate, fmt, latencyStats, packetLoss, type Window } from "@/lib/nexus/metrics";
import type { EndpointInput } from "@/lib/nexus/validation";

const dashQuery = (window: Window) =>
  queryOptions({ queryKey: ["dashboard", window], queryFn: () => getDashboard({ data: { window } }), refetchInterval: 5000 });

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "NEXUS — Network Health Dashboard" },
      { name: "description", content: "Monitor ICMP, TCP and HTTP endpoints: availability, latency, packet loss and alerts." },
      { property: "og:title", content: "NEXUS — Network Health Dashboard" },
      { property: "og:description", content: "Precision endpoint monitoring with windowed availability and alerting." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dashQuery("24h")),
  component: Dashboard,
});

type Data = Awaited<ReturnType<typeof getDashboard>>;
type Ep = Data["endpoints"][number];

function Dashboard() {
  const [win, setWin] = useState<Window>("24h");
  const { data, isFetching } = useSuspenseQuery(dashQuery(win));
  const qc = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Ep | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["dashboard"] });

  const rows = useMemo(() => data.endpoints.map((ep) => {
    const ms = data.measurements.filter((m) => m.endpoint_id === ep.id);
    return { ep, ms, status: classify(ep.enabled, ms[ms.length - 1]), avail: availability(ms), lat: latencyStats(ms), loss: packetLoss(ms), fail: failureRate(ms) };
  }), [data]);

  const counts = { online: 0, offline: 0, unknown: 0, paused: 0 };
  rows.forEach((r) => counts[r.status]++);
  const allLat = latencyStats(data.measurements);
  const allLoss = packetLoss(data.measurements);
  const recent = data.measurements.slice(-240);
  const active = data.alerts.filter((a) => a.status === "active");
  const anySim = data.endpoints.some((e) => e.source_mode === "simulation");
  const selected = rows.find((r) => r.ep.id === inspect);

  const onSave = async (values: EndpointInput) => {
    try {
      await saveEndpoint({ data: { id: editing?.id ?? null, values } });
      toast.success(editing ? "Endpoint updated" : "Endpoint registered");
      setFormOpen(false); setEditing(null); refresh();
    } catch (e) { toast.error((e as Error).message); }
  };

  return (
    <div className="min-h-screen bg-background font-sans text-[13.5px] text-foreground">
      <header className="flex flex-wrap items-center gap-4 border-b border-border px-6 py-3">
        <div className="flex items-baseline gap-3">
          <span className="font-display text-lg font-semibold tracking-tight">NEXUS</span>
          <span className="label-mono">NET01 / Network health instrument</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {anySim && <SimBadge />}
          <ThemeToggle />
          <div className="flex border border-border" role="group" aria-label="Time window">
            {(["1h", "24h", "7d"] as Window[]).map((w) => (
              <button key={w} onClick={() => setWin(w)} className={`px-3 py-1 font-mono text-xs ${win === w ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>{w}</button>
            ))}
          </div>
          <span className="label-mono w-28 text-right">{isFetching ? "Syncing…" : <SyncTime iso={data.serverTime} />}</span>
          <Button size="sm" variant="outline" onClick={async () => { await runNow(); refresh(); toast("Probe cycle complete"); }}><RefreshCw className="size-3.5" />Probe now</Button>
          <Button size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="size-3.5" />Endpoint</Button>
        </div>
      </header>

      <main className="grid grid-cols-1 gap-px bg-border lg:grid-cols-12">
        <section className="bg-background p-6 lg:col-span-4">
          <h2 className="label-mono">Fleet status</h2>
          <div className="mt-4 grid grid-cols-2 gap-y-5">
            <Kpi label="Online" value={counts.online} tone="text-online" />
            <Kpi label="Offline" value={counts.offline} tone="text-offline" />
            <Kpi label="Unknown" value={counts.unknown} tone="text-unknown" />
            <Kpi label="Paused" value={counts.paused} tone="text-unknown" />
          </div>
        </section>
        <section className="bg-primary p-6 text-primary-foreground lg:col-span-3">
          <h2 className="font-mono text-[10.5px] uppercase tracking-wider opacity-70">Avg latency · {win}</h2>
          <p className="mt-3 font-mono text-4xl">{fmt(allLat.avg, 1)}<span className="ml-1 text-base opacity-70">ms</span></p>
          <p className="mt-2 font-mono text-xs opacity-70">min {fmt(allLat.min, 1)} · max {fmt(allLat.max, 1)} · successful probes only</p>
          <h2 className="mt-6 font-mono text-[10.5px] uppercase tracking-wider opacity-70">ICMP packet loss</h2>
          <p className="mt-2 font-mono text-2xl">{fmt(allLoss, 2, "%")}</p>
        </section>
        <section className="relative min-h-56 bg-surface-deep lg:col-span-5">
          <div className="absolute left-6 top-5 z-10"><h2 className="label-mono">Probe cadence · last {recent.length} checks</h2></div>
          <ParticleWave latencies={recent.filter((m) => m.latency_ms != null).map((m) => m.latency_ms!)} failures={recent.filter((m) => !m.success).length} />
        </section>

        <section className="bg-background lg:col-span-8">
          <div className="flex items-center justify-between px-6 pt-5"><h2 className="font-display text-base font-medium">Endpoints</h2><span className="label-mono">{rows.length} registered</span></div>
          <div className="overflow-x-auto">
            <table className="mt-3 w-full">
              <thead><tr className="border-y border-border text-left">{["Status", "Endpoint", "Check", `Avail ${win}`, "Avg latency", "Loss / Fail", ""].map((h) => <th key={h} className="label-mono px-4 py-2 font-normal first:pl-6">{h}</th>)}</tr></thead>
              <tbody>
                {rows.map(({ ep, status, avail, lat, loss, fail }) => (
                  <tr key={ep.id} className="cursor-pointer border-b border-border hover:bg-card" onClick={() => setInspect(ep.id)}>
                    <td className="py-3 pl-6 pr-4"><StatusChip status={status} /></td>
                    <td className="px-4 py-3"><div className="font-medium">{ep.name}</div><div className="font-mono text-xs text-muted-foreground">{ep.host}{ep.check_type === "tcp" ? `:${ep.check_target}` : ep.check_type === "http" ? ep.check_target : ""}{ep.source_mode === "simulation" && " · sim"}</div></td>
                    <td className="px-4 py-3 font-mono text-xs uppercase text-accent">{ep.check_type}</td>
                    <td className="px-4 py-3 font-mono">{fmt(avail, 2, "%")}</td>
                    <td className="px-4 py-3 font-mono">{fmt(lat.avg, 1, " ms")}</td>
                    <td className="px-4 py-3 font-mono">{ep.check_type === "icmp" ? <span title="Packet loss">{fmt(loss, 1, "%")} <span className="text-muted-foreground">loss</span></span> : <span title="Request failure rate">{fmt(fail, 1, "%")} <span className="text-muted-foreground">fail</span></span>}</td>
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1 pr-2">
                        <IconBtn label={ep.enabled ? "Pause" : "Resume"} onClick={async () => { await setEnabled({ data: { id: ep.id, enabled: !ep.enabled } }); refresh(); }}>{ep.enabled ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}</IconBtn>
                        <IconBtn label="Edit" onClick={() => { setEditing(ep); setFormOpen(true); }}><Pencil className="size-3.5" /></IconBtn>
                        <IconBtn label="Delete" onClick={async () => { if (confirm(`Delete ${ep.name}?`)) { await deleteEndpoint({ data: { id: ep.id } }); refresh(); } }}><Trash2 className="size-3.5" /></IconBtn>
                      </div>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={7} className="px-6 py-10 text-center text-muted-foreground">No endpoints yet. Register one to start probing.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-card p-6 lg:col-span-4">
          <div className="flex items-center justify-between"><h2 className="font-display text-base font-medium">Alerts</h2><span className="label-mono">{active.length} active</span></div>
          <ul className="mt-4 divide-y divide-border">
            {data.alerts.slice(0, 14).map((a) => (
              <li key={a.id} className="py-2.5">
                <div className="flex items-center gap-2">
                  <span className={`font-mono text-[10px] uppercase tracking-wider ${a.status === "resolved" ? "text-unknown" : a.severity === "critical" ? "text-offline" : "text-warn"}`}>{a.status === "resolved" ? "resolved" : a.severity}</span>
                  <span className="label-mono">{a.type.replace(/_/g, " ")}</span>
                  {a.status === "active" && <button className="ml-auto label-mono hover:text-foreground" onClick={async () => { await resolveAlert({ data: { id: a.id } }); refresh(); }}>Ack</button>}
                </div>
                <p className="mt-1 text-[13px]">{a.message}</p>
                <p className="font-mono text-[11px] text-muted-foreground">{new Date(a.created_at).toLocaleString()}{a.resolved_at && ` → ${new Date(a.resolved_at).toLocaleTimeString()}`}</p>
              </li>
            ))}
            {data.alerts.length === 0 && <li className="py-6 text-muted-foreground">No incidents recorded.</li>}
          </ul>
        </section>
      </main>

      {formOpen && <EndpointForm open={formOpen} onOpenChange={(o) => { setFormOpen(o); if (!o) setEditing(null); }} initial={editing ? { ...(editing as unknown as EndpointInput), id: editing.id } : null} onSubmit={onSave} />}

      <Sheet open={!!selected} onOpenChange={(o) => !o && setInspect(null)}>
        <SheetContent className="w-full overflow-y-auto border-border bg-card sm:max-w-2xl">
          {selected && <Inspector row={selected} win={win} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function SyncTime({ iso }: { iso: string }) {
  const [txt, setTxt] = useState("Live");
  useEffect(() => setTxt(`Sync ${new Date(iso).toLocaleTimeString()}`), [iso]);
  return <>{txt}</>;
}
function Kpi({ label, value, tone }: { label: string; value: number; tone: string }) {
  return <div><div className="label-mono">{label}</div><div className={`mt-1 font-mono text-4xl ${tone}`}>{value}</div></div>;
}
function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button aria-label={label} title={label} onClick={onClick} className="rounded-sm p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground">{children}</button>;
}

function Inspector({ row, win }: { row: { ep: Ep; ms: Data["measurements"]; avail: number | null; lat: ReturnType<typeof latencyStats>; loss: number | null; fail: number | null; status: ReturnType<typeof classify> }; win: Window }) {
  const { ep, ms } = row;
  const series = ms.map((m) => ({
    t: new Date(m.timestamp).getTime(),
    latency: m.latency_ms,
    loss: m.packets_sent ? ((m.packets_sent - (m.packets_received ?? 0)) / m.packets_sent) * 100 : null,
    fail: m.success ? 0 : 1,
  }));
  const tick = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const axis = { stroke: "var(--muted-foreground)", fontSize: 10, fontFamily: "var(--font-mono)" };
  return (
    <div className="space-y-6 px-4 pb-8">
      <SheetHeader className="px-0">
        <div className="flex items-center gap-2"><StatusChip status={row.status} />{ep.source_mode === "simulation" && <SimBadge />}</div>
        <SheetTitle className="font-display text-2xl">{ep.name}</SheetTitle>
        <p className="font-mono text-xs text-muted-foreground">{ep.check_type.toUpperCase()} · {ep.host}{ep.check_target ? ` · ${ep.check_target}` : ""} · every {ep.interval_seconds}s · timeout {ep.timeout_ms}ms{ep.source_mode === "simulation" ? ` · scenario ${ep.scenario}` : ""}</p>
      </SheetHeader>
      <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4">
        {[["Avail " + win, fmt(row.avail, 2, "%")], ["Avg latency", fmt(row.lat.avg, 1, " ms")], ["Min / Max", `${fmt(row.lat.min, 0)} / ${fmt(row.lat.max, 0)}`], [ep.check_type === "icmp" ? "Packet loss" : "Failure rate", fmt(ep.check_type === "icmp" ? row.loss : row.fail, 1, "%")]].map(([k, v]) => (
          <div key={k} className="bg-card p-3"><div className="label-mono">{k}</div><div className="mt-1 font-mono text-lg">{v}</div></div>
        ))}
      </div>
      <div>
        <h3 className="label-mono mb-2">Latency timeline (ms)</h3>
        <div className="h-48 bg-surface-deep p-2">
          <ResponsiveContainer><LineChart data={series}><CartesianGrid stroke="var(--border)" strokeDasharray="2 4" vertical={false} /><XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} tickFormatter={tick} {...axis} /><YAxis width={36} {...axis} /><Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", fontFamily: "var(--font-mono)", fontSize: 11 }} labelFormatter={(t) => new Date(Number(t)).toLocaleString()} /><Line dataKey="latency" stroke="var(--chart-1)" strokeWidth={1} dot={false} connectNulls={false} isAnimationActive={false} /></LineChart></ResponsiveContainer>
        </div>
      </div>
      <div>
        <h3 className="label-mono mb-2">{ep.check_type === "icmp" ? "Packet loss % (step)" : "Failed checks"}</h3>
        <div className="h-32 bg-surface-deep p-2">
          <ResponsiveContainer><AreaChart data={series}><XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} tickFormatter={tick} {...axis} /><YAxis width={36} {...axis} /><Area type="stepAfter" dataKey={ep.check_type === "icmp" ? "loss" : "fail"} stroke="var(--status-offline)" fill="var(--status-offline)" fillOpacity={0.2} strokeWidth={1} isAnimationActive={false} /></AreaChart></ResponsiveContainer>
        </div>
      </div>
      <div>
        <h3 className="label-mono mb-2">Raw measurements (latest 25)</h3>
        <table className="w-full font-mono text-xs">
          <thead><tr className="border-b border-border text-left text-muted-foreground"><th className="py-1.5 font-normal">Time</th><th className="font-normal">Result</th><th className="font-normal">Latency</th>{ep.check_type === "icmp" && <th className="font-normal">Sent/Recv</th>}<th className="font-normal">Error</th><th className="font-normal">Src</th></tr></thead>
          <tbody>{ms.slice(-25).reverse().map((m) => (
            <tr key={m.timestamp} className="border-b border-border/60"><td className="py-1.5">{new Date(m.timestamp).toLocaleTimeString()}</td><td className={m.success ? "text-online" : "text-offline"}>{m.success ? "OK" : "FAIL"}</td><td>{m.latency_ms == null ? "—" : `${m.latency_ms.toFixed(1)}ms`}</td>{ep.check_type === "icmp" && <td>{m.packets_sent}/{m.packets_received}</td>}<td>{m.error_code ?? ""}</td><td>{m.source_mode === "simulation" ? "SIM" : "LIVE"}</td></tr>
          ))}</tbody>
        </table>
        {ms.length === 0 && <p className="py-4 text-muted-foreground">No checks in this window — availability is N/A.</p>}
      </div>
    </div>
  );
}
