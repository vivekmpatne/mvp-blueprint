import { describe, expect, it } from "vitest";
import { analyzeLikelyCauses, buildEventTimeline, computeImpactRadius, generateRcaReport } from "./rca";
import { buildTopologyGraph } from "./topology";
import type { TopologyEndpoint, TopologyMeasurement } from "./topology";
const eps: TopologyEndpoint[] = [{ id:"gw",name:"Core Gateway",host:"10.0.0.1",check_type:"icmp",check_target:null,enabled:true,last_checked_at:null },{ id:"api",name:"Core API",host:"10.0.2.10",check_type:"http",check_target:null,enabled:true,last_checked_at:null }];
const ms: TopologyMeasurement[] = [{endpoint_id:"gw",timestamp:"2025-01-01T00:00:00Z",check_type:"icmp",success:false,latency_ms:null,packets_sent:4,packets_received:0},{endpoint_id:"api",timestamp:"2025-01-01T00:02:00Z",check_type:"http",success:false,latency_ms:null,packets_sent:null,packets_received:null}];
describe("RCA", () => {
 it("orders evidence and labels offsets and severity",()=>{const g=buildTopologyGraph(eps,ms);const timeline=buildEventTimeline("api",eps,ms,[],g);expect(timeline[0]?.timestamp).toBe("2025-01-01T00:02:00Z");expect(timeline[0]?.severity).toBe("critical");});
 it("includes target and downstream impacted endpoints",()=>{const g=buildTopologyGraph(eps,ms);const impact=computeImpactRadius("api",g,eps,[]);expect(impact.nodes[0]?.role).toBe("origin");});
 it("ranks preceding upstream failures with caveated confidence",()=>{const g=buildTopologyGraph(eps,ms);const t=buildEventTimeline("api",eps,ms,[],g);const impact=computeImpactRadius("api",g,eps,[]);const causes=analyzeLikelyCauses("api",t,impact,g,eps,ms,[]);expect(causes[0]?.title).toContain("upstream");expect(["high","medium"].includes(causes[0]?.confidence ?? "uncertain")).toBe(true);});
 it("reports uncertainty and missing data rather than certainty",()=>{const g=buildTopologyGraph(eps,ms);const report=generateRcaReport({targetId:"api",endpoints:eps,measurements:[],alerts:[],topologyGraph:g});expect(report.dataGaps.join(" ")).toContain("SNMP");expect(report.retentionNotice).toContain("loaded telemetry");});
});
