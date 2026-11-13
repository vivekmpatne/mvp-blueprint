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
  metadata: { site?: string; subnet?: string; throughput_mbps?: number; packet_rate_pps?: number; cpu_utilization_pct?: number; interface_type?: string };
  position: { x: number; y: number };
  monitored: boolean;
  alertSeverity?: string;
  availability: number | null;
  latency_ms: number | null;
  lastCheckedAt: string | null;
  synthetic?: boolean;
};

export type TopologyEdge = {
  id: string;
  source: string;
  target: string;
  status: TopologyEdgeStatus;
  type: TopologyEdgeType;
  latency_ms?: number;
  utilization_pct?: number;
  bandwidth_gbps?: number;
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
export type TopologyNetworkId = "enterprise-dc" | "global-wan" | "k8s-mesh" | "edge-cdn";
export type TopologyNetworkMeta = { id: TopologyNetworkId; name: string; description: string; category: string; nodeCount: number };
export const TOPOLOGY_NETWORKS: TopologyNetworkMeta[] = [
  { id: "enterprise-dc", name: "Enterprise Hybrid DC", description: "Core Datacenter, Perimeter Security, Distribution Tier, and Internal Services", category: "Datacenter", nodeCount: 12 },
  { id: "global-wan", name: "Global SD-WAN Fabric", description: "Multi-Region Backbone connecting Frankfurt Hub, Mumbai Branch, US-East & APAC", category: "WAN / SD-WAN", nodeCount: 9 },
  { id: "k8s-mesh", name: "Cloud Kubernetes Mesh", description: "Ingress Gateway, Envoy Service Mesh, Microservice Pods & Clustered Data Shards", category: "Cloud Native", nodeCount: 9 },
  { id: "edge-cdn", name: "Edge CDN & Security", description: "Global Anycast DNS, WAF/DDoS Shield, Edge PoPs, and Origin Shield Cluster", category: "Edge & Security", nodeCount: 9 },
];

type SeedNode = Omit<TopologyNode, "status" | "endpointId" | "monitored" | "alertSeverity" | "availability" | "latency_ms" | "lastCheckedAt"> & {
  endpointMatchers?: RegExp[];
};

const seedNodes: SeedNode[] = [
  { id: "wan-uplink", name: "Internet / WAN Uplink", type: "router", ip: "203.0.113.1", position: { x: 500, y: 70 }, metadata: { site: "Global", subnet: "203.0.113.0/24", throughput_mbps: 10000 } },
  { id: "core-gateway", name: "Core Edge Gateway", type: "router", ip: "10.0.0.1", position: { x: 500, y: 170 }, metadata: { site: "Primary DC", subnet: "10.0.0.0/24", throughput_mbps: 10000 }, endpointMatchers: [/edge gateway/i, /core gateway/i] },
  { id: "perimeter-firewall", name: "Perimeter Firewall", type: "firewall", ip: "10.0.0.2", position: { x: 500, y: 270 }, metadata: { site: "Primary DC", subnet: "10.0.0.0/24", throughput_mbps: 5000 } },
  { id: "branch-vpn-mum", name: "Branch VPN Mumbai", type: "router", ip: "192.168.10.1", position: { x: 820, y: 170 }, metadata: { site: "APAC Mumbai", subnet: "192.168.10.0/24" }, endpointMatchers: [/branch vpn/i, /mumbai/i] },
  { id: "distribution-switch-01", name: "Distribution Switch 01", type: "switch", ip: "10.0.1.11", position: { x: 300, y: 380 }, metadata: { site: "Primary DC", subnet: "10.0.1.0/24", throughput_mbps: 40000 } },
  { id: "distribution-switch-02", name: "Distribution Switch 02", type: "switch", ip: "10.0.1.12", position: { x: 700, y: 380 }, metadata: { site: "Primary DC", subnet: "10.0.1.0/24", throughput_mbps: 40000 } },
  { id: "core-api", name: "Core API", type: "server", ip: "10.0.2.10", position: { x: 170, y: 510 }, metadata: { site: "Primary DC", subnet: "10.0.2.0/24" }, endpointMatchers: [/core api/i] },
  { id: "payments-cluster", name: "Payments Cluster", type: "server", ip: "10.0.2.20", position: { x: 390, y: 510 }, metadata: { site: "Primary DC", subnet: "10.0.2.0/24" }, endpointMatchers: [/payments/i] },
  { id: "auth-service", name: "Auth Service", type: "server", ip: "10.0.2.30", position: { x: 610, y: 510 }, metadata: { site: "Primary DC", subnet: "10.0.2.0/24" }, endpointMatchers: [/auth service/i, /identity service/i] },
  { id: "legacy-mail-relay", name: "Legacy Mail Relay", type: "server", ip: "10.0.2.25", position: { x: 820, y: 510 }, metadata: { site: "Primary DC", subnet: "10.0.2.0/24" }, endpointMatchers: [/mail relay/i, /legacy/i] },
  { id: "database-primary", name: "Orders Database", type: "server", ip: "10.0.3.10", position: { x: 280, y: 640 }, metadata: { site: "Primary DC", subnet: "10.0.3.0/24", throughput_mbps: 10000 } },
  { id: "internal-cache", name: "Internal Cache", type: "server", ip: "10.0.3.20", position: { x: 500, y: 640 }, metadata: { site: "Primary DC", subnet: "10.0.3.0/24", throughput_mbps: 10000 } },
];

const syntheticBaselines: Record<string, { status: TopologyNodeStatus; latency_ms: number; availability: number; throughput_mbps: number; packet_rate_pps: number; cpu_pct: number; interface_type: string }> = {
  "wan-uplink": { status: "healthy", latency_ms: 1.2, availability: 99.99, throughput_mbps: 4820, packet_rate_pps: 420000, cpu_pct: 18, interface_type: "100G Transmit Carrier" },
  "perimeter-firewall": { status: "healthy", latency_ms: .8, availability: 100, throughput_mbps: 3450, packet_rate_pps: 310000, cpu_pct: 42, interface_type: "Dual 10GbE SFP+" },
  "distribution-switch-01": { status: "healthy", latency_ms: .3, availability: 100, throughput_mbps: 18400, packet_rate_pps: 1200000, cpu_pct: 24, interface_type: "40GbE QSFP+ Fabric" },
  "distribution-switch-02": { status: "healthy", latency_ms: .3, availability: 99.98, throughput_mbps: 14200, packet_rate_pps: 980000, cpu_pct: 22, interface_type: "40GbE QSFP+ Fabric" },
  "auth-service": { status: "healthy", latency_ms: 12.4, availability: 99.95, throughput_mbps: 620, packet_rate_pps: 45000, cpu_pct: 35, interface_type: "10GbE vSwitch" },
  "database-primary": { status: "healthy", latency_ms: 3.8, availability: 99.99, throughput_mbps: 2850, packet_rate_pps: 180000, cpu_pct: 54, interface_type: "2x 25GbE LACP" },
  "internal-cache": { status: "healthy", latency_ms: .9, availability: 100, throughput_mbps: 4100, packet_rate_pps: 350000, cpu_pct: 28, interface_type: "25GbE NVMe-oF" },
};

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
  networkId: TopologyNetworkId = "enterprise-dc",
): TopologyGraph {
  const alternate: Record<Exclude<TopologyNetworkId, "enterprise-dc">, Array<[string, string, TopologyNodeType, string, RegExp[]?]>> = {
    "global-wan": [["wan-backbone","Global Backbone Router","router","203.0.113.1"],["frankfurt-hub","Frankfurt Transit Hub","router","10.10.0.1",[/frankfurt|edge gateway/i]],["mumbai-branch","Mumbai Branch VPN","router","192.168.10.1",[/branch vpn|mumbai/i]],["us-east-gateway","US-East DC Gateway","router","10.20.0.1"],["tokyo-pop","APAC Tokyo PoP","router","10.30.0.1"],["london-gateway","London Gateway","router","10.40.0.1"],["hq-vpn","Corporate HQ VPN","router","192.168.1.1"],["sydney-edge","Sydney Regional Edge","router","10.50.0.1"],["cloud-direct","Cloud Direct Connect","router","172.16.0.1"]],
    "k8s-mesh": [["cloud-ingress","Cloud Ingress LB","router","10.100.0.1"],["envoy-controller","Ingress Envoy Controller","server","10.100.0.10"],["core-api","Core API Pod Fleet","server","10.100.1.10",[/core api/i]],["payments-cluster","Payments Cluster Pods","server","10.100.1.20",[/payments/i]],["auth-pods","Auth Service Pods","server","10.100.1.30",[/auth service/i]],["kafka-broker","Event Stream Broker / Kafka","server","10.100.2.10"],["redis-mesh","Redis Mesh Cache","server","10.100.2.20"],["postgres-primary","Postgres Primary Shard","server","10.100.3.10"],["postgres-replica","Postgres Read Replica","server","10.100.3.11"]],
    "edge-cdn": [["anycast-dns","Anycast Global DNS","router","1.1.1.1"],["edge-waf","Cloudflare / Edge WAF","firewall","104.16.0.1"],["frankfurt-pop","Frankfurt Edge PoP","router","195.122.0.1"],["mumbai-pop","Mumbai Edge PoP","router","103.21.0.1"],["new-york-pop","New York Edge PoP","router","198.41.0.1"],["singapore-pop","Singapore Edge PoP","router","103.22.0.1"],["origin-shield","Origin Shield Proxy","server","10.0.0.5"],["core-origin","Core App Origin","server","10.0.2.10",[/core api/i]],["mail-origin","Legacy Mail Server","server","10.0.2.25",[/mail relay|legacy/i]]],
  };
  const networkSeeds: SeedNode[] = networkId === "enterprise-dc" ? seedNodes : alternate[networkId].map(([id,name,type,ip,matchers], index) => ({ id, name, type, ip, position: { x: 180 + (index % 4) * 220, y: 110 + Math.floor(index / 4) * 170 }, metadata: { site: TOPOLOGY_NETWORKS.find((network) => network.id === networkId)?.category ?? "Demo" }, ...(matchers ? { endpointMatchers: matchers } : {}) }));
  const remaining = endpoints.slice();
  const nodes: TopologyNode[] = networkSeeds.map((seed) => {
    const index = seed.endpointMatchers?.findIndex((matcher) => remaining.some((endpoint) => matcher.test(endpoint.name))) ?? -1;
    const endpoint = index < 0 ? undefined : remaining.find((candidate) => seed.endpointMatchers?.[index]?.test(candidate.name));
    if (endpoint) remaining.splice(remaining.indexOf(endpoint), 1);
    const snapshot = endpoint ? endpointSnapshot(endpoint, measurements, alerts) : null;
    const baseline = !endpoint ? syntheticBaselines[seed.id] ?? { status: "healthy" as const, latency_ms: .4 + (seed.position.x % 12) / 10, availability: 99.95, throughput_mbps: 1800 + (seed.position.y % 3000), packet_rate_pps: 85000 + seed.position.x * 100, cpu_pct: 28 + (seed.position.y % 35), interface_type: networkId === "k8s-mesh" ? "40GbE vSwitch / mTLS" : networkId === "edge-cdn" ? "Anycast Fabric" : "10GbE Leased Line" } : undefined;
    return {
      ...seed,
      status: snapshot?.status ?? baseline?.status ?? "unknown",
      monitored: !!endpoint,
      availability: snapshot?.availability ?? baseline?.availability ?? null,
      latency_ms: snapshot?.latency_ms ?? baseline?.latency_ms ?? null,
      lastCheckedAt: snapshot?.lastCheckedAt ?? null,
      ...(baseline ? { synthetic: true, metadata: { ...seed.metadata, throughput_mbps: baseline.throughput_mbps, packet_rate_pps: baseline.packet_rate_pps, cpu_utilization_pct: baseline.cpu_pct, interface_type: baseline.interface_type } } : {}),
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
  const edgePairs: Array<[string, string, (string | undefined)?]> = networkId === "enterprise-dc" ? [
    ["wan-uplink", "core-gateway", byId.get("core-gateway")?.endpointId],
    ["core-gateway", "perimeter-firewall"],
    ["wan-uplink", "branch-vpn-mum", byId.get("branch-vpn-mum")?.endpointId],
    ["perimeter-firewall", "distribution-switch-01"],
    ["perimeter-firewall", "distribution-switch-02"],
    ["distribution-switch-01", "core-api", byId.get("core-api")?.endpointId],
    ["distribution-switch-01", "payments-cluster", byId.get("payments-cluster")?.endpointId],
    ["distribution-switch-02", "auth-service", byId.get("auth-service")?.endpointId],
    ["distribution-switch-02", "legacy-mail-relay", byId.get("legacy-mail-relay")?.endpointId],
    ["core-api", "database-primary"],
    ["core-api", "internal-cache"],
  ] : networkSeeds.slice(1).map((seed, index) => [networkSeeds[index]!.id, seed.id, byId.get(seed.id)?.endpointId]);
  const extraNodes = nodes.filter((node) => node.type === "endpoint");
  extraNodes.forEach((node, index) => edgePairs.push([index % 2 ? "distribution-switch-02" : "distribution-switch-01", node.id, node.endpointId]));
  const edges = edgePairs.flatMap(([sourceId, targetId, endpointId]) => {
    const source = byId.get(sourceId);
    const target = byId.get(targetId);
    if (!source || !target) return [];
    const edge = monitoredEdge(source, target, endpointId ? byEndpoint.get(endpointId) : undefined);
    if (!edge.monitored && source.synthetic && target.synthetic) return [{ ...edge, status: "healthy" as const, monitored: true, latency_ms: .2 + ((source.position.x + target.position.x) % 14) / 10, utilization_pct: 18 + ((source.position.y + target.position.y) % 28), bandwidth_gbps: 10, interface: "Synthetic Fabric Telemetry" }];
    return [edge];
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
