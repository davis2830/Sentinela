import React from "react";
import type { IncidentStatus } from "../../types/incidents";
import type { StatusPill } from "../common/module";
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Cpu,
  Globe,
  Lock,
  Plug,
  Search,
  Server,
  Shield,
  ShieldAlert,
  Wrench,
  XCircle,
} from "lucide-react";

type StatusTone = React.ComponentProps<typeof StatusPill>["tone"];
type StatusShape = React.ComponentProps<typeof StatusPill>["shape"];

export const LIFECYCLE_STEPS: {
  status: IncidentStatus;
  label: string;
  icon: import("lucide-react").LucideIcon;
}[] = [
  { status: "open", label: "Abierto", icon: AlertOctagon },
  { status: "investigating", label: "Investigando", icon: Search },
  { status: "identified", label: "Identificado", icon: Wrench },
  { status: "mitigated", label: "Mitigado", icon: ShieldAlert },
  { status: "resolved", label: "Resuelto", icon: CheckCircle2 },
  { status: "closed", label: "Cerrado", icon: XCircle },
];

export function getIncidentStatusMeta(status: IncidentStatus): {
  label: string;
  tone: StatusTone;
  shape: StatusShape;
} {
  switch (status) {
    case "open":
      return { label: "Abierto", tone: "danger", shape: "alert" };
    case "investigating":
      return { label: "Investigando", tone: "warning", shape: "clock" };
    case "identified":
      return { label: "Identificado", tone: "warning", shape: "clock" };
    case "mitigated":
      return { label: "Mitigado", tone: "neutral", shape: "check" };
    case "resolved":
      return { label: "Resuelto", tone: "success", shape: "check" };
    case "closed":
      return { label: "Cerrado", tone: "muted", shape: "check" };
  }
}

export function getIncidentModuleIcon(targetType?: string, size = 14): React.ReactNode {
  switch (targetType) {
    case "monitoring":
      return <Globe size={size} className="text-ok shrink-0" aria-hidden="true" />;
    case "ssl":
      return <Lock size={size} className="text-down shrink-0" aria-hidden="true" />;
    case "dns":
      return <Activity size={size} className="text-accent shrink-0" aria-hidden="true" />;
    case "domain":
      return <Globe size={size} className="text-accent shrink-0" aria-hidden="true" />;
    case "api_check":
      return <Plug size={size} className="text-warn shrink-0" aria-hidden="true" />;
    case "security_headers":
      return <Shield size={size} className="text-accent shrink-0" aria-hidden="true" />;
    case "agent_probe":
      return <Cpu size={size} className="text-accent shrink-0" aria-hidden="true" />;
    default:
      return <Server size={size} className="text-muted shrink-0" aria-hidden="true" />;
  }
}
