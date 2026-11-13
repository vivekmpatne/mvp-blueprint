import { useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { endpointInput, type EndpointInput } from "@/lib/nexus/validation";

const defaults: EndpointInput = { name: "", host: "", check_type: "http", check_target: "/", interval_seconds: 60, timeout_ms: 2000, source_mode: "live", scenario: "steady", latency_threshold_ms: 250, loss_threshold_pct: 20 };

export function EndpointForm({ open, onOpenChange, initial, onSubmit }: {
  open: boolean; onOpenChange: (o: boolean) => void; initial: (EndpointInput & { id?: string }) | null;
  onSubmit: (v: EndpointInput) => Promise<void>;
}) {
  const [v, setV] = useState<EndpointInput>(initial ?? defaults);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof EndpointInput>(k: K, val: EndpointInput[K]) => setV((p) => ({ ...p, [k]: val }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = endpointInput.safeParse({ ...v, check_target: v.check_type === "icmp" ? null : v.check_target || null });
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({}); setBusy(true);
    try { await onSubmit(r.data); } finally { setBusy(false); }
  };
  const F = ({ k, label, children }: { k: string; label: string; children: React.ReactNode }) => (
    <div className="space-y-1.5"><Label className="label-mono">{label}</Label>{children}{errors[k] && <p className="text-xs text-offline">{errors[k]}</p>}</div>
  );
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto border-border bg-card sm:max-w-md">
        <SheetHeader><SheetTitle className="font-display">{initial?.id ? "Edit endpoint" : "Register endpoint"}</SheetTitle></SheetHeader>
        <form onSubmit={submit} className="mt-6 space-y-4 px-4 pb-6">
          {F({ k: "name", label: "Name", children: <Input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="Edge Gateway Frankfurt" /> })}
          {F({ k: "host", label: "Host (FQDN or IP)", children: <Input className="font-mono" value={v.host} onChange={(e) => set("host", e.target.value)} placeholder="api.example.com" /> })}
          <div className="grid grid-cols-2 gap-3">
            {F({ k: "check_type", label: "Check", children: (
              <Select value={v.check_type} onValueChange={(x) => { set("check_type", x as EndpointInput["check_type"]); set("check_target", x === "tcp" ? "443" : x === "http" ? "/" : null); if (x === "icmp") set("source_mode", "simulation"); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="icmp">ICMP ping</SelectItem><SelectItem value="tcp">TCP port</SelectItem><SelectItem value="http">HTTP status</SelectItem></SelectContent>
              </Select>) })}
            {v.check_type !== "icmp" && F({ k: "check_target", label: v.check_type === "tcp" ? "Port" : "Path", children: <Input className="font-mono" value={v.check_target ?? ""} onChange={(e) => set("check_target", e.target.value)} /> })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {F({ k: "interval_seconds", label: "Interval (s, 5–300)", children: <Input type="number" className="font-mono" value={v.interval_seconds} onChange={(e) => set("interval_seconds", Number(e.target.value))} /> })}
            {F({ k: "timeout_ms", label: "Timeout (ms)", children: <Input type="number" className="font-mono" value={v.timeout_ms} onChange={(e) => set("timeout_ms", Number(e.target.value))} /> })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {F({ k: "source_mode", label: "Data source", children: (
              <Select value={v.source_mode} onValueChange={(x) => set("source_mode", x as EndpointInput["source_mode"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="live">Live probe</SelectItem><SelectItem value="simulation">Simulation</SelectItem></SelectContent>
              </Select>) })}
            {v.source_mode === "simulation" && F({ k: "scenario", label: "Scenario", children: (
              <Select value={v.scenario} onValueChange={(x) => set("scenario", x as EndpointInput["scenario"])}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="steady">Steady state</SelectItem><SelectItem value="latency_spike">Latency spike</SelectItem><SelectItem value="packet_drop">Packet drop</SelectItem><SelectItem value="outage">Complete outage</SelectItem></SelectContent>
              </Select>) })}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {F({ k: "latency_threshold_ms", label: "Latency alert (ms)", children: <Input type="number" className="font-mono" value={v.latency_threshold_ms} onChange={(e) => set("latency_threshold_ms", Number(e.target.value))} /> })}
            {v.check_type === "icmp" && F({ k: "loss_threshold_pct", label: "Loss alert (%)", children: <Input type="number" className="font-mono" value={v.loss_threshold_pct} onChange={(e) => set("loss_threshold_pct", Number(e.target.value))} /> })}
          </div>
          <Button type="submit" disabled={busy} className="w-full">{busy ? "Saving…" : "Save endpoint"}</Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
