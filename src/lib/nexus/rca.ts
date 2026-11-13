import { getConnectedNeighbors, type TopologyAlert, type TopologyEndpoint, type TopologyGraph, type TopologyMeasurement } from "./topology";

export type RcaConfidence = "high" | "medium" | "low" | "uncertain";
export type RcaInquiry = { id: string; question: string; answer: string; evidenceSources: string[]; timestamp: string };
export type SavedInvestigationMeta = { id: string; targetId: string; targetName: string; targetType: string; triggeredAt: string; primaryCause: string; confidence: RcaConfidence; blastRadiusCount: number };
export const SUGGESTED_RCA_QUERIES = ["Why was the primary cause ranked #1?", "What was the latency immediately before packet loss?", "Which components are in the blast radius?", "What checks should be performed first?", "Are there any missing data sources?"];
export type TimelineEvent = { id: string; timestamp: string; relativeOffset: string; entityName: string; entityType: string; description: string; severity: "info" | "warning" | "critical"; metricValue?: string };
export type ImpactedNode = { id: string; name: string; type: string; role: "origin" | "downstream" | "correlated"; status: string };
export type RankedCause = { id: string; rank: number; title: string; confidence: RcaConfidence; summary: string; supportingEvidence: string[]; contradictoryOrGaps: string[]; affectedComponents: string[]; recommendedChecks: string[] };
export type RcaInvestigation = { id: string; targetId: string; targetName: string; targetType: string; triggeredAt: string; incidentSummary: string; impactOverview: { blastRadiusCount: number; nodes: ImpactedNode[]; summary: string }; timeline: TimelineEvent[]; rankedCauses: RankedCause[]; dataGaps: string[]; retentionNotice: string };
export function answerRcaInquiry(investigation: RcaInvestigation, query: string): RcaInquiry {
  const normalized = query.toLowerCase(); let answer: string; let evidenceSources: string[] = [];
  if (/upstream|gateway|dependenc|primary cause|ranked/.test(normalized)) {
    const upstream = investigation.timeline.find((event) => /upstream/i.test(event.description) && event.severity === "critical");
    const target = investigation.timeline.find((event) => event.severity === "critical" && event.entityName === investigation.targetName);
    answer = upstream && target ? `Observed upstream failure at ${upstream.timestamp} (${upstream.relativeOffset}) before target issue at ${target.timestamp}. This is chronological correlation, not proof of causation.` : investigation.rankedCauses[0]?.summary ?? "No upstream failure is directly observed in this incident.";
    evidenceSources = [upstream?.id, target?.id, investigation.rankedCauses[0]?.id].filter((id): id is string => !!id);
  } else if (/latency|packet|metric|before/.test(normalized)) {
    const metrics = investigation.timeline.filter((event) => event.metricValue);
    answer = metrics.length ? metrics.map((event) => `${event.timestamp}: ${event.entityName} — ${event.metricValue}`).join("; ") : "No latency or packet metrics are available in the incident timeline.";
    evidenceSources = metrics.map((event) => event.id);
  } else if (/blast|impact|affected|downstream/.test(normalized)) {
    answer = investigation.impactOverview.nodes.length ? investigation.impactOverview.nodes.map((node) => `${node.name} (${node.role}, ${node.status})`).join("; ") : "No impacted nodes were identified from available topology and alerts.";
    evidenceSources = investigation.impactOverview.nodes.map((node) => node.id);
  } else if (/checks|next steps|fix|remediat/.test(normalized)) {
    const checks = investigation.rankedCauses[0]?.recommendedChecks ?? [];
    answer = checks.length ? checks.join("; ") : "No recommended checks can be supported. Gather more telemetry before acting.";
    evidenceSources = investigation.rankedCauses[0] ? [investigation.rankedCauses[0].id] : [];
  } else if (/certainty|missing|data gap|uncertain/.test(normalized)) {
    answer = `${investigation.dataGaps.join("; ") || "No explicit data gaps recorded."} ${investigation.retentionNotice}`;
    evidenceSources = investigation.dataGaps;
  } else answer = `No direct telemetry or topology observation in this incident correlates with '${query}'. Check device logs or upstream monitoring directly.`;
  return { id: `inquiry:${investigation.id}:${query}`, question: query, answer, evidenceSources, timestamp: investigation.triggeredAt };
}
export function generatePostmortemReport(investigation: RcaInvestigation): { markdown: string; json: string } {
  const primary = investigation.rankedCauses[0];
  const markdown = [
    `# Incident Post-Mortem: ${investigation.targetName}`, "",
    `- Status: ${investigation.incidentSummary ? "Investigated" : "Insufficient evidence"}`,
    `- Severity: ${primary?.confidence ?? "uncertain"}`, `- Incident timestamp: ${investigation.triggeredAt}`, "",
    "## Incident Summary", investigation.incidentSummary,
    primary ? `\nPrimary hypothesis: ${primary.title} (${primary.confidence} confidence). ${primary.summary}` : "\nNo cause could be ranked from available evidence.", "",
    "## Event Timeline", "| Timestamp | Component | Observed Event | Severity | Offset |", "|---|---|---|---|---|",
    ...(investigation.timeline.length ? investigation.timeline.map((event) => `| ${event.timestamp} | ${event.entityName} | ${event.description.replaceAll("|", "\\|")} | ${event.severity} | ${event.relativeOffset} |`) : ["| — | — | No timestamped observations | uncertain | — |"]), "",
    "## Blast Radius", investigation.impactOverview.summary,
    ...investigation.impactOverview.nodes.map((node) => `- ${node.role}: ${node.name} (${node.status})`), "",
    "## Recommended Remediation Steps", ...(investigation.rankedCauses.flatMap((cause) => cause.recommendedChecks).length ? [...new Set(investigation.rankedCauses.flatMap((cause) => cause.recommendedChecks))].map((check) => `- [ ] ${check}`) : ["- [ ] Gather additional telemetry before remediation."]), "",
    "## Data Gaps", ...investigation.dataGaps.map((gap) => `- ${gap}`), "", investigation.retentionNotice,
  ].join("\n");
  return { markdown, json: JSON.stringify(investigation, null, 2) };
}
type Alert = TopologyAlert & { created_at?: string };

