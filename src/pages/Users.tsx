import { useEffect, useState, type FormEvent } from 'react';
import { UserPlus, Copy, CheckCircle2, KeyRound, Users as UsersIcon } from 'lucide-react';
import {
  createManagedUser,
  listMembers,
  listPasswordResetRequests,
  listProfiles,
  resolvePasswordResetRequest,
  toggleProfileActive,
  updateProfileMemberId,
  updateProfileRole,
  type PasswordResetRequestRow,
} from '../lib/db';
import { useAuth } from '../lib/auth';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { FIREBASE_PROJECT_ID } from '../lib/firebase';
import { usernameToAuthId } from '../lib/username';
import { ROLE_LABELS, type AppRole, type Member, type Profile } from '../lib/types';

export default function Users() {
  const { authReady, profile } = useAuth();
  const [rows, setRows] = useState<Profile[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [resetRequests, setResetRequests] = useState<PasswordResetRequestRow[]>([]);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AppRole>('collector');
  const [linkedMemberId, setLinkedMemberId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    if (!profile) return;
    const [profilesList, reqList, membersList] = await Promise.all([
      listProfiles(profile.church_id),
      listPasswordResetRequests(profile.church_id),
      listMembers(profile.church_id),
    ]);
    setRows(profilesList);
    setResetRequests(reqList);
    setMembers(membersList);
  }

  useEffect(() => {
    if (!authReady || !profile) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, profile?.church_id]);

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await createManagedUser(profile.church_id, {
        fullName,
        username,
        password,
        role,
      });
      if (role === 'member' && linkedMemberId) {
        await updateProfileMemberId(profile.church_id, created.uid, linkedMemberId);
      }
      setNotice(
        `Compte créé : « ${created.username} ». Communiquez-lui son nom d'utilisateur et son mot de passe temporaire (il pourra le changer lui-même après connexion).`,
      );
      setFullName('');
      setUsername('');
      setPassword('');
      setRole('collector');
      setLinkedMemberId('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création du compte.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateRole(id: string, nextRole: AppRole) {
    if (!profile) return;
    await updateProfileRole(profile.church_id, id, nextRole);
    load();
  }

  async function handleLinkMember(userId: string, nextMemberId: string) {
    if (!profile) return;
    await updateProfileMemberId(profile.church_id, userId, nextMemberId || null);
    load();
  }

  async function handleToggleActive(p: Profile) {
    if (!profile) return;
    await toggleProfileActive(profile.church_id, p.id, !p.active);
    load();
  }

  async function handleResolveRequest(req: PasswordResetRequestRow) {
    if (!profile) return;
    await resolvePasswordResetRequest(profile.church_id, req.id, req.username, req.source);
    load();
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  const firebaseAuthUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/users`;

  return (
    <>
      <header>
        <div>
          <h1>Utilisateurs</h1>
          <p>Créez les comptes par nom d'utilisateur, associez les comptes membres et gérez les rôles.</p>
        </div>
      </header>

      <section className="panel">
        <div className="panel-head">
          <h2>Créer un utilisateur</h2>
        </div>
        <form onSubmit={handleCreateUser}>
          <div className="form-grid">
            <label>
              Nom complet
              <input
                type="text"
                required
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="ex : Jean Kabongo"
              />
            </label>
            <label>
              Nom d'utilisateur
              <input
                type="text"
                required
                maxLength={32}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ex : jean.kabongo"
              />
            </label>
            <label>
              Mot de passe temporaire (min. 6 caractères)
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label>
              Rôle
              <select value={role} onChange={(e) => setRole(e.target.value as AppRole)}>
                {Object.entries(ROLE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {role === 'member' && (
              <label className="span-2">
                Fiche membre associée (pour l'espace membre personnel)
                <select value={linkedMemberId} onChange={(e) => setLinkedMemberId(e.target.value)}>
                  <option value="">— Associer plus tard —</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name} ({m.member_no})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {error && <p className="form-error">{error}</p>}
          {notice && <p className="form-info">{notice}</p>}
          <button className="primary" type="submit" disabled={busy}>
            <UserPlus size={16} /> {busy ? 'Création…' : "Créer l'utilisateur"}
          </button>
        </form>
      </section>

      {resetRequests.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2 style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <KeyRound size={16} />
              Demandes de mot de passe oublié ({resetRequests.length})
            </h2>
          </div>
          <p style={{ marginBottom: 14 }}>
            Pour réinitialiser un mot de passe sans perdre l'historique du compte, copiez son identifiant Firebase puis modifiez le mot de passe dans{' '}
            <a href={firebaseAuthUrl} target="_blank" rel="noopener noreferrer">
              Firebase Authentication
            </a>
            .
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nom d'utilisateur</th>
                  <th>Identifiant Firebase</th>
                  <th>Message</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {resetRequests.map((req) => {
                  const authId = usernameToAuthId(req.username);
                  return (
                    <tr key={req.id}>
                      <td>
                        <strong>{req.username}</strong>
                      </td>
                      <td className="mono-cell">
                        {authId}{' '}
                        <button type="button" className="icon-btn" onClick={() => copyText(authId)} title="Copier l'identifiant">
                          <Copy size={14} />
                        </button>
                      </td>
                      <td className="text-secondary">{req.note || '—'}</td>
                      <td className="mono text-muted" style={{ fontSize: 12 }}>
                        {new Date(req.created_at).toLocaleString('fr-CD')}
                      </td>
                      <td className="row-actions">
                        <button type="button" className="btn-sm" onClick={() => handleResolveRequest(req)}>
                          <CheckCircle2 size={14} /> Marquer traité
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2>Comptes enregistrés ({rows.length})</h2>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Utilisateur</th>
                <th>Rôle</th>
                <th>Fiche membre (rôle Membre)</th>
                <th>Statut</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div className="cell-person">
                      <Avatar name={p.full_name || p.username || 'U'} size="sm" />
                      <div className="cell-person-meta">
                        <span className="cell-person-name">{p.full_name}</span>
                        <span className="cell-person-sub mono">{p.username || 'Connexion Google'}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <select value={p.role} onChange={(e) => handleUpdateRole(p.id, e.target.value as AppRole)}>
                      {Object.entries(ROLE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {p.role === 'member' ? (
                      <select
                        value={p.member_id || ''}
                        onChange={(e) => handleLinkMember(p.id, e.target.value)}
                        aria-label={`Fiche membre pour ${p.full_name}`}
                      >
                        <option value="">Non associée</option>
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name} ({m.member_no})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-muted" style={{ fontSize: 12 }}>—</span>
                    )}
                  </td>
                  <td>
                    <span className={`status-label ${p.active ? 'status-green' : 'status-grey'}`}>
                      {p.active ? 'Actif' : 'Désactivé'}
                    </span>
                  </td>
                  <td className="row-actions">
                    <button className="btn-sm" onClick={() => handleToggleActive(p)}>
                      {p.active ? 'Désactiver' : 'Réactiver'}
                    </button>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    <EmptyState
                      icon={UsersIcon}
                      title="Aucun compte enregistré"
                      description="Créez un premier utilisateur ci-dessus pour lui donner accès à l'application."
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
