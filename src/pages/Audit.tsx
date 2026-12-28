import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { listAuditLogs, type AuditLogRow } from '../lib/db';
import { EmptyState } from '../components/EmptyState';
import { useAuth } from '../lib/auth';

export default function Audit() {
  const { authReady, profile } = useAuth();
  const [rows, setRows] = useState<AuditLogRow[]>([]);
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');

  async function search() {
    if (!profile) return;
    setRows(await listAuditLogs(profile.church_id, { entity, action }));
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  return (
    <>
      <header>
        <div>
          <h1>Journal d'audit</h1>
          <p>Toutes les opérations sensibles sont journalisées automatiquement et ne peuvent pas être modifiées.</p>
        </div>
      </header>

      <div className="filters">
        <input placeholder="Filtrer par table (ex : payments)" value={entity} onChange={(e) => setEntity(e.target.value)} />
        <input placeholder="Filtrer par action (ex : CREATE_PAYMENT)" value={action} onChange={(e) => setAction(e.target.value)} />
        <button className="primary" onClick={search}>
          Filtrer
        </button>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Entrées ({rows.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Utilisateur</th>
                <th>Action</th>
                <th>Table</th>
                <th>Détail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono text-secondary" style={{ fontSize: 12 }}>
                    {new Date(r.occurred_at).toLocaleString('fr-CD')}
                  </td>
                  <td>{r.profiles?.full_name ?? '—'}</td>
                  <td className="mono">{r.action}</td>
                  <td className="mono text-secondary">{r.entity}</td>
                  <td className="mono-cell">{JSON.stringify(r.metadata)}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    <EmptyState
                      icon={ShieldCheck}
                      title="Aucune entrée trouvée"
                      description="Les opérations sensibles journalisées apparaîtront ici."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
