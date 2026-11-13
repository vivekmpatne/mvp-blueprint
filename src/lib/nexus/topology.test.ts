import { describe, expect, it } from "vitest";
import { buildTopologyGraph, endpointSnapshot, filterTopologyNodes, getConnectedNeighbors, getNeighborIds, TOPOLOGY_NETWORKS } from "./topology";
import type { TopologyAlert, TopologyEndpoint, TopologyMeasurement } from "./topology";

const endpoint: TopologyEndpoint = { id: "api", name: "Core API", host: "10.0.2.10", check_type: "http", check_target: null, enabled: true, last_checked_at: "2025-01-01T00:00:00Z" };
const measurement: TopologyMeasurement = { endpoint_id: "api", timestamp: "2025-01-01T00:00:00Z", check_type: "http", success: true, latency_ms: 42, packets_sent: null, packets_received: null };

describe("topology", () => {
  it.each(TOPOLOGY_NETWORKS.map((network) => network.id))("builds the %s network", (networkId) => {
    const graph = buildTopologyGraph([], [], [], networkId);
    expect(graph.nodes.length).toBeGreaterThan(0);
    expect(graph.edges.length).toBeGreaterThan(0);
  });
  it("maps endpoints into WAN and mesh network tiers", () => {
    const frankfurt = { ...endpoint, id: "frankfurt", name: "Edge Gateway Frankfurt" };
    expect(buildTopologyGraph([frankfurt], [], [], "global-wan").nodes.find((node) => node.id === "frankfurt-hub")?.endpointId).toBe("frankfurt");
    const mesh = buildTopologyGraph([endpoint, { ...endpoint, id: "pay", name: "Payments Cluster" }], [], [], "k8s-mesh");
    expect(mesh.nodes.find((node) => node.id === "core-api")?.endpointId).toBe("api");
    expect(mesh.edges.some((edge) => edge.source === "core-api" && edge.target === "payments-cluster")).toBe(true);
  });
  it("provides synthetic telemetry to edge PoPs", () => {
    const graph = buildTopologyGraph([], [], [], "edge-cdn");
    expect(graph.nodes.find((node) => node.id === "frankfurt-pop")?.synthetic).toBe(true);
    expect(graph.nodes.find((node) => node.id === "frankfurt-pop")?.availability).not.toBeNull();
  });
  it("maps matching endpoints, extras, and configured edges", () => {
    const graph = buildTopologyGraph([endpoint, { ...endpoint, id: "other", name: "Custom", host: "192.0.2.1" }], [measurement]);
    expect(graph.nodes.find((node) => node.id === "core-api")?.endpointId).toBe("api");
    expect(graph.nodes.find((node) => node.id === "endpoint-other")?.monitored).toBe(true);
    expect(graph.edges.find((edge) => edge.target === "core-api")?.status).toBe("healthy");
  });
  it.each([
    [{ severity: "critical" }, "critical"], [{ severity: "warning" }, "warning"],
  ] as const)("applies alert severity", (alert, expected) => {
    const alerts: TopologyAlert[] = [{ id: "a", endpoint_id: "api", status: "active", title: "Alert", message: "Alert", source: "system", ...alert }];
    expect(endpointSnapshot(endpoint, [measurement], alerts).status).toBe(expected);
  });
  it("reports failed probes offline and successful probes healthy", () => {
    expect(endpointSnapshot(endpoint, [{ ...measurement, success: false }], []).status).toBe("offline");
    expect(endpointSnapshot(endpoint, [measurement], []).status).toBe("healthy");
  });
  it("filters nodes by query, type, and status", () => {
    const nodes = buildTopologyGraph([endpoint], [measurement]).nodes;
    expect(filterTopologyNodes(nodes, { query: "10.0.2.10" }).map((node) => node.id)).toContain("core-api");
    expect(filterTopologyNodes(nodes, { type: "firewall" })).toHaveLength(1);
    expect(filterTopologyNodes(nodes, { status: "healthy" }).length).toBeGreaterThan(1);
  });
  it("returns upstream, downstream, and neighboring ids", () => {
    const edges = [{ id: "a", source: "up", target: "mid", status: "healthy" as const, type: "configured" as const, monitored: true }, { id: "b", source: "mid", target: "down", status: "healthy" as const, type: "configured" as const, monitored: true }];
    expect(getConnectedNeighbors("mid", edges)).toEqual({ upstream: ["up"], downstream: ["down"] });
    expect([...getNeighborIds("mid", edges)]).toEqual(["up", "down"]);
  });
});
