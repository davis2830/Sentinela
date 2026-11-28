import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Plus,
  Radio,
  RotateCw,
  Server,
  Settings2,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import ModalSurface from "../common/ModalSurface";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import type { AgentProbe, ProbeInstallation } from "../../types/agent_probe";
import { useAuthStore } from "../../store/authStore";
import { useConnectivityRefresh } from "../../hooks/useConnectivityRefresh";
import {
  CommandBlock,
  InstallTabBar,
  InstallationInstructions,
  quickInstall,
  type InstallPlatform,
  type InstallTab,
} from "./Senti9Installation";

export { CommandBlock, InstallationInstructions } from "./Senti9Installation";

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function tabToBackendPlatform(tab: InstallTab): InstallPlatform {
  return tab === "windows" ? "windows" : "linux";
}

export default function Senti9Setup({
  isOpen,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const quota = useConnectivityRefresh().subscription?.usage?.private_agents;
  const identity = useAuthStore((s) => s.user?.id);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [tab, setTab] = useState<InstallTab>("linux");
  const [distribution, setDistribution] = useState<"registry" | "local">(
    "registry",
  );
  const [probe, setProbe] = useState<AgentProbe | null>(null);
  const [profile, setProfile] = useState<ProbeInstallation | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [token, setToken] = useState("");
  const [downloaded, setDownloaded] = useState(false);
  const [copiedPrimary, setCopiedPrimary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [verified, setVerified] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const active = useRef(0);
  const profileRequest = useRef<AbortController | null>(null);

  const invalidateRequests = useCallback(() => {
    active.current++;
    profileRequest.current?.abort();
  }, []);

  const resetState = useCallback(() => {
    active.current++;
    profileRequest.current?.abort();
    setToken("");
    setProbe(null);
    setProfile(null);
    setLoadingProfile(false);
    setName("");
    setTab("linux");
    setDistribution("registry");
    setError("");
    setDownloaded(false);
    setCopiedPrimary(false);
    setVerified(false);
    setTimedOut(false);
    setElapsedSeconds(0);
    setBusy(false);
  }, []);

  const close = () => {
    resetState();
    onClose();
  };

  useEffect(() => {
    resetState();
    return invalidateRequests;
  }, [identity, isOpen, resetState, invalidateRequests]);

  // Live heartbeat polling starts immediately as soon as the guardian is registered
  useEffect(() => {
    if (!isOpen || !probe?.id || verified) return;
    const controller = new AbortController();
    const startTime = Date.now();
    const deadline = startTime + 120_000;
    let checking = false;

    const ticker = setInterval(() => {
      const secs = Math.floor((Date.now() - startTime) / 1000);
      setElapsedSeconds(secs);
      if (secs >= 120) {
        setTimedOut(true);
      }
    }, 1000);

    const check = async () => {
      if (Date.now() >= deadline) {
        setTimedOut(true);
        return;
      }
      if (document.hidden || checking) return;
      checking = true;
      try {
        const r = await api.get(`agent-probes/${probe.id}/detail/`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const current = r.data.data as AgentProbe;
        if (current.last_heartbeat) {
          setVerified(true);
          setTimedOut(false);
          setProbe(current);
          void queryClient.invalidateQueries({ queryKey: ["agent-probes"] });
        }
      } catch {
        // Keep polling silently on transient read error unless aborted
      } finally {
        checking = false;
      }
    };

    const timer = setInterval(() => {
      if (Date.now() >= deadline) {
        setTimedOut(true);
        controller.abort();
        clearInterval(timer);
      } else {
        void check();
      }
    }, 5_000);

    return () => {
      controller.abort();
      clearInterval(timer);
      clearInterval(ticker);
    };
  }, [isOpen, probe?.id, attempt, queryClient, verified]);

  if (!isOpen) return null;

  const fetchProfile = async (
    probeId: string,
    nextPlatform: InstallPlatform,
    nextDistribution: "registry" | "local",
  ) => {
    profileRequest.current?.abort();
    const controller = new AbortController();
    profileRequest.current = controller;
    const generation = active.current;
    setLoadingProfile(true);
    try {
      const r = await api.get(`agent-probes/${probeId}/installation/`, {
        params: { platform: nextPlatform, distribution: nextDistribution },
        signal: controller.signal,
      });
      if (!controller.signal.aborted && generation === active.current) {
        setProfile(r.data.data);
        setError("");
      }
    } catch {
      if (controller.signal.aborted || generation !== active.current) return;
      setError(
        "No se pudo actualizar el comando para esa plataforma. El token no cambió.",
      );
    } finally {
      if (!controller.signal.aborted && generation === active.current) {
        setLoadingProfile(false);
      }
    }
  };

  const handleTabChange = (nextTab: InstallTab) => {
    const prevBackendPlatform = tabToBackendPlatform(tab);
    const nextBackendPlatform = tabToBackendPlatform(nextTab);
    setTab(nextTab);
    if (probe?.id && prevBackendPlatform !== nextBackendPlatform) {
      void fetchProfile(probe.id, nextBackendPlatform, distribution);
    }
  };

  const register = async () => {
    const generation = active.current;
    setBusy(true);
    setError("");
    try {
      const r = await api.post("agent-probes/", {
        name: name.trim(),
        platform: tabToBackendPlatform(tab),
        distribution,
      });
      if (generation !== active.current) return;
      const data = r.data.data as AgentProbe;
      setToken(data.raw_token || "");
      setProbe({ ...data, raw_token: undefined });
      setProfile(data.installation || null);
      setElapsedSeconds(0);
      setTimedOut(false);
      void queryClient.invalidateQueries({ queryKey: ["agent-probes"] });
      void queryClient.invalidateQueries({ queryKey: ["org-subscription"] });
      onSuccess?.();
    } catch (err: unknown) {
      if (generation === active.current) {
        setError(
          apiFailure(err).message ||
            "No se pudo registrar. Comprueba el nombre, tu cuota y la conexión.",
        );
      }
    } finally {
      if (generation === active.current) setBusy(false);
    }
  };

  const downloadToken = () => {
    let url: string | undefined;
    try {
      if (!token) throw new Error();
      url = URL.createObjectURL(new Blob([token], { type: "text/plain" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${profile?.container_name || `senti9-${probe?.id.slice(0, 8)}`}-token.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setDownloaded(true);
    } catch {
      setError(
        "No se pudo preparar la descarga. Mantén este panel abierto y reintenta.",
      );
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  };

  const filename = profile
    ? `${profile.container_name}-token.txt`
    : `senti9-${probe?.id.slice(0, 8) || "agent"}-token.txt`;

  const primaryCommand = profile?.configured
    ? tab === "compose"
      ? profile.compose_yaml || ""
      : quickInstall(profile, filename)
    : "";

  const copyPrimaryCommand = async () => {
    if (!primaryCommand) return;
    try {
      await navigator.clipboard.writeText(primaryCommand);
      setCopiedPrimary(true);
      setTimeout(() => setCopiedPrimary(false), 2000);
    } catch {
      setError("No se pudo copiar al portapapeles. Selecciona el bloque manualmente.");
    }
  };

  const atQuotaLimit = Boolean(
    quota && !quota.is_unlimited && quota.current >= quota.limit,
  );

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md grid place-items-center p-3 sm:p-5"
      onClick={close}
    >
      <ModalSurface
        label="Registrar guardián Senti9"
        focusKey={probe ? "registered" : "form"}
        onClose={close}
        className="bg-bg-card border border-border-base rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col text-sm overflow-hidden"
      >
        {/* Header */}
        <header className="flex items-center justify-between px-5 py-4 border-b border-border-base bg-bg-dark/40">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-accent-green/10 border border-accent-green/25 text-accent-green grid place-items-center shrink-0">
              <Server size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-text-main truncate">
                {probe ? `Conectar ${probe.name}` : "Registrar guardián Senti9"}
              </h2>
              <p className="text-xs text-text-muted truncate">
                {probe
                  ? "Descarga el token único, ejecuta el comando y confirma la señal en vivo."
                  : "Elige un nombre y plataforma para generar el comando de despliegue."}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar panel de registro"
            className="w-8 h-8 rounded-lg grid place-items-center text-text-muted hover:text-text-main hover:bg-white/5 transition-colors cursor-pointer"
            onClick={close}
          >
            <X size={16} />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="min-h-0 overflow-y-auto p-5 space-y-4">
          {error && (
            <p
              role="alert"
              className="p-3 border border-rose-500/40 bg-rose-500/10 rounded-xl text-rose-300 text-xs leading-relaxed"
            >
              {error}
            </p>
          )}

          {/* PHASE 1: Name + Platform Tabs */}
          {!probe ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void register();
              }}
            >
              {quota && !quota.is_unlimited && (
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border-base bg-bg-dark/60 text-xs text-text-muted">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent-green" />
                  <span>
                    {quota.current} de {quota.limit}{" "}
                    {quota.limit === 1 ? "guardián usado" : "guardianes usados"} en tu plan.
                  </span>
                </div>
              )}

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-text-main">
                  Nombre del guardián
                </span>
                <input
                  required
                  autoFocus
                  maxLength={150}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej: Oficina Central · Oracle VM"
                  className="w-full min-h-10 px-3.5 rounded-xl bg-bg-dark border border-border-base text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green text-sm"
                />
              </label>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-text-main">
                  Plataforma
                </span>
                <InstallTabBar value={tab} onChange={setTab} />
              </div>

              <div className="p-3 rounded-xl border border-border-base/70 bg-bg-dark/40 text-xs text-text-muted flex items-start gap-2.5">
                <ShieldCheck
                  size={15}
                  className="text-sky-400 shrink-0 mt-0.5"
                />
                <span>
                  Solo usa conexiones salientes HTTPS (puerto 443) hacia Sentinel.
                  No necesitas abrir puertos entrantes en tu firewall.
                </span>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-border-base/60">
                <button
                  type="button"
                  onClick={close}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-text-muted hover:text-text-main cursor-pointer !min-h-0"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy || !name.trim() || atQuotaLimit}
                  className="px-5 py-2 rounded-xl bg-accent-green hover:bg-accent-green/90 text-black font-semibold text-xs inline-flex items-center gap-2 shadow-md shadow-accent-green/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed !min-h-0"
                >
                  {busy ? (
                    <Loader2 className="animate-spin" size={14} />
                  ) : (
                    <Terminal size={14} />
                  )}
                  <span>Registrar y obtener comando</span>
                </button>
              </div>
            </form>
          ) : (
            /* PHASE 2: Live Signal + One-Time Token + Copyable Command */
            <div className="space-y-4">
              {/* Live Signal Status Banner */}
              {verified ? (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CheckCircle2
                      size={18}
                      className="text-emerald-400 shrink-0 mt-0.5"
                    />
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-sm font-semibold text-emerald-200">
                        {probe.name} conectado
                      </p>
                      <p className="text-xs text-text-muted font-mono truncate">
                        {[
                          probe.hostname || null,
                          probe.version ? `v${probe.version}` : null,
                          probe.last_heartbeat
                            ? `señal ${new Date(probe.last_heartbeat).toLocaleTimeString()}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const id = probe.id;
                        close();
                        navigate(`/monitoring?create=1&agent=${id}`);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-accent-green hover:bg-accent-green/90 text-black font-semibold text-xs transition-colors cursor-pointer !min-h-0"
                    >
                      <Plus size={14} />
                      <span>Crear monitor interno</span>
                    </button>
                  </div>
                </div>
              ) : timedOut ? (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <AlertTriangle
                        size={17}
                        className="text-amber-400 shrink-0 mt-0.5"
                      />
                      <div className="space-y-1 text-xs">
                        <p className="font-semibold text-amber-200">
                          Sin señal después de 2 minutos
                        </p>
                        <p className="text-text-muted">
                          Causas más frecuentes:
                        </p>
                        <ul className="list-disc pl-4 space-y-0.5 text-text-muted">
                          <li>
                            Sin salida directa por puerto 443 hacia{" "}
                            <code className="font-mono text-text-main">
                              {profile?.server_url || "Sentinel"}
                            </code>{" "}
                            (Senti9 no utiliza proxy HTTP/HTTPS corporativo).
                          </li>
                          <li>
                            El archivo <code className="font-mono text-text-main">{filename}</code>{" "}
                            no está en la carpeta actual o no tiene permiso de lectura para UID 10001.
                          </li>
                          <li>
                            Reloj del servidor desajustado o certificado de CA privada sin configurar (
                            <code className="font-mono">SENTININE_CONTROL_CA_FILE</code>).
                          </li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {profile?.diagnostic_command && (
                    <CommandBlock
                      label="Diagnóstico local (ejecutar en el host)"
                      command={profile.diagnostic_command}
                    />
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTimedOut(false);
                        setElapsedSeconds(0);
                        setAttempt((x) => x + 1);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border-base bg-bg-dark hover:bg-white/5 text-text-main text-xs font-medium cursor-pointer !min-h-0"
                    >
                      <RotateCw size={13} />
                      <span>Reintentar espera</span>
                    </button>
                    {primaryCommand && (
                      <button
                        type="button"
                        onClick={() => void copyPrimaryCommand()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-xs font-medium cursor-pointer !min-h-0"
                      >
                        {copiedPrimary ? <Check size={13} /> : <Copy size={13} />}
                        <span>
                          {copiedPrimary ? "Comando copiado" : "Volver a copiar comando"}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-border-base bg-bg-dark/70 px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Radio
                      size={15}
                      className="text-accent-green animate-pulse shrink-0"
                    />
                    <span className="text-xs font-medium text-text-main">
                      Esperando la primera señal…
                    </span>
                    <span className="font-mono text-xs text-accent-green tabular-nums">
                      {formatElapsed(elapsedSeconds)}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-text-dim shrink-0">
                    comprobando cada 5 s
                  </span>
                </div>
              )}

              {/* Step 1: One-time token file download */}
              <section className="rounded-xl border border-accent-green/30 bg-accent-green/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <KeyRound
                    size={16}
                    className="text-accent-green shrink-0 mt-0.5"
                  />
                  <div className="space-y-0.5 min-w-0">
                    <h3 className="text-xs font-semibold text-text-main">
                      1. Descarga el archivo de token único
                    </h3>
                    <p className="text-[11px] text-text-muted leading-relaxed">
                      El token se entrega una sola vez y se monta como archivo de
                      solo lectura (<code className="font-mono">SENTININE_TOKEN_FILE</code>)
                      para no exponerlo en el historial de terminal.
                    </p>
                  </div>
                </div>
                {token && (
                  <button
                    type="button"
                    onClick={downloadToken}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer !min-h-0 ${
                      downloaded
                        ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20"
                        : "bg-accent-green hover:bg-accent-green/90 text-black shadow-sm"
                    }`}
                  >
                    {downloaded ? <Check size={14} /> : <Download size={14} />}
                    <span>
                      {downloaded ? "Descargado · Repetir" : `Descargar ${filename}`}
                    </span>
                  </button>
                )}
              </section>

              {/* Step 2: Platform tabs + Ready-to-copy command */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-text-main">
                    2. Ejecuta en la carpeta donde guardaste {filename}
                  </h3>
                  {loadingProfile && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-text-dim">
                      <Loader2 size={12} className="animate-spin" />
                      Actualizando…
                    </span>
                  )}
                </div>

                <InstallTabBar value={tab} onChange={handleTabChange} />

                {profile && !profile.configured ? (
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-200 text-xs space-y-1"
                  >
                    <strong>Servidor de control pendiente de configurar.</strong>
                    <p className="text-text-muted">
                      Configura <code className="font-mono">SENTI9_CONTROL_URL</code> con
                      la URL HTTPS de Sentinel accesible desde tu red.
                    </p>
                  </div>
                ) : profile ? (
                  <>
                    {profile.server_url?.startsWith("http:") && (
                      <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-[11px]">
                        Laboratorio local ({profile.server_url}). Para redes externas, configura{" "}
                        <code className="font-mono">SENTI9_CONTROL_URL</code> con HTTPS.
                      </div>
                    )}

                    <CommandBlock
                      label={
                        tab === "compose"
                          ? "docker-compose.yml (guardar y ejecutar: docker compose up -d)"
                          : tab === "windows"
                            ? "PowerShell (Docker Desktop)"
                            : "Bash (Docker Engine)"
                      }
                      command={primaryCommand}
                      description={
                        tab === "compose"
                          ? `Guarda este archivo junto a ${filename} (en Linux aplica chmod 0400 y chown 10001:10001 al token) y ejecuta docker compose up -d.`
                          : tab === "windows"
                            ? `Abre PowerShell en la carpeta con ${filename} y pega el comando.`
                            : `Abre Bash en la carpeta con ${filename} y pega el comando.`
                      }
                    />
                  </>
                ) : (
                  <div className="flex items-center justify-center gap-2 py-6 text-xs text-text-muted">
                    <Loader2 size={15} className="animate-spin text-accent-green" />
                    <span>Preparando comando…</span>
                  </div>
                )}
              </section>

              {/* Optional advanced details (local package / custom token path / diagnostics) */}
              {profile && (
                <details className="group rounded-xl border border-border-base/70 bg-bg-dark/30 overflow-hidden">
                  <summary className="list-none [&::-webkit-details-marker]:hidden [&::marker]:hidden flex items-center justify-between px-3.5 py-2.5 cursor-pointer text-xs font-medium text-text-muted hover:text-text-main transition-colors select-none">
                    <span className="flex items-center gap-2">
                      <Settings2 size={14} className="text-text-dim" />
                      <span>Opciones avanzadas (imagen local, ruta manual, diagnóstico)</span>
                    </span>
                    <ChevronDown
                      size={14}
                      className="text-text-dim transition-transform duration-200 group-open:rotate-180"
                    />
                  </summary>
                  <div className="p-3.5 pt-2 border-t border-white/5 space-y-3">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-text-muted">
                        Fuente de la imagen
                      </span>
                      <select
                        value={distribution}
                        onChange={(e) => {
                          const next = e.target.value as "registry" | "local";
                          setDistribution(next);
                          if (probe?.id) {
                            void fetchProfile(
                              probe.id,
                              tabToBackendPlatform(tab),
                              next,
                            );
                          }
                        }}
                        className="min-h-9 rounded-lg px-2.5 bg-bg-dark border border-border-base text-text-main text-xs"
                      >
                        <option value="registry">
                          Registro oficial ({profile.image})
                        </option>
                        <option value="local">Paquete local verificado</option>
                      </select>
                    </label>

                    <InstallationInstructions
                      key={`${profile.platform}:${profile.distribution}`}
                      profile={profile}
                      tokenReady
                    />
                  </div>
                </details>
              )}

              {/* Footer */}
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-border-base/60">
                <span className="text-[11px] text-text-dim">
                  {verified
                    ? "Listo para recibir monitores internos."
                    : "Puedes cerrar; el guardián aparecerá como «Esperando señal» en la lista."}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={close}
                    className="px-3.5 py-1.5 rounded-lg border border-border-base hover:bg-white/5 text-text-main text-xs font-medium transition-colors cursor-pointer !min-h-0"
                  >
                    {verified ? "Cerrar" : "Ver en lista"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </ModalSurface>
    </div>,
    document.body,
  );
}
