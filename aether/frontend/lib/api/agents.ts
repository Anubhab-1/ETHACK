import { apiFetch } from "./client";

export const agentsApi = {
  agentsSimulation: (wardId: number, customObjective?: string) =>
    apiFetch<{
      ward_id: number;
      ward_name: string;
      city: string;
      current_aqi: number;
      dialogue: { agent: string; message: string; avatar: string }[];
      decree: string;
    }>(
      `/api/agents/simulation?ward_id=${wardId}${
        customObjective ? `&custom_objective=${encodeURIComponent(customObjective)}` : ""
      }`,
      { method: "POST" }
    ),

  invokeAgentTool: (toolName: string, wardId: number, extra?: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(
      `/api/agents/tools/invoke?tool_name=${encodeURIComponent(toolName)}&ward_id=${wardId}${
        extra
          ? Object.entries(extra)
              .map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
              .join("")
          : ""
      }`,
      { method: "POST" }
    ),

  getCausalImpact: (
    wardId: number,
    interventionType = "combined_emergency",
    preDays = 30,
    postDays = 14
  ) =>
    apiFetch<{
      ward_id: number;
      ward_name: string;
      causal_estimate: {
        average_treatment_effect_ugm3: number;
        confidence_interval_95: [number, number];
        p_value: number;
        statistically_significant: boolean;
        effect_magnitude: string;
      };
      time_series: {
        actual: number[];
        counterfactual: number[];
        dates: string[];
        intervention_index: number;
      };
      interpretation: string;
      health_impact: {
        hospital_admissions_prevented: number;
        economic_value_saved_lakhs_inr: number;
      };
    }>(
      `/api/agents/causal-impact?ward_id=${wardId}&intervention_type=${encodeURIComponent(
        interventionType
      )}&pre_days=${preDays}&post_days=${postDays}`
    ),

  getDeliberationHistory: (wardId: number, limit = 10) =>
    apiFetch<{
      ward_id: number;
      ward_name: string;
      deliberation_history: {
        id?: number;
        timestamp: string;
        consensus_action: string;
        expected_aqi_reduction: number;
        health_impact: string;
        economic_cost: string;
        confidence: number;
        dissenting_views: string;
        evidence_citations: string[];
        timeline: string;
        agent_count: number;
        avg_agent_confidence: number;
      }[];
      learning_insights: string[];
    }>(`/api/agents-advanced/audit/${wardId}?limit=${limit}`),

  getWardKnowledgeGraph: (wardId: number) =>
    apiFetch<{
      ward_id: number;
      nodes: Record<string, unknown>[];
      edges: { source: string; target: string; relation: string }[];
      summary: { total_industries: number; total_violations: number };
    }>(`/api/agents/knowledge-graph?ward_id=${wardId}`),

  getPageRankPolluters: (city = "Kolkata") =>
    apiFetch<{
      city: string;
      top_polluters: {
        industry_id: string;
        name: string;
        pagerank_score?: number;
        influence_score?: number;
        permit_status: string;
        violations: number;
      }[];
      graph_stats: Record<string, unknown>;
    }>(`/api/agents/pagerank-polluters?city=${encodeURIComponent(city)}`),

  voiceCommand: (command: string, city: string, wards: string[]) =>
    apiFetch<{
      action: string;
      parameters: Record<string, any>;
      speech_response: string;
    }>("/api/agents/voice-command", {
      method: "POST",
      body: JSON.stringify({ command, city, wards }),
    }),

  getCityCausalHistory: (city = "Kolkata") =>
    apiFetch<any[]>(`/api/causal-impact/city-history?city=${encodeURIComponent(city)}`),
};
