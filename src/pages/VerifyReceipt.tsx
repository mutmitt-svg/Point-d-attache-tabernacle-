import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Building2, CheckCircle2, XCircle } from 'lucide-react';
import { verifyReceiptToken } from '../lib/db';
import { money } from '../lib/money';

interface VerifyResult {
  receipt_no: string;
  amount: number;
  currency: string;
  occurred_at: string;
  church_name: string;
  state: string;
}

export default function VerifyReceipt() {
  const { token } = useParams<{ token: string }>();
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    verifyReceiptToken(token).then((row) => {
      setResult(row);
      setLoading(false);
    });
  }, [token]);

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="brand" style={{ color: 'var(--text)' }}>
          <span className="brand-mark">
            <Building2 size={16} />
          </span>
          <span>
            Eglise<span style={{ color: 'var(--accent)' }}>Collecte</span>
          </span>
        </div>
        <p className="auth-card-sub" style={{ marginTop: -8 }}>
          Vérification publique de reçu
        </p>

        {loading && <p className="text-muted">Vérification en cours…</p>}

        {!loading && !result && (
          <div className="verify-fail">
            <XCircle size={40} />
            <p>
              <strong>Reçu introuvable ou invalide</strong>
            </p>
            <p className="text-muted" style={{ fontSize: 13 }}>
              Vérifiez le QR code ou contactez l'administration de l'église.
            </p>
          </div>
        )}

        {!loading && result && (
          <div className="verify-ok">
            <CheckCircle2 size={40} />
            <p>
              <strong>Reçu authentique</strong>
            </p>
            <div className="verify-meta">
              <div className="verify-row">
                <span>N° de reçu</span>
                <strong className="mono">{result.receipt_no}</strong>
              </div>
              <div className="verify-row">
                <span>Église</span>
                <strong>{result.church_name}</strong>
              </div>
              <div className="verify-row">
                <span>Montant</span>
                <strong className="mono">{money(result.amount, result.currency)}</strong>
              </div>
              <div className="verify-row">
                <span>Date</span>
                <span className="mono" style={{ color: 'var(--text)' }}>
                  {new Date(result.occurred_at).toLocaleString('fr-CD')}
                </span>
              </div>
            </div>
            {result.state === 'voided' && (
              <p className="form-error" style={{ width: '100%' }}>
                Ce paiement a depuis été annulé.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
