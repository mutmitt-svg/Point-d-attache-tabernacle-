import { useState, type FormEvent } from 'react';
import { Building2, LogOut, ShieldCheck } from 'lucide-react';
import { createChurchWithSuperAdmin } from '../lib/db';
import { ThemeToggle } from '../lib/theme';
import { PILLAR_OF_FIRE_PHOTO } from './LoadingScreen';

interface ChurchOnboardingProps {
  defaultFullName: string;
  email: string | null;
  onCreated: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function ChurchOnboarding({ defaultFullName, email, onCreated, onSignOut }: ChurchOnboardingProps) {
  const [churchName, setChurchName] = useState('');
  const [currency, setCurrency] = useState<'USD' | 'CDF'>('USD');
  const [fullName, setFullName] = useState(defaultFullName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await createChurchWithSuperAdmin({
        churchName,
        currency,
        fullName,
      });
      await onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible de créer l'espace de l'église.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-split">
      <aside className="auth-aside" aria-label="Création d'une église indépendante">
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
          <h1>Espace indépendant pour votre église</h1>
          <p>
            Ce premier compte Google devient automatiquement le Super Administrateur de votre assemblée, avec sa propre
            base de données strictement isolée des autres églises.
          </p>
          <ul className="auth-points">
            <li>
              <ShieldCheck size={17} />
              <span>Base de données dédiée (membres, souscriptions, diaconat, reçus)</span>
            </li>
            <li>
              <Building2 size={17} />
              <span>Création de vos propres comptes collecteurs, diacres et trésoriers</span>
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
            <h2>Configurer votre église</h2>
            <p className="auth-card-sub">
              Compte Google connecté : <strong>{email || 'Compte vérifié'}</strong>. Vous serez désigné{' '}
              <strong>Super Administrateur</strong> de cette église.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="auth-form">
            <label>
              Nom de votre église
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={churchName}
                onChange={(e) => setChurchName(e.target.value)}
                placeholder="ex : Tabernacle de la Grâce"
              />
            </label>

            <label>
              Votre nom complet (Super Administrateur)
              <input
                type="text"
                required
                minLength={1}
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="ex : Pasteur Marc Ilunga"
              />
            </label>

            <label>
              Devise principale par défaut
              <select value={currency} onChange={(e) => setCurrency(e.target.value as 'USD' | 'CDF')}>
                <option value="USD">Dollar américain (USD)</option>
                <option value="CDF">Franc congolais (CDF)</option>
              </select>
            </label>

            {error && <p className="form-error">{error}</p>}

            <button className="primary" type="submit" disabled={busy}>
              {busy ? 'Création de la base…' : 'Créer mon église et démarrer'}
            </button>

            <button type="button" className="ghost-btn" disabled={busy} onClick={() => void onSignOut()}>
              <LogOut size={15} />
              <span>Utiliser un autre compte</span>
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
