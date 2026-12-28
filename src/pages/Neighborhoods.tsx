import { useEffect, useState } from 'react';
import { MapPinned, Plus, Users } from 'lucide-react';
import { addChurchGroup, addNeighborhood, listChurchGroups, listNeighborhoods } from '../lib/db';
import { EmptyState } from '../components/EmptyState';
import { useAuth, useHasRole } from '../lib/auth';
import type { Neighborhood, ChurchGroup } from '../lib/types';

export default function Neighborhoods() {
  const { authReady, profile } = useAuth();
  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([]);
  const [groups, setGroups] = useState<ChurchGroup[]>([]);
  const [newNeighborhood, setNewNeighborhood] = useState('');
  const [newCommune, setNewCommune] = useState('');
  const [newGroup, setNewGroup] = useState('');
  const canWrite = useHasRole('super_admin', 'admin', 'treasurer');

  async function load() {
    if (!profile) return;
    const [n, g] = await Promise.all([
      listNeighborhoods(profile.church_id),
      listChurchGroups(profile.church_id),
    ]);
    setNeighborhoods(n);
    setGroups(g);
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  async function handleAddNeighborhood() {
    if (!profile || !newNeighborhood.trim()) return;
    await addNeighborhood(profile.church_id, newNeighborhood, newCommune);
    setNewNeighborhood('');
    setNewCommune('');
    load();
  }

  async function handleAddGroup() {
    if (!profile || !newGroup.trim()) return;
    await addChurchGroup(profile.church_id, newGroup);
    setNewGroup('');
    load();
  }

  return (
    <>
      <header>
        <div>
          <h1>Quartiers &amp; groupes</h1>
          <p>Données de référence utilisées pour le filtrage et les campagnes de recouvrement.</p>
        </div>
      </header>

      <div className="two-col">
        <section className="panel">
          <div className="panel-head">
            <h2>Quartiers ({neighborhoods.length})</h2>
          </div>
          {canWrite && (
            <div className="toolbar-inline">
              <input placeholder="Nom du quartier" value={newNeighborhood} onChange={(e) => setNewNeighborhood(e.target.value)} />
              <input placeholder="Commune (facultatif)" value={newCommune} onChange={(e) => setNewCommune(e.target.value)} />
              <button className="primary btn-sm" onClick={handleAddNeighborhood} disabled={!newNeighborhood.trim()}>
                <Plus size={14} /> Ajouter
              </button>
            </div>
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Commune</th>
                </tr>
              </thead>
              <tbody>
                {neighborhoods.map((n) => (
                  <tr key={n.id}>
                    <td><strong>{n.name}</strong></td>
                    <td className="text-secondary">{n.commune || '—'}</td>
                  </tr>
                ))}
                {!neighborhoods.length && (
                  <tr>
                    <td colSpan={2} className="empty-cell">
                      <EmptyState
                        icon={MapPinned}
                        title="Aucun quartier"
                        description="Ajoutez vos quartiers pour filtrer les membres et organiser les visites."
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Groupes / départements ({groups.length})</h2>
          </div>
          {canWrite && (
            <div className="toolbar-inline">
              <input placeholder="Nom du groupe" value={newGroup} onChange={(e) => setNewGroup(e.target.value)} />
              <button className="primary btn-sm" onClick={handleAddGroup} disabled={!newGroup.trim()}>
                <Plus size={14} /> Ajouter
              </button>
            </div>
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nom</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.id}>
                    <td><strong>{g.name}</strong></td>
                  </tr>
                ))}
                {!groups.length && (
                  <tr>
                    <td colSpan={1} className="empty-cell">
                      <EmptyState
                        icon={Users}
                        title="Aucun groupe"
                        description="Ajoutez les départements ou cellules de l'église pour segmenter le registre."
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}
