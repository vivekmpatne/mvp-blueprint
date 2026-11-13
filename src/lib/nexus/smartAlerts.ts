import type { Measurement } from "./metrics";

export type SmartSeverity = "Critical" | "High" | "Medium" | "Low" | "Info";
export type AlertMetric = "availability" | "latency_ms" | "packet_loss_pct" | "tcp_failure";
export type AlertOperator = ">" | "<" | ">=";
export type AlertStatus = "active" | "acknowledged" | "resolved";
export type AlertLifecycle = AlertStatus | "reopened";

export type AlertRule = {
  id: string;
  name: string;
  endpointId: string | "all";
  metric: AlertMetric;
  operator: AlertOperator;
  threshold: number;
  consecutiveProbes: number;
  severity: SmartSeverity;
  enabled: boolean;
};

export type SmartEndpoint = {
  id: string;
  name: string;
  host: string;
  check_type: string;
  check_target: string | null;
  enabled: boolean;
};

export type SmartMeasurement = Measurement & { endpoint_id: string };
export type AlertTransition = { state: AlertLifecycle; at: string; by?: string };

export type SmartAlert = {
  id: string;
  ruleId: string;
  endpoint_id: string;
  endpoint_name: string;
  endpoint_host: string;
  type: "rule" | "flapping";
  title: string;
  message: string;
  metric: AlertMetric | "instability";
  measured: number | null;
  operator: AlertOperator | null;
  threshold: number | null;
  severity: SmartSeverity;
  status: AlertStatus;
  lifecycle: AlertLifecycle;
  created_at: string;
  updated_at: string;
  acknowledged_at: string | null;
  acknowledged_by: string | null;
  resolved_at: string | null;
  condition_cleared_at: string | null;
  transitions: AlertTransition[];
};

export const DEFAULT_ALERT_RULES: AlertRule[] = [
  {
    id: "default-unreachable",
    name: "Host unreachable",
    endpointId: "all",
    metric: "availability",
    operator: "<",
    threshold: 100,
    consecutiveProbes: 2,
    severity: "Critical",
    enabled: true,
  },
  {
    id: "default-packet-loss",
    name: "High packet loss",
    endpointId: "all",
    metric: "packet_loss_pct",
    operator: ">",
    threshold: 20,
    consecutiveProbes: 1,
    severity: "High",
    enabled: true,
  },
  {
    id: "default-latency",
    name: "High latency",
    endpointId: "all",
    metric: "latency_ms",
    operator: ">",
    threshold: 150,
    consecutiveProbes: 1,
    severity: "Medium",
    enabled: true,
  },
];

const RULES_STORAGE_KEY = "nexus-alert-rules";
const ALERTS_STORAGE_KEY = "nexus-smart-alerts";
const ACKNOWLEDGEMENTS_STORAGE_KEY = "nexus-alert-acknowledgements";
const REOPEN_WINDOW_MS = 24 * 60 * 60 * 1000;
const FLAPPING_WINDOW_MS = 5 * 60 * 1000;
const FLAPPING_TRANSITIONS = 4;

export function readAlertRules(): AlertRule[] {
  if (typeof window === "undefined") return DEFAULT_ALERT_RULES;
  try {
    const value = window.localStorage.getItem(RULES_STORAGE_KEY);
    if (value === null) return DEFAULT_ALERT_RULES;
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(isAlertRule) : DEFAULT_ALERT_RULES;
  } catch {
    return DEFAULT_ALERT_RULES;
  }
}

export function writeAlertRules(rules: AlertRule[]) {
  if (typeof window !== "undefined")
    window.localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(rules));
}

export function readSmartAlerts(): SmartAlert[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(ALERTS_STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isSmartAlert) : [];
  } catch {
    return [];
  }
}

export function writeSmartAlerts(alerts: SmartAlert[]) {
  if (typeof window !== "undefined")
    window.localStorage.setItem(ALERTS_STORAGE_KEY, JSON.stringify(alerts.slice(-500)));
}

export type AlertAcknowledgements = Record<
  string,
  { acknowledged_at: string; acknowledged_by: string }
>;

export function readAlertAcknowledgements(): AlertAcknowledgements {
  if (typeof window === "undefined") return {};
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(ACKNOWLEDGEMENTS_STORAGE_KEY) ?? "{}",
    );
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as AlertAcknowledgements;
  } catch {
    return {};
  }
}

