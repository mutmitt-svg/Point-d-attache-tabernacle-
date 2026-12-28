import { useEffect, useState } from 'react';
import { Search, Wifi, WifiOff, CloudUpload, Check, MapPin, Share2, MessageCircle, Download } from 'lucide-react';
import { getSettings, listMembers, listPledges, recordPayment } from '../lib/db';
import { money } from '../lib/money';
import { isOptionalPledge, pledgeSurplus } from '../lib/surplus';
import { SignaturePad } from '../components/SignaturePad';
import { StatusBadge } from '../components/StatusBadge';
import { uploadDataUrl, uploadFile } from '../lib/storage';
import { queuePayment, newClientId, syncQueuedPayments, pendingCount, isOnline } from '../lib/offlineQueue';
import {
  buildReceiptShareText,
  buildWhatsAppUrl,
  downloadReceipt,
  shareReceiptNative,
  type ReceiptData,
} from '../lib/receipt';
import { useAuth } from '../lib/auth';
import { METHOD_LABELS, type Member, type Pledge, type PaymentMethod } from '../lib/types';

export default function Payments() {
  const { profile } = useAuth();
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [member, setMember] = useState<Member | null>(null);
  const [pledges, setPledges] = useState<Pledge[]>([]);
  const [pledge, setPledge] = useState<Pledge | null>(null);

  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [memberSig, setMemberSig] = useState<string | null>(null);
  const [collectorSig, setCollectorSig] = useState<string | null>(null);
  const [proofFile, setProofFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [online, setOnline] = useState(isOnline());
  const [queued, setQueued] = useState(0);
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [requireValidation, setRequireValidation] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<{ receipt: ReceiptData; recipientPhone?: string | null } | null>(null);

  useEffect(() => {
    const upd = () => setOnline(isOnline());
    window.addEventListener('online', upd);
    window.addEventListener('offline', upd);
    void refreshQueue();
    return () => {
      window.removeEventListener('online', upd);
      window.removeEventListener('offline', upd);
    };
  }, [profile?.church_id]);

  useEffect(() => {
    if (!profile) return;
    getSettings(profile.church_id)
      .then((s) => {
        setGpsEnabled(s.gps_enabled);
        setRequireValidation(s.require_payment_validation);
      })
      .catch(() => {});
  }, [profile]);

  function captureGps() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('Géolocalisation non disponible sur cet appareil.');
      return;
    }
    setGpsStatus('Localisation en cours…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) });
        setGpsStatus('Position GPS enregistrée.');
      },
      () => {
        setCoords(null);
        setGpsStatus('Position GPS non autorisée ou indisponible.');
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 },
    );
  }

  useEffect(() => {
    if (gpsEnabled && pledge && !coords) {
      captureGps();
    }
  }, [gpsEnabled, pledge, coords]);

  async function refreshQueue() {
    if (!profile) {
      setQueued(0);
      return;
    }
    setQueued(await pendingCount(profile.church_id));
  }

  async function searchMembers() {
    if (!profile || query.length < 2) return setMembers([]);
    const found = await listMembers(profile.church_id, query);
    setMembers(found.filter((m) => m.status === 'active').slice(0, 10));
  }

  async function pickMember(m: Member) {
    if (!profile) return;
    setMember(m);
    setMembers([]);
    setPledge(null);
    const list = await listPledges(profile.church_id, { memberId: m.id });
    setPledges(
      list.filter(
        (p) =>
          isOptionalPledge(p) ||
          ['non_commence', 'paiement_faible', 'a_moitie', 'paiement_avance', 'en_retard'].includes(p.status) ||
          (p.status === 'solde' && p.campaigns?.allow_overpayment),
      ),
    );
  }

  function resetForm() {
    setAmount('');
    setReference('');
    setNote('');
    setMemberSig(null);
    setCollectorSig(null);
    setProofFile(null);
  }

  async function confirmPayment() {
    if (!profile || !pledge || !amount || Number(amount) <= 0) return;
    setBusy(true);
    setMessage(null);
    setIsError(false);
    setLastReceipt(null);
    const clientId = newClientId();
    const recordedAt = new Date().toISOString();
    try {
      let memberSigPath: string | null = null;
      let collectorSigPath: string | null = null;
      let proofPath: string | null = null;
      const gpsLat = gpsEnabled && coords ? coords.lat : null;
      const gpsLng = gpsEnabled && coords ? coords.lng : null;

      if (online) {
        if (memberSig) memberSigPath = await uploadDataUrl('signatures', memberSig, 'membre.png');
        if (collectorSig) collectorSigPath = await uploadDataUrl('signatures', collectorSig, 'percepteur.png');
        if (proofFile) proofPath = await uploadFile('payment-proofs', proofFile);

        const created = await recordPayment(profile.church_id, {
          pledge_id: pledge.id,
          client_id: clientId,
          amount: Number(amount),
          currency: pledge.currency,
          method,
          transaction_ref: reference || null,
          note: note || null,
          member_signature_path: memberSigPath,
          collector_signature_path: collectorSigPath,
          proof_path: proofPath,
          gps_lat: gpsLat,
          gps_lng: gpsLng,
        });

        const receiptObj: ReceiptData = {
          receiptNo: created.receipt_no,
          churchName: created.churchName,
          memberName: member?.full_name ?? '',
          campaignName: pledge.campaigns?.name ?? '',
          amount: Number(amount),
          currency: pledge.currency,
          pledgeAmount: pledge.amount,
          totalPaid: created.totalPaid,
          balance: created.balance,
          method: METHOD_LABELS[method],
          occurredAt: created.occurred_at,
          collectorName: profile.full_name,
          verificationToken: created.verification_token,
        };

        setLastReceipt({
          receipt: receiptObj,
          recipientPhone: member?.whatsapp || member?.phone || null,
        });
        setMessage(
          requireValidation
            ? `Paiement enregistré en attente de validation trésorerie — reçu ${created.receipt_no}.`
            : `Paiement enregistré — reçu ${created.receipt_no}.`,
        );
        await downloadReceipt(receiptObj);
      } else {
        await queuePayment({
          client_id: clientId,
          church_id: profile.church_id,
          pledge_id: pledge.id,
          amount: Number(amount),
          currency: pledge.currency,
          method,
          transaction_ref: reference || null,
          note: note || null,
          member_signature_path: null,
          collector_signature_path: null,
          proof_path: null,
          gps_lat: gpsLat,
          gps_lng: gpsLng,
          recorded_at: recordedAt,
        });
        setMessage('Aucune connexion : le paiement a été enregistré sur cet appareil et sera synchronisé automatiquement.');
      }
      resetForm();
      await pickMember(member!);
      refreshQueue();
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : "Erreur inattendue lors de l'enregistrement.");
    } finally {
      setBusy(false);
    }
  }

  async function sync() {
    if (!profile) return;
    setBusy(true);
    setIsError(false);
    const { ok, failed } = await syncQueuedPayments(profile.church_id);
    setMessage(`${ok} paiement(s) synchronisé(s)${failed ? `, ${failed} en échec (seront retentés)` : ''}.`);
    refreshQueue();
    setBusy(false);
  }

  const step = !member ? 1 : !pledge ? 2 : 3;
  const numericAmount = Number(amount || 0);
  const pledgeIsOptional = !!pledge && isOptionalPledge(pledge);
  const projectedBalance =
    pledge && !pledgeIsOptional && numericAmount > 0 ? Math.max(pledge.balance - numericAmount, 0) : pledge?.balance ?? 0;
  const projectedSurplus =
    pledge && !pledgeIsOptional && numericAmount > pledge.balance
      ? Math.round((numericAmount - pledge.balance) * 100) / 100
      : 0;

  return (
    <>
      <header>
        <div>
          <h1>Encaissements</h1>
          <p>Recherchez le membre, sélectionnez sa souscription active, puis encaissez.</p>
        </div>
        <div className="connectivity">
          {online ? (
            <span className="status-label status-green">
              <Wifi size={14} /> En ligne
            </span>
          ) : (
            <span className="status-label status-red">
              <WifiOff size={14} /> Hors ligne
            </span>
          )}
          {queued > 0 && (
            <button className="btn-sm" onClick={sync} disabled={busy || !online}>
              <CloudUpload size={14} /> Synchroniser ({queued})
            </button>
          )}
        </div>
      </header>

      <div className="stepper" aria-label="Étapes d'encaissement">
        <div className={`step${step === 1 ? ' is-active' : ' is-done'}`}>
          <span className="step-index">{step > 1 ? <Check size={12} /> : '1'}</span>
          <span>Membre</span>
        </div>
        <div className={`step${step === 2 ? ' is-active' : step > 2 ? ' is-done' : ''}`}>
          <span className="step-index">{step > 2 ? <Check size={12} /> : '2'}</span>
          <span>Souscription</span>
        </div>
        <div className={`step${step === 3 ? ' is-active' : ''}`}>
          <span className="step-index">3</span>
          <span>Encaissement &amp; reçu</span>
        </div>
      </div>

      {message && (
        <div className={isError ? 'form-error' : 'form-info'} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span>{message}</span>
          {!isError && lastReceipt && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-sm"
                onClick={() => void downloadReceipt(lastReceipt.receipt)}
              >
                <Download size={14} /> PDF
              </button>
              <button
                type="button"
                className="btn-sm"
                onClick={async () => {
                  const res = await shareReceiptNative(lastReceipt.receipt);
                  if (res === 'copied') {
                    setMessage('Détails du reçu copiés dans le presse-papier pour partage.');
                  }
                }}
              >
                <Share2 size={14} /> Partager
              </button>
              <a
                className="btn btn-sm primary"
                href={buildWhatsAppUrl(buildReceiptShareText(lastReceipt.receipt), lastReceipt.recipientPhone)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={14} /> WhatsApp
              </a>
            </div>
          )}
        </div>
      )}

      {!member && (
        <div className="toolbar">
          <Search size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && searchMembers()}
            placeholder="Nom, téléphone ou matricule du membre"
          />
          <button className="primary btn-sm" onClick={searchMembers}>
            Rechercher
          </button>
        </div>
      )}

      {!!members.length && (
        <section className="panel">
          <div className="panel-head">
            <h2>Résultats de la recherche</h2>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Téléphone</th>
                  <th>Quartier</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id}>
                    <td><strong>{m.full_name}</strong></td>
                    <td className="mono">{m.phone || '—'}</td>
                    <td className="text-secondary">{m.neighborhoods?.name || '—'}</td>
                    <td className="row-actions">
                      <button className="primary btn-sm" onClick={() => pickMember(m)}>
                        Choisir
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {member && !pledge && (
        <section className="panel">
          <div className="panel-head">
            <h2>Souscriptions actives de {member.full_name}</h2>
            <button
              className="btn-sm"
              onClick={() => {
                setMember(null);
                setPledges([]);
              }}
            >
              Changer de membre
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Campagne</th>
                  <th className="text-right">Souscrit</th>
                  <th className="text-right">Solde</th>
                  <th>Statut</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {pledges.map((p) => {
                  const optional = isOptionalPledge(p);
                  const surplus = pledgeSurplus(p);
                  return (
                    <tr key={p.id}>
                      <td>{p.campaigns?.name}</td>
                      <td className="text-right num">
                        {optional ? <span className="text-muted">Libre</span> : money(p.amount, p.currency)}
                      </td>
                      <td className="text-right num">{optional ? '—' : money(p.balance, p.currency)}</td>
                      <td>
                        <StatusBadge status={p.status} surplus={surplus} optional={optional} />
                      </td>
                      <td className="row-actions">
                        <button className="primary btn-sm" onClick={() => setPledge(p)}>
                          {optional ? 'Encaisser (libre)' : p.status === 'solde' ? 'Ajouter surplus' : 'Encaisser'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!pledges.length && (
                  <tr>
                    <td colSpan={5} className="empty-cell">
                      Aucune souscription active pour ce membre.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {member && pledge && (
        <section className="panel payment-form">
          <div className="panel-head">
            <h2>
              {member.full_name} — {pledge.campaigns?.name}
            </h2>
            <button className="btn-sm" onClick={() => setPledge(null)}>
              Changer de souscription
            </button>
          </div>

          <div className="pledge-summary">
            <span>
              Souscrit
              <strong>{pledgeIsOptional ? 'Montant libre' : money(pledge.amount, pledge.currency)}</strong>
            </span>
            <span>
              Déjà payé
              <strong>{money(pledge.paid_amount, pledge.currency)}</strong>
            </span>
            <span>
              Solde avant paiement
              <strong>{pledgeIsOptional ? '—' : money(pledge.balance, pledge.currency)}</strong>
            </span>
            <span>
              Percepteur
              <strong>{profile?.full_name || '—'}</strong>
            </span>
          </div>

          <div className="form-grid">
            <label>
              Montant reçu aujourd'hui ({pledge.currency})
              <input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
            </label>
            <label>
              Moyen de paiement
              <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {Object.entries(METHOD_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Référence de transaction
              <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Si Mobile Money / banque" />
            </label>
            <label>
              Preuve (photo du reçu / capture Mobile Money)
              <input type="file" accept="image/*" capture="environment" onChange={(e) => setProofFile(e.target.files?.[0] ?? null)} disabled={!online} />
            </label>
            <label className="span-2">
              Notes
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            {gpsEnabled && (
              <div className="span-2" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <MapPin size={14} className="account-icon-cyan" />
                  {coords ? `GPS : ${coords.lat}, ${coords.lng}` : gpsStatus || 'Géolocalisation facultative'}
                </span>
                <button type="button" className="btn-sm" onClick={captureGps}>
                  Actualiser GPS
                </button>
              </div>
            )}
          </div>

          <div className="two-col">
            <SignaturePad label="Signature du membre" onChange={setMemberSig} />
            <SignaturePad label="Validation du percepteur" onChange={setCollectorSig} />
          </div>

          {!pledgeIsOptional && (
            <p className="balance-preview">
              <span>Solde après paiement</span>
              <strong>{money(projectedBalance, pledge.currency)}</strong>
            </p>
          )}
          {projectedSurplus > 0 && (
            <p
              className={pledge.campaigns?.allow_overpayment === false ? 'form-error' : 'form-info'}
              style={{ marginTop: 8 }}
            >
              {pledge.campaigns?.allow_overpayment === false ? (
                <>
                  Dépassement non autorisé : cette campagne bloque tout paiement supérieur au solde restant (
                  {money(pledge.balance, pledge.currency)}).
                </>
              ) : (
                <>
                  Surplus constaté : <strong>+{money(projectedSurplus, pledge.currency)}</strong> au-delà de la
                  souscription initiale ({money(pledge.amount, pledge.currency)}). Il sera retracé dans le compte du
                  membre et sur le reçu.
                </>
              )}
            </p>
          )}

          <div className="modal-actions">
            <button onClick={() => setPledge(null)}>Retour</button>
            <button
              className="primary"
              onClick={confirmPayment}
              disabled={busy || !amount || Number(amount) <= 0 || (projectedSurplus > 0 && pledge.campaigns?.allow_overpayment === false)}
            >
              {busy ? 'Enregistrement…' : 'Enregistrer et générer reçu'}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
