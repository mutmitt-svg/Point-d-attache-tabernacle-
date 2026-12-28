import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Plus, Upload, Users as UsersIcon, X } from 'lucide-react';
import {
  archiveMember,
  createMembersByNames,
  listChurchGroups,
  listMembers,
  listNeighborhoods,
  saveMember,
} from '../lib/db';
import { Modal } from '../components/Modal';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { useAuth, useHasRole } from '../lib/auth';
import type { Member, Neighborhood, ChurchGroup } from '../lib/types';

function parseNamesOnly(raw: string): string[] {
  const headerWords = new Set(['nom', 'noms', 'nom complet', 'noms complets', 'full_name', 'fullname', 'name', 'membre']);
  const lines = raw.split(/\r?\n/);
  const result: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;
    // Si CSV, ne prendre que la 1re colonne (les noms uniquement)
    if (line.includes(';') || line.includes(',')) {
      const sep = line.includes(';') ? ';' : ',';
      line = line.split(sep)[0].trim();
    }
    line = line.replace(/^["']|["']$/g, '').trim();
    if (!line) continue;
    if (i === 0 && headerWords.has(line.toLowerCase())) continue;
    result.push(line);
  }
  return result;
}

export default function Members() {
  const { authReady, profile } = useAuth();
  const [q, setQ] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [neighborhoods, setNeighborhoods] = useState<Neighborhood[]>([]);
  const [groups, setGroups] = useState<ChurchGroup[]>([]);
  const [editing, setEditing] = useState<Partial<Member> | null>(null);
  const [archiving, setArchiving] = useState<Member | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const canWrite = useHasRole('super_admin', 'admin', 'treasurer');

  async function find(term = q) {
    if (!profile) return;
    const rows = await listMembers(profile.church_id, term);
    setMembers(rows.slice(0, 500));
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    find('');
    listNeighborhoods(profile.church_id).then(setNeighborhoods);
    listChurchGroups(profile.church_id).then(setGroups);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  const parsedImport = useMemo(() => {
    const rawNames = parseNamesOnly(importText);
    const existingSet = new Set(members.map((m) => m.full_name.trim().toLowerCase()));
    const seen = new Set<string>();
    const uniqueNew: string[] = [];
    let duplicates = 0;
    for (const name of rawNames) {
      const k = name.toLowerCase();
      if (existingSet.has(k) || seen.has(k)) {
        duplicates += 1;
        continue;
      }
      seen.add(k);
      uniqueNew.push(name);
    }
    return { total: rawNames.length, uniqueNew, duplicates };
  }, [importText, members]);

  async function save() {
    if (!editing || !profile) return;
    await saveMember(profile.church_id, editing);
    setEditing(null);
    find();
  }

  async function confirmArchive() {
    if (!profile || !archiving) return;
    await archiveMember(profile.church_id, archiving.id);
    setArchiving(null);
    find();
  }

  async function handleImportFile(file: File | null) {
    if (!file) return;
    const txt = await file.text();
    setImportText(txt);
  }

  async function confirmBulkImport() {
    if (!profile || !parsedImport.uniqueNew.length) return;
    setImporting(true);
    setImportError(null);
    setNotice(null);
    try {
      const res = await createMembersByNames(profile.church_id, parseNamesOnly(importText));
      setImportOpen(false);
      setImportText('');
      setNotice(
        `${res.created} membre(s) importé(s)${res.skippedDuplicates ? ` · ${res.skippedDuplicates} doublon(s) ignoré(s)` : ''}. Vous pouvez compléter leurs détails à tout moment par modification.`,
      );
      await find('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Impossible d'importer les noms.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <>
      <header>
        <div>
          <h1>Membres</h1>
          <p>Registre central des membres actifs, sans suppression définitive.</p>
        </div>
        {canWrite && (
          <div className="header-actions">
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setImportText('');
                setImportOpen(true);
              }}
            >
              <Upload size={16} /> Importer des noms
            </button>
            <button className="primary" onClick={() => setEditing({})}>
              <Plus size={16} /> Ajouter un membre
            </button>
          </div>
        )}
      </header>

      {notice && <p className="form-info">{notice}</p>}

      <div className="toolbar">
        <Search size={18} />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && find()}
          placeholder="Rechercher par nom, téléphone ou matricule…"
        />
        {q && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Effacer la recherche"
            onClick={() => {
              setQ('');
              find('');
            }}
          >
            <X size={15} />
          </button>
        )}
        <button className="btn-sm primary" onClick={() => find()}>Rechercher</button>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Registre des membres ({members.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Membre</th>
                <th>Téléphone</th>
                <th>Quartier</th>
                <th>Groupe</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="cell-person">
                      <Avatar name={m.full_name} size="sm" />
                      <div className="cell-person-meta">
                        <Link to={`/members/${m.id}`} className="cell-person-name">
                          {m.full_name}
                        </Link>
                        <span className="cell-person-sub mono">{m.member_no}</span>
                      </div>
                    </div>
                  </td>
                  <td className="mono">{m.phone || '—'}</td>
                  <td className="text-secondary">{m.neighborhoods?.name || '—'}</td>
                  <td className="text-secondary">{m.church_groups?.name || '—'}</td>
                  <td className="row-actions">
                    <Link to={`/members/${m.id}`} className="btn ghost-btn btn-sm">
                      Voir la fiche
                    </Link>
                    {canWrite && (
                      <>
                        <button className="btn-sm" onClick={() => setEditing(m)}>Modifier</button>
                        <button className="btn-sm danger-btn" onClick={() => setArchiving(m)}>Archiver</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {!members.length && (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    <EmptyState
                      icon={UsersIcon}
                      title="Aucun membre trouvé"
                      description={
                        q
                          ? "Aucun résultat ne correspond à votre recherche. Essayez un autre terme."
                          : "Commencez par enregistrer les membres de votre assemblée."
                      }
                      action={
                        canWrite && !q ? (
                          <button className="primary btn-sm" onClick={() => setEditing({})}>
                            <Plus size={14} /> Ajouter le premier membre
                          </button>
                        ) : undefined
                      }
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <Modal title={editing.id ? 'Modifier le membre' : 'Ajouter un membre'} onClose={() => setEditing(null)}>
          <div className="form-grid">
            <label>
              Nom complet
              <input value={editing.full_name || ''} onChange={(e) => setEditing({ ...editing, full_name: e.target.value })} />
            </label>
            <label>
              Sexe
              <select value={editing.sex || ''} onChange={(e) => setEditing({ ...editing, sex: e.target.value })}>
                <option value="">—</option>
                <option value="M">Masculin</option>
                <option value="F">Féminin</option>
                <option value="other">Autre</option>
              </select>
            </label>
            <label>
              Téléphone
              <input value={editing.phone || ''} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} placeholder="Ex : +243 812 345 678" />
            </label>
            <label>
              WhatsApp (si différent)
              <input value={editing.whatsapp || ''} onChange={(e) => setEditing({ ...editing, whatsapp: e.target.value })} placeholder="Ex : +243 812 345 678" />
            </label>
            <label>
              Quartier
              <select value={editing.neighborhood_id || ''} onChange={(e) => setEditing({ ...editing, neighborhood_id: e.target.value })}>
                <option value="">—</option>
                {neighborhoods.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Groupe / département
              <select value={editing.group_id || ''} onChange={(e) => setEditing({ ...editing, group_id: e.target.value })}>
                <option value="">—</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Avenue / rue
              <input value={editing.avenue || ''} onChange={(e) => setEditing({ ...editing, avenue: e.target.value })} />
            </label>
            <label>
              Adresse / repère
              <input value={editing.address || ''} onChange={(e) => setEditing({ ...editing, address: e.target.value })} />
            </label>
            <label className="span-2">
              Notes administratives
              <textarea value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
            </label>
          </div>
          <footer className="modal-actions">
            <button onClick={() => setEditing(null)}>Annuler</button>
            <button className="primary" onClick={save} disabled={!editing.full_name}>
              Enregistrer
            </button>
          </footer>
        </Modal>
      )}

      {importOpen && (
        <Modal title="Importer une liste de noms" onClose={() => !importing && setImportOpen(false)}>
          <div style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13 }}>
              Importez uniquement les noms complets des membres (un nom par ligne ou via un fichier CSV/TXT). Les
              autres informations (téléphone, quartier, groupe…) pourront être complétées ensuite par modification.
            </p>
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <label className="span-2">
                Charger un fichier (.csv ou .txt, facultatif)
                <input
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  onChange={(e) => void handleImportFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <label className="span-2">
                Ou coller les noms (un nom par ligne)
                <textarea
                  rows={8}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={'Ex :\nJean-Pierre Mukendi\nMarie-Claire Kapinga\nJoseph Kabamba'}
                />
              </label>
            </div>
            {parsedImport.total > 0 && (
              <p className="form-info" style={{ margin: 0 }}>
                <strong>{parsedImport.uniqueNew.length}</strong> nouveau(x) membre(s) prêt(s) à importer
                {parsedImport.duplicates > 0 ? ` · ${parsedImport.duplicates} doublon(s) ignoré(s)` : ''}.
              </p>
            )}
            {importError && <p className="form-error">{importError}</p>}
            <footer className="modal-actions">
              <button type="button" onClick={() => setImportOpen(false)} disabled={importing}>
                Annuler
              </button>
              <button
                type="button"
                className="primary"
                onClick={confirmBulkImport}
                disabled={importing || !parsedImport.uniqueNew.length}
              >
                {importing ? 'Importation…' : `Importer (${parsedImport.uniqueNew.length})`}
              </button>
            </footer>
          </div>
        </Modal>
      )}

      {archiving && (
        <Modal title="Archiver le membre" onClose={() => setArchiving(null)}>
          <p>
            Archiver <strong>{archiving.full_name}</strong> ? Il restera consultable dans l'historique mais n'apparaîtra plus dans les listes actives.
          </p>
          <footer className="modal-actions">
            <button onClick={() => setArchiving(null)}>Annuler</button>
            <button className="danger-btn" onClick={confirmArchive}>
              Confirmer l'archivage
            </button>
          </footer>
        </Modal>
      )}
    </>
  );
}