export function writeAlertAcknowledgements(acknowledgements: AlertAcknowledgements) {
  if (typeof window !== "undefined") {
    const recent = Object.fromEntries(Object.entries(acknowledgements).slice(-500));
    window.localStorage.setItem(ACKNOWLEDGEMENTS_STORAGE_KEY, JSON.stringify(recent));
  }
}

function isAlertRule(value: unknown): value is AlertRule {
  if (!value || typeof value !== "object") return false;
  const rule = value as Partial<AlertRule>;
  return (
    typeof rule.id === "string" &&
    typeof rule.name === "string" &&
    (rule.endpointId === "all" || typeof rule.endpointId === "string") &&
    ["availability", "latency_ms", "packet_loss_pct", "tcp_failure"].includes(rule.metric ?? "") &&
    [">", "<", ">="].includes(rule.operator ?? "") &&
    typeof rule.threshold === "number" &&
    Number.isFinite(rule.threshold) &&
    Number.isInteger(rule.consecutiveProbes) &&
    (rule.consecutiveProbes ?? 0) > 0 &&
    ["Critical", "High", "Medium", "Low", "Info"].includes(rule.severity ?? "") &&
    typeof rule.enabled === "boolean"
  );
}

function isSmartAlert(value: unknown): value is SmartAlert {
  if (!value || typeof value !== "object") return false;
  const alert = value as Partial<SmartAlert>;
  return (
    typeof alert.id === "string" &&
    typeof alert.ruleId === "string" &&
    typeof alert.endpoint_id === "string" &&
    typeof alert.endpoint_name === "string" &&
    ["rule", "flapping"].includes(alert.type ?? "") &&
    typeof alert.title === "string" &&
    typeof alert.message === "string" &&
    ["Critical", "High", "Medium", "Low", "Info"].includes(alert.severity ?? "") &&
    ["active", "acknowledged", "resolved"].includes(alert.status ?? "") &&
    ["active", "acknowledged", "resolved", "reopened"].includes(alert.lifecycle ?? "") &&
    typeof alert.created_at === "string" &&
    typeof alert.updated_at === "string" &&
    Array.isArray(alert.transitions)
  );
}

export function detectFlapping(
  endpointId: string,
  measurements: SmartMeasurement[],
  now = Date.now(),
  windowMs = FLAPPING_WINDOW_MS,
  transitionThreshold = FLAPPING_TRANSITIONS,
) {
  const cutoff = now - windowMs;
  const samples = measurements
    .filter(
      (measurement) =>
        measurement.endpoint_id === endpointId &&
        Date.parse(measurement.timestamp) >= cutoff &&
        Date.parse(measurement.timestamp) <= now,
    )
    .slice()
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  let transitions = 0;
  let previous: boolean | null = null;
  for (const sample of samples) {
    if (previous !== null && previous !== sample.success) transitions++;
    previous = sample.success;
  }
  return {
    flapping: transitions >= transitionThreshold,
    transitions,
    samples: samples.length,
    windowMs,
  };
}

function metricValue(rule: AlertRule, sample: SmartMeasurement): number | null {
  if (rule.metric === "availability") return sample.success ? 100 : 0;
  if (rule.metric === "latency_ms") return sample.success ? sample.latency_ms : null;
  if (rule.metric === "packet_loss_pct") {
    if (sample.check_type !== "icmp" || sample.packets_sent == null || sample.packets_sent <= 0)
      return null;
    return ((sample.packets_sent - (sample.packets_received ?? 0)) / sample.packets_sent) * 100;
  }
  if (sample.check_type !== "tcp") return null;
  return sample.success ? 0 : 100;
}

function matches(operator: AlertOperator, value: number, threshold: number) {
  if (operator === ">") return value > threshold;
  if (operator === "<") return value < threshold;
  return value >= threshold;
}

function evaluateRule(
  rule: AlertRule,
  samples: SmartMeasurement[],
): { breach: boolean | null; measured: number | null } {
  const recent = samples.slice(-rule.consecutiveProbes);
  if (recent.length < rule.consecutiveProbes) return { breach: null, measured: null };
  const values = recent.map((sample) => metricValue(rule, sample));
  if (values.some((value) => value === null)) return { breach: null, measured: null };
  const numbers = values as number[];
  return {
    breach: numbers.every((value) => matches(rule.operator, value, rule.threshold)),
    measured: numbers[numbers.length - 1] ?? null,
  };
}

