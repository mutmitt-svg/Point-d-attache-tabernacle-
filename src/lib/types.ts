export type AppRole =
  | 'super_admin'
  | 'admin'
  | 'treasurer'
  | 'collector'
  | 'neighborhood_manager'
  | 'auditor'
  | 'deacon'
  | 'member';

export type PledgeStatus =
  | 'non_commence'
  | 'paiement_faible'
  | 'a_moitie'
  | 'paiement_avance'
  | 'solde'
  | 'en_retard'
  | 'annule';

export type PaymentState = 'pending' | 'validated' | 'void_requested' | 'voided';
export type PaymentMethod = 'cash' | 'mpesa' | 'airtel_money' | 'orange_money' | 'bank' | 'other';
export type MemberStatus = 'active' | 'absent' | 'transferred' | 'deceased' | 'suspended' | 'archived';
export type CampaignState = 'draft' | 'active' | 'suspended' | 'closed' | 'archived';
export type CashState = 'open' | 'submitted' | 'validated' | 'closed';
export type VisitStatus = 'a_faire' | 'visite' | 'absent' | 'promesse' | 'paye_partiel' | 'refus' | 'a_reprogrammer';
export type AttendanceServiceType = 'sunday_service' | 'midweek_service' | 'prayer' | 'youth' | 'special' | 'other';
export type AttendanceStatus = 'present' | 'absent' | 'excused';

export interface Profile {
  id: string;
  church_id: string;
  full_name: string;
  username?: string | null;
  role: AppRole;
  member_id?: string | null;
  active: boolean;
}

export interface Neighborhood {
  id: string;
  name: string;
  commune: string | null;
}

export interface ChurchGroup {
  id: string;
  name: string;
}

export interface Member {
  id: string;
  member_no: string;
  full_name: string;
  sex: string | null;
  phone: string | null;
  whatsapp: string | null;
  address: string | null;
  avenue: string | null;
  neighborhood_id: string | null;
  group_id: string | null;
  status: MemberStatus;
  notes: string | null;
  neighborhoods?: { name: string } | null;
  church_groups?: { name: string } | null;
}

export interface Campaign {
  id: string;
  name: string;
  description: string | null;
  target_amount: number | null;
  currency: string;
  starts_on: string | null;
  due_on: string | null;
  state: CampaignState;
  allow_overpayment: boolean;
}

export interface Pledge {
  id: string;
  member_id: string;
  campaign_id: string;
  amount: number;
  currency: string;
  due_on: string | null;
  paid_amount: number;
  balance: number;
  status: PledgeStatus;
  note: string | null;
  members?: {
    id?: string;
    full_name: string;
    phone: string | null;
    whatsapp?: string | null;
    neighborhood_id?: string | null;
    group_id?: string | null;
    neighborhoods?: { name: string } | null;
    church_groups?: { name: string } | null;
  } | null;
  campaigns?: { name: string; allow_overpayment?: boolean } | null;
}

export interface Payment {
  id: string;
  pledge_id: string;
  collector_id: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  transaction_ref: string | null;
  note?: string | null;
  member_signature_path?: string | null;
  collector_signature_path?: string | null;
  proof_path?: string | null;
  gps_lat?: number | null;
  gps_lng?: number | null;
  receipt_no: string;
  state: PaymentState;
  verification_token: string;
  occurred_at: string;
  validated_at?: string | null;
  void_reason?: string | null;
  voided_at?: string | null;
  pledges?: {
    members?: { full_name: string; phone?: string | null; whatsapp?: string | null } | null;
    campaigns?: { name: string } | null;
    amount?: number;
    paid_amount?: number;
    balance?: number;
  } | null;
  collector_name?: string;
}

export interface CashSession {
  id: string;
  collector_id: string;
  opened_at: string;
  closed_at: string | null;
  state: CashState;
  declared_cash: number | null;
  variance_note: string | null;
}

export interface AttendanceSession {
  id: string;
  title: string;
  service_date: string;
  service_type: AttendanceServiceType;
  status: 'open' | 'closed';
  present_count: number;
  absent_count: number;
  excused_count: number;
  headcount_men?: number | null;
  headcount_women?: number | null;
  headcount_children?: number | null;
  headcount_visitors?: number | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface AttendanceRecord {
  id: string;
  session_id: string;
  member_id: string;
  service_date: string;
  status: AttendanceStatus;
  note: string | null;
  recorded_by: string;
  recorded_at: string;
  updated_at: string;
}

export const STATUS_LABELS: Record<PledgeStatus, string> = {
  non_commence: 'Non commencé',
  paiement_faible: 'Paiement faible',
  a_moitie: 'À moitié',
  paiement_avance: 'Paiement avancé',
  solde: 'Soldé',
  en_retard: 'En retard',
  annule: 'Annulé',
};

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Espèces',
  mpesa: 'M-Pesa',
  airtel_money: 'Airtel Money',
  orange_money: 'Orange Money',
  bank: 'Virement bancaire',
  other: 'Autre',
};

export const ROLE_LABELS: Record<AppRole, string> = {
  super_admin: 'Super administrateur',
  admin: "Administrateur de l'église",
  treasurer: 'Trésorier',
  collector: 'Percepteur',
  neighborhood_manager: 'Responsable de quartier',
  auditor: 'Auditeur',
  deacon: 'Diacre / Huissier',
  member: 'Membre',
};

export const SERVICE_TYPE_LABELS: Record<AttendanceServiceType, string> = {
  sunday_service: 'Culte du dimanche',
  midweek_service: 'Culte en semaine',
  prayer: 'Réunion de prière',
  youth: 'Réunion de jeunesse',
  special: 'Programme spécial',
  other: 'Autre rencontre',
};

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'Présent',
  absent: 'Absent',
  excused: 'Excusé',
};

