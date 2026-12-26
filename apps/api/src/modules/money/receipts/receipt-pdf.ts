import PDFDocument from 'pdfkit';

export interface ReceiptData {
  receiptNumber: string;
  paidAt: Date;
  travellerName: string;
  /** Paid by someone else through a link: their receipt says nothing about the rest of the plan. */
  payerName: string | null;
  bookingReference: string;
  cohortTitle: string;
  departureDate: string;
  returnDate: string;
  operatorName: string;
  operatorLicence: string;
  packagePriceMinor: bigint;
  serviceFeeMinor: bigint;
  bookingTotalMinor: bigint;
  /** This payment, towards the seat. */
  amountMinor: bigint;
  /** The payment provider's charge on it. */
  chargeMinor: bigint;
  /** Everything paid for the seat so far, and what is left. */
  paidMinor: bigint;
  leftMinor: bigint;
  currency: string;
  method: string;
  providerReference: string | null;
  termsVersion: number;
}

/** "NGN 4,250,000.00": the PDF standard fonts have no naira sign. */
function amount(minor: bigint, currency: string): string {
  const major = minor / 100n;
  const cents = (minor % 100n).toString().padStart(2, '0');
  return `${currency} ${new Intl.NumberFormat('en-NG').format(major)}.${cents}`;
}

/** TRD 7.4 receipt: package price, service fee, total, operator, cohort, booking reference and terms version. */
export function renderReceiptPdf(r: ReceiptData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: `Hajjly receipt ${r.receiptNumber}`, Author: 'Hajjly' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pine = '#1f5a45';
    const muted = '#5b6461';
    doc.fillColor(pine).fontSize(26).font('Helvetica-Bold').text('Hajjly');
    doc.moveDown(0.2).fillColor(muted).fontSize(10).font('Helvetica').text('Booking payment receipt');
    doc.moveDown(1.5);

    const row = (label: string, value: string, bold = false) => {
      const y = doc.y;
      doc.fillColor(muted).font('Helvetica').fontSize(10).text(label, 56, y, { width: 200 });
      doc.fillColor('#1c2421').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 10).text(value, 260, y, { width: 280, align: 'right' });
      doc.moveDown(0.6);
    };

    row('Receipt number', r.receiptNumber);
    row('Date paid', new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Lagos' }).format(r.paidAt) + ' (Lagos)');
    if (r.payerName) row('Paid by', r.payerName);
    row('Traveller', r.travellerName);
    row('Booking reference', r.bookingReference);
    row('Cohort', r.cohortTitle);
    row('Dates', `${r.departureDate} to ${r.returnDate}`);
    row('Operator', `${r.operatorName} (licence ${r.operatorLicence})`);
    doc.moveDown(0.8).strokeColor('#e7dccb').moveTo(56, doc.y).lineTo(540, doc.y).stroke().moveDown(0.8);
    row('Seat payment', amount(r.amountMinor, r.currency));
    row('Transaction charge (kept by the payment provider)', amount(r.chargeMinor, r.currency));
    row('Interest', amount(0n, r.currency));
    row('Total for this payment', amount(r.amountMinor + r.chargeMinor, r.currency), true);
    doc.moveDown(0.8).strokeColor('#e7dccb').moveTo(56, doc.y).lineTo(540, doc.y).stroke().moveDown(0.8);
    if (!r.payerName) {
      row('Package price (goes to the operator)', amount(r.packagePriceMinor, r.currency));
      row('Hajjly service fee', amount(r.serviceFeeMinor, r.currency));
      row('Price of the seat', amount(r.bookingTotalMinor, r.currency));
      row('Paid so far', amount(r.paidMinor, r.currency));
      row('Left to pay', amount(r.leftMinor, r.currency));
      doc.moveDown(0.8).strokeColor('#e7dccb').moveTo(56, doc.y).lineTo(540, doc.y).stroke().moveDown(0.8);
    }
    row('Payment method', r.method);
    if (r.providerReference) row('Payment reference', r.providerReference);
    row('Terms accepted', `Version ${r.termsVersion}`);

    doc.moveDown(2).fillColor(muted).fontSize(9).font('Helvetica').text(
      'This payment is for one seat in the cohort above. It is not a deposit into any account and earns no return. ' +
        'The package price settles to the licensed operator through Paystack; Hajjly receives only its service fee. ' +
        'Refunds follow the terms version shown above and do not include transaction charges.',
      56,
      doc.y,
      { width: 484 },
    );
    doc.end();
  });
}