export function getAllUpstreamNodeIds(nodeId: string, edges: Array<{ source: string; target: string }>): Set<string> {
  const upstreams = new Set<string>();
  const visited = new Set<string>([nodeId]);
  const queue = [nodeId];
  while (queue.length) {
    const current = queue.shift()!;
    for (const edge of edges) if (edge.target === current && !visited.has(edge.source)) {
      visited.add(edge.source);
      upstreams.add(edge.source);
      queue.push(edge.source);
    }
  }
  return upstreams;
}

function offsetLabel(delta: number) { const seconds = Math.max(0, Math.floor(delta / 1000)); return `${delta < 0 ? "-" : "+"}${Math.floor(seconds / 60)}m ${seconds % 60}s`; }
export function buildEventTimeline(targetId: string, endpoints: TopologyEndpoint[], measurements: TopologyMeasurement[], alerts: Alert[], topologyGraph: TopologyGraph): TimelineEvent[] {
  const endpoint = endpoints.find((item) => item.id === targetId || topologyGraph.nodes.find((node) => node.id === targetId)?.endpointId === item.id);
  const target = topologyGraph.nodes.find((node) => node.id === targetId || node.endpointId === targetId);
  const observations: Omit<TimelineEvent, "relativeOffset">[] = [];
  for (const item of measurements.filter((measurement) => measurement.endpoint_id === targetId || endpoint?.id === measurement.endpoint_id)) observations.push({ id: `probe:${item.endpoint_id}:${item.timestamp}`, timestamp: item.timestamp, entityName: endpoint?.name ?? target?.name ?? targetId, entityType: endpoint?.check_type ?? target?.type ?? "endpoint", description: item.success ? "Probe succeeded" : "Probe failed", severity: item.success ? "info" : "critical", ...(item.latency_ms != null ? { metricValue: `${item.latency_ms} ms latency` } : {}), ...(item.packets_sent != null && item.packets_received != null ? { metricValue: `${item.packets_sent - item.packets_received} packets dropped` } : {}) });
  for (const alert of alerts.filter((item) => item.endpoint_id === targetId || item.endpoint_id === endpoint?.id)) if (alert.created_at) observations.push({ id: `alert:${alert.id}`, timestamp: alert.created_at, entityName: endpoint?.name ?? target?.name ?? targetId, entityType: "alert", description: alert.title, severity: /critical|high/i.test(alert.severity) ? "critical" : "warning" });
  if (target) for (const neighborId of getAllUpstreamNodeIds(target.id, topologyGraph.edges)) {
    const upstream = topologyGraph.nodes.find((item) => item.id === neighborId);
    const upstreamEndpoint = endpoints.find((item) => item.id === upstream?.endpointId || item.name.toLowerCase() === upstream?.name.toLowerCase());
    if (!upstream || !upstreamEndpoint) continue;
    for (const measurement of measurements.filter((item) => item.endpoint_id === upstreamEndpoint.id && !item.success)) observations.push({ id: `upstream:${upstream.id}:${measurement.timestamp}`, timestamp: measurement.timestamp, entityName: upstream.name, entityType: upstream.type, description: "Upstream probe failed (association follows configured topology)", severity: "critical" });
    for (const alert of alerts.filter((item) => item.endpoint_id === upstreamEndpoint.id && ["active", "acknowledged"].includes(item.status))) if (alert.created_at) observations.push({ id: `upstream-alert:${alert.id}`, timestamp: alert.created_at, entityName: upstream.name, entityType: upstream.type, description: alert.title, severity: /critical|high/i.test(alert.severity) ? "critical" : "warning" });
  }
  observations.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const anchor = observations[0] ? Date.parse(observations[0].timestamp) : Date.now();
  return observations.map((event) => ({ ...event, relativeOffset: offsetLabel(Date.parse(event.timestamp) - anchor) }));
}
export function computeImpactRadius(targetId: string, topologyGraph: TopologyGraph, endpoints: TopologyEndpoint[], alerts: Alert[]) {
  const origin = topologyGraph.nodes.find((node) => node.id === targetId || node.endpointId === targetId);
  if (!origin) return { blastRadiusCount: 0, nodes: [] as ImpactedNode[], summary: "Target is not present in the current topology." };
  const reachable = new Set<string>(); const queue = [origin.id];
  while (queue.length) { const current = queue.shift()!; for (const edge of topologyGraph.edges.filter((item) => item.source === current)) if (!reachable.has(edge.target)) { reachable.add(edge.target); queue.push(edge.target); } }
  const affectedEndpointIds = new Set(alerts.filter((alert) => ["active", "acknowledged"].includes(alert.status)).map((alert) => alert.endpoint_id));
  const nodes: ImpactedNode[] = [{ id: origin.id, name: origin.name, type: origin.type, role: "origin", status: origin.status }];
  for (const id of reachable) { const node = topologyGraph.nodes.find((item) => item.id === id); if (node?.endpointId && affectedEndpointIds.has(node.endpointId)) nodes.push({ id: node.id, name: node.name, type: node.type, role: "downstream", status: node.status }); }
  const names = new Set(nodes.map((node) => node.id));
  for (const endpoint of endpoints) { const node = topologyGraph.nodes.find((item) => item.endpointId === endpoint.id); if (node && affectedEndpointIds.has(endpoint.id) && !names.has(node.id)) nodes.push({ id: node.id, name: node.name, type: node.type, role: "correlated", status: node.status }); }
  return { blastRadiusCount: nodes.length, nodes, summary: `${nodes.length} directly affected or correlated monitored component(s); downstream relationships follow configured topology.` };
}
export function analyzeLikelyCauses(targetId: string, timeline: TimelineEvent[], impact: ReturnType<typeof computeImpactRadius>, graph: TopologyGraph, endpoints: TopologyEndpoint[], measurements: TopologyMeasurement[], _alerts: Alert[]): RankedCause[] {
  const target = graph.nodes.find((node) => node.id === targetId || node.endpointId === targetId); if (!target) return [];
  const targetEndpoint = endpoints.find((endpoint) => endpoint.id === target.endpointId || endpoint.id === targetId);
  const failure = measurements.filter((item) => item.endpoint_id === targetEndpoint?.id && !item.success).sort((a,b) => Date.parse(a.timestamp)-Date.parse(b.timestamp))[0];
  const upstreamNames = new Set(target ? [...getAllUpstreamNodeIds(target.id, graph.edges)].map((id) => graph.nodes.find((node) => node.id === id)?.name) : []);
  const failuresBefore = timeline.filter((event) => event.severity === "critical" && upstreamNames.has(event.entityName) && failure && Date.parse(event.timestamp) <= Date.parse(failure.timestamp));
  const gaps = graph.edges.filter((edge) => edge.status === "unmonitored" || !edge.monitored).map((edge) => `Link ${edge.source} → ${edge.target} is unmonitored; ordering is inferred.`);
  if (failuresBefore.length) { const firstFailure = failuresBefore[0]; if (firstFailure) return [{ id: "upstream-failure", rank: 1, title: `Possible upstream gateway/link failure: ${firstFailure.entityName}`, confidence: gaps.length ? "medium" : "high", summary: "An upstream failed probe preceded the target failure. Topology is configured/inferred and does not prove causation.", supportingEvidence: [`Upstream failure at ${firstFailure.timestamp}`, ...(failure ? [`Target probe failure at ${failure.timestamp}`] : [])], contradictoryOrGaps: gaps.length ? gaps : ["No direct interface counters or packet capture are available."], affectedComponents: impact.nodes.map((node) => node.name), recommendedChecks: ["Check gateway interface and route health", "Compare timestamps against device logs", "Verify the physical and logical path"] }]; }
  const latency = measurements.filter((item) => item.endpoint_id === targetEndpoint?.id && item.success && item.latency_ms != null).map((item) => item.latency_ms!);
  const causes: RankedCause[] = [];
  if (failure) causes.push({ id: "endpoint-failure", rank: 1, title: "Endpoint service or host failure", confidence: gaps.length ? "medium" : "low", summary: "The target probe failed; available measurements alone cannot distinguish a service crash, host issue, or network path problem.", supportingEvidence: [`Failed probe at ${failure.timestamp}`], contradictoryOrGaps: [...gaps, "Host process, TLS, and interface-level telemetry are not available."], affectedComponents: [target.name], recommendedChecks: ["Check service and host logs", "Verify listener and TLS handshake", "Run a non-disruptive reachability check"] });
  else if (latency.length > 1 && latency.at(-1) != null && latency[0] != null && latency.at(-1)! > latency[0]! * 1.5) causes.push({ id: "latency-degradation", rank: 1, title: "Possible path congestion or endpoint saturation", confidence: "low", summary: "Latency increased across successful probes without a corresponding failure signal.", supportingEvidence: [`Latency changed from ${latency[0]} ms to ${latency.at(-1)} ms`], contradictoryOrGaps: [...gaps, "Interface utilization and host saturation metrics are unavailable."], affectedComponents: [target.name], recommendedChecks: ["Compare latency across adjacent endpoints", "Review interface utilization if available", "Check host resource metrics"] });
  return causes;
}
export function generateRcaReport(args: { targetId: string; targetType?: string; endpoints: TopologyEndpoint[]; measurements: TopologyMeasurement[]; alerts: Alert[]; topologyGraph: TopologyGraph }): RcaInvestigation {
  const { targetId, endpoints, measurements, alerts, topologyGraph } = args; const target = topologyGraph.nodes.find((node) => node.id === targetId || node.endpointId === targetId);
  const timeline = buildEventTimeline(targetId, endpoints, measurements, alerts, topologyGraph); const impactOverview = computeImpactRadius(targetId, topologyGraph, endpoints, alerts);
  const dataGaps = [...new Set([...topologyGraph.edges.filter((edge) => !edge.monitored).map((edge) => `Link ${edge.source} → ${edge.target} is unmonitored.`), ...(!measurements.length ? ["No probe measurements are available."] : []), ...(!alerts.length ? ["No alert history is available."] : []), "SNMP interface error counters are not configured."])];
  return { id: `rca:${targetId}:${Date.now()}`, targetId, targetName: target?.name ?? endpoints.find((item) => item.id === targetId)?.name ?? targetId, targetType: args.targetType ?? target?.type ?? "endpoint", triggeredAt: timeline.at(-1)?.timestamp ?? new Date().toISOString(), incidentSummary: timeline.length ? `${timeline.length} timestamped observations are available. Causes are ranked from probe evidence and inferred topology.` : "Insufficient telemetry to reconstruct an incident; treat any conclusions as uncertain.", impactOverview, timeline, rankedCauses: analyzeLikelyCauses(targetId, timeline, impactOverview, topologyGraph, endpoints, measurements, alerts), dataGaps, retentionNotice: "Analysis uses the dashboard's currently loaded telemetry window; missing observations may change the ranking." };
}
