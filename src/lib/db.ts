import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  addDoc,
  type QueryConstraint,
} from 'firebase/firestore';
import { createUserWithEmailAndPassword, signOut as fbSignOut } from 'firebase/auth';
import { auth, db, DEFAULT_CHURCH_ID, getSecondaryAuth, handleFirestoreError, OperationType } from './firebase';
import { isValidUsername, normalizeUsername, usernameToAuthId } from './username';
import type {
  AppRole,
  AttendanceRecord,
  AttendanceServiceType,
  AttendanceSession,
  AttendanceStatus,
  Campaign,
  CampaignState,
  CashSession,
  ChurchGroup,
  DeaconDuty,
  DeaconDutyRole,
  DeaconDutyStatus,
  Member,
  MemberStatus,
  Neighborhood,
  Newcomer,
  NewcomerFollowUpStatus,
  PastoralCase,
  PastoralCaseCategory,
  PastoralCaseStatus,
  PastoralCaseUrgency,
  PastoralVisit,
  PastoralVisitPriority,
  PastoralVisitReason,
  PastoralVisitStatus,
  Payment,
  PaymentMethod,
  PaymentState,
  Pledge,
  PledgeStatus,
  Profile,
  VisitStatus,
} from './types';

export interface ChurchSettings {
  church_id: string;
  require_payment_validation: boolean;
  allow_overpayment_default: boolean;
  gps_enabled: boolean;
}

export interface CashHandover {
  id: string;
  session_id: string;
  collector_id: string;
  amount: number;
  slip_no: string;
  state: 'submitted' | 'validated' | 'rejected';
  submitted_at: string;
  validated_at: string | null;
  validated_by: string | null;
  rejection_reason: string | null;
}

export interface CollectionVisit {
  id: string;
  member_id: string;
  campaign_id: string;
  collector_id: string;
  planned_on: string | null;
  status: VisitStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
  members?: { full_name: string } | null;
}

export interface AuditLogRow {
  id: string;
  actor_id: string;
  action: string;
  entity: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  occurred_at: string;
  profiles?: { full_name: string } | null;
}

export function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const s = (val as { seconds: number }).seconds;
    return new Date(s * 1000).toISOString();
  }
  return new Date().toISOString();
}

export function computePledgeStatus(amount: number, paidAmount: number): PledgeStatus {
  if (amount <= 0) return paidAmount > 0 ? 'solde' : 'non_commence';
  if (paidAmount <= 0) return 'non_commence';
  if (paidAmount >= amount) return 'solde';
  if (Math.abs(paidAmount - amount / 2) < 0.001) return 'a_moitie';
  if (paidAmount < amount / 2) return 'paiement_faible';
  return 'paiement_avance';
}

function churchCol(churchId: string, name: string) {
  return collection(db, 'churches', churchId, name);
}

function churchDoc(churchId: string, name: string, id: string) {
  return doc(db, 'churches', churchId, name, id);
}

function currentUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Utilisateur non connecté.');
  return uid;
}

function cleanStr(val: string | null | undefined, maxLen: number): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function newReceiptNo(): string {
  const year = new Date().getFullYear();
  const rand = Math.floor(100000 + Math.random() * 900000);
  const ts = String(Date.now()).slice(-4);
  return `RCT-${year}-${ts}${rand}`.slice(0, 40);
}

function newSlipNo(): string {
  const year = new Date().getFullYear();
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `REM-${year}-${rand}`;
}

