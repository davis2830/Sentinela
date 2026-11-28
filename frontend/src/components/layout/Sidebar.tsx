import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Bell,
  Building,
  Crown,
  FileText,
  Globe,
  LayoutDashboard,
  Lock,
  Plug,
  Send,
  Server,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  User,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { api } from "../../services/api";
import { useAuthStore } from "../../store/authStore";
import type { SubscriptionSummary } from "../../types/organization";
import { canNavigate } from "./PortalAccess";
import SidebarFrame, {
  type NavAttentionCount,
  type SidebarFooterMeta,
} from "./SidebarFrame";

interface NavItemConfig {
  to: string;
  icon: LucideIcon;
  label: string;
  /** Optional plan gate checker returning tooltip text when unavailable in current plan */
  planGate?: (sub: SubscriptionSummary) => string | undefined;
}

interface NavGroupConfig {
  id: string;
  title: string;
  icon: LucideIcon;
  items: NavItemConfig[];
}

interface NavSummaryResponse {
  items: Record<string, NavAttentionCount>;
  groups: Record<string, NavAttentionCount>;
}

const navGroups: NavGroupConfig[] = [
  {
    id: "conectividad",
    title: "Conectividad",
    icon: Zap,
    items: [
      { to: "/monitoring", icon: Zap, label: "Uptime y latencia" },
      {
        to: "/senti9",
        icon: Server,
        label: "Guardianes Senti9",
        planGate: (sub) =>
          sub.limits?.max_private_agents === 0
            ? "Disponible en el plan Pro"
            : undefined,
      },
      { to: "/ssl", icon: Lock, label: "Certificados SSL" },
      { to: "/dns", icon: Globe, label: "Registros DNS" },
      { to: "/domains", icon: FileText, label: "Dominios WHOIS" },
      { to: "/api-checks", icon: Plug, label: "Endpoints API" },
      { to: "/security-headers", icon: ShieldCheck, label: "Cabeceras de seguridad" },
    ],
  },
  {
    id: "gestion",
    title: "Gestión",
    icon: Sliders,
    items: [
      { to: "/gestion", icon: LayoutDashboard, label: "Resumen de gestión" },
      { to: "/alerts", icon: Bell, label: "Alertas" },
      { to: "/incidents", icon: AlertTriangle, label: "Incidentes" },
      {
        to: "/maintenance",
        icon: Wrench,
        label: "Mantenimientos",
        planGate: (sub) =>
          sub.limits?.maintenance_windows === false
            ? "Disponible en el plan Business"
            : undefined,
      },
      { to: "/status-page", icon: Activity, label: "Página de estado" },
      { to: "/notifications", icon: Send, label: "Notificaciones" },
      {
        to: "/reports",
        icon: FileText,
        label: "Reportes",
        planGate: (sub) =>
          sub.limits?.sla_reports === false
            ? "Disponible en el plan Pro"
            : undefined,
      },
    ],
  },
  {
    id: "sistema",
    title: "Sistema",
    icon: Settings,
    items: [
      { to: "/organization", icon: Building, label: "Organización y planes" },
      { to: "/audit-logs", icon: ShieldAlert, label: "Registros de auditoría" },
      { to: "/users", icon: Users, label: "Usuarios y equipos" },
      { to: "/profile", icon: User, label: "Mi perfil" },
    ],
  },
];

function shortPlanLabel(sub?: SubscriptionSummary): string {
  if (!sub) return "";
  if (sub.plan_tier === "free") return "Starter";
  if (sub.plan_tier === "pro") return "Pro";
  if (sub.plan_tier === "business") return "Business";
  if (sub.plan_tier === "enterprise") return "Enterprise";
  return sub.plan_name || "";
}

