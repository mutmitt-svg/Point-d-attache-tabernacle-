import jsPDF from 'jspdf';
import QRCode from 'qrcode';
import { money } from './money';

export interface ReceiptData {
  receiptNo: string;
  churchName: string;
  memberName: string;
  campaignName: string;
  amount: number;
  currency: string;
  pledgeAmount?: number;
  totalPaid: number;
  balance: number;
  method: string;
  occurredAt: string;
  collectorName: string;
  verificationToken: string;
  verifyBaseUrl?: string; // page publique optionnelle de vérification
}

/** Construit le PDF du reçu et retourne le document jsPDF (imprimable ou partageable). */
export async function buildReceiptPdf(data: ReceiptData): Promise<jsPDF> {
  const doc = new jsPDF({ unit: 'mm', format: [80, 150] }); // format ticket, adapté à une petite imprimante
  const verifyUrl = `${data.verifyBaseUrl ?? window.location.origin}/verify/${data.verificationToken}`;
  const qrDataUrl = await QRCode.toDataURL(verifyUrl, { margin: 0, width: 200 });

  let y = 8;
  doc.setFontSize(12);
  doc.text(data.churchName, 40, y, { align: 'center' });
  y += 6;
  doc.setFontSize(9);
  doc.text('Reçu de contribution', 40, y, { align: 'center' });
  y += 4;
  doc.text(`N° ${data.receiptNo}`, 40, y, { align: 'center' });
  y += 6;

  doc.setFontSize(8);
  const line = (label: string, value: string) => {
    doc.text(label, 6, y);
    doc.text(value, 74, y, { align: 'right' });
    y += 5;
  };
  line('Membre', data.memberName);
  line('Campagne', data.campaignName);
  line('Montant versé', money(data.amount, data.currency));
  line('Moyen de paiement', data.method);
  if (typeof data.pledgeAmount === 'number') {
    line('Souscription totale', data.pledgeAmount > 0 ? money(data.pledgeAmount, data.currency) : 'Montant libre');
  }
  line('Total déjà versé', money(data.totalPaid, data.currency));
  const surplus =
    typeof data.pledgeAmount === 'number' && data.pledgeAmount > 0
      ? Math.max(0, Math.round((data.totalPaid - data.pledgeAmount) * 100) / 100)
      : 0;
  if (surplus > 0) {
    line('Surplus versé', `+${money(surplus, data.currency)}`);
  }
  if (data.pledgeAmount !== 0) {
    line('Solde restant', money(data.balance, data.currency));
  }
  line('Date', new Date(data.occurredAt).toLocaleString('fr-CD'));
  line('Percepteur', data.collectorName);

  y += 2;
  doc.addImage(qrDataUrl, 'PNG', 25, y, 30, 30);
  y += 33;
  doc.setFontSize(6.5);
  doc.text('Scannez pour vérifier ce reçu', 40, y, { align: 'center' });
  y += 5;
  doc.text("Ce reçu ne peut pas être modifié après émission.", 40, y, { align: 'center', maxWidth: 70 });

  return doc;
}

export async function downloadReceipt(data: ReceiptData) {
  const doc = await buildReceiptPdf(data);
  doc.save(`${data.receiptNo}.pdf`);
}

export function normalizeWhatsAppDigits(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/[^\d+]/g, '');
  if (!digits) return null;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('+')) digits = digits.slice(1);
  // Format local RDC (08/09...) -> +243
  if (digits.length === 10 && digits.startsWith('0')) {
    digits = `243${digits.slice(1)}`;
  }
  return digits.length >= 8 ? digits : null;
}