function makeAlert(
  ruleId: string,
  endpoint: SmartEndpoint,
  type: SmartAlert["type"],
  title: string,
  message: string,
  metric: SmartAlert["metric"],
  measured: number | null,
  operator: AlertOperator | null,
  threshold: number | null,
  severity: SmartSeverity,
  now: string,
): SmartAlert {
  return {
    id: `${ruleId}:${endpoint.id}:${Date.parse(now)}`,
    ruleId,
    endpoint_id: endpoint.id,
    endpoint_name: endpoint.name,
    endpoint_host: endpoint.host,
    type,
    title,
    message,
    metric,
    measured,
    operator,
    threshold,
    severity,
    status: "active",
    lifecycle: "active",
    created_at: now,
    updated_at: now,
    acknowledged_at: null,
    acknowledged_by: null,
    resolved_at: null,
    condition_cleared_at: null,
    transitions: [{ state: "active", at: now }],
  };
}

export function evaluateSmartAlerts(
  rules: AlertRule[],
  endpoints: SmartEndpoint[],
  measurements: SmartMeasurement[],
  existingAlerts: SmartAlert[],
  now = new Date(),
): SmartAlert[] {
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const next = existingAlerts.slice();
  const evaluations: Array<{
    key: string;
    endpoint: SmartEndpoint;
    rule: AlertRule | null;
    type: SmartAlert["type"];
    title: string;
    message: string;
    metric: SmartAlert["metric"];
    measured: number | null;
    operator: AlertOperator | null;
    threshold: number | null;
    severity: SmartSeverity;
    breach: boolean | null;
  }> = [];

  for (const endpoint of endpoints) {
    if (!endpoint.enabled) continue;
    const samples = measurements
      .filter((measurement) => measurement.endpoint_id === endpoint.id)
      .slice()
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const flap = detectFlapping(endpoint.id, samples, nowMs);
    evaluations.push({
      key: `flapping:${endpoint.id}`,
      endpoint,
      rule: null,
      type: "flapping",
      title: "Flapping / Instability",
      message: `${flap.transitions} online/offline transitions in the last ${Math.round(flap.windowMs / 60000)} minutes.`,
      metric: "instability",
      measured: flap.transitions,
      operator: null,
      threshold: FLAPPING_TRANSITIONS,
      severity: "High",
      breach: samples.length >= FLAPPING_TRANSITIONS + 1 ? flap.flapping : null,
    });

    for (const rule of rules) {
      if (rule.endpointId !== "all" && rule.endpointId !== endpoint.id) continue;
      if (!rule.enabled) {
        evaluations.push({
          key: `rule:${rule.id}:${endpoint.id}`,
          endpoint,
          rule,
          type: "rule",
          title: rule.name,
          message: "Rule disabled.",
          metric: rule.metric,
          measured: null,
          operator: rule.operator,
          threshold: rule.threshold,
          severity: rule.severity,
          breach: false,
        });
        continue;
      }
      if (flap.flapping && (rule.metric === "availability" || rule.metric === "tcp_failure")) {
        evaluations.push({
          key: `rule:${rule.id}:${endpoint.id}`,
          endpoint,
          rule,
          type: "rule",
          title: rule.name,
          message: "Suppressed while endpoint is classified as flapping.",
          metric: rule.metric,
          measured: null,
          operator: rule.operator,
          threshold: rule.threshold,
          severity: rule.severity,
          breach: false,
        });
        continue;
      }
      const result = evaluateRule(rule, samples);
      const observed = result.measured;
      const message =
        observed == null
          ? `${rule.name}: waiting for ${rule.consecutiveProbes} consecutive applicable probes.`
          : `${rule.name}: measured ${formatMetric(rule.metric, observed)} ${rule.operator} ${formatMetric(rule.metric, rule.threshold)}.`;
      evaluations.push({
        key: `rule:${rule.id}:${endpoint.id}`,
        endpoint,
        rule,
        type: "rule",
        title: rule.name,
        message,
        metric: rule.metric,
        measured: observed,
        operator: rule.operator,
        threshold: rule.threshold,
        severity: rule.severity,
        breach: result.breach,
      });
    }
  }

  for (let index = 0; index < next.length; index++) {
    const alert = next[index]!;
    if (alert.type !== "rule" || alert.status === "resolved") continue;
    const suffix = `:${alert.endpoint_id}`;
    const ruleId =
      alert.ruleId.startsWith("rule:") && alert.ruleId.endsWith(suffix)
        ? alert.ruleId.slice("rule:".length, -suffix.length)
        : "";
    if (rules.some((rule) => rule.id === ruleId)) continue;
    next[index] = {
      ...alert,
      status: "resolved",
      lifecycle: "resolved",
      message: "Rule removed.",
      updated_at: nowIso,
      resolved_at: nowIso,
      condition_cleared_at: nowIso,
      transitions: [...alert.transitions, { state: "resolved", at: nowIso }],
    };
  }

  for (const evaluation of evaluations) {
    const indexes = next
      .map((alert, index) => ({ alert, index }))
      .filter(({ alert }) => alert.ruleId === evaluation.key);
    const current = indexes.find(({ alert }) => alert.status !== "resolved");
    const latestResolved = indexes
      .filter(({ alert }) => alert.status === "resolved")
      .sort(
        (a, b) =>
          Date.parse(b.alert.resolved_at ?? b.alert.updated_at) -
          Date.parse(a.alert.resolved_at ?? a.alert.updated_at),
      )[0];

    if (evaluation.breach === null) continue;
    if (!evaluation.breach) {
      if (current) {
        next[current.index] = {
          ...current.alert,
          status: "resolved",
          lifecycle: "resolved",
          updated_at: nowIso,
          resolved_at: nowIso,
          condition_cleared_at: nowIso,
          transitions: [...current.alert.transitions, { state: "resolved", at: nowIso }],
        };
      } else if (latestResolved && !latestResolved.alert.condition_cleared_at) {
        next[latestResolved.index] = {
          ...latestResolved.alert,
          condition_cleared_at: nowIso,
          updated_at: nowIso,
        };
      }
      continue;
    }

    if (current) {
      next[current.index] = {
        ...current.alert,
        endpoint_name: evaluation.endpoint.name,
        endpoint_host: evaluation.endpoint.host,
        message: evaluation.message,
        measured: evaluation.measured,
        updated_at: nowIso,
      };
      continue;
    }

    if (latestResolved && !latestResolved.alert.condition_cleared_at) continue;

    const canReopen =
      latestResolved &&
      latestResolved.alert.condition_cleared_at &&
      nowMs - Date.parse(latestResolved.alert.resolved_at ?? latestResolved.alert.updated_at) <=
        REOPEN_WINDOW_MS;
    if (canReopen) {
      const old = latestResolved.alert;
      next[latestResolved.index] = {
        ...old,
        endpoint_name: evaluation.endpoint.name,
        endpoint_host: evaluation.endpoint.host,
        message: evaluation.message,
        measured: evaluation.measured,
        status: "active",
        lifecycle: "reopened",
        updated_at: nowIso,
        acknowledged_at: null,
        acknowledged_by: null,
        resolved_at: null,
        condition_cleared_at: null,
        transitions: [...old.transitions, { state: "reopened", at: nowIso }],
      };
    } else {
      const created = makeAlert(
        evaluation.key,
        evaluation.endpoint,
        evaluation.type,
        evaluation.title,
        evaluation.message,
        evaluation.metric,
        evaluation.measured,
        evaluation.operator,
        evaluation.threshold,
        evaluation.severity,
        nowIso,
      );
      next.push(created);
    }
  }

  return next.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)).slice(0, 500);
}

export function acknowledgeAlert(
  alert: SmartAlert,
  at = new Date(),
  by = "Local user",
): SmartAlert {
  if (alert.status !== "active") return alert;
  const timestamp = at.toISOString();
  return {
    ...alert,
    status: "acknowledged",
    lifecycle: "acknowledged",
    acknowledged_at: timestamp,
    acknowledged_by: by,
    updated_at: timestamp,
    transitions: [...alert.transitions, { state: "acknowledged", at: timestamp, by }],
  };
}

export function resolveAlert(alert: SmartAlert, at = new Date(), by = "Local user"): SmartAlert {
  if (alert.status === "resolved") return alert;
  const timestamp = at.toISOString();
  return {
    ...alert,
    status: "resolved",
    lifecycle: "resolved",
    resolved_at: timestamp,
    condition_cleared_at: null,
    updated_at: timestamp,
    transitions: [...alert.transitions, { state: "resolved", at: timestamp, by }],
  };
}

export function formatMetric(metric: AlertMetric, value: number): string {
  if (metric === "latency_ms") return `${value.toFixed(1)}ms`;
  if (metric === "availability" || metric === "packet_loss_pct") return `${value.toFixed(1)}%`;
  return `${value.toFixed(0)}% failure`;
}