export default function Sidebar() {
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const organizationId = user?.organization?.id;

  const [desktopCollapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("sentinel_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [mobile, setMobile] = useState(
    () => window.matchMedia("(max-width: 767px)").matches,
  );
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setMobile(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => setExpanded(false), [location.pathname]);

  // Share the cached subscription query used across the app for real plan & usage footer
  const { data: subscription } = useQuery<SubscriptionSummary>({
    queryKey: ["org-subscription", organizationId],
    queryFn: async () =>
      (await api.get("organizations/current/subscription/")).data?.data,
    enabled: Boolean(organizationId),
    staleTime: 60_000,
  });

  // Single lightweight endpoint for real sidebar attention dots (refreshed every 60s)
  const { data: navSummary } = useQuery<NavSummaryResponse>({
    queryKey: ["org-nav-summary", organizationId],
    queryFn: async () =>
      (await api.get("organizations/current/nav-summary/")).data?.data,
    enabled: Boolean(organizationId),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const groups = useMemo(() => {
    return navGroups
      .map((group) => ({
        id: group.id,
        title: group.title,
        icon: group.icon,
        defaultOpen: group.id === "conectividad",
        attention: navSummary?.groups?.[group.id],
        items: [
          ...group.items,
          ...(group.id === "sistema" && user?.is_superuser
            ? [
                {
                  to: import.meta.env.PROD
                    ? "https://admin.sentinel.gctechops.com/"
                    : "/admin/login",
                  icon: Crown,
                  label: "Administración de plataforma",
                },
              ]
            : []),
        ]
          .filter((item) => canNavigate(user, item.to))
          .map((item) => ({
            to: item.to,
            icon: item.icon,
            label: item.label,
            active:
              location.pathname === item.to ||
              location.pathname.startsWith(item.to + "/"),
            attention: navSummary?.items?.[item.to],
            planHint:
              subscription && item.planGate
                ? item.planGate(subscription)
                : undefined,
          })),
      }))
      .filter((group) => group.items.length > 0);
  }, [location.pathname, navSummary, subscription, user]);

  const footerMeta = useMemo<SidebarFooterMeta | undefined>(() => {
    if (!user?.organization?.name) return undefined;
    const planName = shortPlanLabel(subscription);
    let usageText: string | undefined;
    if (subscription?.usage) {
      const agents = subscription.usage.private_agents;
      const targets = subscription.usage.targets;
      if (agents && !agents.is_unlimited && agents.limit > 0) {
        usageText = `${agents.current} de ${agents.limit} ${
          agents.limit === 1 ? "guardián" : "guardianes"
        }`;
      } else if (targets && !targets.is_unlimited && targets.limit > 0) {
        usageText = `${targets.current} de ${targets.limit} monitores`;
      }
    }
    const showUpgrade =
      Boolean(subscription) &&
      subscription?.plan_tier !== "business" &&
      subscription?.plan_tier !== "enterprise";

    return {
      organizationName: user.organization.name,
      planName: planName || "Plan",
      planTier: subscription?.plan_tier,
      usageText,
      showUpgrade,
    };
  }, [subscription, user?.organization?.name]);

  const collapsed = mobile ? !expanded : desktopCollapsed;

  return (
    <SidebarFrame
      sections={[
        {
          id: "home",
          items: [
            {
              to: "/dashboard",
              label: "Panel principal",
              icon: LayoutDashboard,
              active: location.pathname === "/dashboard",
            },
          ],
        },
        {
          id: "operaciones",
          label: "Operaciones",
          groups: groups.filter((group) => group.id !== "sistema"),
        },
        {
          id: "configuracion",
          label: "Configuración",
          groups: groups.filter((group) => group.id === "sistema"),
        },
      ]}
      collapsed={collapsed}
      footerMeta={footerMeta}
      onToggle={() => {
        if (mobile) setExpanded(!expanded);
        else
          setCollapsed((previous) => {
            try {
              localStorage.setItem(
                "sentinel_sidebar_collapsed",
                String(!previous),
              );
            } catch {
              /* Storage is optional; keep the current in-memory navigation state. */
            }
            return !previous;
          });
      }}
      className={
        mobile
          ? expanded
            ? "absolute left-0 top-14 bottom-0 z-30 shadow-2xl"
            : "!w-14"
          : ""
      }
      onNavigate={() => setExpanded(false)}
    />
  );
}
