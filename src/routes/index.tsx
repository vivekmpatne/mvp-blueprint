import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, RefreshCw, Pause, Play, Pencil, Trash2, Search, X, Download, ChevronDown } from "lucide-react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ParticleWave } from "@/components/nexus/ParticleWave";
import { ThemeToggle } from "@/components/nexus/ThemeToggle";
import { StatusChip, SimBadge } from "@/components/nexus/StatusChip";
import { EndpointForm } from "@/components/nexus/EndpointForm";
import { getDashboard, saveEndpoint, setEnabled, deleteEndpoint, runNow, resolveAlert } from "@/lib/nexus/nexus.functions";
import { availability, classify, downtimeInWindow, failureRate, fmt, formatDuration, latencyStats, packetLoss, type CheckType, type Window } from "@/lib/nexus/metrics";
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
type Alert = Data["alerts"][number];

function Dashboard() {
  const [win, setWin] = useState<Window>("24h");
  const { data, isFetching } = useSuspenseQuery(dashQuery(win));
  const qc = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Ep | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [protocol, setProtocol] = useState<CheckType | "all">("all");
  const [issuesOnly, setIssuesOnly] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["dashboard"] });

  const rows = useMemo(() => data.endpoints.map((ep) => {
    const ms = data.measurements.filter((m) => m.endpoint_id === ep.id);
    const status = classify(ep.enabled, ms[ms.length - 1]);
    const firing = data.alerts.some((alert) => alert.endpoint_id === ep.id && alert.type === "connectivity" && alert.status === "active");
    return { ep, ms, status, firing, issues: status === "offline" || firing, avail: availability(ms), lat: latencyStats(ms), loss: packetLoss(ms), fail: failureRate(ms) };
  }), [data]);

  const counts = { online: 0, offline: 0, unknown: 0, paused: 0 };
  rows.forEach((r) => counts[r.status]++);
  const allLat = latencyStats(data.measurements);
  const allLoss = packetLoss(data.measurements);
  const recent = data.measurements.slice(-240);
  const active = data.alerts.filter((a) => a.status === "active");
  const anySim = data.endpoints.some((e) => e.source_mode === "simulation");
  const selected = rows.find((r) => r.ep.id === inspect);
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filteredRows = rows
    .filter(({ ep, issues }) =>
      (!normalizedSearch || `${ep.name} ${ep.host} ${ep.check_target ?? ""}`.toLocaleLowerCase().includes(normalizedSearch)) &&
      (protocol === "all" || ep.check_type === protocol) &&
      (!issuesOnly || issues),
    )
    .sort((a, b) => Number(b.issues) - Number(a.issues));
  const hasFilters = Boolean(normalizedSearch) || protocol !== "all" || issuesOnly;
  const clearFilters = () => { setSearch(""); setProtocol("all"); setIssuesOnly(false); };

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
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5"><h2 className="font-display text-base font-medium">Endpoints</h2><span className="label-mono">{filteredRows.length} / {rows.length} registered</span></div>
          <div className="flex flex-wrap items-center gap-3 px-6 pt-4">
            <label className="relative min-w-48 flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or target" aria-label="Search endpoints by name or target" className="h-8 rounded-sm pl-8 font-mono text-xs" />
            </label>
            <div className="flex border border-border" role="group" aria-label="Filter by protocol">
              {(["all", "icmp", "tcp", "http"] as const).map((value) => (
                <button key={value} type="button" aria-pressed={protocol === value} onClick={() => setProtocol(value)} className={`px-2.5 py-1 font-mono text-[10px] uppercase ${protocol === value ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{value}</button>
              ))}
            </div>
            <div className="flex border border-border" role="group" aria-label="Filter by status">
              {([false, true] as const).map((value) => (
                <button key={String(value)} type="button" aria-pressed={issuesOnly === value} onClick={() => setIssuesOnly(value)} className={`px-2.5 py-1 font-mono text-[10px] ${issuesOnly === value ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{value ? "Issues only" : "All"}</button>
              ))}
            </div>
            {hasFilters && <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground hover:text-foreground"><X className="size-3" />Clear filters</button>}
          </div>
          <div className="overflow-x-auto">
            <table className="mt-3 w-full">
              <thead><tr className="border-y border-border text-left">{["Status", "Endpoint", "Check", `Avail ${win}`, "Avg latency", "Loss / Fail", ""].map((h) => <th key={h} className="label-mono px-4 py-2 font-normal first:pl-6">{h}</th>)}</tr></thead>
              <tbody>
                {filteredRows.map(({ ep, status, avail, lat, loss, fail }) => (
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
                {filteredRows.length === 0 && <tr><td colSpan={7} className="px-6 py-10 text-center font-mono text-xs text-muted-foreground">{rows.length === 0 ? "No endpoints yet. Register one to start probing." : hasFilters ? <><span>No endpoints match filter query</span><button type="button" onClick={clearFilters} className="ml-3 underline underline-offset-2 hover:text-foreground">Clear filters</button></> : "No endpoints to display."}</td></tr>}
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
          {selected && <Inspector row={selected} win={win} alerts={data.alerts} />}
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

function downloadTelemetry(ep: Ep, measurements: Data["measurements"], win: Window, format: "csv" | "json") {
  const headers = ["timestamp", "protocol", "latency_ms", "status", "error_code", "packet_loss_pct"];
  const csvValue = (value: unknown) => {
    const text = value == null ? "" : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const content = format === "json"
    ? JSON.stringify(measurements, null, 2)
    : [headers.join(","), ...measurements.map((measurement) => {
        const packetLoss = measurement.check_type === "icmp" && measurement.packets_sent
          ? ((measurement.packets_sent - (measurement.packets_received ?? 0)) / measurement.packets_sent) * 100
          : null;
        return [measurement.timestamp, measurement.check_type, measurement.latency_ms, measurement.success ? "success" : "failed", measurement.error_code, packetLoss].map(csvValue).join(",");
      })].join("\r\n");
  const slug = ep.name.toLocaleLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "endpoint";
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const blob = new Blob([content], { type: format === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `nexus-${slug}-${win}-${timestamp}.${format}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function incidentCause(alert: Alert, measurements: Data["measurements"], endTime: number, timeoutMs: number) {
  const failure = measurements.find((measurement) => !measurement.success && Date.parse(measurement.timestamp) >= Date.parse(alert.created_at) && Date.parse(measurement.timestamp) <= endTime);
  const code = failure?.error_code;
  if (code === "TIMEOUT") return `Timeout after ${timeoutMs}ms`;
  if (code === "CONNECTION_REFUSED") return "Connection refused";
  if (code === "HTTP_5XX") return "HTTP server error (5xx)";
  if (code === "HTTP_4XX") return "HTTP client error (4xx)";
  if (code === "DNS_FAILURE") return "DNS resolution failed";
  if (code) return code.replaceAll("_", " ").toLocaleLowerCase();
  return alert.message;
}

function Inspector({ row, win, alerts }: { row: { ep: Ep; ms: Data["measurements"]; avail: number | null; lat: ReturnType<typeof latencyStats>; loss: number | null; fail: number | null; status: ReturnType<typeof classify> }; win: Window; alerts: Data["alerts"] }) {
  const { ep, ms } = row;
  const now = Date.now();
  const windowStart = now - { "1h": 3600e3, "24h": 86400e3, "7d": 7 * 86400e3 }[win];
  const downtimeMs = downtimeInWindow(ms, windowStart, now, ep.interval_seconds * 1000);
  const slaTone = row.avail == null ? "text-muted-foreground" : row.avail >= 99.9 ? "text-online" : row.avail >= 99 ? "text-warn" : "text-offline";
  const slaBar = row.avail == null ? "bg-muted" : row.avail >= 99.9 ? "bg-online" : row.avail >= 99 ? "bg-warn" : "bg-offline";
  const outages = alerts
    .filter((alert) => alert.endpoint_id === ep.id && alert.type === "connectivity")
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 10);
  const exportMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline"><Download className="size-3.5" />Export Telemetry<ChevronDown className="size-3" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => downloadTelemetry(ep, ms, win, "csv")}>Download CSV</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => downloadTelemetry(ep, ms, win, "json")}>Download JSON</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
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
        <div className="flex flex-wrap items-start justify-between gap-3">{exportMenu}<span className="label-mono">{ms.length} records Â· {win}</span></div>
        <div className="flex items-center gap-2"><StatusChip status={row.status} />{ep.source_mode === "simulation" && <SimBadge />}</div>
        <SheetTitle className="font-display text-2xl">{ep.name}</SheetTitle>
        <p className="font-mono text-xs text-muted-foreground">{ep.check_type.toUpperCase()} · {ep.host}{ep.check_target ? ` · ${ep.check_target}` : ""} · every {ep.interval_seconds}s · timeout {ep.timeout_ms}ms{ep.source_mode === "simulation" ? ` · scenario ${ep.scenario}` : ""}</p>
      </SheetHeader>
      <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4">
        {[["Avail " + win, fmt(row.avail, 2, "%")], ["Avg latency", fmt(row.lat.avg, 1, " ms")], ["Min / Max", `${fmt(row.lat.min, 0)} / ${fmt(row.lat.max, 0)}`], [ep.check_type === "icmp" ? "Packet loss" : "Failure rate", fmt(ep.check_type === "icmp" ? row.loss : row.fail, 1, "%")]].map(([k, v]) => (
          <div key={k} className="bg-card p-3"><div className="label-mono">{k}</div><div className="mt-1 font-mono text-lg">{v}</div></div>
        ))}
      </div>
      <section className="border border-border bg-background p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="label-mono">Service level · {win}</h3>
            <p className={`mt-1 font-mono text-2xl ${slaTone}`}>{fmt(row.avail, 3, "%")} <span className="text-xs text-muted-foreground">uptime · 99.9% target</span></p>
          </div>
          <div className="text-right"><div className="label-mono">Estimated downtime</div><div className="mt-1 font-mono">{formatDuration(downtimeMs)}</div></div>
        </div>
        <div className="relative mt-3 h-2 overflow-visible bg-secondary" role="img" aria-label={`Uptime ${fmt(row.avail, 3, "%")}; target 99.9 percent`}>
          <div className={`h-full ${slaBar}`} style={{ width: `${Math.max(0, Math.min(100, row.avail ?? 0))}%` }} />
          <div className="absolute -top-1 h-4 border-l border-foreground/70" style={{ left: "99.9%" }} title="99.9% SLA target" />
        </div>
        <p className="mt-2 font-mono text-[10px] text-muted-foreground">Downtime is estimated from failed probe intervals and capped at one probe interval after the latest failure.</p>
      </section>
      <section>
        <div className="mb-2 flex items-center justify-between"><h3 className="label-mono">Outage history</h3><span className="label-mono">{outages.length} incidents</span></div>
        {outages.length ? <ul className="divide-y divide-border border-y border-border">
          {outages.map((alert) => {
            const started = Date.parse(alert.created_at);
            const resolvedAt = alert.resolved_at ? Date.parse(alert.resolved_at) : null;
            const recoveredAt = ms.find((measurement) => measurement.success && Date.parse(measurement.timestamp) >= started && (!resolvedAt || Date.parse(measurement.timestamp) <= resolvedAt));
            const ended = Math.min(resolvedAt ?? now, recoveredAt ? Date.parse(recoveredAt.timestamp) : Number.POSITIVE_INFINITY);
            const duration = Math.max(0, ended - started);
            return <li key={alert.id} className="grid gap-1 py-3 sm:grid-cols-[1fr_auto]">
              <div><p className="font-mono text-xs">{new Date(alert.created_at).toLocaleString()}</p><p className="mt-1 text-xs text-muted-foreground">{incidentCause(alert, ms, ended, ep.timeout_ms)}</p></div>
              <div className="font-mono text-xs sm:text-right"><span className={alert.status === "active" && !recoveredAt ? "text-offline" : "text-muted-foreground"}>{alert.status === "active" && !recoveredAt ? "Ongoing" : formatDuration(duration)}</span><p className="mt-1 text-[10px] text-muted-foreground">{alert.status === "active" && !recoveredAt ? "open" : `resolved ${new Date(ended).toLocaleString()}`}</p></div>
            </li>;
          })}
        </ul> : <p className="border-y border-border py-4 font-mono text-xs text-muted-foreground">No connectivity incidents recorded.</p>}
      </section>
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
