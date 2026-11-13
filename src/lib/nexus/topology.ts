export type TopologyNodeType = "router" | "switch" | "firewall" | "server" | "endpoint" | "access_point";
export type TopologyNodeStatus = "healthy" | "warning" | "critical" | "offline" | "unknown";
export type TopologyEdgeStatus = "healthy" | "warning" | "critical" | "unmonitored" | "unknown";
export type TopologyEdgeType = "discovered" | "configured";

export type TopologyNode = {
  id: string;
  name: string;
  type: TopologyNodeType;
  ip: string;
  status: TopologyNodeStatus;
  endpointId?: string;
  metadata: { site?: string; subnet?: string; throughput_mbps?: number };
  position: { x: number; y: number };
  monitored: boolean;
  alertSeverity?: string;
  availability: number | null;
  latency_ms: number | null;
  lastCheckedAt: string | null;
};

export type TopologyEdge = {
  id: string;
  source: string;
  target: string;
  status: TopologyEdgeStatus;
  type: TopologyEdgeType;
  latency_ms?: number;
  interface?: string;
  monitored: boolean;
};

export type TopologyGraph = { nodes: TopologyNode[]; edges: TopologyEdge[]; width: number; height: number };

export type TopologyEndpoint = {
  id: string;
  name: string;
  host: string;
  check_type: string;
  check_target: string | null;
  enabled: boolean;
  last_checked_at: string | null;
};

export type TopologyMeasurement = {
  endpoint_id: string;
  timestamp: string;
  check_type: string;
  success: boolean;
  latency_ms: number | null;
  packets_sent: number | null;
  packets_received: number | null;
};

export type TopologyAlert = {
  id: string;
  endpoint_id: string;
  severity: string;
  status: string;
  title: string;
  message: string;
  source: "smart" | "system";
};

export type TopologyFilters = {
  query?: string;
  type?: TopologyNodeType | "all";
  status?: TopologyNodeStatus | "all";
};

type SeedNode = Omit<TopologyNode, "status" | "endpointId" | "monitored" | "alertSeverity" | "availability" | "latency_ms" | "lastCheckedAt"> & {
  endpointMatchers?: RegExp[];
};

const seedNodes: SeedNode[] = [
  { id: "wan-uplink", name: "Internet / WAN Uplink", type: "router", ip: "203.0.113.1", position: { x: 500, y: 70 }, metadata: { site: "Global", subnet: "203.0.113.0/24", throughput_mbps: 10000 } },
  { id: "core-gateway", name: "Core Edge Gateway", type: "router", ip: "10.0.0.1", position: { x: 500, y: 170 }, metadata: { site: "Primary DC", subnet: "10.0.0.0/24", throughput_mbps: 10000 }, endpointMatchers: [/edge gateway/i, /core gateway/i] },
  { id: "perimeter-firewall", name: "Perimeter Firewall", type: "firewall", ip: "10.0.0.2", position: { x: 500, y: 270 }, metadata: { site: "Primary DC", subnet: "10.0.0.0/24", throughput_mbps: 5000 } },
  { id: "distribution-switch-01", name: "Distribution Switch 01", type: "switch", ip: "10.0.1.11", position: { x: 300, y: 380 }, metadata: { site: "Primary DC", subnet: "10.0.1.0/24", throughput_mbps: 40000 } },
  { id: "distribution-switch-02", name: "Distribution Switch 02", type: "switch", ip: "10.0.1.12", position: { x: 700, y: 380 }, metadata: { site: "Primary DC", subnet: "10.0.1.0/24", throughput_mbps: 40000 } },
  { id: "core-api", name: "Core API", type: "server", ip: "10.0.2.10", position: { x: 170, y: 510 }, metadata: { site: "Primary DC", subnet: "10.0.2.0/24" }, endpointMatchers: [/core api/i] },
  { id: "payments-cluster", name: "Payments Cluster", type: "server", ip: "10.0.2.20", position: { x: 390, y: 510 }, metadata: { site: "Primary DC", subnet: "10.0.2.0/24" }, endpointMatchers: [/payments/i] },
  { id: "auth-service", name: "Auth Service", type: "server", ip: "10.0.2.30", position: { x: 610, y: 510 }, metadata: { site: "Primary DC", subnet: "10.0.2.0/24" }, endpointMatchers: [/auth service/i, /identity service/i] },
  { id: "database-primary", name: "Orders Database", type: "server", ip: "10.0.3.10", position: { x: 280, y: 640 }, metadata: { site: "Primary DC", subnet: "10.0.3.0/24", throughput_mbps: 10000 } },
  { id: "internal-cache", name: "Internal Cache", type: "server", ip: "10.0.3.20", position: { x: 500, y: 640 }, metadata: { site: "Primary DC", subnet: "10.0.3.0/24", throughput_mbps: 10000 } },
];