export function buildWhatsAppUrl(message: string, phone?: string | null): string {
  const digits = normalizeWhatsAppDigits(phone);
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildReceiptShareText(data: ReceiptData): string {
  const verifyUrl = `${data.verifyBaseUrl ?? window.location.origin}/verify/${data.verificationToken}`;
  const lines = [
    `*${data.churchName} — Reçu ${data.receiptNo}*`,
    `Membre : ${data.memberName}`,
    `Campagne : ${data.campaignName}`,
    `Montant versé : ${money(data.amount, data.currency)} (${data.method})`,
    `Total versé : ${money(data.totalPaid, data.currency)}`,
  ];
  if (data.pledgeAmount !== 0) {
    lines.push(`Solde restant : ${money(data.balance, data.currency)}`);
  }
  lines.push(`Percepteur : ${data.collectorName}`);
  lines.push(`Vérifier le reçu : ${verifyUrl}`);
  return lines.join('\n');
}

export async function shareReceiptNative(data: ReceiptData): Promise<'shared' | 'copied' | 'whatsapp'> {
  const verifyUrl = `${data.verifyBaseUrl ?? window.location.origin}/verify/${data.verificationToken}`;
  const text = buildReceiptShareText(data);

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const pdf = await buildReceiptPdf(data);
      const blob = pdf.output('blob');
      const file = new File([blob], `${data.receiptNo}.pdf`, { type: 'application/pdf' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.canShare && nav.canShare({ files: [file] })) {
        await navigator.share({
          title: `Reçu ${data.receiptNo} — ${data.churchName}`,
          text,
          files: [file],
        });
        return 'shared';
      }
      await navigator.share({
        title: `Reçu ${data.receiptNo} — ${data.churchName}`,
        text,
        url: verifyUrl,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return 'copied';
    } catch {
      // ignore clipboard errors
    }
  }
  return 'whatsapp';
}

export interface MemberStatementInput {
  churchName: string;
  memberName: string;
  memberNo: string;
  phone?: string | null;
  neighborhood?: string | null;
  group?: string | null;
  pledges: {
    campaignName: string;
    amount: number;
    paidAmount: number;
    balance: number;
    currency: string;
    statusLabel: string;
  }[];
  payments: {
    receiptNo: string;
    occurredAt: string;
    campaignName: string;
    methodLabel: string;
    collectorName: string;
    amount: number;
    currency: string;
    stateLabel: string;
  }[];
}

export function downloadMemberStatement(input: MemberStatementInput) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = 16;

  const ensureSpace = (needed = 12) => {
    if (y + needed > 280) {
      doc.addPage();
      y = 16;
    }
  };

  doc.setFontSize(15);
  doc.text(input.churchName, 14, y);
  doc.setFontSize(10);
  doc.text(`Édité le ${new Date().toLocaleDateString('fr-CD')}`, 196, y, { align: 'right' });
  y += 7;

  doc.setFontSize(12);
  doc.text(`Relevé financier du membre — ${input.memberName}`, 14, y);
  y += 6;
  doc.setFontSize(9.5);
  const metaParts = [
    `N° ${input.memberNo}`,
    input.phone ? `Tél : ${input.phone}` : null,
    input.neighborhood ? `Quartier : ${input.neighborhood}` : null,
    input.group ? `Bloc : ${input.group}` : null,
  ].filter(Boolean);
  doc.text(metaParts.join('  ·  '), 14, y);
  y += 8;

  // Section 1: Souscriptions
  doc.setFontSize(11);
  doc.text('1. Engagements et souscriptions', 14, y);
  y += 5;
  doc.setFontSize(8.5);
  doc.text('Campagne', 14, y);
  doc.text('Souscrit', 96, y, { align: 'right' });
  doc.text('Versé', 124, y, { align: 'right' });
  doc.text('Surplus', 150, y, { align: 'right' });
  doc.text('Solde dû', 176, y, { align: 'right' });
  doc.text('État', 196, y, { align: 'right' });
  y += 2;
  doc.line(14, y, 196, y);
  y += 5;

  if (!input.pledges.length) {
    doc.text('Aucune souscription enregistrée.', 14, y);
    y += 7;
  } else {
    for (const p of input.pledges) {
      ensureSpace(8);
      const surplus = p.amount > 0 ? Math.max(0, Math.round((p.paidAmount - p.amount) * 100) / 100) : 0;
      doc.text(p.campaignName.slice(0, 38), 14, y);
      doc.text(p.amount > 0 ? money(p.amount, p.currency) : 'Libre', 96, y, { align: 'right' });
      doc.text(money(p.paidAmount, p.currency), 124, y, { align: 'right' });
      doc.text(surplus > 0 ? `+${money(surplus, p.currency)}` : '—', 150, y, { align: 'right' });
      doc.text(p.amount > 0 ? money(p.balance, p.currency) : '—', 176, y, { align: 'right' });
      doc.text(p.statusLabel.slice(0, 16), 196, y, { align: 'right' });
      y += 5.5;
    }
  }

  y += 6;
  ensureSpace(16);
  doc.setFontSize(11);
  doc.text('2. Historique des paiements', 14, y);
  y += 5;
  doc.setFontSize(8.5);
  doc.text('Reçu', 14, y);
  doc.text('Date', 48, y);
  doc.text('Campagne', 74, y);
  doc.text('Moyen', 118, y);
  doc.text('Percepteur', 144, y);
  doc.text('Montant', 178, y, { align: 'right' });
  doc.text('État', 196, y, { align: 'right' });
  y += 2;
  doc.line(14, y, 196, y);
  y += 5;

  if (!input.payments.length) {
    doc.text('Aucun paiement enregistré.', 14, y);
  } else {
    for (const pay of input.payments) {
      ensureSpace(8);
      doc.text(pay.receiptNo.slice(0, 18), 14, y);
      doc.text(new Date(pay.occurredAt).toLocaleDateString('fr-CD'), 48, y);
      doc.text(pay.campaignName.slice(0, 22), 74, y);
      doc.text(pay.methodLabel.slice(0, 14), 118, y);
      doc.text(pay.collectorName.slice(0, 18), 144, y);
      doc.text(money(pay.amount, pay.currency), 178, y, { align: 'right' });
      doc.text(pay.stateLabel.slice(0, 10), 196, y, { align: 'right' });
      y += 5.5;
    }
  }

  const safeFile = input.memberName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'membre';
  doc.save(`releve-${safeFile}-${input.memberNo}.pdf`);
}

