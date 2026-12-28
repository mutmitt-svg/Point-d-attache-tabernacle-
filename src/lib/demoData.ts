import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { computePledgeStatus, getChurchName, writeAuditLog } from './db';
import type { PaymentMethod, PledgeStatus } from './types';

export const DEMO_CHANGED_EVENT = 'ec:data-changed';

export function notifyDataChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(DEMO_CHANGED_EVENT));
  }
}

export interface DemoCounts {
  neighborhoods: number;
  groups: number;
  members: number;
  campaigns: number;
  pledges: number;
  payments: number;
  visits: number;
  alreadySeeded?: boolean;
}

const DEMO_COLLECTIONS = [
  'collection_visits',
  'payments',
  'pledges',
  'campaigns',
  'members',
  'neighborhoods',
  'church_groups',
] as const;

function daysAgo(days: number, hoursOffset = 10): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  if (days === 0) {
    // Keep today's demo payments in the past relative to now so they display cleanly
    const now = Date.now();
    return new Date(Math.min(d.setHours(hoursOffset, 20, 0, 0), now - 5 * 60 * 1000));
  }
  d.setHours(hoursOffset, 15, 0, 0);
  return d;
}

function isoDateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function monthDaysAgo(months: number, dayOfMonth: number): Date {
  const d = new Date();
  d.setMonth(d.getMonth() - months, Math.min(dayOfMonth, 26));
  d.setHours(11, 30, 0, 0);
  return d;
}

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Utilisateur non connecté.');
  return uid;
}

export async function hasDemoData(churchId: string): Promise<boolean> {
  try {
    const checks = await Promise.all([
      getDocs(query(collection(db, 'churches', churchId, 'members'), where('is_demo', '==', true), limit(1))),
      getDocs(query(collection(db, 'churches', churchId, 'campaigns'), where('is_demo', '==', true), limit(1))),
      getDocs(query(collection(db, 'churches', churchId, 'payments'), where('is_demo', '==', true), limit(1))),
    ]);
    return checks.some((snap) => !snap.empty);
  } catch {
    return false;
  }
}