export async function writeAuditLog(
  churchId: string,
  action: string,
  entity: string,
  entityId: string | null,
  metadata: Record<string, unknown> = {},
) {
  const path = `churches/${churchId}/audit_logs`;
  try {
    await addDoc(churchCol(churchId, 'audit_logs'), {
      actor_id: currentUid(),
      action: action.slice(0, 80),
      entity: entity.slice(0, 60),
      entity_id: entityId ? entityId.slice(0, 128) : null,
      metadata,
      occurred_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ---------- Profiles / Users ----------
export async function listProfiles(churchId = DEFAULT_CHURCH_ID): Promise<Profile[]> {
  const path = 'profiles';
  try {
    const q = query(collection(db, path), where('church_id', '==', churchId), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<Profile, 'id'>) }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateProfileRole(churchId: string, userId: string, role: AppRole) {
  const path = `profiles/${userId}`;
  try {
    await updateDoc(doc(db, 'profiles', userId), {
      role,
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'UPDATE_ROLE', 'profiles', userId, { role });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleProfileActive(churchId: string, userId: string, active: boolean) {
  const path = `profiles/${userId}`;
  try {
    await updateDoc(doc(db, 'profiles', userId), {
      active,
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, active ? 'ACTIVATE_USER' : 'DEACTIVATE_USER', 'profiles', userId, { active });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateProfileMemberId(churchId: string, userId: string, memberId: string | null) {
  const path = `profiles/${userId}`;
  try {
    const cleanId = cleanStr(memberId, 128);
    await updateDoc(doc(db, 'profiles', userId), {
      member_id: cleanId,
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'LINK_MEMBER_PROFILE', 'profiles', userId, { member_id: cleanId });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface ChurchInfo {
  id: string;
  name: string;
  currency: 'USD' | 'CDF';
  owner_uid: string | null;
}

export interface PasswordResetRequestRow {
  id: string;
  username: string;
  note: string | null;
  status: 'pending' | 'resolved';
  created_at: string;
  resolved_at: string | null;
  source?: 'church' | 'legacy';
}

function buildChurchId(churchName: string): string {
  const slug = churchName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  const base = slug || 'eglise';
  return `${base}-${suffix}`;
}

export async function createChurchWithSuperAdmin(input: {
  churchName: string;
  currency: 'USD' | 'CDF';
  fullName: string;
}): Promise<Profile> {
  const user = auth.currentUser;
  if (!user) throw new Error('Veuillez d’abord vous connecter avec Google.');
  if (!user.emailVerified) {
    throw new Error('Seul un compte Google vérifié peut créer un espace église.');
  }
  const cleanChurchName = input.churchName.trim().slice(0, 120);
  if (cleanChurchName.length < 2) {
    throw new Error("Le nom de l'église doit contenir au moins 2 caractères.");
  }
  const cleanFullName = (input.fullName.trim() || user.displayName || user.email?.split('@')[0] || 'Super Admin').slice(0, 120);
  const churchId = buildChurchId(cleanChurchName);

  const batch = writeBatch(db);
  const churchRef = doc(db, 'churches', churchId);
  const profileRef = doc(db, 'profiles', user.uid);

  batch.set(churchRef, {
    name: cleanChurchName,
    currency: input.currency,
    owner_uid: user.uid,
    created_at: serverTimestamp(),
  });
  batch.set(profileRef, {
    id: user.uid,
    church_id: churchId,
    full_name: cleanFullName,
    role: 'super_admin',
    member_id: null,
    active: true,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `churches/${churchId}`);
  }

  try {
    await setDoc(churchDoc(churchId, 'settings', 'general'), {
      church_id: churchId,
      require_payment_validation: false,
      allow_overpayment_default: false,
      gps_enabled: false,
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'CREATE_CHURCH', 'churches', churchId, {
      name: cleanChurchName,
      currency: input.currency,
    });
  } catch (err) {
    console.warn('Initial church settings/audit setup warning:', err);
  }

  return {
    id: user.uid,
    church_id: churchId,
    full_name: cleanFullName,
    username: null,
    role: 'super_admin',
    member_id: null,
    active: true,
  };
}

export async function createManagedUser(
  churchId: string,
  input: { fullName: string; username: string; password: string; role: AppRole },
): Promise<{ uid: string; username: string; authId: string }> {
  const username = normalizeUsername(input.username);
  if (!input.fullName.trim()) throw new Error('Le nom complet est obligatoire.');
  if (!isValidUsername(username)) {
    throw new Error("Le nom d'utilisateur doit contenir entre 3 et 32 caractères (lettres minuscules, chiffres, point, tiret).");
  }
  if (input.password.length < 6) {
    throw new Error('Le mot de passe temporaire doit contenir au moins 6 caractères.');
  }

  const existingDir = await getDoc(doc(db, 'username_directory', username)).catch(() => null);
  if (existingDir?.exists()) {
    throw new Error("Ce nom d'utilisateur est déjà utilisé.");
  }

  const authId = usernameToAuthId(username);
  const secondaryAuth = getSecondaryAuth();
  let newUid: string;
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, authId, input.password);
    newUid = cred.user.uid;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('email-already-in-use')) {
      throw new Error("Ce nom d'utilisateur est déjà utilisé.");
    }
    if (msg.includes('operation-not-allowed')) {
      throw new Error("Activez le mode de connexion « E-mail/Mot de passe » dans la console Firebase (Authentication → Sign-in method).");
    }
    throw err;
  } finally {
    await fbSignOut(secondaryAuth).catch(() => {});
  }

  const path = `profiles/${newUid}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'profiles', newUid), {
      id: newUid,
      church_id: churchId,
      full_name: input.fullName.trim().slice(0, 120),
      username,
      role: input.role,
      active: true,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    batch.set(doc(db, 'username_directory', username), {
      church_id: churchId,
      username,
    });
    await batch.commit();
    await writeAuditLog(churchId, 'CREATE_USER', 'profiles', newUid, { username, role: input.role });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return { uid: newUid, username, authId };
}

export async function submitPasswordResetRequest(rawUsername: string, note?: string) {
  const username = normalizeUsername(rawUsername);
  if (!isValidUsername(username)) {
    throw new Error("Veuillez saisir un nom d'utilisateur valide (3 à 32 caractères).");
  }

  let targetChurchId: string | null = null;
  try {
    const lookupSnap = await getDoc(doc(db, 'username_directory', username));
    if (lookupSnap.exists()) {
      const cid = lookupSnap.data()?.church_id;
      if (typeof cid === 'string' && cid) {
        targetChurchId = cid;
      }
    }
  } catch {
    targetChurchId = null;
  }

  const path = targetChurchId ? `churches/${targetChurchId}/password_reset_requests` : 'password_reset_requests';
  try {
    await addDoc(collection(db, path), {
      username,
      note: cleanStr(note, 250),
      status: 'pending',
      created_at: serverTimestamp(),
      resolved_at: null,
      resolved_by: null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listPasswordResetRequests(churchId = DEFAULT_CHURCH_ID): Promise<PasswordResetRequestRow[]> {
  const churchPath = `churches/${churchId}/password_reset_requests`;
  try {
    const churchSnap = await getDocs(query(collection(db, churchPath), where('status', '==', 'pending'), limit(50)));
    const rows: PasswordResetRequestRow[] = churchSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        username: String(x.username || ''),
        note: (x.note as string | null) ?? null,
        status: x.status as 'pending' | 'resolved',
        created_at: toIso(x.created_at),
        resolved_at: x.resolved_at ? toIso(x.resolved_at) : null,
        source: 'church',
      };
    });

    if (churchId === DEFAULT_CHURCH_ID) {
      const legacySnap = await getDocs(
        query(collection(db, 'password_reset_requests'), where('status', '==', 'pending'), limit(50)),
      );
      for (const d of legacySnap.docs) {
        const x = d.data();
        rows.push({
          id: d.id,
          username: String(x.username || ''),
          note: (x.note as string | null) ?? null,
          status: x.status as 'pending' | 'resolved',
          created_at: toIso(x.created_at),
          resolved_at: x.resolved_at ? toIso(x.resolved_at) : null,
          source: 'legacy',
        });
      }
    }

    return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, churchPath);
  }
}

export async function resolvePasswordResetRequest(
  churchId: string,
  requestId: string,
  username: string,
  source: 'church' | 'legacy' = 'church',
) {
  const docRef =
    source === 'legacy'
      ? doc(db, 'password_reset_requests', requestId)
      : doc(db, 'churches', churchId, 'password_reset_requests', requestId);
  const path = source === 'legacy' ? `password_reset_requests/${requestId}` : `churches/${churchId}/password_reset_requests/${requestId}`;
  try {
    await updateDoc(docRef, {
      status: 'resolved',
      resolved_by: currentUid(),
      resolved_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'RESOLVE_PASSWORD_RESET', 'password_reset_requests', requestId, { username });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Church Identity & Settings ----------
export async function getChurchInfo(churchId = DEFAULT_CHURCH_ID): Promise<ChurchInfo> {
  const path = `churches/${churchId}`;
  try {
    const snap = await getDoc(doc(db, 'churches', churchId));
    const d = snap.data();
    return {
      id: churchId,
      name: (d?.name as string) || 'Mon église',
      currency: d?.currency === 'CDF' ? 'CDF' : 'USD',
      owner_uid: (d?.owner_uid as string | null) ?? null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateChurchInfo(churchId: string, input: { name: string; currency: 'USD' | 'CDF' }) {
  const cleanName = input.name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error("Le nom de l'église doit contenir au moins 2 caractères.");
  }
  const path = `churches/${churchId}`;
  try {
    await updateDoc(doc(db, 'churches', churchId), {
      name: cleanName,
      currency: input.currency,
    });
    await writeAuditLog(churchId, 'UPDATE_CHURCH', 'churches', churchId, {
      name: cleanName,
      currency: input.currency,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getChurchName(churchId = DEFAULT_CHURCH_ID): Promise<string> {
  const path = `churches/${churchId}`;
  try {
    const snap = await getDoc(doc(db, 'churches', churchId));
    return (snap.data()?.name as string) || 'Eglise';
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getSettings(churchId = DEFAULT_CHURCH_ID): Promise<ChurchSettings> {
  const path = `churches/${churchId}/settings/general`;
  try {
    const snap = await getDoc(churchDoc(churchId, 'settings', 'general'));
    if (!snap.exists()) {
      return {
        church_id: churchId,
        require_payment_validation: false,
        allow_overpayment_default: false,
        gps_enabled: false,
      };
    }
    const d = snap.data();
    return {
      church_id: churchId,
      require_payment_validation: !!d.require_payment_validation,
      allow_overpayment_default: !!d.allow_overpayment_default,
      gps_enabled: !!d.gps_enabled,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveSettings(settings: ChurchSettings) {
  const path = `churches/${settings.church_id}/settings/general`;
  try {
    await setDoc(churchDoc(settings.church_id, 'settings', 'general'), {
      church_id: settings.church_id,
      require_payment_validation: settings.require_payment_validation,
      allow_overpayment_default: settings.allow_overpayment_default,
      gps_enabled: settings.gps_enabled,
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(settings.church_id, 'UPDATE_SETTINGS', 'settings', 'general', {
      require_payment_validation: settings.require_payment_validation,
      allow_overpayment_default: settings.allow_overpayment_default,
      gps_enabled: settings.gps_enabled,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Neighborhoods & Groups ----------
export async function listNeighborhoods(churchId = DEFAULT_CHURCH_ID): Promise<Neighborhood[]> {
  const path = `churches/${churchId}/neighborhoods`;
  try {
    const q = query(churchCol(churchId, 'neighborhoods'), orderBy('name'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      name: String(d.data().name || ''),
      commune: (d.data().commune as string | null) ?? null,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addNeighborhood(churchId: string, name: string, commune?: string | null) {
  const path = `churches/${churchId}/neighborhoods`;
  try {
    await addDoc(churchCol(churchId, 'neighborhoods'), {
      name: name.trim().slice(0, 100),
      commune: cleanStr(commune, 100),
      created_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listChurchGroups(churchId = DEFAULT_CHURCH_ID): Promise<ChurchGroup[]> {
  const path = `churches/${churchId}/church_groups`;
  try {
    const q = query(churchCol(churchId, 'church_groups'), orderBy('name'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      name: String(d.data().name || ''),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addChurchGroup(churchId: string, name: string) {
  const path = `churches/${churchId}/church_groups`;
  try {
    await addDoc(churchCol(churchId, 'church_groups'), {
      name: name.trim().slice(0, 100),
      created_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ---------- Members ----------
export async function listMembers(churchId = DEFAULT_CHURCH_ID, search = ''): Promise<Member[]> {
  const path = `churches/${churchId}/members`;
  try {
    const [memSnap, nList, gList] = await Promise.all([
      getDocs(query(churchCol(churchId, 'members'), orderBy('full_name'), limit(1000))),
      listNeighborhoods(churchId),
      listChurchGroups(churchId),
    ]);
    const nMap = new Map(nList.map((n) => [n.id, n.name]));
    const gMap = new Map(gList.map((g) => [g.id, g.name]));
    const term = search.trim().toLowerCase();
    return memSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          member_no: String(x.member_no || ''),
          full_name: String(x.full_name || ''),
          sex: (x.sex as string | null) ?? null,
          phone: (x.phone as string | null) ?? null,
          whatsapp: (x.whatsapp as string | null) ?? null,
          address: (x.address as string | null) ?? null,
          avenue: (x.avenue as string | null) ?? null,
          neighborhood_id: (x.neighborhood_id as string | null) ?? null,
          group_id: (x.group_id as string | null) ?? null,
          status: (x.status as Member['status']) || 'active',
          notes: (x.notes as string | null) ?? null,
          neighborhoods: x.neighborhood_id && nMap.has(x.neighborhood_id) ? { name: nMap.get(x.neighborhood_id)! } : null,
          church_groups: x.group_id && gMap.has(x.group_id) ? { name: gMap.get(x.group_id)! } : null,
        } satisfies Member;
      })
      .filter((m) => m.status !== 'archived')
      .filter((m) => {
        if (!term) return true;
        return (
          m.full_name.toLowerCase().includes(term) ||
          (m.phone || '').toLowerCase().includes(term) ||
          m.member_no.toLowerCase().includes(term)
        );
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getMemberById(churchId: string, memberId: string): Promise<Member | null> {
  const path = `churches/${churchId}/members/${memberId}`;
  try {
    const [snap, nList, gList] = await Promise.all([
      getDoc(churchDoc(churchId, 'members', memberId)),
      listNeighborhoods(churchId),
      listChurchGroups(churchId),
    ]);
    if (!snap.exists()) return null;
    const x = snap.data();
    const nMap = new Map(nList.map((n) => [n.id, n.name]));
    const gMap = new Map(gList.map((g) => [g.id, g.name]));
    return {
      id: snap.id,
      member_no: String(x.member_no || ''),
      full_name: String(x.full_name || ''),
      sex: (x.sex as string | null) ?? null,
      phone: (x.phone as string | null) ?? null,
      whatsapp: (x.whatsapp as string | null) ?? null,
      address: (x.address as string | null) ?? null,
      avenue: (x.avenue as string | null) ?? null,
      neighborhood_id: (x.neighborhood_id as string | null) ?? null,
      group_id: (x.group_id as string | null) ?? null,
      status: (x.status as Member['status']) || 'active',
      notes: (x.notes as string | null) ?? null,
      neighborhoods: x.neighborhood_id && nMap.has(x.neighborhood_id) ? { name: nMap.get(x.neighborhood_id)! } : null,
      church_groups: x.group_id && gMap.has(x.group_id) ? { name: gMap.get(x.group_id)! } : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveMember(churchId: string, editing: Partial<Member>): Promise<string> {
  const path = `churches/${churchId}/members`;
  try {
    const sexVal = editing.sex === 'M' || editing.sex === 'F' || editing.sex === 'other' ? editing.sex : null;
    const base = {
      full_name: String(editing.full_name || '').trim().slice(0, 150),
      sex: sexVal,
      phone: cleanStr(editing.phone, 40),
      whatsapp: cleanStr(editing.whatsapp, 40),
      address: cleanStr(editing.address, 250),
      avenue: cleanStr(editing.avenue, 120),
      neighborhood_id: cleanStr(editing.neighborhood_id, 128),
      group_id: cleanStr(editing.group_id, 128),
      notes: cleanStr(editing.notes, 1000),
      updated_at: serverTimestamp(),
    };
    if (editing.id) {
      await updateDoc(churchDoc(churchId, 'members', editing.id), base);
      await writeAuditLog(churchId, 'UPDATE_MEMBER', 'members', editing.id, { full_name: base.full_name });
      return editing.id;
    }
    const memberNo = `MEM-${new Date().getFullYear()}-${Math.floor(Math.random() * 900000 + 100000)}`;
    const ref = await addDoc(churchCol(churchId, 'members'), {
      ...base,
      member_no: memberNo,
      status: 'active',
      created_by: currentUid(),
      created_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'CREATE_MEMBER', 'members', ref.id, { member_no: memberNo, full_name: base.full_name });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createMembersByNames(
  churchId: string,
  names: string[],
): Promise<{ created: number; skippedDuplicates: number }> {
  const path = `churches/${churchId}/members`;
  try {
    const existing = await listMembers(churchId);
    const seen = new Set(existing.map((m) => m.full_name.trim().toLowerCase()));
    const toCreate: string[] = [];
    let skippedDuplicates = 0;

    for (const raw of names) {
      const clean = raw.trim().replace(/\s+/g, ' ').slice(0, 150);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) {
        skippedDuplicates += 1;
        continue;
      }
      seen.add(key);
      toCreate.push(clean);
    }

    if (!toCreate.length) {
      return { created: 0, skippedDuplicates };
    }

    const uid = currentUid();
    const year = new Date().getFullYear();
    const CHUNK = 400;
    for (let i = 0; i < toCreate.length; i += CHUNK) {
      const batch = writeBatch(db);
      const slice = toCreate.slice(i, i + CHUNK);
      slice.forEach((fullName, idx) => {
        const ref = doc(churchCol(churchId, 'members'));
        const suffix = String(Math.floor(100000 + Math.random() * 899999));
        const memberNo = `MEM-${year}-${suffix.slice(0, 4)}${String(i + idx).padStart(2, '0')}`.slice(0, 40);
        batch.set(ref, {
          member_no: memberNo,
          full_name: fullName,
          sex: null,
          phone: null,
          whatsapp: null,
          address: null,
          avenue: null,
          neighborhood_id: null,
          group_id: null,
          status: 'active',
          notes: null,
          created_by: uid,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      });
      await batch.commit();
    }

    await writeAuditLog(churchId, 'CREATE_MEMBERS_BULK', 'members', null, {
      created: toCreate.length,
      skipped_duplicates: skippedDuplicates,
    });
    return { created: toCreate.length, skippedDuplicates };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function archiveMember(churchId: string, memberId: string) {
  const path = `churches/${churchId}/members/${memberId}`;
  try {
    await updateDoc(churchDoc(churchId, 'members', memberId), {
      status: 'archived',
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'ARCHIVE_MEMBER', 'members', memberId, {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateMemberStatus(churchId: string, memberId: string, status: MemberStatus) {
  const path = `churches/${churchId}/members/${memberId}`;
  try {
    await updateDoc(churchDoc(churchId, 'members', memberId), {
      status,
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'UPDATE_MEMBER_STATUS', 'members', memberId, { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Campaigns ----------
export async function listCampaigns(churchId = DEFAULT_CHURCH_ID, onlyActive = false): Promise<Campaign[]> {
  const path = `churches/${churchId}/campaigns`;
  try {
    const q = onlyActive
      ? query(churchCol(churchId, 'campaigns'), where('state', '==', 'active'), limit(100))
      : query(churchCol(churchId, 'campaigns'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          name: String(x.name || ''),
          description: (x.description as string | null) ?? null,
          target_amount: typeof x.target_amount === 'number' ? x.target_amount : null,
          currency: String(x.currency || 'USD'),
          starts_on: (x.starts_on as string | null) ?? null,
          due_on: (x.due_on as string | null) ?? null,
          state: (x.state as CampaignState) || 'draft',
          allow_overpayment: !!x.allow_overpayment,
        };
      })
      .sort((a, b) => (b.starts_on || '').localeCompare(a.starts_on || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCampaign(churchId: string, editing: Partial<Campaign>): Promise<string> {
  const path = `churches/${churchId}/campaigns`;
  try {
    const payload = {
      name: String(editing.name || '').trim().slice(0, 150),
      description: cleanStr(editing.description, 1000),
      target_amount: typeof editing.target_amount === 'number' && editing.target_amount >= 0 ? editing.target_amount : null,
      currency: editing.currency === 'CDF' ? 'CDF' : 'USD',
      starts_on: cleanStr(editing.starts_on, 20),
      due_on: cleanStr(editing.due_on, 20),
      state: editing.state || 'draft',
      allow_overpayment: !!editing.allow_overpayment,
      updated_at: serverTimestamp(),
    };
    if (editing.id) {
      await updateDoc(churchDoc(churchId, 'campaigns', editing.id), payload);
      await writeAuditLog(churchId, 'UPDATE_CAMPAIGN', 'campaigns', editing.id, { name: payload.name, state: payload.state });
      return editing.id;
    } else {
      const ref = await addDoc(churchCol(churchId, 'campaigns'), {
        ...payload,
        created_by: currentUid(),
        created_at: serverTimestamp(),
      });
      await writeAuditLog(churchId, 'CREATE_CAMPAIGN', 'campaigns', ref.id, { name: payload.name });
      return ref.id;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Pledges ----------
export async function listPledges(
  churchId = DEFAULT_CHURCH_ID,
  opts?: { campaignId?: string; memberId?: string; includeCanceled?: boolean; limitCount?: number },
): Promise<Pledge[]> {
  const path = `churches/${churchId}/pledges`;
  try {
    const constraints = [];
    if (opts?.campaignId) constraints.push(where('campaign_id', '==', opts.campaignId));
    if (opts?.memberId) constraints.push(where('member_id', '==', opts.memberId));
    constraints.push(limit(opts?.limitCount ?? 1000));

    const [pledgeSnap, members, campaigns] = await Promise.all([
      getDocs(query(churchCol(churchId, 'pledges'), ...constraints)),
      listMembers(churchId),
      listCampaigns(churchId),
    ]);
    const memberMap = new Map(members.map((m) => [m.id, m]));
    const campaignMap = new Map(campaigns.map((c) => [c.id, c]));

    return pledgeSnap.docs
      .map((d) => {
        const x = d.data();
        const mem = memberMap.get(String(x.member_id));
        const camp = campaignMap.get(String(x.campaign_id));
        return {
          id: d.id,
          member_id: String(x.member_id),
          campaign_id: String(x.campaign_id),
          amount: Number(x.amount || 0),
          currency: String(x.currency || 'USD'),
          due_on: (x.due_on as string | null) ?? null,
          paid_amount: Number(x.paid_amount || 0),
          balance: Number(x.balance || 0),
          status: (x.status as PledgeStatus) || 'non_commence',
          note: (x.note as string | null) ?? null,
          members: mem
            ? {
                id: mem.id,
                full_name: mem.full_name,
                phone: mem.phone,
                whatsapp: mem.whatsapp,
                neighborhood_id: mem.neighborhood_id,
                group_id: mem.group_id,
                neighborhoods: mem.neighborhoods,
                church_groups: mem.church_groups,
              }
            : null,
          campaigns: camp ? { name: camp.name, allow_overpayment: !!camp.allow_overpayment } : null,
        } as Pledge;
      })
      .filter((p) => (opts?.includeCanceled ? true : p.status !== 'annule'))
      .sort((a, b) => b.balance - a.balance);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createPledge(
  churchId: string,
  input: { member_id: string; campaign_id: string; amount: number; currency: string; due_on?: string | null; note?: string | null },
) {
  const path = `churches/${churchId}/pledges`;
  try {
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount < 0) throw new Error('Le montant ne peut pas être négatif.');
    const ref = await addDoc(churchCol(churchId, 'pledges'), {
      member_id: input.member_id,
      campaign_id: input.campaign_id,
      amount,
      currency: input.currency === 'CDF' ? 'CDF' : 'USD',
      due_on: cleanStr(input.due_on, 20),
      paid_amount: 0,
      balance: amount,
      status: 'non_commence',
      note: cleanStr(input.note, 500),
      created_by: currentUid(),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'CREATE_PLEDGE', 'pledges', ref.id, { amount, member_id: input.member_id, campaign_id: input.campaign_id });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createPledgesForAllMembers(
  churchId: string,
  input: { campaign_id: string; amount: number; currency: string; due_on?: string | null; note?: string | null },
): Promise<{ created: number; skipped: number; totalActive: number }> {
  const path = `churches/${churchId}/pledges`;
  try {
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new Error('Le montant de souscription par membre ne peut pas être négatif.');
    }

    const [members, existingPledges] = await Promise.all([
      listMembers(churchId),
      listPledges(churchId, { campaignId: input.campaign_id, limitCount: 1000 }),
    ]);
    const activeMembers = members.filter((m) => m.status === 'active');
    const alreadySubscribed = new Set(existingPledges.map((p) => p.member_id));
    const targets = activeMembers.filter((m) => !alreadySubscribed.has(m.id));
    const skipped = activeMembers.length - targets.length;

    if (!targets.length) {
      return { created: 0, skipped, totalActive: activeMembers.length };
    }

    const uid = currentUid();
    const cur = input.currency === 'CDF' ? 'CDF' : 'USD';
    const dueOn = cleanStr(input.due_on, 20);
    const note = cleanStr(input.note, 500);

    const CHUNK = 400;
    for (let i = 0; i < targets.length; i += CHUNK) {
      const batch = writeBatch(db);
      const slice = targets.slice(i, i + CHUNK);
      for (const m of slice) {
        const ref = doc(churchCol(churchId, 'pledges'));
        batch.set(ref, {
          member_id: m.id,
          campaign_id: input.campaign_id,
          amount,
          currency: cur,
          due_on: dueOn,
          paid_amount: 0,
          balance: amount,
          status: 'non_commence',
          note,
          created_by: uid,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await writeAuditLog(churchId, 'BULK_CREATE_PLEDGES', 'pledges', input.campaign_id, {
      campaign_id: input.campaign_id,
      amount,
      currency: cur,
      created: targets.length,
      skipped,
    });
    return { created: targets.length, skipped, totalActive: activeMembers.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Cash Sessions & Handovers ----------
export async function getOpenCashSession(churchId: string, collectorId: string): Promise<CashSession | null> {
  const path = `churches/${churchId}/cash_sessions`;
  try {
    const q = query(
      churchCol(churchId, 'cash_sessions'),
      where('collector_id', '==', collectorId),
      where('state', '==', 'open'),
      limit(1),
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const d = snap.docs[0];
    const x = d.data();
    return {
      id: d.id,
      collector_id: String(x.collector_id),
      opened_at: toIso(x.opened_at),
      closed_at: x.closed_at ? toIso(x.closed_at) : null,
      state: x.state,
      declared_cash: typeof x.declared_cash === 'number' ? x.declared_cash : null,
      variance_note: (x.variance_note as string | null) ?? null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listClosedCashSessions(churchId: string, collectorId?: string): Promise<CashSession[]> {
  const path = `churches/${churchId}/cash_sessions`;
  try {
    const constraints: QueryConstraint[] = [where('state', '==', 'closed')];
    if (collectorId) constraints.push(where('collector_id', '==', collectorId));
    constraints.push(limit(20));
    const snap = await getDocs(query(churchCol(churchId, 'cash_sessions'), ...constraints));
    return snap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          collector_id: String(x.collector_id),
          opened_at: toIso(x.opened_at),
          closed_at: x.closed_at ? toIso(x.closed_at) : null,
          state: x.state,
          declared_cash: typeof x.declared_cash === 'number' ? x.declared_cash : null,
          variance_note: (x.variance_note as string | null) ?? null,
        } as CashSession;
      })
      .sort((a, b) => (b.closed_at || '').localeCompare(a.closed_at || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function openCashSession(churchId: string): Promise<string> {
  const path = `churches/${churchId}/cash_sessions`;
  try {
    const uid = currentUid();
    const existing = await getOpenCashSession(churchId, uid);
    if (existing) return existing.id;
    const ref = await addDoc(churchCol(churchId, 'cash_sessions'), {
      collector_id: uid,
      opened_at: serverTimestamp(),
      closed_at: null,
      state: 'open',
      declared_cash: null,
      variance_note: null,
      validated_by: null,
    });
    await writeAuditLog(churchId, 'OPEN_CASH_SESSION', 'cash_sessions', ref.id, {});
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function closeCashSession(churchId: string, sessionId: string, declaredCash: number, varianceNote?: string | null) {
  const path = `churches/${churchId}/cash_sessions/${sessionId}`;
  try {
    await updateDoc(churchDoc(churchId, 'cash_sessions', sessionId), {
      state: 'closed',
      closed_at: serverTimestamp(),
      declared_cash: Number(declaredCash),
      variance_note: cleanStr(varianceNote, 500),
    });
    await writeAuditLog(churchId, 'CLOSE_CASH_SESSION', 'cash_sessions', sessionId, { declared_cash: declaredCash });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordCashHandover(churchId: string, sessionId: string, amount: number): Promise<string> {
  const path = `churches/${churchId}/cash_handovers`;
  try {
    const slipNo = newSlipNo();
    const ref = await addDoc(churchCol(churchId, 'cash_handovers'), {
      session_id: sessionId,
      collector_id: currentUid(),
      amount: Number(amount),
      slip_no: slipNo,
      state: 'submitted',
      submitted_at: serverTimestamp(),
      validated_at: null,
      validated_by: null,
      rejection_reason: null,
    });
    await writeAuditLog(churchId, 'RECORD_HANDOVER', 'cash_handovers', ref.id, { slip_no: slipNo, amount });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listPendingHandovers(churchId: string): Promise<CashHandover[]> {
  const path = `churches/${churchId}/cash_handovers`;
  try {
    const q = query(churchCol(churchId, 'cash_handovers'), where('state', '==', 'submitted'), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          session_id: String(x.session_id),
          collector_id: String(x.collector_id),
          amount: Number(x.amount || 0),
          slip_no: String(x.slip_no || ''),
          state: x.state,
          submitted_at: toIso(x.submitted_at),
          validated_at: x.validated_at ? toIso(x.validated_at) : null,
          validated_by: (x.validated_by as string | null) ?? null,
          rejection_reason: (x.rejection_reason as string | null) ?? null,
        } as CashHandover;
      })
      .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function validateCashHandover(churchId: string, handoverId: string, approve: boolean, rejectionReason?: string | null) {
  const path = `churches/${churchId}/cash_handovers/${handoverId}`;
  try {
    await updateDoc(churchDoc(churchId, 'cash_handovers', handoverId), {
      state: approve ? 'validated' : 'rejected',
      validated_by: currentUid(),
      validated_at: serverTimestamp(),
      rejection_reason: approve ? null : cleanStr(rejectionReason, 500),
    });
    await writeAuditLog(churchId, approve ? 'VALIDATE_HANDOVER' : 'REJECT_HANDOVER', 'cash_handovers', handoverId, {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Payments & Public Receipt Verification ----------
export interface CreatePaymentInput {
  pledge_id: string;
  client_id: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  transaction_ref?: string | null;
  note?: string | null;
  member_signature_path?: string | null;
  collector_signature_path?: string | null;
  proof_path?: string | null;
  gps_lat?: number | null;
  gps_lng?: number | null;
}

export interface CreatedPaymentInfo {
  id: string;
  receipt_no: string;
  verification_token: string;
  occurred_at: string;
  totalPaid: number;
  balance: number;
  churchName: string;
}

export async function recordPayment(churchId: string, input: CreatePaymentInput): Promise<CreatedPaymentInfo> {
  const path = `churches/${churchId}/payments/${input.client_id}`;
  try {
    const uid = currentUid();
    // Idempotency check: if client_id already exists, return it
    const existingSnap = await getDoc(churchDoc(churchId, 'payments', input.client_id));
    if (existingSnap.exists()) {
      const ex = existingSnap.data();
      const [pledgeSnap, churchName] = await Promise.all([
        getDoc(churchDoc(churchId, 'pledges', String(ex.pledge_id))),
        getChurchName(churchId),
      ]);
      const p = pledgeSnap.data();
      return {
        id: existingSnap.id,
        receipt_no: String(ex.receipt_no),
        verification_token: String(ex.verification_token),
        occurred_at: toIso(ex.occurred_at),
        totalPaid: Number(p?.paid_amount ?? ex.amount),
        balance: Number(p?.balance ?? 0),
        churchName,
      };
    }

    const [pledgeSnap, settings, churchName, openSession] = await Promise.all([
      getDoc(churchDoc(churchId, 'pledges', input.pledge_id)),
      getSettings(churchId),
      getChurchName(churchId),
      getOpenCashSession(churchId, uid),
    ]);
    if (!pledgeSnap.exists()) throw new Error('Souscription introuvable.');
    const pledge = pledgeSnap.data();
    const campaignSnap = await getDoc(churchDoc(churchId, 'campaigns', String(pledge.campaign_id)));
    if (!campaignSnap.exists()) throw new Error('Campagne introuvable.');
    const campaign = campaignSnap.data();
    if (campaign.state !== 'active') throw new Error("La campagne n'est pas active.");

    const amount = Number(input.amount);
    if (amount <= 0) throw new Error('Le montant doit être positif.');
    const currentPaid = Number(pledge.paid_amount || 0);
    const pledgeAmount = Number(pledge.amount || 0);
    const currentBalance = Number(pledge.balance ?? Math.max(pledgeAmount - currentPaid, 0));
    if (pledgeAmount > 0 && amount > currentBalance && !campaign.allow_overpayment) {
      throw new Error('Dépassement de souscription non autorisé pour cette campagne.');
    }

    const state: PaymentState = settings.require_payment_validation ? 'pending' : 'validated';
    const receiptNo = newReceiptNo();
    const verificationToken = crypto.randomUUID();
    const newPaid = state === 'validated' ? currentPaid + amount : currentPaid;
    const newBalance = Math.max(pledgeAmount - newPaid, 0);
    const newStatus = computePledgeStatus(pledgeAmount, newPaid);

    const batch = writeBatch(db);
    const paymentRef = churchDoc(churchId, 'payments', input.client_id);
    const verifyRef = doc(db, 'receipt_verifications', verificationToken);

    batch.set(verifyRef, {
      church_id: churchId,
      receipt_no: receiptNo,
      amount,
      currency: input.currency === 'CDF' ? 'CDF' : 'USD',
      occurred_at: serverTimestamp(),
      church_name: churchName.slice(0, 120),
      state,
    });

    batch.set(paymentRef, {
      pledge_id: input.pledge_id,
      member_id: String(pledge.member_id),
      campaign_id: String(pledge.campaign_id),
      collector_id: uid,
      cash_session_id: openSession?.id ?? null,
      client_id: input.client_id,
      amount,
      currency: input.currency === 'CDF' ? 'CDF' : 'USD',
      method: input.method,
      transaction_ref: cleanStr(input.transaction_ref, 120),
      note: cleanStr(input.note, 500),
      member_signature_path: cleanStr(input.member_signature_path, 300),
      collector_signature_path: cleanStr(input.collector_signature_path, 300),
      proof_path: cleanStr(input.proof_path, 300),
      gps_lat: typeof input.gps_lat === 'number' && Number.isFinite(input.gps_lat) ? Number(input.gps_lat.toFixed(6)) : null,
      gps_lng: typeof input.gps_lng === 'number' && Number.isFinite(input.gps_lng) ? Number(input.gps_lng.toFixed(6)) : null,
      receipt_no: receiptNo,
      verification_token: verificationToken,
      state,
      occurred_at: serverTimestamp(),
      validated_at: state === 'validated' ? serverTimestamp() : null,
      validated_by: state === 'validated' ? uid : null,
      void_reason: null,
      voided_at: null,
      voided_by: null,
      created_at: serverTimestamp(),
    });

    if (state === 'validated') {
      batch.update(churchDoc(churchId, 'pledges', input.pledge_id), {
        paid_amount: newPaid,
        balance: newBalance,
        status: newStatus,
        updated_at: serverTimestamp(),
      });
    }

    await batch.commit();
    await writeAuditLog(churchId, 'CREATE_PAYMENT', 'payments', input.client_id, { amount, receipt_no: receiptNo, state });

    return {
      id: input.client_id,
      receipt_no: receiptNo,
      verification_token: verificationToken,
      occurred_at: new Date().toISOString(),
      totalPaid: newPaid,
      balance: newBalance,
      churchName,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listPayments(
  churchId = DEFAULT_CHURCH_ID,
  opts?: {
    memberId?: string;
    cashSessionId?: string;
    state?: PaymentState;
    searchReceipt?: string;
    limitCount?: number;
  },
): Promise<Payment[]> {
  const path = `churches/${churchId}/payments`;
  try {
    const constraints = [];
    if (opts?.memberId) constraints.push(where('member_id', '==', opts.memberId));
    if (opts?.cashSessionId) constraints.push(where('cash_session_id', '==', opts.cashSessionId));
    if (opts?.state) constraints.push(where('state', '==', opts.state));
    constraints.push(limit(opts?.limitCount ?? 500));

    const [paySnap, members, campaigns, pledgesSnap, profiles] = await Promise.all([
      getDocs(query(churchCol(churchId, 'payments'), ...constraints)),
      listMembers(churchId),
      listCampaigns(churchId),
      getDocs(query(churchCol(churchId, 'pledges'), limit(1000))),
      listProfiles(churchId),
    ]);
    const memberMap = new Map(members.map((m) => [m.id, m]));
    const campMap = new Map(campaigns.map((c) => [c.id, c]));
    const pledgeMap = new Map(pledgesSnap.docs.map((d) => [d.id, d.data()]));
    const profileMap = new Map(profiles.map((p) => [p.id, p]));
    const term = opts?.searchReceipt?.trim().toLowerCase() || '';

    return paySnap.docs
      .map((d) => {
        const x = d.data();
        const mem = memberMap.get(String(x.member_id));
        const camp = campMap.get(String(x.campaign_id));
        const pl = pledgeMap.get(String(x.pledge_id));
        const prof = profileMap.get(String(x.collector_id));
        return {
          id: d.id,
          pledge_id: String(x.pledge_id),
          collector_id: String(x.collector_id),
          amount: Number(x.amount || 0),
          currency: String(x.currency || 'USD'),
          method: x.method as PaymentMethod,
          transaction_ref: (x.transaction_ref as string | null) ?? null,
          note: (x.note as string | null) ?? null,
          member_signature_path: (x.member_signature_path as string | null) ?? null,
          collector_signature_path: (x.collector_signature_path as string | null) ?? null,
          proof_path: (x.proof_path as string | null) ?? null,
          gps_lat: typeof x.gps_lat === 'number' ? x.gps_lat : null,
          gps_lng: typeof x.gps_lng === 'number' ? x.gps_lng : null,
          receipt_no: String(x.receipt_no || ''),
          state: x.state as PaymentState,
          verification_token: String(x.verification_token || ''),
          occurred_at: toIso(x.occurred_at),
          validated_at: x.validated_at ? toIso(x.validated_at) : null,
          void_reason: (x.void_reason as string | null) ?? null,
          voided_at: x.voided_at ? toIso(x.voided_at) : null,
          pledges: {
            members: mem ? { full_name: mem.full_name, phone: mem.phone, whatsapp: mem.whatsapp } : null,
            campaigns: camp ? { name: camp.name } : null,
            amount: Number(pl?.amount ?? 0),
            paid_amount: Number(pl?.paid_amount ?? x.amount),
            balance: Number(pl?.balance ?? 0),
          },
          collector_name: prof?.full_name ?? 'Inconnu',
        } satisfies Payment;
      })
      .filter((p) => (!term ? true : p.receipt_no.toLowerCase().includes(term)))
      .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function approvePendingPayment(
  churchId: string,
  payment: Payment,
  approve: boolean,
  reason?: string | null,
) {
  const path = `churches/${churchId}/payments/${payment.id}`;
  try {
    const uid = currentUid();
    const batch = writeBatch(db);
    if (approve) {
      const pledgeSnap = await getDoc(churchDoc(churchId, 'pledges', payment.pledge_id));
      if (!pledgeSnap.exists()) throw new Error('Souscription liée introuvable.');
      const pl = pledgeSnap.data();
      const pledgeAmount = Number(pl.amount || 0);
      const newPaid = Number(pl.paid_amount || 0) + payment.amount;
      const newBalance = Math.max(pledgeAmount - newPaid, 0);

      batch.update(churchDoc(churchId, 'payments', payment.id), {
        state: 'validated',
        validated_by: uid,
        validated_at: serverTimestamp(),
      });
      batch.update(doc(db, 'receipt_verifications', payment.verification_token), {
        state: 'validated',
      });
      batch.update(churchDoc(churchId, 'pledges', payment.pledge_id), {
        paid_amount: newPaid,
        balance: newBalance,
        status: computePledgeStatus(pledgeAmount, newPaid),
        updated_at: serverTimestamp(),
      });
    } else {
      batch.update(churchDoc(churchId, 'payments', payment.id), {
        state: 'voided',
        voided_by: uid,
        voided_at: serverTimestamp(),
        void_reason: cleanStr(reason, 500) || 'Paiement non validé par la trésorerie',
      });
      batch.update(doc(db, 'receipt_verifications', payment.verification_token), {
        state: 'voided',
      });
    }
    await batch.commit();
    await writeAuditLog(
      churchId,
      approve ? 'APPROVE_PENDING_PAYMENT' : 'REJECT_PENDING_PAYMENT',
      'payments',
      payment.id,
      { receipt_no: payment.receipt_no, amount: payment.amount },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getMemberPortalSnapshot(churchId: string, memberId: string): Promise<{
  churchName: string;
  member: Member | null;
  pledges: Pledge[];
  payments: Payment[];
}> {
  const path = `churches/${churchId}/members/${memberId}`;
  try {
    const [churchName, member, campaigns, pledgeSnap, paySnap] = await Promise.all([
      getChurchName(churchId),
      getMemberById(churchId, memberId),
      listCampaigns(churchId),
      getDocs(query(churchCol(churchId, 'pledges'), where('member_id', '==', memberId), limit(200))),
      getDocs(query(churchCol(churchId, 'payments'), where('member_id', '==', memberId), limit(200))),
    ]);
    const campMap = new Map(campaigns.map((c) => [c.id, c]));
    const pledgeMap = new Map(pledgeSnap.docs.map((d) => [d.id, d.data()]));

    const pledges: Pledge[] = pledgeSnap.docs
      .map((d) => {
        const x = d.data();
        const camp = campMap.get(String(x.campaign_id));
        return {
          id: d.id,
          member_id: String(x.member_id),
          campaign_id: String(x.campaign_id),
          amount: Number(x.amount || 0),
          currency: String(x.currency || 'USD'),
          due_on: (x.due_on as string | null) ?? null,
          paid_amount: Number(x.paid_amount || 0),
          balance: Number(x.balance || 0),
          status: (x.status as PledgeStatus) || 'non_commence',
          note: (x.note as string | null) ?? null,
          members: member
            ? {
                id: member.id,
                full_name: member.full_name,
                phone: member.phone,
                whatsapp: member.whatsapp,
                neighborhood_id: member.neighborhood_id,
                group_id: member.group_id,
                neighborhoods: member.neighborhoods,
                church_groups: member.church_groups,
              }
            : null,
          campaigns: camp ? { name: camp.name, allow_overpayment: !!camp.allow_overpayment } : null,
        } satisfies Pledge;
      })
      .filter((p) => p.status !== 'annule')
      .sort((a, b) => b.balance - a.balance);

    const payments: Payment[] = paySnap.docs
      .map((d) => {
        const x = d.data();
        const camp = campMap.get(String(x.campaign_id));
        const pl = pledgeMap.get(String(x.pledge_id));
        return {
          id: d.id,
          pledge_id: String(x.pledge_id),
          collector_id: String(x.collector_id),
          amount: Number(x.amount || 0),
          currency: String(x.currency || 'USD'),
          method: x.method as PaymentMethod,
          transaction_ref: (x.transaction_ref as string | null) ?? null,
          note: (x.note as string | null) ?? null,
          member_signature_path: (x.member_signature_path as string | null) ?? null,
          collector_signature_path: (x.collector_signature_path as string | null) ?? null,
          proof_path: (x.proof_path as string | null) ?? null,
          gps_lat: typeof x.gps_lat === 'number' ? x.gps_lat : null,
          gps_lng: typeof x.gps_lng === 'number' ? x.gps_lng : null,
          receipt_no: String(x.receipt_no || ''),
          state: x.state as PaymentState,
          verification_token: String(x.verification_token || ''),
          occurred_at: toIso(x.occurred_at),
          validated_at: x.validated_at ? toIso(x.validated_at) : null,
          void_reason: (x.void_reason as string | null) ?? null,
          voided_at: x.voided_at ? toIso(x.voided_at) : null,
          pledges: {
            members: member ? { full_name: member.full_name, phone: member.phone, whatsapp: member.whatsapp } : null,
            campaigns: camp ? { name: camp.name } : null,
            amount: Number(pl?.amount ?? 0),
            paid_amount: Number(pl?.paid_amount ?? x.amount),
            balance: Number(pl?.balance ?? 0),
          },
          collector_name: 'Agent église',
        } satisfies Payment;
      })
      .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));

    return { churchName, member, pledges, payments };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function requestVoidPayment(churchId: string, payment: Payment, reason: string) {
  const path = `churches/${churchId}/payments/${payment.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(churchDoc(churchId, 'payments', payment.id), {
      state: 'void_requested',
      void_reason: cleanStr(reason, 500),
    });
    batch.update(doc(db, 'receipt_verifications', payment.verification_token), {
      state: 'void_requested',
    });
    await batch.commit();
    await writeAuditLog(churchId, 'REQUEST_VOID_PAYMENT', 'payments', payment.id, { reason, receipt_no: payment.receipt_no });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approveVoidPayment(churchId: string, payment: Payment, approve: boolean) {
  const path = `churches/${churchId}/payments/${payment.id}`;
  try {
    const uid = currentUid();
    const batch = writeBatch(db);
    if (approve) {
      batch.update(churchDoc(churchId, 'payments', payment.id), {
        state: 'voided',
        voided_by: uid,
        voided_at: serverTimestamp(),
      });
      batch.update(doc(db, 'receipt_verifications', payment.verification_token), {
        state: 'voided',
      });
      const pledgeSnap = await getDoc(churchDoc(churchId, 'pledges', payment.pledge_id));
      if (pledgeSnap.exists()) {
        const pl = pledgeSnap.data();
        const pledgeAmount = Number(pl.amount || 0);
        const newPaid = Math.max(Number(pl.paid_amount || 0) - payment.amount, 0);
        const newBalance = Math.max(pledgeAmount - newPaid, 0);
        batch.update(churchDoc(churchId, 'pledges', payment.pledge_id), {
          paid_amount: newPaid,
          balance: newBalance,
          status: computePledgeStatus(pledgeAmount, newPaid),
          updated_at: serverTimestamp(),
        });
      }
    } else {
      batch.update(churchDoc(churchId, 'payments', payment.id), {
        state: 'validated',
        void_reason: null,
      });
      batch.update(doc(db, 'receipt_verifications', payment.verification_token), {
        state: 'validated',
      });
    }
    await batch.commit();
    await writeAuditLog(churchId, approve ? 'APPROVE_VOID_PAYMENT' : 'REJECT_VOID_PAYMENT', 'payments', payment.id, { receipt_no: payment.receipt_no });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function verifyReceiptToken(token: string) {
  try {
    const snap = await getDoc(doc(db, 'receipt_verifications', token));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      receipt_no: String(d.receipt_no),
      amount: Number(d.amount),
      currency: String(d.currency),
      occurred_at: toIso(d.occurred_at),
      church_name: String(d.church_name),
      state: String(d.state),
    };
  } catch {
    return null;
  }
}

// ---------- Collection Visits ----------
export async function listCollectionVisits(churchId = DEFAULT_CHURCH_ID): Promise<CollectionVisit[]> {
  const path = `churches/${churchId}/collection_visits`;
  try {
    const [visitSnap, members] = await Promise.all([
      getDocs(query(churchCol(churchId, 'collection_visits'), limit(100))),
      listMembers(churchId),
    ]);
    const memberMap = new Map(members.map((m) => [m.id, m.full_name]));
    return visitSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          member_id: String(x.member_id),
          campaign_id: String(x.campaign_id),
          collector_id: String(x.collector_id),
          planned_on: (x.planned_on as string | null) ?? null,
          status: (x.status as VisitStatus) || 'a_faire',
          notes: (x.notes as string | null) ?? null,
          created_at: toIso(x.created_at),
          updated_at: toIso(x.updated_at),
          members: memberMap.has(String(x.member_id)) ? { full_name: memberMap.get(String(x.member_id))! } : null,
        };
      })
      .sort((a, b) => (a.planned_on || '9999').localeCompare(b.planned_on || '9999'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCollectionVisits(
  churchId: string,
  visits: { member_id: string; campaign_id: string; collector_id: string; planned_on: string | null }[],
) {
  const path = `churches/${churchId}/collection_visits`;
  try {
    const batch = writeBatch(db);
    for (const v of visits) {
      const ref = doc(churchCol(churchId, 'collection_visits'));
      batch.set(ref, {
        member_id: v.member_id,
        campaign_id: v.campaign_id,
        collector_id: v.collector_id,
        planned_on: cleanStr(v.planned_on, 20),
        status: 'a_faire',
        notes: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCollectionVisitStatus(churchId: string, visitId: string, status: VisitStatus) {
  const path = `churches/${churchId}/collection_visits/${visitId}`;
  try {
    await updateDoc(churchDoc(churchId, 'collection_visits', visitId), {
      status,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Audit Logs ----------
export async function listAuditLogs(
  churchId = DEFAULT_CHURCH_ID,
  filters?: { entity?: string; action?: string },
): Promise<AuditLogRow[]> {
  const path = `churches/${churchId}/audit_logs`;
  try {
    const [snap, profiles] = await Promise.all([
      getDocs(query(churchCol(churchId, 'audit_logs'), orderBy('occurred_at', 'desc'), limit(100))),
      listProfiles(churchId),
    ]);
    const profMap = new Map(profiles.map((p) => [p.id, p.full_name]));
    const e = filters?.entity?.trim().toLowerCase() || '';
    const a = filters?.action?.trim().toLowerCase() || '';
    return snap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          actor_id: String(x.actor_id || ''),
          action: String(x.action || ''),
          entity: String(x.entity || ''),
          entity_id: (x.entity_id as string | null) ?? null,
          metadata: (x.metadata as Record<string, unknown>) || {},
          occurred_at: toIso(x.occurred_at),
          profiles: profMap.has(String(x.actor_id)) ? { full_name: profMap.get(String(x.actor_id))! } : null,
        };
      })
      .filter((r) => (!e ? true : r.entity.toLowerCase().includes(e)))
      .filter((r) => (!a ? true : r.action.toLowerCase().includes(a)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ---------- Attendance & Absences (Diaconat / Huissiers) ----------
export async function listAttendanceSessions(churchId = DEFAULT_CHURCH_ID, limitCount = 50): Promise<AttendanceSession[]> {
  const path = `churches/${churchId}/attendance_sessions`;
  try {
    const snap = await getDocs(query(churchCol(churchId, 'attendance_sessions'), limit(limitCount)));
    return snap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          title: String(x.title || ''),
          service_date: String(x.service_date || ''),
          service_type: (x.service_type as AttendanceServiceType) || 'sunday_service',
          status: x.status === 'closed' ? 'closed' : 'open',
          present_count: Number(x.present_count || 0),
          absent_count: Number(x.absent_count || 0),
          excused_count: Number(x.excused_count || 0),
          headcount_men: typeof x.headcount_men === 'number' ? x.headcount_men : null,
          headcount_women: typeof x.headcount_women === 'number' ? x.headcount_women : null,
          headcount_children: typeof x.headcount_children === 'number' ? x.headcount_children : null,
          headcount_visitors: typeof x.headcount_visitors === 'number' ? x.headcount_visitors : null,
          notes: (x.notes as string | null) ?? null,
          created_by: String(x.created_by || ''),
          created_at: toIso(x.created_at),
          updated_at: toIso(x.updated_at),
        } satisfies AttendanceSession;
      })
      .sort((a, b) => b.service_date.localeCompare(a.service_date) || b.created_at.localeCompare(a.created_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAttendanceSession(
  churchId: string,
  input: {
    title: string;
    service_date: string;
    service_type: AttendanceServiceType;
    notes?: string | null;
  },
): Promise<string> {
  const path = `churches/${churchId}/attendance_sessions`;
  try {
    const title = input.title.trim().slice(0, 120);
    if (!title) throw new Error('Le titre du culte ou de la rencontre est obligatoire.');
    const ref = await addDoc(churchCol(churchId, 'attendance_sessions'), {
      title,
      service_date: input.service_date.trim().slice(0, 20),
      service_type: input.service_type,
      status: 'open',
      present_count: 0,
      absent_count: 0,
      excused_count: 0,
      notes: cleanStr(input.notes, 500),
      created_by: currentUid(),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'CREATE_ATTENDANCE_SESSION', 'attendance_sessions', ref.id, {
      title,
      service_date: input.service_date,
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function setAttendanceSessionState(
  churchId: string,
  sessionId: string,
  status: 'open' | 'closed',
  counts?: { present_count: number; absent_count: number; excused_count: number },
) {
  const path = `churches/${churchId}/attendance_sessions/${sessionId}`;
  try {
    await updateDoc(churchDoc(churchId, 'attendance_sessions', sessionId), {
      status,
      ...(counts ?? {}),
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, status === 'closed' ? 'CLOSE_ATTENDANCE_SESSION' : 'REOPEN_ATTENDANCE_SESSION', 'attendance_sessions', sessionId, {});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateAttendanceSessionHeadcounts(
  churchId: string,
  sessionId: string,
  headcounts: {
    headcount_men: number | null;
    headcount_women: number | null;
    headcount_children: number | null;
    headcount_visitors: number | null;
  },
) {
  const path = `churches/${churchId}/attendance_sessions/${sessionId}`;
  const cleanNum = (v: number | null) => (v === null || Number.isNaN(v) ? null : Math.max(0, Math.round(v)));
  try {
    await updateDoc(churchDoc(churchId, 'attendance_sessions', sessionId), {
      headcount_men: cleanNum(headcounts.headcount_men),
      headcount_women: cleanNum(headcounts.headcount_women),
      headcount_children: cleanNum(headcounts.headcount_children),
      headcount_visitors: cleanNum(headcounts.headcount_visitors),
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'UPDATE_HEADCOUNTS', 'attendance_sessions', sessionId, headcounts);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listAttendanceRecords(
  churchId = DEFAULT_CHURCH_ID,
  opts?: { sessionId?: string; memberId?: string; limitCount?: number },
): Promise<AttendanceRecord[]> {
  const path = `churches/${churchId}/attendance_records`;
  try {
    const constraints: QueryConstraint[] = [];
    if (opts?.sessionId) constraints.push(where('session_id', '==', opts.sessionId));
    if (opts?.memberId) constraints.push(where('member_id', '==', opts.memberId));
    constraints.push(limit(opts?.limitCount ?? 1500));

    const snap = await getDocs(query(churchCol(churchId, 'attendance_records'), ...constraints));
    return snap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          session_id: String(x.session_id || ''),
          member_id: String(x.member_id || ''),
          service_date: String(x.service_date || ''),
          status: (x.status as AttendanceStatus) || 'present',
          note: (x.note as string | null) ?? null,
          recorded_by: String(x.recorded_by || ''),
          recorded_at: toIso(x.recorded_at),
          updated_at: toIso(x.updated_at),
        } satisfies AttendanceRecord;
      })
      .sort((a, b) => b.service_date.localeCompare(a.service_date) || b.updated_at.localeCompare(a.updated_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markMemberAttendance(
  churchId: string,
  input: {
    sessionId: string;
    memberId: string;
    serviceDate: string;
    status: AttendanceStatus | null;
    note?: string | null;
    counts: { present_count: number; absent_count: number; excused_count: number };
  },
) {
  const recordId = `${input.sessionId}_${input.memberId}`;
  const path = `churches/${churchId}/attendance_records/${recordId}`;
  try {
    const uid = currentUid();
    const recordRef = churchDoc(churchId, 'attendance_records', recordId);
    const sessionRef = churchDoc(churchId, 'attendance_sessions', input.sessionId);
    const existing = await getDoc(recordRef);
    const batch = writeBatch(db);

    if (input.status === null) {
      if (existing.exists()) {
        batch.delete(recordRef);
      }
    } else if (!existing.exists()) {
      batch.set(recordRef, {
        session_id: input.sessionId,
        member_id: input.memberId,
        service_date: input.serviceDate.slice(0, 20),
        status: input.status,
        note: cleanStr(input.note, 300),
        recorded_by: uid,
        recorded_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } else {
      batch.update(recordRef, {
        service_date: input.serviceDate.slice(0, 20),
        status: input.status,
        note: cleanStr(input.note, 300),
        recorded_by: uid,
        updated_at: serverTimestamp(),
      });
    }

    batch.update(sessionRef, {
      present_count: Math.max(0, input.counts.present_count),
      absent_count: Math.max(0, input.counts.absent_count),
      excused_count: Math.max(0, input.counts.excused_count),
      updated_at: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function bulkMarkRemainingAbsent(
  churchId: string,
  input: {
    sessionId: string;
    serviceDate: string;
    memberIds: string[];
    counts: { present_count: number; absent_count: number; excused_count: number };
  },
) {
  const path = `churches/${churchId}/attendance_records`;
  try {
    if (!input.memberIds.length) return;
    const uid = currentUid();
    const sessionRef = churchDoc(churchId, 'attendance_sessions', input.sessionId);
    const CHUNK = 400;
    for (let i = 0; i < input.memberIds.length; i += CHUNK) {
      const slice = input.memberIds.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const memberId of slice) {
        const recordId = `${input.sessionId}_${memberId}`;
        batch.set(churchDoc(churchId, 'attendance_records', recordId), {
          session_id: input.sessionId,
          member_id: memberId,
          service_date: input.serviceDate.slice(0, 20),
          status: 'absent',
          note: null,
          recorded_by: uid,
          recorded_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }
      if (i + CHUNK >= input.memberIds.length) {
        batch.update(sessionRef, {
          present_count: Math.max(0, input.counts.present_count),
          absent_count: Math.max(0, input.counts.absent_count),
          excused_count: Math.max(0, input.counts.excused_count),
          updated_at: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    await writeAuditLog(churchId, 'BULK_MARK_ABSENT', 'attendance_sessions', input.sessionId, {
      count: input.memberIds.length,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Pastoral Visits (Diaconat / Huissiers) ----------
export async function listPastoralVisits(
  churchId = DEFAULT_CHURCH_ID,
  opts?: { memberId?: string; limitCount?: number },
): Promise<PastoralVisit[]> {
  const path = `churches/${churchId}/pastoral_visits`;
  try {
    const constraints: QueryConstraint[] = [];
    if (opts?.memberId) constraints.push(where('member_id', '==', opts.memberId));
    constraints.push(limit(opts?.limitCount ?? 500));

    const [visitSnap, members] = await Promise.all([
      getDocs(query(churchCol(churchId, 'pastoral_visits'), ...constraints)),
      listMembers(churchId),
    ]);
    const memberMap = new Map(members.map((m) => [m.id, m]));

    return visitSnap.docs
      .map((d) => {
        const x = d.data();
        const memId = String(x.member_id || '');
        return {
          id: d.id,
          member_id: memId,
          reason: (x.reason as PastoralVisitReason) || 'encouragement',
          priority: (x.priority as PastoralVisitPriority) || 'normal',
          planned_on: String(x.planned_on || ''),
          planned_time: (x.planned_time as string | null) ?? null,
          meeting_place: (x.meeting_place as string | null) ?? null,
          visitor_name: (x.visitor_name as string | null) ?? null,
          assigned_to: (x.assigned_to as string | null) ?? null,
          status: (x.status as PastoralVisitStatus) || 'planned',
          visited_on: (x.visited_on as string | null) ?? null,
          prep_notes: (x.prep_notes as string | null) ?? null,
          report_notes: (x.report_notes as string | null) ?? null,
          prayer_request: (x.prayer_request as string | null) ?? null,
          follow_up_needed: !!x.follow_up_needed,
          next_visit_on: (x.next_visit_on as string | null) ?? null,
          created_by: String(x.created_by || ''),
          created_at: toIso(x.created_at),
          updated_at: toIso(x.updated_at),
          member: memberMap.get(memId) ?? null,
        } satisfies PastoralVisit;
      })
      .sort((a, b) => b.planned_on.localeCompare(a.planned_on) || b.updated_at.localeCompare(a.updated_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createPastoralVisit(
  churchId: string,
  input: {
    member_id: string;
    reason: PastoralVisitReason;
    priority: PastoralVisitPriority;
    planned_on: string;
    planned_time?: string | null;
    meeting_place?: string | null;
    visitor_name?: string | null;
    assigned_to?: string | null;
    prep_notes?: string | null;
    status?: PastoralVisitStatus;
    visited_on?: string | null;
    report_notes?: string | null;
    prayer_request?: string | null;
    follow_up_needed?: boolean;
    next_visit_on?: string | null;
  },
): Promise<string> {
  const path = `churches/${churchId}/pastoral_visits`;
  try {
    const uid = currentUid();
    const plannedOn = input.planned_on.trim().slice(0, 20);
    if (!plannedOn) throw new Error('La date prévue de visite est obligatoire.');
    const ref = await addDoc(churchCol(churchId, 'pastoral_visits'), {
      member_id: input.member_id,
      reason: input.reason,
      priority: input.priority,
      planned_on: plannedOn,
      planned_time: cleanStr(input.planned_time, 10),
      meeting_place: cleanStr(input.meeting_place, 200),
      visitor_name: cleanStr(input.visitor_name, 120),
      assigned_to: cleanStr(input.assigned_to, 128),
      status: input.status ?? 'planned',
      visited_on: cleanStr(input.visited_on, 20),
      prep_notes: cleanStr(input.prep_notes, 500),
      report_notes: cleanStr(input.report_notes, 1000),
      prayer_request: cleanStr(input.prayer_request, 500),
      follow_up_needed: !!input.follow_up_needed,
      next_visit_on: cleanStr(input.next_visit_on, 20),
      created_by: uid,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'CREATE_PASTORAL_VISIT', 'pastoral_visits', ref.id, {
      member_id: input.member_id,
      reason: input.reason,
      planned_on: plannedOn,
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function bulkCreatePastoralVisits(
  churchId: string,
  input: {
    member_ids: string[];
    reason: PastoralVisitReason;
    priority: PastoralVisitPriority;
    planned_on: string;
    planned_time?: string | null;
    visitor_name?: string | null;
    assigned_to?: string | null;
    prep_notes?: string | null;
    membersById?: Map<string, Member>;
  },
): Promise<number> {
  const path = `churches/${churchId}/pastoral_visits`;
  try {
    if (!input.member_ids.length) return 0;
    const uid = currentUid();
    const plannedOn = input.planned_on.trim().slice(0, 20);
    const CHUNK = 400;
    for (let i = 0; i < input.member_ids.length; i += CHUNK) {
      const batch = writeBatch(db);
      const slice = input.member_ids.slice(i, i + CHUNK);
      for (const memberId of slice) {
        const mem = input.membersById?.get(memberId);
        const autoPlace = mem
          ? [mem.address, mem.avenue, mem.neighborhoods?.name].filter(Boolean).join(' · ')
          : null;
        const ref = doc(churchCol(churchId, 'pastoral_visits'));
        batch.set(ref, {
          member_id: memberId,
          reason: input.reason,
          priority: input.priority,
          planned_on: plannedOn,
          planned_time: cleanStr(input.planned_time, 10),
          meeting_place: cleanStr(autoPlace, 200),
          visitor_name: cleanStr(input.visitor_name, 120),
          assigned_to: cleanStr(input.assigned_to, 128),
          status: 'planned',
          visited_on: null,
          prep_notes: cleanStr(input.prep_notes, 500),
          report_notes: null,
          prayer_request: null,
          follow_up_needed: false,
          next_visit_on: null,
          created_by: uid,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    await writeAuditLog(churchId, 'BULK_CREATE_PASTORAL_VISITS', 'pastoral_visits', null, {
      count: input.member_ids.length,
      reason: input.reason,
      planned_on: plannedOn,
    });
    return input.member_ids.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updatePastoralVisit(
  churchId: string,
  visitId: string,
  patch: {
    reason?: PastoralVisitReason;
    priority?: PastoralVisitPriority;
    planned_on?: string;
    planned_time?: string | null;
    meeting_place?: string | null;
    visitor_name?: string | null;
    assigned_to?: string | null;
    status?: PastoralVisitStatus;
    visited_on?: string | null;
    prep_notes?: string | null;
    report_notes?: string | null;
    prayer_request?: string | null;
    follow_up_needed?: boolean;
    next_visit_on?: string | null;
  },
) {
  const path = `churches/${churchId}/pastoral_visits/${visitId}`;
  try {
    const payload: Record<string, unknown> = { updated_at: serverTimestamp() };
    if (patch.reason !== undefined) payload.reason = patch.reason;
    if (patch.priority !== undefined) payload.priority = patch.priority;
    if (patch.planned_on !== undefined) payload.planned_on = patch.planned_on.trim().slice(0, 20);
    if (patch.planned_time !== undefined) payload.planned_time = cleanStr(patch.planned_time, 10);
    if (patch.meeting_place !== undefined) payload.meeting_place = cleanStr(patch.meeting_place, 200);
    if (patch.visitor_name !== undefined) payload.visitor_name = cleanStr(patch.visitor_name, 120);
    if (patch.assigned_to !== undefined) payload.assigned_to = cleanStr(patch.assigned_to, 128);
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.visited_on !== undefined) payload.visited_on = cleanStr(patch.visited_on, 20);
    if (patch.prep_notes !== undefined) payload.prep_notes = cleanStr(patch.prep_notes, 500);
    if (patch.report_notes !== undefined) payload.report_notes = cleanStr(patch.report_notes, 1000);
    if (patch.prayer_request !== undefined) payload.prayer_request = cleanStr(patch.prayer_request, 500);
    if (patch.follow_up_needed !== undefined) payload.follow_up_needed = !!patch.follow_up_needed;
    if (patch.next_visit_on !== undefined) payload.next_visit_on = cleanStr(patch.next_visit_on, 20);

    await updateDoc(churchDoc(churchId, 'pastoral_visits', visitId), payload);
    await writeAuditLog(churchId, 'UPDATE_PASTORAL_VISIT', 'pastoral_visits', visitId, {
      status: patch.status ?? null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePastoralVisit(churchId: string, visitId: string) {
  const path = `churches/${churchId}/pastoral_visits/${visitId}`;
  try {
    await deleteDoc(churchDoc(churchId, 'pastoral_visits', visitId));
    await writeAuditLog(churchId, 'DELETE_PASTORAL_VISIT', 'pastoral_visits', visitId, {});
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Newcomers / Visitors (Accueil des nouveaux venus) ----------
export async function listNewcomers(
  churchId = DEFAULT_CHURCH_ID,
  opts?: { sessionId?: string; limitCount?: number },
): Promise<Newcomer[]> {
  const path = `churches/${churchId}/newcomers`;
  try {
    const constraints: QueryConstraint[] = [];
    if (opts?.sessionId) constraints.push(where('session_id', '==', opts.sessionId));
    constraints.push(limit(opts?.limitCount ?? 300));
    const [snap, neighborhoods] = await Promise.all([
      getDocs(query(churchCol(churchId, 'newcomers'), ...constraints)),
      listNeighborhoods(churchId),
    ]);
    const nMap = new Map(neighborhoods.map((n) => [n.id, n.name]));
    return snap.docs
      .map((d) => {
        const x = d.data();
        const nid = (x.neighborhood_id as string | null) ?? null;
        return {
          id: d.id,
          session_id: (x.session_id as string | null) ?? null,
          visit_date: String(x.visit_date || ''),
          full_name: String(x.full_name || ''),
          phone: (x.phone as string | null) ?? null,
          whatsapp: (x.whatsapp as string | null) ?? null,
          neighborhood_id: nid,
          address: (x.address as string | null) ?? null,
          invited_by: (x.invited_by as string | null) ?? null,
          prayer_request: (x.prayer_request as string | null) ?? null,
          follow_up_status: (x.follow_up_status as NewcomerFollowUpStatus) || 'pending',
          converted_member_id: (x.converted_member_id as string | null) ?? null,
          notes: (x.notes as string | null) ?? null,
          recorded_by: String(x.recorded_by || ''),
          created_at: toIso(x.created_at),
          updated_at: toIso(x.updated_at),
          neighborhoods: nid && nMap.has(nid) ? { name: nMap.get(nid)! } : null,
        } satisfies Newcomer;
      })
      .sort((a, b) => b.visit_date.localeCompare(a.visit_date) || b.created_at.localeCompare(a.created_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createNewcomer(
  churchId: string,
  input: {
    session_id?: string | null;
    visit_date: string;
    full_name: string;
    phone?: string | null;
    whatsapp?: string | null;
    neighborhood_id?: string | null;
    address?: string | null;
    invited_by?: string | null;
    prayer_request?: string | null;
    notes?: string | null;
  },
): Promise<string> {
  const path = `churches/${churchId}/newcomers`;
  try {
    const fullName = input.full_name.trim().slice(0, 150);
    if (!fullName) throw new Error('Le nom du visiteur est obligatoire.');
    const uid = currentUid();
    const ref = await addDoc(churchCol(churchId, 'newcomers'), {
      session_id: cleanStr(input.session_id, 128),
      visit_date: input.visit_date.trim().slice(0, 20),
      full_name: fullName,
      phone: cleanStr(input.phone, 40),
      whatsapp: cleanStr(input.whatsapp, 40),
      neighborhood_id: cleanStr(input.neighborhood_id, 128),
      address: cleanStr(input.address, 200),
      invited_by: cleanStr(input.invited_by, 120),
      prayer_request: cleanStr(input.prayer_request, 500),
      follow_up_status: 'pending',
      converted_member_id: null,
      notes: cleanStr(input.notes, 500),
      recorded_by: uid,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'CREATE_NEWCOMER', 'newcomers', ref.id, { full_name: fullName });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateNewcomer(
  churchId: string,
  newcomerId: string,
  patch: {
    full_name?: string;
    phone?: string | null;
    whatsapp?: string | null;
    neighborhood_id?: string | null;
    address?: string | null;
    invited_by?: string | null;
    prayer_request?: string | null;
    follow_up_status?: NewcomerFollowUpStatus;
    converted_member_id?: string | null;
    notes?: string | null;
  },
) {
  const path = `churches/${churchId}/newcomers/${newcomerId}`;
  try {
    const payload: Record<string, unknown> = { updated_at: serverTimestamp() };
    if (patch.full_name !== undefined) payload.full_name = patch.full_name.trim().slice(0, 150);
    if (patch.phone !== undefined) payload.phone = cleanStr(patch.phone, 40);
    if (patch.whatsapp !== undefined) payload.whatsapp = cleanStr(patch.whatsapp, 40);
    if (patch.neighborhood_id !== undefined) payload.neighborhood_id = cleanStr(patch.neighborhood_id, 128);
    if (patch.address !== undefined) payload.address = cleanStr(patch.address, 200);
    if (patch.invited_by !== undefined) payload.invited_by = cleanStr(patch.invited_by, 120);
    if (patch.prayer_request !== undefined) payload.prayer_request = cleanStr(patch.prayer_request, 500);
    if (patch.follow_up_status !== undefined) payload.follow_up_status = patch.follow_up_status;
    if (patch.converted_member_id !== undefined) payload.converted_member_id = cleanStr(patch.converted_member_id, 128);
    if (patch.notes !== undefined) payload.notes = cleanStr(patch.notes, 500);
    await updateDoc(churchDoc(churchId, 'newcomers', newcomerId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNewcomer(churchId: string, newcomerId: string) {
  const path = `churches/${churchId}/newcomers/${newcomerId}`;
  try {
    await deleteDoc(churchDoc(churchId, 'newcomers', newcomerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Pastoral Prayer & Sensitive Cases ----------
export async function listPastoralCases(churchId = DEFAULT_CHURCH_ID, limitCount = 300): Promise<PastoralCase[]> {
  const path = `churches/${churchId}/pastoral_cases`;
  try {
    const snap = await getDocs(query(churchCol(churchId, 'pastoral_cases'), limit(limitCount)));
    return snap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          member_id: (x.member_id as string | null) ?? null,
          person_name: String(x.person_name || ''),
          category: (x.category as PastoralCaseCategory) || 'prayer',
          urgency: (x.urgency as PastoralCaseUrgency) === 'urgent' ? 'urgent' : 'normal',
          summary: String(x.summary || ''),
          prayer_status: (x.prayer_status as PastoralCaseStatus) || 'in_prayer',
          pastor_note: (x.pastor_note as string | null) ?? null,
          source_visit_id: (x.source_visit_id as string | null) ?? null,
          created_by: String(x.created_by || ''),
          created_at: toIso(x.created_at),
          updated_at: toIso(x.updated_at),
        } satisfies PastoralCase;
      })
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createPastoralCase(
  churchId: string,
  input: {
    member_id?: string | null;
    person_name: string;
    category: PastoralCaseCategory;
    urgency: PastoralCaseUrgency;
    summary: string;
    prayer_status?: PastoralCaseStatus;
    pastor_note?: string | null;
    source_visit_id?: string | null;
  },
): Promise<string> {
  const path = `churches/${churchId}/pastoral_cases`;
  try {
    const personName = input.person_name.trim().slice(0, 150);
    const summary = input.summary.trim().slice(0, 600);
    if (!personName || !summary) throw new Error('Le nom et le sujet pastoral sont obligatoires.');
    const ref = await addDoc(churchCol(churchId, 'pastoral_cases'), {
      member_id: cleanStr(input.member_id, 128),
      person_name: personName,
      category: input.category,
      urgency: input.urgency,
      summary,
      prayer_status: input.prayer_status ?? 'in_prayer',
      pastor_note: cleanStr(input.pastor_note, 500),
      source_visit_id: cleanStr(input.source_visit_id, 128),
      created_by: currentUid(),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'CREATE_PASTORAL_CASE', 'pastoral_cases', ref.id, {
      person_name: personName,
      category: input.category,
      urgency: input.urgency,
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePastoralCase(
  churchId: string,
  caseId: string,
  patch: {
    member_id?: string | null;
    person_name?: string;
    category?: PastoralCaseCategory;
    urgency?: PastoralCaseUrgency;
    summary?: string;
    prayer_status?: PastoralCaseStatus;
    pastor_note?: string | null;
  },
) {
  const path = `churches/${churchId}/pastoral_cases/${caseId}`;
  try {
    const payload: Record<string, unknown> = { updated_at: serverTimestamp() };
    if (patch.member_id !== undefined) payload.member_id = cleanStr(patch.member_id, 128);
    if (patch.person_name !== undefined) payload.person_name = patch.person_name.trim().slice(0, 150);
    if (patch.category !== undefined) payload.category = patch.category;
    if (patch.urgency !== undefined) payload.urgency = patch.urgency;
    if (patch.summary !== undefined) payload.summary = patch.summary.trim().slice(0, 600);
    if (patch.prayer_status !== undefined) payload.prayer_status = patch.prayer_status;
    if (patch.pastor_note !== undefined) payload.pastor_note = cleanStr(patch.pastor_note, 500);
    await updateDoc(churchDoc(churchId, 'pastoral_cases', caseId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePastoralCase(churchId: string, caseId: string) {
  const path = `churches/${churchId}/pastoral_cases/${caseId}`;
  try {
    await deleteDoc(churchDoc(churchId, 'pastoral_cases', caseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Deacon Duty Roster (Tour de service des diacres / huissiers) ----------
export async function listDeaconDuties(churchId = DEFAULT_CHURCH_ID, limitCount = 200): Promise<DeaconDuty[]> {
  const path = `churches/${churchId}/deacon_duties`;
  try {
    const snap = await getDocs(query(churchCol(churchId, 'deacon_duties'), limit(limitCount)));
    return snap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          service_date: String(x.service_date || ''),
          service_type: (x.service_type as AttendanceServiceType) || 'sunday_service',
          service_title: (x.service_title as string | null) ?? null,
          duty_role: (x.duty_role as DeaconDutyRole) || 'accueil',
          deacon_name: String(x.deacon_name || ''),
          assigned_to: (x.assigned_to as string | null) ?? null,
          status: (x.status as DeaconDutyStatus) || 'scheduled',
          notes: (x.notes as string | null) ?? null,
          created_by: String(x.created_by || ''),
          created_at: toIso(x.created_at),
          updated_at: toIso(x.updated_at),
        } satisfies DeaconDuty;
      })
      .sort((a, b) => a.service_date.localeCompare(b.service_date) || a.deacon_name.localeCompare(b.deacon_name, 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDeaconDuty(
  churchId: string,
  input: {
    service_date: string;
    service_type: AttendanceServiceType;
    service_title?: string | null;
    duty_role: DeaconDutyRole;
    deacon_name: string;
    assigned_to?: string | null;
    status?: DeaconDutyStatus;
    notes?: string | null;
  },
): Promise<string> {
  const path = `churches/${churchId}/deacon_duties`;
  try {
    const deaconName = input.deacon_name.trim().slice(0, 120);
    if (!deaconName) throw new Error('Le nom du diacre ou huissier est obligatoire.');
    const ref = await addDoc(churchCol(churchId, 'deacon_duties'), {
      service_date: input.service_date.trim().slice(0, 20),
      service_type: input.service_type,
      service_title: cleanStr(input.service_title, 120),
      duty_role: input.duty_role,
      deacon_name: deaconName,
      assigned_to: cleanStr(input.assigned_to, 128),
      status: input.status ?? 'scheduled',
      notes: cleanStr(input.notes, 300),
      created_by: currentUid(),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await writeAuditLog(churchId, 'CREATE_DEACON_DUTY', 'deacon_duties', ref.id, {
      service_date: input.service_date,
      duty_role: input.duty_role,
      deacon_name: deaconName,
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDeaconDuty(
  churchId: string,
  dutyId: string,
  patch: {
    service_date?: string;
    service_type?: AttendanceServiceType;
    service_title?: string | null;
    duty_role?: DeaconDutyRole;
    deacon_name?: string;
    assigned_to?: string | null;
    status?: DeaconDutyStatus;
    notes?: string | null;
  },
) {
  const path = `churches/${churchId}/deacon_duties/${dutyId}`;
  try {
    const payload: Record<string, unknown> = { updated_at: serverTimestamp() };
    if (patch.service_date !== undefined) payload.service_date = patch.service_date.trim().slice(0, 20);
    if (patch.service_type !== undefined) payload.service_type = patch.service_type;
    if (patch.service_title !== undefined) payload.service_title = cleanStr(patch.service_title, 120);
    if (patch.duty_role !== undefined) payload.duty_role = patch.duty_role;
    if (patch.deacon_name !== undefined) payload.deacon_name = patch.deacon_name.trim().slice(0, 120);
    if (patch.assigned_to !== undefined) payload.assigned_to = cleanStr(patch.assigned_to, 128);
    if (patch.status !== undefined) payload.status = patch.status;
    if (patch.notes !== undefined) payload.notes = cleanStr(patch.notes, 300);
    await updateDoc(churchDoc(churchId, 'deacon_duties', dutyId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDeaconDuty(churchId: string, dutyId: string) {
  const path = `churches/${churchId}/deacon_duties/${dutyId}`;
  try {
    await deleteDoc(churchDoc(churchId, 'deacon_duties', dutyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

