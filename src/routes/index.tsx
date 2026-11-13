import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Plus, RefreshCw, Pause, Play, Pencil, Trash2, Search, X, Download, ChevronDown } from "lucide-react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ParticleWave } from "@/components/nexus/ParticleWave";
import { ThemeToggle } from "@/components/nexus/ThemeToggle";
import { AlertRulesDialog } from "@/components/nexus/AlertRulesDialog";
import { StatusChip, SimBadge } from "@/components/nexus/StatusChip";
import { EndpointForm } from "@/components/nexus/EndpointForm";
import { NetworkTopology } from "@/components/nexus/NetworkTopology";
import { RcaAssistantDrawer } from "@/components/nexus/RcaAssistantDrawer";
import { buildTopologyGraph } from "@/lib/nexus/topology";
import { getDashboard, saveEndpoint, setEnabled, deleteEndpoint, runNow, resolveAlert, seedSyntheticFleet } from "@/lib/nexus/nexus.functions";
import { availability, classify, downtimeInWindow, failureRate, fmt, formatDuration, latencyStats, packetLoss, type CheckType, type Window } from "@/lib/nexus/metrics";
import type { EndpointInput } from "@/lib/nexus/validation";
import {
  acknowledgeAlert,
  DEFAULT_ALERT_RULES,
  evaluateSmartAlerts,
  formatMetric,
  readAlertAcknowledgements,
  readAlertRules,
  readSmartAlerts,
  resolveAlert as resolveSmartAlert,
  writeAlertAcknowledgements,
  writeAlertRules,
  writeSmartAlerts,
  type AlertAcknowledgements,
  type AlertLifecycle,
  type AlertRule,
  type SmartAlert,
  type SmartEndpoint,
  type SmartSeverity,
} from "@/lib/nexus/smartAlerts";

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
type AlertRow = {
  id: string;
  source: "smart" | "system";
  endpoint_id: string;
  endpoint_name: string;
  endpoint_host: string;
  title: string;
  message: string;
  severity: SmartSeverity;
  status: "active" | "acknowledged" | "resolved";
  lifecycle: AlertLifecycle;
  created_at: string;
  resolved_at: string | null;
  smart?: SmartAlert;
  system?: Data["alerts"][number];
  acknowledged_at?: string | null;
  acknowledged_by?: string | null;
};
type Alert = Data["alerts"][number];

