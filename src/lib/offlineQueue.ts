import { openDB, type IDBPDatabase } from 'idb';
import { recordPayment } from './db';
import { DEFAULT_CHURCH_ID } from './firebase';
import type { PaymentMethod } from './types';

export interface QueuedPayment {
  client_id: string; // uuid v4 généré sur l'appareil — clé d'idempotence
  church_id?: string;
  pledge_id: string;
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
  recorded_at: string; // ISO — horodatage local au moment de la saisie hors-ligne
  synced: boolean;
  error?: string;
}

const DB_NAME = 'eglise-collecte-offline';
const STORE = 'payments';

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'client_id' });
        }
      },
    });
  }
  return dbPromise;
}

export function newClientId(): string {
  return crypto.randomUUID();
}

/** Enregistre un paiement localement, qu'il y ait ou non une connexion. */
export async function queuePayment(payment: Omit<QueuedPayment, 'synced'>) {
  const db = await getDb();
  await db.put(STORE, { ...payment, synced: false });
}

export async function listQueuedPayments(): Promise<QueuedPayment[]> {
  const db = await getDb();
  return db.getAll(STORE);
}

function belongsToChurch(row: QueuedPayment, churchId?: string): boolean {
  if (!churchId) return true;
  return row.church_id ? row.church_id === churchId : churchId === DEFAULT_CHURCH_ID;
}

export async function pendingCount(churchId?: string): Promise<number> {
  const rows = await listQueuedPayments();
  return rows.filter((r) => !r.synced && belongsToChurch(r, churchId)).length;
}

/**
 * Synchronise toutes les entrées non envoyées de l'église active vers Firestore.
 * recordPayment utilise client_id comme ID de document : rejouer un paiement
 * ne crée jamais de doublon.
 */
export async function syncQueuedPayments(churchId = DEFAULT_CHURCH_ID): Promise<{ ok: number; failed: number }> {
  const db = await getDb();
  const rows: QueuedPayment[] = await db.getAll(STORE);
  let ok = 0;
  let failed = 0;
  for (const row of rows) {
    if (row.synced || !belongsToChurch(row, churchId)) continue;
    try {
      await recordPayment(row.church_id || churchId, {
        pledge_id: row.pledge_id,
        client_id: row.client_id,
        amount: row.amount,
        currency: row.currency,
        method: row.method,
        transaction_ref: row.transaction_ref ?? null,
        note: row.note ? `${row.note} (hors-ligne ${row.recorded_at})` : `Hors-ligne ${row.recorded_at}`,
        member_signature_path: null,
        collector_signature_path: null,
        proof_path: null,
        gps_lat: row.gps_lat ?? null,
        gps_lng: row.gps_lng ?? null,
      });
      ok += 1;
      await db.put(STORE, { ...row, synced: true, error: undefined });
    } catch (error) {
      failed += 1;
      await db.put(STORE, { ...row, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { ok, failed };
}

export function isOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}
