import { Circle, Clock, CheckCircle2, AlertCircle, XCircle } from 'lucide-react';
import { STATUS_LABELS, type PledgeStatus } from '../lib/types';

const CONFIG: Record<PledgeStatus, { tone: string; Icon: typeof Circle }> = {
  non_commence: { tone: 'grey', Icon: Circle },
  paiement_faible: { tone: 'orange', Icon: Clock },
  a_moitie: { tone: 'orange', Icon: Clock },
  paiement_avance: { tone: 'blue', Icon: Clock },
  solde: { tone: 'green', Icon: CheckCircle2 },
  en_retard: { tone: 'red', Icon: AlertCircle },
  annule: { tone: 'grey', Icon: XCircle },
};

export function StatusBadge({
  status,
  surplus = 0,
  optional = false,
}: {
  status: PledgeStatus;
  surplus?: number;
  optional?: boolean;
}) {
  const { tone, Icon } = CONFIG[status];
  const label = optional
    ? status === 'solde'
      ? 'Libre · payé'
      : 'Montant libre'
    : status === 'solde' && surplus > 0
      ? 'Soldé + surplus'
      : STATUS_LABELS[status];
  const resolvedTone = optional && status !== 'solde' ? 'grey' : tone;
  return (
    <span className={`status-label status-${resolvedTone}`}>
      <Icon size={13} strokeWidth={2.2} />
      {label}
    </span>
  );
}
