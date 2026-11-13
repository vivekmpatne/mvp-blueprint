import { useState, type FormEvent } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type {
  AlertMetric,
  AlertOperator,
  AlertRule,
  SmartEndpoint,
  SmartSeverity,
} from "@/lib/nexus/smartAlerts";

type RuleDraft = Omit<AlertRule, "threshold" | "consecutiveProbes"> & {
  threshold: string;
  consecutiveProbes: string;
};

function blankRule(): RuleDraft {
  return {
    id: crypto.randomUUID(),
    name: "",
    endpointId: "all",
    metric: "latency_ms",
    operator: ">",
    threshold: "150",
    consecutiveProbes: "2",
    severity: "Medium",
    enabled: true,
  };
}

const severities: SmartSeverity[] = ["Critical", "High", "Medium", "Low", "Info"];
const metrics: Array<{ value: AlertMetric; label: string }> = [
  { value: "availability", label: "Availability (%)" },
  { value: "latency_ms", label: "Latency (ms)" },
  { value: "packet_loss_pct", label: "Packet loss (%)" },
  { value: "tcp_failure", label: "TCP failure (%)" },
];

export function AlertRulesDialog({
  rules,
  endpoints,
  onChange,
}: {
  rules: AlertRule[];
  endpoints: SmartEndpoint[];
  onChange: (rules: AlertRule[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const edit = (rule: AlertRule) => {
    setDraft({
      ...rule,
      threshold: String(rule.threshold),
      consecutiveProbes: String(rule.consecutiveProbes),
    });
    setError("");
  };
  const update = <K extends keyof RuleDraft>(key: K, value: RuleDraft[K]) => {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
    setError("");
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    const threshold = Number(draft.threshold);
    const consecutiveProbes = Number(draft.consecutiveProbes);
    if (!draft.name.trim()) {
      setError("Add a rule name.");
      return;
    }
    if (!Number.isFinite(threshold)) {
      setError("Enter a valid threshold.");
      return;
    }
    if (!Number.isInteger(consecutiveProbes) || consecutiveProbes < 1 || consecutiveProbes > 100) {
      setError("Consecutive probes must be between 1 and 100.");
      return;
    }
    const nextRule: AlertRule = { ...draft, name: draft.name.trim(), threshold, consecutiveProbes };
    onChange(
      rules.some((item) => item.id === nextRule.id)
        ? rules.map((item) => (item.id === nextRule.id ? nextRule : item))
        : [...rules, nextRule],
    );
    setDraft(null);
  };

  const visibleRules = rules.filter((rule) =>
    `${rule.name} ${rule.metric}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Alert rules{" "}
        <span className="font-mono text-[10px]">
          {rules.filter((rule) => rule.enabled).length} on
        </span>
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setDraft(null);
            setError("");
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto border-border bg-background">
          <DialogHeader>
            <DialogTitle className="font-display">Alert rules</DialogTitle>
            <DialogDescription className="font-mono text-xs">
              Rules and their incident history are stored in this browser and evaluated against
              recent probe data.
            </DialogDescription>
          </DialogHeader>
          <label className="block">
            <span className="sr-only">Search rules</span>
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search alert rules"
              className="h-8 font-mono text-xs"
            />
          </label>
          <ul className="divide-y divide-border border-y border-border">
            {visibleRules.map((rule) => (
              <li key={rule.id} className="flex flex-wrap items-center gap-3 py-3">
                <Switch
                  checked={rule.enabled}
                  onCheckedChange={(enabled) =>
                    onChange(
                      rules.map((item) => (item.id === rule.id ? { ...item, enabled } : item)),
                    )
                  }
                  aria-label={`${rule.enabled ? "Disable" : "Enable"} ${rule.name}`}
                />
                <button
                  type="button"
                  onClick={() => edit(rule)}
                  className="min-w-0 flex-1 text-left"
                >
                  <span className="block truncate font-medium">{rule.name}</span>
                  <span className="label-mono">
                    {rule.metric} {rule.operator} {rule.threshold} · {rule.consecutiveProbes} probes
                    · {rule.severity}
                  </span>
                </button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Delete ${rule.name}`}
                  onClick={() => onChange(rules.filter((item) => item.id !== rule.id))}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </li>
            ))}
            {visibleRules.length === 0 && (
              <li className="py-5 text-center font-mono text-xs text-muted-foreground">
                No alert rules match.
              </li>
            )}
          </ul>

          {draft ? (
            <form onSubmit={save} className="space-y-4 border border-border bg-card p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm">
                  {rules.some((rule) => rule.id === draft.id) ? "Edit rule" : "New rule"}
                </h3>
                <button
                  type="button"
                  aria-label="Close rule form"
                  onClick={() => setDraft(null)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="label-mono">Rule name</span>
                  <Input
                    autoFocus
                    maxLength={100}
                    required
                    value={draft.name}
                    onChange={(event) => update("name", event.target.value)}
                    placeholder="Sustained latency"
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="label-mono">Target endpoint</span>
                  <select
                    value={draft.endpointId}
                    onChange={(event) => update("endpointId", event.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <option value="all">All endpoints</option>
                    {endpoints.map((endpoint) => (
                      <option key={endpoint.id} value={endpoint.id}>
                        {endpoint.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5">
                  <span className="label-mono">Metric</span>
                  <select
                    value={draft.metric}
                    onChange={(event) => update("metric", event.target.value as AlertMetric)}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {metrics.map((metric) => (
                      <option key={metric.value} value={metric.value}>
                        {metric.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-[0.8fr_1.2fr] gap-2">
                  <label className="space-y-1.5">
                    <span className="label-mono">Operator</span>
                    <select
                      value={draft.operator}
                      onChange={(event) => update("operator", event.target.value as AlertOperator)}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      <option value=">">&gt;</option>
                      <option value="<">&lt;</option>
                      <option value=">=">≥</option>
                    </select>
                  </label>
                  <label className="space-y-1.5">
                    <span className="label-mono">Threshold</span>
                    <Input
                      type="number"
                      step="any"
                      required
                      value={draft.threshold}
                      onChange={(event) => update("threshold", event.target.value)}
                    />
                  </label>
                </div>
                <label className="space-y-1.5">
                  <span className="label-mono">Consecutive probes</span>
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    required
                    value={draft.consecutiveProbes}
                    onChange={(event) => update("consecutiveProbes", event.target.value)}
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="label-mono">Severity</span>
                  <select
                    value={draft.severity}
                    onChange={(event) => update("severity", event.target.value as SmartSeverity)}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    {severities.map((severity) => (
                      <option key={severity} value={severity}>
                        {severity}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2">
                <Switch
                  checked={draft.enabled}
                  onCheckedChange={(enabled) => update("enabled", enabled)}
                />
                <span className="font-mono text-xs">Rule enabled</span>
              </label>
              {error && (
                <p role="alert" className="font-mono text-xs text-offline">
                  {error}
                </p>
              )}
              <div className="flex justify-end">
                <Button size="sm" type="submit">
                  Save rule
                </Button>
              </div>
            </form>
          ) : (
            <Button
              variant="outline"
              className="w-full border-dashed"
              onClick={() => setDraft(blankRule())}
            >
              <Plus className="size-3.5" />
              Add alert rule
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
