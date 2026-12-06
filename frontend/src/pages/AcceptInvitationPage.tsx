import { apiFailure } from '../services/errors';
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { ShieldCheck, Lock, Building, CheckCircle2, AlertCircle, Loader2, ArrowRight, Eye, EyeOff } from 'lucide-react';

export default function AcceptInvitationPage() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') || new URLSearchParams(window.location.search).get('token'));
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [invData, setInvData] = useState<{
    email: string;
    organization_name: string;
    first_name: string;
    last_name: string;
    role: string;
  } | null>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    window.history.replaceState(window.history.state, '', window.location.pathname);
    if (!token) {
      setErrorMsg('El enlace de invitación no contiene un token válido.');
      setLoading(false);
      return;
    }

    const validateToken = async () => {
      try {
        const response = await api.post('organizations/invitations/validate/', { token });
        setInvData(response.data?.data);
      } catch (caughtError: unknown) {
 const err = apiFailure(caughtError);
        setErrorMsg(err.response?.data?.message || err.response?.data?.detail || 'El enlace de invitación es inválido o ha expirado.');
      } finally {
        setLoading(false);
      }
    };

    validateToken();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (password.length < 8) {
      setSubmitError('La contraseña debe contener al menos 8 caracteres.');
      return;
    }

    if (password !== confirmPassword) {
      setSubmitError('Las contraseñas no coinciden.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post('organizations/invitations/accept/', {
        token,
        password,
      });

      navigate('/login', {
        state: {
          message: '¡Cuenta activada con éxito! Ya puedes iniciar sesión con tu correo y nueva contraseña.',
        },
      });
    } catch (caughtError: unknown) {
 const err = apiFailure(caughtError);
      setSubmitError(err.response?.data?.message || err.response?.data?.detail || 'Error al activar la cuenta.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg-dark flex flex-col justify-center items-center p-4 font-sans text-text-main">
      {/* Brand Header */}
      <div className="flex items-center gap-3 font-mono font-bold text-2xl mb-8">
        <span className="text-accent-green">//</span>
        <span>sentinel</span>
      </div>

      <div className="bg-bg-card border border-border-base rounded-2xl w-full max-w-md p-8 shadow-2xl space-y-6">
        {loading ? (
          <div
            role="status"
            aria-label="Validando enlace de invitación..."
            className="py-4 space-y-5 animate-pulse"
          >
            <div className="flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-surface-2" />
              <div className="h-5 w-48 rounded bg-surface-2" />
              <div className="h-3 w-64 rounded bg-surface-2/70" />
            </div>
            <div className="space-y-3">
              <div className="h-10 w-full rounded-xl bg-surface-2" />
              <div className="h-10 w-full rounded-xl bg-surface-2" />
              <div className="h-10 w-full rounded-full bg-surface-2" />
            </div>
            <span className="sr-only">Validando enlace de invitación...</span>
          </div>
        ) : errorMsg ? (
          <div className="py-6 text-center space-y-4">
            <div className="w-12 h-12 bg-accent-red/10 border border-accent-red/30 rounded-full flex items-center justify-center mx-auto text-accent-red">
              <AlertCircle size={24} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-text-main">Enlace no disponible</h2>
              <p className="text-xs text-text-muted mt-1 font-mono">{errorMsg}</p>
            </div>
            <button
              onClick={() => navigate('/login')}
              className="w-full py-2 bg-bg-dark border border-border-base rounded-xl text-xs font-mono hover:text-accent-green transition-colors"
            >
              Ir a Iniciar Sesión
            </button>
          </div>
        ) : (
          <div>
            <div className="text-center space-y-2 mb-6">
              <div className="w-12 h-12 bg-accent-green/10 border border-accent-green/30 rounded-full flex items-center justify-center mx-auto text-accent-green">
                <ShieldCheck size={24} />
              </div>
              <h2 className="text-xl font-bold text-text-main">Aceptar Invitación</h2>
              <p className="text-xs text-text-muted">
                Has sido invitado a unirte a la organización
              </p>

              <div className="mt-3 p-3 bg-bg-dark border border-border-base rounded-xl text-left font-mono space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-accent-green">
                  <Building size={14} />
                  {invData?.organization_name}
                </div>
                <div className="text-xs text-text-muted">
                  Correo: <span className="text-text-main">{invData?.email}</span>
                </div>
                <div className="text-xs text-text-muted">
                  Rol: <span className="text-accent-blue font-semibold capitalize">{invData?.role}</span>
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">
                  Definir Contraseña Personal
                </label>
                <div className="relative">
                  <Lock size={16} className="absolute left-3 top-3 text-text-dim" />
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    placeholder="Mínimo 8 caracteres"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-bg-dark border border-border-base rounded-xl pl-9 pr-10 py-2.5 text-xs font-mono text-text-main focus:outline-none focus:border-accent-green"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-dim hover:text-text-main transition-colors p-1"
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-text-muted">
                    Confirmar Contraseña
                  </label>
                  {confirmPassword && (
                    <span
                      className={`text-xs font-medium flex items-center gap-1 ${
                        password === confirmPassword ? 'text-accent-green' : 'text-warn'
                      }`}
                    >
                      {password === confirmPassword ? (
                        <>
                          <CheckCircle2 size={12} />
                          <span>Coinciden</span>
                        </>
                      ) : (
                        <>
                          <AlertCircle size={12} />
                          <span>No coinciden</span>
                        </>
                      )}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Lock
                    size={16}
                    className={`absolute left-3 top-3 transition-colors ${
                      confirmPassword && password === confirmPassword
                        ? 'text-accent-green'
                        : confirmPassword
                        ? 'text-warn'
                        : 'text-text-dim'
                    }`}
                  />
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    placeholder="Repite tu contraseña"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={`w-full bg-bg-dark border rounded-xl pl-9 pr-10 py-2.5 text-xs font-mono text-text-main focus:outline-none ${
                      confirmPassword && password === confirmPassword
                        ? 'border-accent-green/60'
                        : confirmPassword
                        ? 'border-warn/60'
                        : 'border-border-base focus:border-accent-green'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-dim hover:text-text-main transition-colors p-1"
                  >
                    {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              {submitError && (
                <div className="p-3 bg-accent-red/10 border border-accent-red/30 rounded-xl text-accent-red text-xs font-mono">
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 bg-accent-green text-accent-fg font-semibold text-sm rounded-full hover:opacity-90 transition-opacity flex items-center justify-center gap-2 shadow-lg"
              >
                {submitting ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <>
                    Activar Cuenta e Ingresar
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
