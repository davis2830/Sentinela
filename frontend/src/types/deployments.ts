export type DeploymentSource = "ci" | "manual" | "webhook";

export interface DeploymentMarker {
  id: string;
  organization: string;
  target_type: "" | "monitoring" | "api_check";
  target_id: string | null;
  service_name: string;
  version: string;
  commit_sha: string;
  environment: string;
  author: string;
  summary: string;
  url: string;
  source: DeploymentSource;
  deployed_at: string;
  created_at: string;
}

export interface CreateDeploymentMarkerData {
  version: string;
  service_name?: string;
  target_type?: "" | "monitoring" | "api_check";
  target_id?: string | null;
  commit_sha?: string;
  environment?: string;
  author?: string;
  summary?: string;
  url?: string;
  source?: DeploymentSource;
  deployed_at?: string | null;
}
