import { describe, expect, it } from "vitest";
import { generatePostmortemReport, generateRcaReport } from "./rca";
import { buildTopologyGraph } from "./topology";

describe("incident workflow", () => {
  it("exports all postmortem sections without undefined values", () => {
    const graph = buildTopologyGraph([], []);
    const investigation = generateRcaReport({ targetId: "unknown", endpoints: [], measurements: [], alerts: [], topologyGraph: graph });
    const output = generatePostmortemReport(investigation);
    expect(output.markdown).toContain("## Incident Summary");
    expect(output.markdown).toContain("## Event Timeline");
    expect(output.markdown).toContain("## Blast Radius");
    expect(output.markdown).toContain("## Recommended Remediation Steps");
    expect(output.markdown).not.toContain("undefined");
    expect(JSON.parse(output.json).targetId).toBe("unknown");
  });
  it("maps an endpoint investigation into an export payload", () => {
    const graph = buildTopologyGraph([{ id: "x", name: "Core API", host: "10.0.0.2", check_type: "http", check_target: null, enabled: true, last_checked_at: null }], []);
    const node = graph.nodes.find((item) => item.endpointId === "x");
    expect(node).toBeDefined();
    const result = generatePostmortemReport(generateRcaReport({ targetId: "x", endpoints: [{ id: "x", name: "Core API", host: "10.0.0.2", check_type: "http", check_target: null, enabled: true, last_checked_at: null }], measurements: [], alerts: [], topologyGraph: graph }));
    expect(result.markdown).toContain("Core API");
    expect(JSON.parse(result.json).targetId).toBe("x");
  });
});
