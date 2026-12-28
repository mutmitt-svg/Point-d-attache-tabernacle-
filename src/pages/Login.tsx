import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Building2, Eye, EyeOff, QrCode, ShieldCheck, WifiOff } from 'lucide-react';
import { PILLAR_OF_FIRE_PHOTO } from '../components/LoadingScreen';
import { signInWithGoogle, signInWithUsername } from '../lib/auth';
import { submitPasswordResetRequest } from '../lib/db';
import { ThemeToggle } from '../lib/theme';

function friendlyAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('invalid-credential') || msg.includes('wrong-password') || msg.includes('user-not-found')) {
    return "Nom d'utilisateur ou mot de passe incorrect.";
  }
  if (msg.includes('too-many-requests')) {
    return 'Trop de tentatives. Veuillez réessayer dans quelques minutes.';
  }
  if (msg.includes('operation-not-allowed')) {
    return "La connexion par mot de passe n'est pas encore activée dans Firebase Console (Authentication → Sign-in method → E-mail/Mot de passe).";
  }
  return msg || 'Une erreur est survenue.';
}

function GoogleMark() {
  return (
    <span className="google-btn-mark" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 24 24">
        <path
          fill="#4285F4"
          d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24z"
        />
        <path
          fill="#FBBC05"
          d="M5.29 14.3a7.17 7.17 0 0 1 0-4.6V6.59H1.28a12 12 0 0 0 0 10.82l4.01-3.11z"
        />
        <path
          fill="#EA4335"
          d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44A11.96 11.96 0 0 0 12 0 12 12 0 0 0 1.28 6.59l4.01 3.11C6.23 6.86 8.88 4.75 12 4.75z"
        />
      </svg>
    </span>
  );
}

export default function Login() {
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetNote, setResetNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: Location })?.from?.pathname ?? '/';

  async function handleUsernameLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await signInWithUsername(username, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      navigate(from, { replace: true });
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await submitPasswordResetRequest(username, resetNote);
      setInfo('Votre demande a été transmise au super administrateur. Il mettra à jour votre mot de passe.');
      setResetNote('');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d'envoyer la demande.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-split">
      <aside className="auth-aside" aria-label="Présentation d'EgliseCollecte">
        <img
          src={PILLAR_OF_FIRE_PHOTO}
          alt="William Branham avec la Colonne de Feu"
          className="auth-aside-photo"
        />
        <div className="auth-aside-scrim" aria-hidden="true" />

        <div className="auth-aside-top">
          <div className="brand">
            <span className="brand-mark">
              <Building2 size={16} />
            </span>
            <span>
              Eglise<span>Collecte</span>
            </span>
          </div>
        </div>

        <div className="auth-aside-bottom">
          <h1>Transparence et rigueur pour chaque engagement</h1>
          <p>
            Pilotez les souscriptions, les encaissements terrain, le suivi des membres et les reçus vérifiables dans un espace unifié.
          </p>
          <ul className="auth-points">
            <li>
              <QrCode size={17} />
              <span>Reçus PDF numérotés avec QR code vérifiable</span>
            </li>
            <li>
              <ShieldCheck size={17} />
              <span>Journal d'audit intégral et contrôle des remises</span>
            </li>
            <li>
              <WifiOff size={17} />
              <span>Continuité hors ligne avec synchronisation automatique</span>
            </li>
          </ul>
        </div>
      </aside>

      <main className="auth-main">
        <div className="auth-theme-corner">
          <ThemeToggle />
        </div>
        <div className="auth-card">
          <div className="auth-mobile-hero">
            <img
              src={PILLAR_OF_FIRE_PHOTO}
              alt="William Branham avec la Colonne de Feu"
              className="auth-mobile-hero-img"
            />
          </div>
          <div className="auth-mobile-brand brand" style={{ color: 'var(--text)' }}>
            <span className="brand-mark">
              <Building2 size={16} />
            </span>
            <span>
              Eglise<span style={{ color: 'var(--accent)' }}>Collecte</span>
            </span>
          </div>

          <div>
            <h2>{mode === 'login' ? 'Connexion à votre espace' : 'Mot de passe oublié'}</h2>
            <p className="auth-card-sub">
              {mode === 'login'
                ? "Identifiez-vous avec votre nom d'utilisateur et votre mot de passe."
                : "Signalez votre demande au super administrateur sans perte de données."}
            </p>
          </div>

          {mode === 'login' ? (
            <form onSubmit={handleUsernameLogin} className="auth-form">
              <label>
                Nom d'utilisateur
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  placeholder="ex : jean.kabongo"
                />
              </label>
              <label>
                Mot de passe
                <div className="input-wrap">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="Votre mot de passe"
                  />
                  <button
                    type="button"
                    className="input-action"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>
              {error && <p className="form-error">{error}</p>}
              {info && <p className="form-info">{info}</p>}
              <button className="primary" type="submit" disabled={busy}>
                {busy ? 'Connexion en cours…' : 'Se connecter'}
              </button>

              <div className="auth-divider">ou</div>

              <button type="button" onClick={handleGoogleLogin} disabled={busy}>
                <GoogleMark />
                <span>Continuer avec Google</span>
              </button>
              <p className="text-muted" style={{ fontSize: 12, margin: 0, textAlign: 'center' }}>
                Chaque nouvelle église s'initialise avec son premier compte Google et dispose de sa propre base de
                données isolée.
              </p>

              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setError(null);
                  setInfo(null);
                  setMode('forgot');
                }}
              >
                Mot de passe oublié ? Signaler au super admin
              </button>
            </form>
          ) : (
            <form onSubmit={handleForgotSubmit} className="auth-form">
              <label>
                Nom d'utilisateur
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ex : jean.kabongo"
                />
              </label>
              <label>
                Message ou téléphone (facultatif)
                <input
                  type="text"
                  maxLength={250}
                  value={resetNote}
                  onChange={(e) => setResetNote(e.target.value)}
                  placeholder="Pour vous recontacter rapidement"
                />
              </label>
              {error && <p className="form-error">{error}</p>}
              {info && <p className="form-info">{info}</p>}
              <button className="primary" type="submit" disabled={busy}>
                {busy ? 'Envoi…' : 'Envoyer la demande'}
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setError(null);
                  setInfo(null);
                  setMode('login');
                }}
              >
                Retour à la connexion
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
