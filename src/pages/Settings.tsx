import { useCallback, useEffect, useState } from 'react';
import { Building2, Copy, Database, Trash2 } from 'lucide-react';
import {
  getChurchInfo,
  getSettings,
  saveSettings,
  updateChurchInfo,
  type ChurchInfo,
  type ChurchSettings,
} from '../lib/db';
import { DEMO_CHANGED_EVENT, hasDemoData, notifyDataChanged, purgeDemoData, seedDemoData } from '../lib/demoData';
import { useAuth } from '../lib/auth';
import { Modal } from '../components/Modal';

export default function Settings() {
  const { authReady, profile } = useAuth();
  const [church, setChurch] = useState<ChurchInfo | null>(null);
  const [churchSaved, setChurchSaved] = useState(false);
  const [churchError, setChurchError] = useState<string | null>(null);
  const [churchBusy, setChurchBusy] = useState(false);
  const [settings, setSettings] = useState<ChurchSettings | null>(null);
  const [saved, setSaved] = useState(false);

  const isSuperAdmin = profile?.role === 'super_admin';
  const [demoActive, setDemoActive] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [showPurgeModal, setShowPurgeModal] = useState(false);

  const refreshDemoFlag = useCallback(async () => {
    if (!authReady || !profile?.church_id || !isSuperAdmin) return;
    setDemoActive(await hasDemoData(profile.church_id));
  }, [authReady, profile?.church_id, isSuperAdmin]);

  useEffect(() => {
    if (!authReady || !profile?.church_id) return;
    getChurchInfo(profile.church_id).then(setChurch);
    getSettings(profile.church_id).then(setSettings);
    refreshDemoFlag();
    const handler = () => refreshDemoFlag();
    window.addEventListener(DEMO_CHANGED_EVENT, handler);
    return () => window.removeEventListener(DEMO_CHANGED_EVENT, handler);
  }, [authReady, profile?.church_id, refreshDemoFlag]);

  async function saveChurchIdentity() {
    if (!church) return;
    setChurchBusy(true);
    setChurchError(null);
    try {
      await updateChurchInfo(church.id, { name: church.name, currency: church.currency });
      notifyDataChanged();
      setChurchSaved(true);
      setTimeout(() => setChurchSaved(false), 2500);
    } catch (err) {
      setChurchError(err instanceof Error ? err.message : "Impossible d'enregistrer l'identité de l'église.");
    } finally {
      setChurchBusy(false);
    }
  }

  async function save() {
    if (!settings) return;
    await saveSettings(settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  async function handleSeed() {
    if (!profile) return;
    setDemoBusy(true);
    setDemoNotice(null);
    setDemoError(null);
    try {
      const res = await seedDemoData(profile.church_id);
      if (res.alreadySeeded) {
        setDemoNotice('Les données de démonstration sont déjà chargées.');
      } else {
        setDemoNotice(
          `Jeu de démonstration créé : ${res.members} membres, ${res.campaigns} campagnes, ${res.pledges} souscriptions et ${res.payments} paiements.`,
        );
      }
      await refreshDemoFlag();
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Impossible de charger les données fictives.');
    } finally {
      setDemoBusy(false);
    }
  }

  async function handlePurge() {
    if (!profile) return;
    setDemoBusy(true);
    setDemoNotice(null);
    setDemoError(null);
    try {
      const res = await purgeDemoData(profile.church_id);
      setShowPurgeModal(false);
      setDemoNotice(`Purge terminée : ${res.deleted} enregistrement(s) fictif(s) supprimé(s).`);
      await refreshDemoFlag();
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Impossible de purger les données fictives.');
    } finally {
      setDemoBusy(false);
    }
  }

  if (!settings) {
    return (
      <div style={{ display: 'grid', gap: 16 }}>
        <div className="skeleton-line" style={{ width: 200, height: 28 }} />
        <div className="skeleton-line" style={{ width: '100%', height: 180 }} />
      </div>
    );
  }

  return (
    <>
      <header>
        <div>
          <h1>Paramètres</h1>
          <p>Identité de l'assemblée et règles générales appliquées à votre base de données dédiée.</p>
        </div>
      </header>

      {church && (
        <section className="panel">
          <div className="panel-head">
            <div className="panel-head-title">
              <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Building2 size={16} />
                Identité de l'église et base isolée
              </h2>
              <p className="panel-head-sub">
                Votre assemblée dispose de sa propre partition de données, strictement séparée des autres églises.
              </p>
            </div>
          </div>

          <div className="form-grid">
            <label>
              Nom de l'église
              <input
                type="text"
                maxLength={120}
                value={church.name}
                onChange={(e) => setChurch({ ...church, name: e.target.value })}
              />
            </label>
            <label>
              Devise principale
              <select
                value={church.currency}
                onChange={(e) => setChurch({ ...church, currency: e.target.value as 'USD' | 'CDF' })}
              >
                <option value="USD">USD</option>
                <option value="CDF">CDF</option>
              </select>
            </label>
            <div className="span-2" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span className="text-muted" style={{ fontSize: 12.5 }}>
                Identifiant unique de la base :
              </span>
              <code className="mono" style={{ fontSize: 12.5 }}>
                {church.id}
              </code>
              <button
                type="button"
                className="btn-sm ghost-btn"
                onClick={() => navigator.clipboard?.writeText(church.id).catch(() => {})}
                title="Copier l'identifiant de l'église"
              >
                <Copy size={13} /> Copier
              </button>
            </div>
          </div>

          {churchError && <p className="form-error" style={{ marginTop: 12 }}>{churchError}</p>}
          {churchSaved && <p className="form-info" style={{ marginTop: 12 }}>Identité de l'église mise à jour.</p>}
          <div className="modal-actions" style={{ justifyContent: 'flex-start', marginTop: 16 }}>
            <button type="button" className="primary" disabled={churchBusy} onClick={saveChurchIdentity}>
              {churchBusy ? 'Enregistrement…' : "Enregistrer l'identité"}
            </button>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2>Règles de collecte et de contrôle</h2>
        </div>

        <div>
          <div className="setting-row">
            <div className="setting-meta">
              <span className="setting-title">Validation administrative obligatoire</span>
              <span className="setting-desc">
                Exiger qu'un responsable valide chaque encaissement avant son intégration aux totaux globaux.
              </span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={settings.require_payment_validation}
                onChange={(e) => setSettings({ ...settings, require_payment_validation: e.target.checked })}
              />
              <span className="switch-track" />
            </label>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <span className="setting-title">Dépassement de souscription par défaut</span>
              <span className="setting-desc">
                Autoriser un membre à verser davantage que son engagement initial sur les nouvelles campagnes.
              </span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={settings.allow_overpayment_default}
                onChange={(e) => setSettings({ ...settings, allow_overpayment_default: e.target.checked })}
              />
              <span className="switch-track" />
            </label>
          </div>

          <div className="setting-row">
            <div className="setting-meta">
              <span className="setting-title">Localisation GPS facultative</span>
              <span className="setting-desc">
                Permettre l'enregistrement de la position approximative lors des encaissements effectués sur le terrain.
              </span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={settings.gps_enabled}
                onChange={(e) => setSettings({ ...settings, gps_enabled: e.target.checked })}
              />
              <span className="switch-track" />
            </label>
          </div>
        </div>

        {saved && <p className="form-info" style={{ marginTop: 14 }}>Paramètres enregistrés avec succès.</p>}
        <div className="modal-actions" style={{ justifyContent: 'flex-start', marginTop: 20 }}>
          <button className="primary" onClick={save}>
            Enregistrer les paramètres
          </button>
        </div>
      </section>

      {isSuperAdmin && (
        <section className="panel">
          <div className="panel-head">
            <div className="panel-head-title">
              <h2>Données de démonstration</h2>
              <p className="panel-head-sub">
                Chargez des exemples réalistes pour tester l'application, puis purgez-les en un clic avant la mise en
                service définitive.
              </p>
            </div>
          </div>

          <div className="setting-row" style={{ borderBottom: 0, paddingTop: 4, paddingBottom: 4, flexWrap: 'wrap' }}>
            <div className="setting-meta">
              <span className="setting-title">
                {demoActive ? 'Des données fictives sont actuellement actives' : 'Aucune donnée fictive détectée'}
              </span>
              <span className="setting-desc">
                La purge supprime uniquement les éléments de démonstration (quartiers, groupes, membres, campagnes,
                souscriptions, paiements, visites et reçus de test). Vos comptes et saisies réelles restent intacts.
              </span>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="primary" disabled={demoBusy || demoActive} onClick={handleSeed}>
                <Database size={15} />
                <span>{demoBusy && !demoActive ? 'Chargement…' : 'Charger les données fictives'}</span>
              </button>
              <button
                type="button"
                className="danger-btn"
                disabled={demoBusy || !demoActive}
                onClick={() => setShowPurgeModal(true)}
              >
                <Trash2 size={15} />
                <span>Purger les données fictives</span>
              </button>
            </div>
          </div>

          {demoNotice && <p className="form-info" style={{ marginTop: 14 }}>{demoNotice}</p>}
          {demoError && <p className="form-error" style={{ marginTop: 14 }}>{demoError}</p>}
        </section>
      )}

      {showPurgeModal && (
        <Modal title="Purger les données fictives" onClose={() => !demoBusy && setShowPurgeModal(false)}>
          <div style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0 }}>
              Confirmez-vous la suppression définitive de toutes les données de démonstration avant le passage en
              utilisation réelle ?
            </p>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
              Seuls les enregistrements marqués comme fictifs seront supprimés. Les comptes utilisateurs, les
              paramètres de l'église et les vraies opérations ne seront jamais touchés.
            </p>
            {demoError && <p className="form-error">{demoError}</p>}
            <footer className="modal-actions">
              <button type="button" disabled={demoBusy} onClick={() => setShowPurgeModal(false)}>
                Annuler
              </button>
              <button type="button" className="danger-btn" disabled={demoBusy} onClick={handlePurge}>
                <Trash2 size={15} />
                <span>{demoBusy ? 'Suppression…' : 'Confirmer la purge'}</span>
              </button>
            </footer>
          </div>
        </Modal>
      )}
    </>
  );
}