type EndpointSnapshot = { status: TopologyNodeStatus; availability: number | null; latency_ms: number | null; lastCheckedAt: string | null; alertSeverity?: string };

function severityRank(severity: string) {
  const normalized = severity.toLowerCase();
  if (normalized === "critical") return 5;
  if (normalized === "high") return 4;
  if (normalized === "medium" || normalized === "warning") return 3;
  if (normalized === "low") return 2;
  if (normalized === "info") return 1;
  return 0;
}

export function endpointSnapshot(endpoint: TopologyEndpoint, measurements: TopologyMeasurement[], alerts: TopologyAlert[]): EndpointSnapshot {
  const recent = measurements
    .filter((measurement) => measurement.endpoint_id === endpoint.id)
    .slice()
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const latest = recent[0];
  const activeAlerts = alerts.filter((alert) => alert.endpoint_id === endpoint.id && (alert.status === "active" || alert.status === "acknowledged"));
  const topAlert = activeAlerts.slice().sort((a, b) => severityRank(b.severity) - severityRank(a.severity))[0];
  const successes = recent.length ? (recent.filter((measurement) => measurement.success).length / recent.length) * 100 : null;
  let status: TopologyNodeStatus = !endpoint.enabled || !latest ? "unknown" : latest.success ? "healthy" : "offline";
  if (topAlert && severityRank(topAlert.severity) >= 5) status = "critical";
  else if (topAlert && severityRank(topAlert.severity) >= 2 && status !== "offline" && status !== "unknown") status = "warning";
  return {
    status,
    availability: successes,
    latency_ms: latest?.latency_ms ?? null,
    lastCheckedAt: endpoint.last_checked_at,
    ...(topAlert ? { alertSeverity: topAlert.severity } : {}),
  };
}

function monitoredEdge(source: TopologyNode, target: TopologyNode, endpoint?: TopologyEndpoint): TopologyEdge {
  if (!endpoint) {
    return { id: `${source.id}->${target.id}`, source: source.id, target: target.id, type: "configured", status: "unmonitored", monitored: false };
  }
  const status: TopologyEdgeStatus = target.status === "critical" || target.status === "offline"
    ? "critical"
    : target.status === "warning"
      ? "warning"
      : target.status === "healthy"
        ? "healthy"
        : "unknown";
  return {
    id: `${source.id}->${target.id}`,
    source: source.id,
    target: target.id,
    type: "configured",
    status,
    monitored: true,
    ...(target.latency_ms != null ? { latency_ms: target.latency_ms } : {}),
    interface: `${endpoint.check_type.toUpperCase()} end-to-end probe`,
  };
}

