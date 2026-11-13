import { describe, expect, it } from "vitest";
import { availability, latencyStats, packetLoss, failureRate, classify, downtimeInWindow, formatDuration, type Measurement } from "./metrics";
import { simulate } from "./simulation";
import { isForbiddenHost } from "./validation";
import { SYNTHETIC_50_FLEET } from "./seedCatalog";

const m = (o: Partial<Measurement>): Measurement => ({ timestamp: "", check_type: "http", success: true, latency_ms: 10, packets_sent: null, packets_received: null, packets_lost: null, error_code: null, source_mode: "live", ...o });

describe("Synthetic Fleet Catalog", () => {
  it("contains at least 50 unique simulation endpoints with valid scenarios", () => {
    expect(SYNTHETIC_50_FLEET.length).toBeGreaterThanOrEqual(50);
    expect(new Set(SYNTHETIC_50_FLEET.map((endpoint) => endpoint.host)).size).toBe(SYNTHETIC_50_FLEET.length);
    for (const endpoint of SYNTHETIC_50_FLEET) {
      expect(["icmp", "tcp", "http"]).toContain(endpoint.check_type);
      expect(["steady", "latency_spike", "packet_drop", "outage"]).toContain(endpoint.scenario);
      expect(endpoint.source_mode).toBe("simulation");
    }
  });
});

describe("telemetry rules", () => {
  it("availability is N/A with no checks", () => expect(availability([])).toBeNull());
  it("availability = success / total", () => expect(availability([m({}), m({ success: false, latency_ms: null })])).toBe(50));
  it("latency averages successful probes only", () => expect(latencyStats([m({ latency_ms: 10 }), m({ latency_ms: 30 }), m({ success: false, latency_ms: null })]).avg).toBe(20));
  it("ICMP loss from sent/received", () => expect(packetLoss([m({ check_type: "icmp", packets_sent: 5, packets_received: 4 }), m({ check_type: "icmp", packets_sent: 5, packets_received: 5 })])).toBe(10));
  it("HTTP failures are not packet loss", () => {
    const ms = [m({ success: false, latency_ms: null, error_code: "HTTP_5XX" })];
    expect(packetLoss(ms)).toBeNull();
    expect(failureRate(ms)).toBe(100);
  });
  it("paused overrides status", () => expect(classify(false, m({}))).toBe("paused"));
  it("estimates and clips downtime to the selected window", () => {
    const ms = [
      m({ timestamp: "2026-01-01T00:00:00Z", success: false }),
      m({ timestamp: "2026-01-01T00:01:00Z", success: false }),
      m({ timestamp: "2026-01-01T00:02:00Z", success: true }),
    ];
    expect(downtimeInWindow(ms, Date.parse("2026-01-01T00:00:30Z"), Date.parse("2026-01-01T00:03:00Z"), 60_000)).toBe(90_000);
  });
  it("caps an ongoing outage at one expected probe interval", () => {
    const ms = [m({ timestamp: "2026-01-01T00:00:00Z", success: false })];
    expect(downtimeInWindow(ms, Date.parse("2025-12-31T00:00:00Z"), Date.parse("2026-01-01T01:00:00Z"), 60_000)).toBe(60_000);
  });
  it("formats SLA downtime compactly", () => expect(formatDuration(134_000)).toBe("2m 14s"));
  it("simulation is deterministic and failures have null latency", () => {
    const at = new Date("2026-01-01T00:00:00Z");
    expect(simulate("a", "icmp", "steady", at)).toEqual(simulate("a", "icmp", "steady", at));
    expect(simulate("a", "tcp", "outage", at).latency_ms).toBeNull();
  });
  it("blocks loopback and metadata targets", () => {
    expect(isForbiddenHost("127.0.0.1")).toBe(true);
    expect(isForbiddenHost("169.254.169.254")).toBe(true);
    expect(isForbiddenHost("example.com")).toBe(false);
  });
});
