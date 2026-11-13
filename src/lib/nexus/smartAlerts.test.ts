import { describe, expect, it } from "vitest";
import {
  acknowledgeAlert,
  detectFlapping,
  evaluateSmartAlerts,
  resolveAlert,
  type AlertRule,
  type SmartEndpoint,
  type SmartMeasurement,
} from "./smartAlerts";

const endpoint: SmartEndpoint = {
  id: "ep-1",
  name: "Edge gateway",
  host: "edge.example.net",
  check_type: "http",
  check_target: "/health",
  enabled: true,
};
const measurement = (
  timestamp: string,
  success: boolean,
  overrides: Partial<SmartMeasurement> = {},
): SmartMeasurement => ({
  endpoint_id: endpoint.id,
  timestamp,
  check_type: endpoint.check_type,
  success,
  latency_ms: success ? 20 : null,
  packets_sent: null,
  packets_received: null,
  packets_lost: null,
  error_code: success ? null : "NETWORK_ERROR",
  source_mode: "live",
  ...overrides,
});
const rule = (overrides: Partial<AlertRule> = {}): AlertRule => ({
  id: "rule-1",
  name: "Endpoint availability",
  endpointId: "all",
  metric: "availability",
  operator: "<",
  threshold: 100,
  consecutiveProbes: 2,
  severity: "Critical",
  enabled: true,
  ...overrides,
});
const at = (minute: number) => new Date(Date.UTC(2026, 10, 13, 10, minute));

describe("smart alert evaluation", () => {
  it("assigns the configured severity after the required consecutive probes", () => {
    const samples = [
      measurement(at(0).toISOString(), false),
      measurement(at(1).toISOString(), false),
    ];
    const alerts = evaluateSmartAlerts([rule()], [endpoint], samples, [], at(1));
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      severity: "Critical",
      status: "active",
      metric: "availability",
      measured: 0,
    });
  });

  it("supports all five configured severity levels", () => {
    const severities = ["Critical", "High", "Medium", "Low", "Info"] as const;
    const rules = severities.map((severity) =>
      rule({
        id: severity,
        name: severity,
        metric: "latency_ms",
        operator: ">",
        threshold: 10,
        consecutiveProbes: 1,
        severity,
      }),
    );
    const alerts = evaluateSmartAlerts(
      rules,
      [endpoint],
      [measurement(at(0).toISOString(), true, { latency_ms: 20 })],
      [],
      at(1),
    );
    expect(alerts.map((alert) => alert.severity).sort()).toEqual([...severities].sort());
  });

  it("deduplicates a continuing active condition", () => {
    const samples = [
      measurement(at(0).toISOString(), false),
      measurement(at(1).toISOString(), false),
    ];
    const created = evaluateSmartAlerts([rule()], [endpoint], samples, [], at(1));
    const repeated = evaluateSmartAlerts(
      [rule()],
      [endpoint],
      [...samples, measurement(at(2).toISOString(), false)],
      created,
      at(2),
    );
    expect(repeated).toHaveLength(1);
    expect(repeated[0]?.id).toBe(created[0]?.id);
  });

  it("acknowledges and resolves with a chronological transition history", () => {
    const samples = [
      measurement(at(0).toISOString(), false),
      measurement(at(1).toISOString(), false),
    ];
    const [created] = evaluateSmartAlerts([rule()], [endpoint], samples, [], at(1));
    const acknowledged = acknowledgeAlert(created!, at(2), "Vivek");
    const resolved = resolveAlert(acknowledged, at(3), "Vivek");
    expect(acknowledged).toMatchObject({ status: "acknowledged", acknowledged_by: "Vivek" });
    expect(resolved).toMatchObject({ status: "resolved", resolved_at: at(3).toISOString() });
    expect(resolved.transitions.map((transition) => transition.state)).toEqual([
      "active",
      "acknowledged",
      "resolved",
    ]);
  });

  it("reopens a cleared recurring incident inside the deduplication window", () => {
    const failed = [
      measurement(at(0).toISOString(), false),
      measurement(at(1).toISOString(), false),
    ];
    const active = evaluateSmartAlerts([rule()], [endpoint], failed, [], at(1));
    const cleared = evaluateSmartAlerts(
      [rule()],
      [endpoint],
      [...failed, measurement(at(2).toISOString(), true)],
      active,
      at(2),
    );
    const reopened = evaluateSmartAlerts(
      [rule()],
      [endpoint],
      [
        ...failed,
        measurement(at(2).toISOString(), true),
        measurement(at(3).toISOString(), false),
        measurement(at(4).toISOString(), false),
      ],
      cleared,
      at(4),
    );
    expect(reopened).toHaveLength(1);
    expect(reopened[0]).toMatchObject({
      id: active[0]?.id,
      status: "active",
      lifecycle: "reopened",
    });
    expect(reopened[0]?.transitions.map((transition) => transition.state)).toEqual([
      "active",
      "resolved",
      "reopened",
    ]);
  });

  it("detects repeated online/offline transitions in the flapping window", () => {
    const samples = [false, true, false, true, false].map((success, index) =>
      measurement(at(index).toISOString(), success),
    );
    expect(detectFlapping(endpoint.id, samples, at(5).getTime())).toMatchObject({
      flapping: true,
      transitions: 4,
    });
  });

  it("suppresses availability alerts while reporting a flapping incident", () => {
    const samples = [false, true, false, true, false].map((success, index) =>
      measurement(at(index).toISOString(), success),
    );
    const alerts = evaluateSmartAlerts(
      [rule({ consecutiveProbes: 1 })],
      [endpoint],
      samples,
      [],
      at(5),
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      type: "flapping",
      title: "Flapping / Instability",
      severity: "High",
    });
  });

  it("evaluates packet loss only for ICMP samples", () => {
    const lossRule = rule({
      metric: "packet_loss_pct",
      operator: ">",
      threshold: 20,
      consecutiveProbes: 1,
      severity: "High",
    });
    const httpAlerts = evaluateSmartAlerts(
      [lossRule],
      [endpoint],
      [measurement(at(0).toISOString(), false)],
      [],
      at(1),
    );
    const icmpSample = measurement(at(0).toISOString(), true, {
      check_type: "icmp",
      packets_sent: 5,
      packets_received: 3,
      packets_lost: 2,
    });
    const icmpAlerts = evaluateSmartAlerts(
      [lossRule],
      [{ ...endpoint, check_type: "icmp" }],
      [icmpSample],
      [],
      at(1),
    );
    expect(httpAlerts).toHaveLength(0);
    expect(icmpAlerts[0]).toMatchObject({ severity: "High", measured: 40 });
  });
});