function Dashboard() {
  const [viewMode, setViewMode] = useState<"list" | "topology">("list");
  const [rcaTarget, setRcaTarget] = useState<string | null>(null);
  const [focusedTopologyNode, setFocusedTopologyNode] = useState<string | null>(null);
  const [win, setWin] = useState<Window>("24h");
  const { data, isFetching } = useSuspenseQuery(dashQuery(win));
  const qc = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Ep | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [protocol, setProtocol] = useState<CheckType | "all">("all");
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [rules, setRules] = useState<AlertRule[]>(DEFAULT_ALERT_RULES);
  const [smartAlerts, setSmartAlerts] = useState<SmartAlert[]>([]);
  const [acknowledgements, setAcknowledgements] = useState<AlertAcknowledgements>({});
  const [smartStateReady, setSmartStateReady] = useState(false);
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);
  const smartAlertsRef = useRef<SmartAlert[]>([]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["dashboard"] });
  const navigateToTopology = (endpointId?: string, nodeId?: string) => { setViewMode("topology"); setFocusedTopologyNode(nodeId ?? endpointId ?? null); setSelectedAlertId(null); setInspect(null); };

  useEffect(() => {
    const storedRules = readAlertRules();
    const storedAlerts = readSmartAlerts();
    smartAlertsRef.current = storedAlerts;
    setRules(storedRules);
    setSmartAlerts(storedAlerts);
    setAcknowledgements(readAlertAcknowledgements());
    try {
      writeAlertRules(storedRules);
    } catch (error) {
      console.warn("Could not persist default alert rules", error);
    }
    setSmartStateReady(true);
  }, []);

  useEffect(() => {
    if (!smartStateReady) return;
    const evaluated = evaluateSmartAlerts(
      rules,
      data.endpoints as SmartEndpoint[],
      data.measurements,
      smartAlertsRef.current,
      new Date(),
    );
    smartAlertsRef.current = evaluated;
    setSmartAlerts(evaluated);
    try {
      writeSmartAlerts(evaluated);
    } catch (error) {
      console.warn("Could not persist smart alert history", error);
    }
  }, [smartStateReady, rules, data.endpoints, data.measurements]);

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

  const activeUnreachableRules = new Set(smartAlerts
    .filter((alert) => alert.status !== "resolved" && alert.ruleId.startsWith("rule:default-unreachable:"))
    .map((alert) => alert.endpoint_id));
  const systemAlertRows: AlertRow[] = data.alerts
    .filter((alert) => !(alert.type === "connectivity" && activeUnreachableRules.has(alert.endpoint_id)))
    .map((alert) => {
      const endpoint = data.endpoints.find((item) => item.id === alert.endpoint_id);
      const ack = acknowledgements[alert.id];
      const status = alert.status === "resolved" ? "resolved" : ack ? "acknowledged" : "active";
      return {
        id: alert.id,
        source: "system",
        endpoint_id: alert.endpoint_id,
        endpoint_name: endpoint?.name ?? "Unknown endpoint",
        endpoint_host: endpoint?.host ?? "",
        title: alert.type.replaceAll("_", " "),
        message: alert.message,
        severity: alert.severity === "critical" ? "Critical" : alert.severity === "warning" ? "Medium" : "Info",
        status,
        lifecycle: status,
        created_at: alert.created_at,
        resolved_at: alert.resolved_at,
        system: alert,
        acknowledged_at: ack?.acknowledged_at ?? null,
        acknowledged_by: ack?.acknowledged_by ?? null,
      };
    });
  const smartAlertRows: AlertRow[] = smartAlerts.map((alert) => ({
    id: alert.id,
    source: "smart",
    endpoint_id: alert.endpoint_id,
    endpoint_name: alert.endpoint_name,
    endpoint_host: alert.endpoint_host,
    title: alert.title,
    message: alert.message,
    severity: alert.severity,
    status: alert.status,
    lifecycle: alert.lifecycle,
    created_at: alert.created_at,
    resolved_at: alert.resolved_at,
    smart: alert,
    acknowledged_at: alert.acknowledged_at,
    acknowledged_by: alert.acknowledged_by,
  }));
  const alertRows = [...smartAlertRows, ...systemAlertRows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const activeSmartCount = alertRows.filter((alert) => alert.status === "active").length;
  const acknowledgedCount = alertRows.filter((alert) => alert.status === "acknowledged").length;
  const criticalHighCount = alertRows.filter((alert) => alert.status !== "resolved" && (alert.severity === "Critical" || alert.severity === "High")).length;
  const selectedAlert = alertRows.find((alert) => alert.id === selectedAlertId) ?? null;
  const selectedAlertMeasurements = selectedAlert
    ? data.measurements
      .filter((measurement) => measurement.endpoint_id === selectedAlert.endpoint_id)
      .slice()
      .sort((a, b) => Math.abs(Date.parse(a.timestamp) - Date.parse(selectedAlert.created_at)) - Math.abs(Date.parse(b.timestamp) - Date.parse(selectedAlert.created_at)))
      .slice(0, 10)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
    : [];
  const selectedAlertTimeline = selectedAlert?.smart?.transitions ?? (selectedAlert ? [
    { state: "active" as AlertLifecycle, at: selectedAlert.created_at },
    ...(selectedAlert.acknowledged_at ? [{ state: "acknowledged" as AlertLifecycle, at: selectedAlert.acknowledged_at, by: selectedAlert.acknowledged_by ?? "Local user" }] : []),
    ...(selectedAlert.resolved_at ? [{ state: "resolved" as AlertLifecycle, at: selectedAlert.resolved_at }] : []),
  ] : []);

  const updateRules = (next: AlertRule[]) => {
    setRules(next);
    try { writeAlertRules(next); } catch (error) { toast.error(`Could not save alert rules: ${(error as Error).message}`); }
  };
  const updateSmartAlerts = (next: SmartAlert[]) => {
    smartAlertsRef.current = next;
    setSmartAlerts(next);
    try { writeSmartAlerts(next); } catch (error) { toast.error(`Could not save alert history: ${(error as Error).message}`); }
  };
  const updateAcknowledgements = (next: AlertAcknowledgements) => {
    setAcknowledgements(next);
    try { writeAlertAcknowledgements(next); } catch (error) { toast.error(`Could not save acknowledgement: ${(error as Error).message}`); }
  };
  const acknowledgeRow = (alert: AlertRow) => {
    if (alert.status !== "active") return;
    if (alert.smart) {
      updateSmartAlerts(smartAlerts.map((item) => item.id === alert.id ? acknowledgeAlert(item, new Date(), "Local user") : item));
    } else {
      updateAcknowledgements({ ...acknowledgements, [alert.id]: { acknowledged_at: new Date().toISOString(), acknowledged_by: "Local user" } });
    }
  };
  const resolveRow = async (alert: AlertRow) => {
    if (alert.smart) {
      updateSmartAlerts(smartAlerts.map((item) => item.id === alert.id ? resolveSmartAlert(item) : item));
      return;
    }
    try {
      await resolveAlert({ data: { id: alert.id } });
      refresh();
    } catch (error) {
      toast.error(`Could not resolve alert: ${(error as Error).message}`);
    }
  };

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
          <span className="bg-gradient-to-r from-primary via-accent to-primary bg-clip-text font-display text-lg font-semibold tracking-tight text-transparent">NEXUS</span>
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
          <Button size="sm" variant="outline" onClick={async () => { try { toast.info("Seeding synthetic endpoints and historical telemetry..."); const result = await seedSyntheticFleet(); await qc.invalidateQueries({ queryKey: ["dashboard"] }); toast.success(`Fleet ready: ${result.total} endpoints`); } catch (error) { toast.error((error as Error).message); } }}>⚡ Seed Fleet (50+)</Button>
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
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5"><div className="flex items-center gap-3"><h2 className="font-display text-base font-medium">Endpoints</h2><div className="flex items-center gap-1 rounded-md border border-border bg-muted/60 p-1" role="group" aria-label="View mode">{(["list", "topology"] as const).map((mode) => <button key={mode} type="button" aria-pressed={viewMode === mode} onClick={() => setViewMode(mode)} className={`flex items-center gap-1.5 rounded px-3 py-1.5 font-mono text-xs uppercase tracking-wide transition-colors ${viewMode === mode ? "bg-primary font-semibold text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-background/50 hover:text-foreground"}`}>{mode === "list" ? "▤ Endpoints List" : "◎ Topology Map"}{mode === "topology" && <span className="rounded bg-secondary px-1.5 text-[9px] text-foreground">LIVE</span>}</button>)}</div></div><span className="label-mono">{filteredRows.length} / {rows.length} registered</span></div>
          {viewMode === "topology" ? <div className="p-4"><NetworkTopology endpoints={data.endpoints} measurements={data.measurements} alerts={alertRows.map((a) => ({ id: a.id, endpoint_id: a.endpoint_id, title: a.title, severity: a.severity.toLowerCase(), status: a.status, message: a.message, source: a.source }))} onSelectEndpoint={setInspect} selectedNodeId={focusedTopologyNode} onSelectNode={setFocusedTopologyNode} onAcknowledge={(item) => { const row = alertRows.find((a) => a.id === item.id); if (row) acknowledgeRow(row); }} onInvestigateRca={(nodeId, endpointId) => setRcaTarget(endpointId ?? nodeId)} /></div> : <>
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
          </>}
        </section>

        <section className="bg-card p-6 lg:col-span-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-base font-medium">Alerts</h2><AlertRulesDialog rules={rules} endpoints={data.endpoints as SmartEndpoint[]} onChange={updateRules} /></div>
          <div className="mt-4 grid grid-cols-3 gap-3 border-y border-border py-3">
            <div><div className="label-mono">Active</div><div className="mt-1 font-mono text-xl">{activeSmartCount}</div></div>
            <div><div className="label-mono">Critical / High</div><div className="mt-1 font-mono text-xl text-offline">{criticalHighCount}</div></div>
            <div><div className="label-mono">Acknowledged</div><div className="mt-1 font-mono text-xl">{acknowledgedCount}</div></div>
          </div>
          <ul className="mt-2 max-h-[36rem] divide-y divide-border overflow-y-auto">
            {alertRows.slice(0, 30).map((alert) => (
              <li key={`${alert.source}:${alert.id}`} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className={`font-mono text-[9px] uppercase ${severityClass(alert.severity)}`}>{alert.severity}</Badge>
                  <Badge variant="outline" className={`font-mono text-[9px] uppercase ${lifecycleClass(alert.lifecycle)}`}>{alert.lifecycle}</Badge>
                  <span className="label-mono">{alert.endpoint_name}</span>
                  {alert.status !== "resolved" && <span className="ml-auto font-mono text-[10px] text-muted-foreground">{formatDuration(Date.now() - Date.parse(alert.created_at))}</span>}
                </div>
                <button type="button" onClick={() => setSelectedAlertId(alert.id)} className="mt-1 block w-full text-left">
                  <span className="font-display text-sm font-medium">{alert.title}</span>
                  <span className="mt-0.5 block line-clamp-2 text-xs text-muted-foreground">{alert.message}</span>
                  {alert.smart?.measured != null && alert.smart.operator && alert.smart.threshold != null && alert.smart.metric !== "instability" && <span className="mt-1 block font-mono text-[10px] text-muted-foreground">Measured {formatMetric(alert.smart.metric, alert.smart.measured)} · threshold {formatMetric(alert.smart.metric, alert.smart.threshold)}</span>}
                </button>
                <div className="mt-2 flex items-center gap-3">
                  <span className="font-mono text-[10px] text-muted-foreground">{new Date(alert.created_at).toLocaleString()}</span>
                  <button type="button" onClick={() => setSelectedAlertId(alert.id)} className="ml-auto label-mono hover:text-foreground">Details</button>
                  <button type="button" onClick={() => navigateToTopology(alert.endpoint_id)} className="label-mono text-muted-foreground hover:text-foreground">Topology</button>
                  {alert.status === "active" && <button type="button" onClick={() => setRcaTarget(alert.endpoint_id)} className="label-mono text-primary hover:text-foreground">Investigate</button>}
                  {alert.status === "active" && <button type="button" onClick={() => acknowledgeRow(alert)} className="label-mono text-primary hover:text-foreground">Acknowledge</button>}
                  {alert.status !== "resolved" && <button type="button" onClick={() => void resolveRow(alert)} className="label-mono text-muted-foreground hover:text-foreground">Resolve</button>}
                </div>
              </li>
            ))}
            {alertRows.length === 0 && <li className="py-6 text-center font-mono text-xs text-muted-foreground">No alerts recorded.</li>}
          </ul>
        </section>
      </main>

      {formOpen && <EndpointForm open={formOpen} onOpenChange={(o) => { setFormOpen(o); if (!o) setEditing(null); }} initial={editing ? { ...(editing as unknown as EndpointInput), id: editing.id } : null} onSubmit={onSave} />}

      <Sheet open={!!selected} onOpenChange={(o) => !o && setInspect(null)}>
        <SheetContent className="w-full overflow-y-auto border-border bg-card sm:max-w-2xl">
          {selected && <Inspector row={selected} win={win} alerts={data.alerts} onNavigateTopology={navigateToTopology} onInvestigateRca={(id) => { setRcaTarget(id); setInspect(null); }} />}
        </SheetContent>
      </Sheet>

      <Sheet open={!!selectedAlert} onOpenChange={(o) => !o && setSelectedAlertId(null)}>
        <SheetContent className="w-full overflow-y-auto border-border bg-card sm:max-w-xl">
          {selectedAlert && <div className="space-y-6 px-4 pb-8">
            <SheetHeader className="px-0">
              <div className="flex flex-wrap items-center gap-2"><Badge variant="outline" className={`font-mono text-[10px] uppercase ${severityClass(selectedAlert.severity)}`}>{selectedAlert.severity}</Badge><Badge variant="outline" className={`font-mono text-[10px] uppercase ${lifecycleClass(selectedAlert.lifecycle)}`}>{selectedAlert.lifecycle}</Badge></div>
              <SheetTitle className="font-display text-2xl">{selectedAlert.title}</SheetTitle>
              <p className="font-mono text-xs text-muted-foreground">{selectedAlert.endpoint_name} · {selectedAlert.endpoint_host}</p>
            </SheetHeader>
            <section className="border border-border bg-background p-4">
              <h3 className="label-mono">Incident context</h3>
              <p className="mt-2 text-sm">{selectedAlert.message}</p>
              <p className="mt-3 font-mono text-xs text-muted-foreground">Triggered {new Date(selectedAlert.created_at).toLocaleString()}{selectedAlert.resolved_at && ` · resolved ${new Date(selectedAlert.resolved_at).toLocaleString()}`}</p>
              {selectedAlert.smart?.measured != null && selectedAlert.smart.operator && selectedAlert.smart.threshold != null && selectedAlert.smart.metric !== "instability" && <p className="mt-2 font-mono text-xs">Measured {formatMetric(selectedAlert.smart.metric, selectedAlert.smart.measured)} {selectedAlert.smart.operator} {formatMetric(selectedAlert.smart.metric, selectedAlert.smart.threshold)}</p>}
            </section>
            <section>
              <h3 className="label-mono mb-2">Lifecycle timeline</h3>
              <ol className="space-y-2 border-l border-border pl-4">
                {selectedAlertTimeline.map((transition, index) => <li key={`${transition.state}:${transition.at}:${index}`} className="relative"><span className="absolute -left-[1.33rem] top-1 size-2 rounded-full bg-primary" /><span className="font-mono text-xs capitalize">{transition.state}</span><span className="ml-2 font-mono text-[10px] text-muted-foreground">{new Date(transition.at).toLocaleString()}{transition.by ? ` · ${transition.by}` : ""}</span></li>)}
              </ol>
            </section>
            <section>
              <h3 className="label-mono mb-2">Probe history near event</h3>
              {selectedAlertMeasurements.length ? <div className="overflow-x-auto border-y border-border"><table className="w-full font-mono text-[10px]"><thead><tr className="border-b border-border text-left text-muted-foreground"><th className="py-2 pr-3 font-normal">Time</th><th className="pr-3 font-normal">State</th><th className="pr-3 font-normal">Latency</th><th className="font-normal">Error</th></tr></thead><tbody>{selectedAlertMeasurements.map((measurement) => <tr key={`${selectedAlert.id}:${measurement.timestamp}`} className="border-b border-border/60"><td className="py-2 pr-3">{new Date(measurement.timestamp).toLocaleTimeString()}</td><td className={measurement.success ? "pr-3 text-online" : "pr-3 text-offline"}>{measurement.success ? "OK" : "FAIL"}</td><td className="pr-3">{measurement.latency_ms == null ? "—" : `${measurement.latency_ms.toFixed(1)}ms`}</td><td>{measurement.error_code ?? ""}</td></tr>)}</tbody></table></div> : <p className="font-mono text-xs text-muted-foreground">No recent measurements in the selected dashboard window.</p>}
            </section>
            <div className="flex flex-wrap gap-2">
              {selectedAlert.status === "active" && <Button size="sm" variant="outline" onClick={() => acknowledgeRow(selectedAlert)}>Acknowledge</Button>}
              {selectedAlert.status !== "resolved" && <Button size="sm" variant="outline" onClick={() => void resolveRow(selectedAlert)}>Resolve</Button>}
              <Button size="sm" variant="outline" onClick={() => navigateToTopology(selectedAlert.endpoint_id)}>View in Topology</Button>
              <Button size="sm" onClick={() => setRcaTarget(selectedAlert.endpoint_id)}>Investigate with RCA</Button>
            </div>
          </div>}
        </SheetContent>
      </Sheet>
      <RcaAssistantDrawer open={!!rcaTarget} onClose={() => setRcaTarget(null)} target={rcaTarget} endpoints={data.endpoints} measurements={data.measurements} alerts={alertRows.map((a) => ({ id: a.id, endpoint_id: a.endpoint_id, title: a.title, severity: a.severity.toLowerCase(), status: a.status, message: a.message, source: a.source }))} topologyGraph={buildTopologyGraph(data.endpoints, data.measurements, alertRows.map((a) => ({ id: a.id, endpoint_id: a.endpoint_id, title: a.title, severity: a.severity.toLowerCase(), status: a.status, message: a.message, source: a.source })))} onInspect={(id) => { setRcaTarget(null); setInspect(id); }} onTopology={() => setViewMode("topology")} />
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

function severityClass(severity: SmartSeverity) {
  if (severity === "Critical") return "border-offline/40 text-offline";
  if (severity === "High") return "border-warn/50 text-warn";
  if (severity === "Medium") return "border-accent/60 text-accent";
  if (severity === "Low") return "border-border text-muted-foreground";
  return "border-primary/40 text-primary";
}

function lifecycleClass(lifecycle: AlertLifecycle) {
  if (lifecycle === "resolved") return "border-border text-muted-foreground";
  if (lifecycle === "acknowledged") return "border-warn/50 text-warn";
  if (lifecycle === "reopened") return "border-primary/40 text-primary";
  return "border-offline/40 text-offline";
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

function Inspector({ row, win, alerts, onNavigateTopology, onInvestigateRca }: { row: { ep: Ep; ms: Data["measurements"]; avail: number | null; lat: ReturnType<typeof latencyStats>; loss: number | null; fail: number | null; status: ReturnType<typeof classify> }; win: Window; alerts: Data["alerts"]; onNavigateTopology?: (id: string) => void; onInvestigateRca?: (id: string) => void }) {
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
        <div className="flex flex-wrap items-start justify-between gap-3">{exportMenu}<Button size="sm" variant="outline" onClick={() => onNavigateTopology?.(ep.id)}>View in Topology</Button><Button size="sm" variant="outline" onClick={() => onInvestigateRca?.(ep.id)}>Investigate with RCA</Button><span className="label-mono">{ms.length} records · {win}</span></div>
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