export type PastoralVisitReason =
  | 'absence'
  | 'illness'
  | 'bereavement'
  | 'new_member'
  | 'encouragement'
  | 'family'
  | 'other';

export type PastoralVisitPriority = 'urgent' | 'normal' | 'low';

export type PastoralVisitStatus = 'planned' | 'visited' | 'absent_home' | 'reschedule' | 'cancelled';

export interface PastoralVisit {
  id: string;
  member_id: string;
  reason: PastoralVisitReason;
  priority: PastoralVisitPriority;
  planned_on: string;
  planned_time: string | null;
  meeting_place: string | null;
  visitor_name: string | null;
  assigned_to: string | null;
  status: PastoralVisitStatus;
  visited_on: string | null;
  prep_notes: string | null;
  report_notes: string | null;
  prayer_request: string | null;
  follow_up_needed: boolean;
  next_visit_on: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  member?: Member | null;
}

export const MEMBER_STATUS_LABELS: Record<MemberStatus, string> = {
  active: 'Actif',
  absent: 'Absent prolongé',
  transferred: 'Transféré',
  deceased: 'Décédé',
  suspended: 'Suspendu',
  archived: 'Archivé',
};

export const PASTORAL_VISIT_REASON_LABELS: Record<PastoralVisitReason, string> = {
  absence: 'Absence aux cultes',
  illness: 'Maladie / hospitalisation',
  bereavement: 'Deuil / réconfort',
  new_member: 'Nouveau venu / accueil',
  encouragement: 'Encouragement spirituel',
  family: 'Situation familiale',
  other: 'Autre motif',
};

export const PASTORAL_VISIT_PRIORITY_LABELS: Record<PastoralVisitPriority, string> = {
  urgent: 'Urgente',
  normal: 'Normale',
  low: 'Souhaitable',
};

export const PASTORAL_VISIT_STATUS_LABELS: Record<PastoralVisitStatus, string> = {
  planned: 'Planifiée',
  visited: 'Visite effectuée',
  absent_home: 'Absent sur place',
  reschedule: 'À reprogrammer',
  cancelled: 'Annulée',
};

export type NewcomerFollowUpStatus = 'pending' | 'contacted' | 'visit_planned' | 'integrated';

export interface Newcomer {
  id: string;
  session_id: string | null;
  visit_date: string;
  full_name: string;
  phone: string | null;
  whatsapp: string | null;
  neighborhood_id: string | null;
  address: string | null;
  invited_by: string | null;
  prayer_request: string | null;
  follow_up_status: NewcomerFollowUpStatus;
  converted_member_id: string | null;
  notes: string | null;
  recorded_by: string;
  created_at: string;
  updated_at: string;
  neighborhoods?: { name: string } | null;
}

export const NEWCOMER_STATUS_LABELS: Record<NewcomerFollowUpStatus, string> = {
  pending: 'À contacter (48 h)',
  contacted: 'Contacté',
  visit_planned: 'Visite prévue',
  integrated: 'Intégré (membre)',
};

export type PastoralCaseCategory =
  | 'prayer'
  | 'illness'
  | 'bereavement'
  | 'hospital'
  | 'family'
  | 'thanksgiving'
  | 'other';

export type PastoralCaseUrgency = 'urgent' | 'normal';
export type PastoralCaseStatus = 'in_prayer' | 'sent_to_pastor' | 'resolved';

export interface PastoralCase {
  id: string;
  member_id: string | null;
  person_name: string;
  category: PastoralCaseCategory;
  urgency: PastoralCaseUrgency;
  summary: string;
  prayer_status: PastoralCaseStatus;
  pastor_note: string | null;
  source_visit_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export const PASTORAL_CASE_CATEGORY_LABELS: Record<PastoralCaseCategory, string> = {
  prayer: 'Sujet de prière',
  illness: 'Maladie',
  hospital: 'Hospitalisation',
  bereavement: 'Deuil',
  family: 'Situation familiale',
  thanksgiving: 'Action de grâce',
  other: 'Autre cas',
};

export const PASTORAL_CASE_STATUS_LABELS: Record<PastoralCaseStatus, string> = {
  in_prayer: 'En prière',
  sent_to_pastor: 'Transmis au pasteur',
  resolved: 'Résolu / clôturé',
};

export type DeaconDutyRole = 'accueil' | 'rangees' | 'sainte_cene' | 'ordre' | 'visites' | 'autre';
export type DeaconDutyStatus = 'scheduled' | 'confirmed' | 'completed' | 'excused';

export interface DeaconDuty {
  id: string;
  service_date: string;
  service_type: AttendanceServiceType;
  service_title: string | null;
  duty_role: DeaconDutyRole;
  deacon_name: string;
  assigned_to: string | null;
  status: DeaconDutyStatus;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export const DEACON_DUTY_ROLE_LABELS: Record<DeaconDutyRole, string> = {
  accueil: 'Accueil & nouveaux venus',
  rangees: 'Placement & rangées',
  sainte_cene: 'Service de Sainte Cène',
  ordre: 'Ordre & sécurité',
  visites: 'Visites de la semaine',
  autre: 'Autre service',
};

export const DEACON_DUTY_STATUS_LABELS: Record<DeaconDutyStatus, string> = {
  scheduled: 'Planifié',
  confirmed: 'Confirmé',
  completed: 'Effectué',
  excused: 'Empêché / remplacé',
};