export async function seedDemoData(churchId: string): Promise<DemoCounts> {
  const uid = requireUid();
  const already = await hasDemoData(churchId);
  if (already) {
    return {
      neighborhoods: 0,
      groups: 0,
      members: 0,
      campaigns: 0,
      pledges: 0,
      payments: 0,
      visits: 0,
      alreadySeeded: true,
    };
  }

  let churchName = 'EgliseCollecte';
  try {
    const loaded = await getChurchName(churchId);
    if (loaded?.trim()) churchName = loaded.trim().slice(0, 120);
  } catch {
    churchName = 'EgliseCollecte';
  }

  const neighborhoods = [
    { id: 'demo_nb_gombe', name: 'Gombe', commune: 'Gombe' },
    { id: 'demo_nb_lingwala', name: 'Lingwala', commune: 'Lingwala' },
    { id: 'demo_nb_lemba', name: 'Lemba', commune: 'Lemba' },
    { id: 'demo_nb_ngaliema', name: 'Ngaliema', commune: 'Ngaliema' },
  ];

  const groups = [
    { id: 'demo_grp_chorale', name: 'Chorale' },
    { id: 'demo_grp_jeunesse', name: 'Jeunesse' },
    { id: 'demo_grp_femmes', name: 'Femmes' },
    { id: 'demo_grp_diaconat', name: 'Diaconat' },
  ];

  const members = [
    { id: 'demo_mem_01', no: 'DEM-001', name: 'Maman Thérèse Kabila', sex: 'F', phone: '+243 814 210 101', nb: 'demo_nb_gombe', grp: 'demo_grp_femmes' },
    { id: 'demo_mem_02', no: 'DEM-002', name: 'Frère Jean-Paul Mwamba', sex: 'M', phone: '+243 823 445 202', nb: 'demo_nb_lingwala', grp: 'demo_grp_diaconat' },
    { id: 'demo_mem_03', no: 'DEM-003', name: 'Sœur Grâce Ilunga', sex: 'F', phone: '+243 998 312 303', nb: 'demo_nb_lemba', grp: 'demo_grp_chorale' },
    { id: 'demo_mem_04', no: 'DEM-004', name: 'Diacre Patrick Tshisekedi', sex: 'M', phone: '+243 812 908 404', nb: 'demo_nb_ngaliema', grp: 'demo_grp_diaconat' },
    { id: 'demo_mem_05', no: 'DEM-005', name: 'Sœur Nadine Kalala', sex: 'F', phone: '+243 897 654 505', nb: 'demo_nb_gombe', grp: 'demo_grp_chorale' },
    { id: 'demo_mem_06', no: 'DEM-006', name: 'Frère Caleb Mukendi', sex: 'M', phone: '+243 821 334 606', nb: 'demo_nb_lemba', grp: 'demo_grp_jeunesse' },
    { id: 'demo_mem_07', no: 'DEM-007', name: 'Maman Brigitte Kasongo', sex: 'F', phone: '+243 815 771 707', nb: 'demo_nb_lingwala', grp: 'demo_grp_femmes' },
    { id: 'demo_mem_08', no: 'DEM-008', name: 'Frère Jonathan Mbuyi', sex: 'M', phone: '+243 991 204 808', nb: 'demo_nb_ngaliema', grp: 'demo_grp_jeunesse' },
    { id: 'demo_mem_09', no: 'DEM-009', name: 'Sœur Esther Ngoy', sex: 'F', phone: '+243 819 552 909', nb: 'demo_nb_gombe', grp: 'demo_grp_chorale' },
    { id: 'demo_mem_10', no: 'DEM-010', name: 'Ancien David Lubamba', sex: 'M', phone: '+243 824 619 010', nb: 'demo_nb_lemba', grp: 'demo_grp_diaconat' },
    { id: 'demo_mem_11', no: 'DEM-011', name: 'Sœur Ruth Kazadi', sex: 'F', phone: '+243 895 148 111', nb: 'demo_nb_ngaliema', grp: 'demo_grp_femmes' },
    { id: 'demo_mem_12', no: 'DEM-012', name: 'Frère Samuel Banza', sex: 'M', phone: '+243 817 883 212', nb: 'demo_nb_lingwala', grp: 'demo_grp_jeunesse' },
    { id: 'demo_mem_13', no: 'DEM-013', name: 'Maman Solange Lunda', sex: 'F', phone: '+243 995 407 313', nb: 'demo_nb_gombe', grp: 'demo_grp_femmes' },
    { id: 'demo_mem_14', no: 'DEM-014', name: 'Frère Daniel Numbi', sex: 'M', phone: '+243 826 730 414', nb: 'demo_nb_lemba', grp: 'demo_grp_chorale' },
  ];

  const campaigns = [
    {
      id: 'demo_camp_01',
      name: 'Construction du Sanctuaire',
      description: 'Extension et toiture du bâtiment principal de culte.',
      target_amount: 15000,
      currency: 'USD',
      starts_on: isoDateOffset(-160),
      due_on: isoDateOffset(90),
      state: 'active',
      allow_overpayment: true,
    },
    {
      id: 'demo_camp_02',
      name: 'Fonds Social & Entraide',
      description: 'Soutien aux veuves, orphelins et familles en difficulté.',
      target_amount: 4500,
      currency: 'USD',
      starts_on: isoDateOffset(-120),
      due_on: isoDateOffset(45),
      state: 'active',
      allow_overpayment: true,
    },
    {
      id: 'demo_camp_03',
      name: 'Campagne Jeunesse & Mission',
      description: 'Équipements sonores et déplacements missionnaires régionaux.',
      target_amount: 2500,
      currency: 'USD',
      starts_on: isoDateOffset(-90),
      due_on: isoDateOffset(-10),
      state: 'active',
      allow_overpayment: false,
    },
  ];

  const pledgeDefs: Array<{
    id: string;
    member_id: string;
    campaign_id: string;
    amount: number;
    due_on: string;
    forceOverdue?: boolean;
    note?: string;
  }> = [
    { id: 'demo_plg_01', member_id: 'demo_mem_01', campaign_id: 'demo_camp_01', amount: 1200, due_on: isoDateOffset(60), note: 'Versement mensuel régulier' },
    { id: 'demo_plg_02', member_id: 'demo_mem_02', campaign_id: 'demo_camp_01', amount: 1000, due_on: isoDateOffset(60) },
    { id: 'demo_plg_03', member_id: 'demo_mem_03', campaign_id: 'demo_camp_01', amount: 600, due_on: isoDateOffset(45) },
    { id: 'demo_plg_04', member_id: 'demo_mem_04', campaign_id: 'demo_camp_01', amount: 1500, due_on: isoDateOffset(70) },
    { id: 'demo_plg_05', member_id: 'demo_mem_05', campaign_id: 'demo_camp_01', amount: 800, due_on: isoDateOffset(50) },
    { id: 'demo_plg_06', member_id: 'demo_mem_06', campaign_id: 'demo_camp_01', amount: 500, due_on: isoDateOffset(-15), forceOverdue: true },
    { id: 'demo_plg_07', member_id: 'demo_mem_07', campaign_id: 'demo_camp_01', amount: 900, due_on: isoDateOffset(40) },
    { id: 'demo_plg_08', member_id: 'demo_mem_08', campaign_id: 'demo_camp_01', amount: 750, due_on: isoDateOffset(55) },
    { id: 'demo_plg_09', member_id: 'demo_mem_09', campaign_id: 'demo_camp_02', amount: 400, due_on: isoDateOffset(30) },
    { id: 'demo_plg_10', member_id: 'demo_mem_10', campaign_id: 'demo_camp_02', amount: 700, due_on: isoDateOffset(35) },
    { id: 'demo_plg_11', member_id: 'demo_mem_11', campaign_id: 'demo_camp_02', amount: 350, due_on: isoDateOffset(20) },
    { id: 'demo_plg_12', member_id: 'demo_mem_12', campaign_id: 'demo_camp_02', amount: 300, due_on: isoDateOffset(-8), forceOverdue: true },
    { id: 'demo_plg_13', member_id: 'demo_mem_13', campaign_id: 'demo_camp_02', amount: 500, due_on: isoDateOffset(40) },
    { id: 'demo_plg_14', member_id: 'demo_mem_14', campaign_id: 'demo_camp_02', amount: 250, due_on: isoDateOffset(25) },
    { id: 'demo_plg_15', member_id: 'demo_mem_02', campaign_id: 'demo_camp_03', amount: 300, due_on: isoDateOffset(-10) },
    { id: 'demo_plg_16', member_id: 'demo_mem_06', campaign_id: 'demo_camp_03', amount: 200, due_on: isoDateOffset(-5) },
    { id: 'demo_plg_17', member_id: 'demo_mem_08', campaign_id: 'demo_camp_03', amount: 250, due_on: isoDateOffset(-3), forceOverdue: true },
    { id: 'demo_plg_18', member_id: 'demo_mem_13', campaign_id: 'demo_camp_03', amount: 400, due_on: isoDateOffset(10) },
  ];

  const pledgeMap = new Map(pledgeDefs.map((p) => [p.id, p]));

  const paymentDefs: Array<{
    id: string;
    pledge_id: string;
    amount: number;
    method: PaymentMethod;
    when: Date;
    state?: 'validated' | 'void_requested';
    ref?: string;
    void_reason?: string;
  }> = [
    // Today (3 payments)
    { id: 'demo_pay_01', pledge_id: 'demo_plg_01', amount: 250, method: 'mpesa', when: daysAgo(0, 8), ref: 'MP261227A01' },
    { id: 'demo_pay_02', pledge_id: 'demo_plg_09', amount: 200, method: 'cash', when: daysAgo(0, 9) },
    { id: 'demo_pay_03', pledge_id: 'demo_plg_18', amount: 150, method: 'airtel_money', when: daysAgo(0, 10), ref: 'AM261227C09' },

    // Yesterday & last 7 days
    { id: 'demo_pay_04', pledge_id: 'demo_plg_04', amount: 400, method: 'bank', when: daysAgo(1, 14), ref: 'VIR-2026-8841' },
    { id: 'demo_pay_05', pledge_id: 'demo_plg_10', amount: 350, method: 'orange_money', when: daysAgo(1, 11), ref: 'OM992104' },
    { id: 'demo_pay_06', pledge_id: 'demo_plg_02', amount: 300, method: 'cash', when: daysAgo(2, 16) },
    { id: 'demo_pay_07', pledge_id: 'demo_plg_05', amount: 200, method: 'mpesa', when: daysAgo(3, 12), ref: 'MP261224B12' },
    {
      id: 'demo_pay_08',
      pledge_id: 'demo_plg_07',
      amount: 180,
      method: 'cash',
      when: daysAgo(4, 15),
      state: 'void_requested',
      void_reason: 'Erreur de saisie du montant (donnée de démonstration)',
    },
    { id: 'demo_pay_09', pledge_id: 'demo_plg_13', amount: 250, method: 'mpesa', when: daysAgo(5, 10), ref: 'MP261222X44' },
    { id: 'demo_pay_10', pledge_id: 'demo_plg_03', amount: 300, method: 'cash', when: daysAgo(6, 9) },

    // Earlier this month / last 30 days
    { id: 'demo_pay_11', pledge_id: 'demo_plg_04', amount: 500, method: 'bank', when: daysAgo(10, 14), ref: 'VIR-2026-8720' },
    { id: 'demo_pay_12', pledge_id: 'demo_plg_07', amount: 450, method: 'airtel_money', when: daysAgo(13, 11), ref: 'AM261214K02' },
    { id: 'demo_pay_13', pledge_id: 'demo_plg_11', amount: 350, method: 'cash', when: daysAgo(17, 10) },
    { id: 'demo_pay_14', pledge_id: 'demo_plg_01', amount: 350, method: 'mpesa', when: daysAgo(21, 15), ref: 'MP261206H78' },
    { id: 'demo_pay_15', pledge_id: 'demo_plg_15', amount: 300, method: 'cash', when: daysAgo(25, 13) },

    // Last 5 months (drives 6m curve realistically)
    { id: 'demo_pay_16', pledge_id: 'demo_plg_02', amount: 700, method: 'bank', when: monthDaysAgo(1, 14), ref: 'VIR-2026-8112' },
    { id: 'demo_pay_17', pledge_id: 'demo_plg_10', amount: 350, method: 'mpesa', when: monthDaysAgo(1, 20), ref: 'MP261120P01' },
    { id: 'demo_pay_18', pledge_id: 'demo_plg_04', amount: 600, method: 'bank', when: monthDaysAgo(2, 12), ref: 'VIR-2026-7615' },
    { id: 'demo_pay_19', pledge_id: 'demo_plg_09', amount: 200, method: 'orange_money', when: monthDaysAgo(2, 19), ref: 'OM873210' },
    { id: 'demo_pay_20', pledge_id: 'demo_plg_03', amount: 300, method: 'cash', when: monthDaysAgo(3, 8) },
    { id: 'demo_pay_21', pledge_id: 'demo_plg_16', amount: 200, method: 'airtel_money', when: monthDaysAgo(3, 22), ref: 'AM260922T15' },
    { id: 'demo_pay_22', pledge_id: 'demo_plg_01', amount: 600, method: 'bank', when: monthDaysAgo(4, 15), ref: 'VIR-2026-7004' },
    { id: 'demo_pay_23', pledge_id: 'demo_plg_05', amount: 200, method: 'cash', when: monthDaysAgo(4, 24) },
    { id: 'demo_pay_24', pledge_id: 'demo_plg_13', amount: 250, method: 'mpesa', when: monthDaysAgo(5, 16), ref: 'MP260716M33' },
  ];

  // Aggregate validated payments per pledge for 100% consistent totals
  const paidByPledge = new Map<string, number>();
  for (const p of paymentDefs) {
    if ((p.state ?? 'validated') === 'validated') {
      paidByPledge.set(p.pledge_id, (paidByPledge.get(p.pledge_id) ?? 0) + p.amount);
    }
  }

  const visits = [
    { id: 'demo_vis_01', member_id: 'demo_mem_06', campaign_id: 'demo_camp_01', planned_on: isoDateOffset(2), status: 'a_faire', notes: 'Relance prévue après le culte du dimanche.' },
    { id: 'demo_vis_02', member_id: 'demo_mem_12', campaign_id: 'demo_camp_02', planned_on: isoDateOffset(-1), status: 'promesse', notes: 'A promis un premier versement en début de mois.' },
    { id: 'demo_vis_03', member_id: 'demo_mem_08', campaign_id: 'demo_camp_03', planned_on: isoDateOffset(-3), status: 'absent', notes: 'En déplacement professionnel, à recontacter.' },
    { id: 'demo_vis_04', member_id: 'demo_mem_05', campaign_id: 'demo_camp_01', planned_on: isoDateOffset(-6), status: 'visite', notes: 'Visite chaleureuse, prochain versement M-Pesa confirmé.' },
  ];

  const batch = writeBatch(db);
  const year = new Date().getFullYear();

  try {
    for (const nb of neighborhoods) {
      batch.set(doc(db, 'churches', churchId, 'neighborhoods', nb.id), {
        name: nb.name,
        commune: nb.commune,
        is_demo: true,
        created_at: serverTimestamp(),
      });
    }

    for (const grp of groups) {
      batch.set(doc(db, 'churches', churchId, 'church_groups', grp.id), {
        name: grp.name,
        is_demo: true,
        created_at: serverTimestamp(),
      });
    }

    for (const m of members) {
      batch.set(doc(db, 'churches', churchId, 'members', m.id), {
        member_no: m.no,
        full_name: m.name,
        sex: m.sex,
        phone: m.phone,
        whatsapp: m.phone,
        address: null,
        avenue: null,
        neighborhood_id: m.nb,
        group_id: m.grp,
        status: 'active',
        notes: 'Fiche de démonstration',
        is_demo: true,
        created_by: uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    for (const c of campaigns) {
      batch.set(doc(db, 'churches', churchId, 'campaigns', c.id), {
        name: c.name,
        description: c.description,
        target_amount: c.target_amount,
        currency: c.currency,
        starts_on: c.starts_on,
        due_on: c.due_on,
        state: c.state,
        allow_overpayment: c.allow_overpayment,
        is_demo: true,
        created_by: uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    for (const plg of pledgeDefs) {
      const paid = paidByPledge.get(plg.id) ?? 0;
      const balance = Math.max(plg.amount - paid, 0);
      let status: PledgeStatus = computePledgeStatus(plg.amount, paid);
      if (plg.forceOverdue && balance > 0) status = 'en_retard';
      batch.set(doc(db, 'churches', churchId, 'pledges', plg.id), {
        member_id: plg.member_id,
        campaign_id: plg.campaign_id,
        amount: plg.amount,
        currency: 'USD',
        due_on: plg.due_on,
        paid_amount: paid,
        balance,
        status,
        note: plg.note ?? null,
        is_demo: true,
        created_by: uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    paymentDefs.forEach((pay, idx) => {
      const plg = pledgeMap.get(pay.pledge_id)!;
      const state = pay.state ?? 'validated';
      const safeChurch = churchId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      const token = `demo_${safeChurch}_tok_${String(idx + 1).padStart(2, '0')}`;
      const receiptNo = `DEM-${year}-${String(idx + 1).padStart(4, '0')}`;
      const occurredTs = Timestamp.fromDate(pay.when);

      batch.set(doc(db, 'receipt_verifications', token), {
        church_id: churchId,
        receipt_no: receiptNo,
        amount: pay.amount,
        currency: 'USD',
        occurred_at: occurredTs,
        church_name: churchName,
        state,
        is_demo: true,
      });

      batch.set(doc(db, 'churches', churchId, 'payments', pay.id), {
        pledge_id: pay.pledge_id,
        member_id: plg.member_id,
        campaign_id: plg.campaign_id,
        collector_id: uid,
        cash_session_id: null,
        client_id: pay.id,
        amount: pay.amount,
        currency: 'USD',
        method: pay.method,
        transaction_ref: pay.ref ?? null,
        note: 'Donnée de démonstration',
        member_signature_path: null,
        collector_signature_path: null,
        proof_path: null,
        receipt_no: receiptNo,
        verification_token: token,
        state,
        occurred_at: occurredTs,
        validated_at: state === 'validated' ? occurredTs : null,
        validated_by: state === 'validated' ? uid : null,
        void_reason: pay.void_reason ?? null,
        voided_at: null,
        voided_by: null,
        is_demo: true,
        created_at: serverTimestamp(),
      });
    });

    for (const v of visits) {
      batch.set(doc(db, 'churches', churchId, 'collection_visits', v.id), {
        member_id: v.member_id,
        campaign_id: v.campaign_id,
        collector_id: uid,
        planned_on: v.planned_on,
        status: v.status,
        notes: v.notes,
        is_demo: true,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    await batch.commit();
    await writeAuditLog(churchId, 'SEED_DEMO_DATA', 'system', 'demo', {
      members: members.length,
      campaigns: campaigns.length,
      pledges: pledgeDefs.length,
      payments: paymentDefs.length,
    });
    notifyDataChanged();

    return {
      neighborhoods: neighborhoods.length,
      groups: groups.length,
      members: members.length,
      campaigns: campaigns.length,
      pledges: pledgeDefs.length,
      payments: paymentDefs.length,
      visits: visits.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `churches/${churchId}/demo_seed`);
  }
}

export async function purgeDemoData(churchId: string): Promise<{ deleted: number }> {
  requireUid();
  const refsToDelete: ReturnType<typeof doc>[] = [];
  const tokenSet = new Set<string>();

  try {
    for (const colName of DEMO_COLLECTIONS) {
      const q = query(collection(db, 'churches', churchId, colName), where('is_demo', '==', true), limit(500));
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        refsToDelete.push(d.ref);
        if (colName === 'payments') {
          const tok = d.data().verification_token;
          if (typeof tok === 'string' && tok.trim()) {
            tokenSet.add(tok.trim());
          }
        }
      }
    }

    for (const token of tokenSet) {
      refsToDelete.push(doc(db, 'receipt_verifications', token));
    }

    // Commit in safe chunks of 400 (Firestore limit is 500 ops/batch)
    for (let i = 0; i < refsToDelete.length; i += 400) {
      const chunk = refsToDelete.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    if (refsToDelete.length > 0) {
      await writeAuditLog(churchId, 'PURGE_DEMO_DATA', 'system', 'demo', { deleted: refsToDelete.length });
    }
    notifyDataChanged();

    return { deleted: refsToDelete.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `churches/${churchId}/demo_purge`);
  }
}
