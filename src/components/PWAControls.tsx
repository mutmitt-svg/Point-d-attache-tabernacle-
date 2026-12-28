import { useState } from 'react';
import { Download, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../lib/usePWAInstall';
import { Modal } from './Modal';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        className={compact ? 'btn btn-sm' : 'sidebar-action-btn'}
        onClick={() => {
          void install();
        }}
        title="Installer l'application sur cet appareil"
      >
        <Download size={15} />
        <span>Installer l&apos;application</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          className={compact ? 'btn btn-sm' : 'sidebar-action-btn'}
          onClick={() => setShowIOSGuide(true)}
          title="Installer sur iPhone / iPad"
        >
          <Smartphone size={15} />
          <span>Installer sur iOS</span>
        </button>

        {showIOSGuide && (
          <Modal title="Installer sur iPhone / iPad" onClose={() => setShowIOSGuide(false)}>
            <div style={{ display: 'grid', gap: 12 }}>
              <p>
                Ajoutez <strong>EgliseCollecte</strong> à votre écran d&apos;accueil pour y accéder rapidement même hors ligne :
              </p>
              <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8, color: 'var(--text-secondary)' }}>
                <li>
                  Touchez le bouton <strong>Partager</strong> dans la barre de Safari.
                </li>
                <li>
                  Faites défiler et sélectionnez <strong>Sur l&apos;écran d&apos;accueil</strong>.
                </li>
                <li>
                  Confirmez avec <strong>Ajouter</strong>.
                </li>
              </ol>
              <footer className="modal-actions">
                <button type="button" className="primary" onClick={() => setShowIOSGuide(false)}>
                  Compris
                </button>
              </footer>
            </div>
          </Modal>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="offline-pill-banner" role="status" aria-live="polite">
      <WifiOff size={14} />
      <span>Mode hors ligne — les encaissements seront synchronisés au retour du réseau.</span>
    </div>
  );
}