export function buildTopologyGraph(
  endpoints: TopologyEndpoint[],
  measurements: TopologyMeasurement[],
  alerts: TopologyAlert[] = [],
): TopologyGraph {
  const remaining = endpoints.slice();
  const nodes: TopologyNode[] = seedNodes.map((seed) => {
    const index = seed.endpointMatchers?.findIndex((matcher) => remaining.some((endpoint) => matcher.test(endpoint.name))) ?? -1;
    const endpoint = index < 0 ? undefined : remaining.find((candidate) => seed.endpointMatchers?.[index]?.test(candidate.name));
    if (endpoint) remaining.splice(remaining.indexOf(endpoint), 1);
    const snapshot = endpoint ? endpointSnapshot(endpoint, measurements, alerts) : null;
    return {
      ...seed,
      status: snapshot?.status ?? "unknown",
      monitored: !!endpoint,
      availability: snapshot?.availability ?? null,
      latency_ms: snapshot?.latency_ms ?? null,
      lastCheckedAt: snapshot?.lastCheckedAt ?? null,
      ...(endpoint ? { endpointId: endpoint.id } : {}),
      ...(snapshot?.alertSeverity ? { alertSeverity: snapshot.alertSeverity } : {}),
    };
  });

  const extrasPerRow = 4;
  const extraBaseY = 760;
  remaining.forEach((endpoint, index) => {
    const snapshot = endpointSnapshot(endpoint, measurements, alerts);
    const col = index % extrasPerRow;
    const row = Math.floor(index / extrasPerRow);
    nodes.push({
      id: `endpoint-${endpoint.id}`,
      name: endpoint.name,
      type: "endpoint",
      ip: endpoint.host,
      endpointId: endpoint.id,
      status: snapshot.status,
      metadata: { site: "Monitored Endpoint" },
      position: { x: 170 + col * 220, y: extraBaseY + row * 115 },
      monitored: true,
      availability: snapshot.availability,
      latency_ms: snapshot.latency_ms,
      lastCheckedAt: snapshot.lastCheckedAt,
      ...(snapshot.alertSeverity ? { alertSeverity: snapshot.alertSeverity } : {}),
    });
  });

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const byEndpoint = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
  const edgePairs: Array<[string, string, (string | undefined)?]> = [
    ["wan-uplink", "core-gateway", byId.get("core-gateway")?.endpointId],
    ["core-gateway", "perimeter-firewall"],
    ["perimeter-firewall", "distribution-switch-01"],
    ["perimeter-firewall", "distribution-switch-02"],
    ["distribution-switch-01", "core-api", byId.get("core-api")?.endpointId],
    ["distribution-switch-01", "payments-cluster", byId.get("payments-cluster")?.endpointId],
    ["distribution-switch-02", "auth-service", byId.get("auth-service")?.endpointId],
    ["core-api", "database-primary"],
    ["core-api", "internal-cache"],
  ];
  const extraNodes = nodes.filter((node) => node.type === "endpoint");
  extraNodes.forEach((node, index) => edgePairs.push([index % 2 ? "distribution-switch-02" : "distribution-switch-01", node.id, node.endpointId]));
  const edges = edgePairs.flatMap(([sourceId, targetId, endpointId]) => {
    const source = byId.get(sourceId);
    const target = byId.get(targetId);
    if (!source || !target) return [];
    return [monitoredEdge(source, target, endpointId ? byEndpoint.get(endpointId) : undefined)];
  });
  const rows = Math.ceil(extraNodes.length / extrasPerRow);
  return { nodes, edges, width: Math.max(1000, extrasPerRow * 220 + 80), height: Math.max(720, extraBaseY + rows * 115) };
}

export function filterTopologyNodes(nodes: TopologyNode[], filters: TopologyFilters = {}): TopologyNode[] {
  const query = filters.query?.trim().toLocaleLowerCase() ?? "";
  return nodes.filter((node) =>
    (!query || `${node.name} ${node.ip} ${node.type}`.toLocaleLowerCase().includes(query)) &&
    (!filters.type || filters.type === "all" || node.type === filters.type) &&
    (!filters.status || filters.status === "all" || node.status === filters.status),
  );
}

export function getConnectedNeighbors(nodeId: string, edges: TopologyEdge[]) {
  return {
    upstream: edges.filter((edge) => edge.target === nodeId).map((edge) => edge.source),
    downstream: edges.filter((edge) => edge.source === nodeId).map((edge) => edge.target),
  };
}

export function getNeighborIds(nodeId: string, edges: TopologyEdge[]) {
  const neighbors = getConnectedNeighbors(nodeId, edges);
  return new Set([...neighbors.upstream, ...neighbors.downstream]);
}
