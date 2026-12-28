import { Building2 } from 'lucide-react';

export const PILLAR_OF_FIRE_PHOTO = '/assets/aistudio/f851ea88-16f2-4261-a137-6a14b92eb98f_c9018e40.jpg';
export const CLOUD_BACKGROUND_PHOTO = '/assets/aistudio/073884ef-dd28-41d1-a7b8-33accbc478b2_cca78433.jpg';

interface LoadingScreenProps {
  message?: string;
  onContinue?: () => void;
}

export function LoadingScreen({
  message = "Chargement de l'espace de l'assemblée…",
  onContinue,
}: LoadingScreenProps) {
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <div className="loading-backdrop" aria-hidden="true" />
      <div className="loading-card">
        <div className="loading-portrait-wrap">
          <img
            src={PILLAR_OF_FIRE_PHOTO}
            alt="William Branham avec la Colonne de Feu"
            className="loading-portrait"
          />
          <div className="loading-portrait-vignette" aria-hidden="true" />
        </div>

        <div className="loading-brand-row">
          <span className="brand-mark">
            <Building2 size={16} />
          </span>
          <span className="brand" style={{ color: 'var(--text)' }}>
            Eglise<span>Collecte</span>
          </span>
        </div>

        <p className="loading-message">{message}</p>

        <div className="loading-progress" aria-hidden="true">
          <div className="loading-progress-bar" />
        </div>

        {onContinue && (
          <button type="button" className="btn-sm ghost-btn" onClick={onContinue}>
            Accéder maintenant
          </button>
        )}
      </div>
    </div>
  );
}
