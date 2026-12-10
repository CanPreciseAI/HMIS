import { formatDate, money, type InvoiceLineItem } from "./data";
import { PatientDemographicsBlock } from "./patient-demographics-block";
import type { PatientDemographics } from "./patient-demographics";
import { StatusPill } from "./ui";

export type InvoiceDocumentData = {
  facilityName: string;
  facilityAddress?: string | null;
  number: string;
  patient: string;
  demographics?: PatientDemographics;
  issuedAt: string | null;
  status: string;
  items: InvoiceLineItem[];
  grossAmount: number;
  discountAmount: number;
  taxAmount: number;
  amount: number;
  paidAmount?: number;
  outstanding?: number;
};

/**
 * The printable patient bill. Reception and the patient portal both render
 * this component, so the document a patient opens is identical to the one the
 * hospital prints for them.
 */
export function InvoiceDocument({ invoice }: { invoice: InvoiceDocumentData }) {
  return (
    <article
      id="invoice-print-area"
      className="rounded-xl border border-border bg-white p-5 text-foreground sm:p-7 print:rounded-none print:border-0 print:p-0"
    >
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-start">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Issued by
          </p>
          <p className="mt-1 font-display text-lg font-semibold text-foreground">
            {invoice.facilityName || "Hospital"}
          </p>
          {invoice.facilityAddress ? (
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
              {invoice.facilityAddress}
            </p>
          ) : null}
          <p className="mt-1 text-xs text-muted-foreground">Patient invoice</p>
        </div>
        <div className="text-left sm:text-right">
          <p className="font-display text-base font-semibold tracking-wide text-foreground">
            INVOICE
          </p>
          <p className="mt-1 text-sm font-medium text-foreground">
            {invoice.number}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {invoice.issuedAt
              ? `Issued ${formatDate(invoice.issuedAt)}`
              : "Not issued"}
          </p>
        </div>
      </header>

      {invoice.demographics ? (
        <PatientDemographicsBlock demographics={invoice.demographics} />
      ) : null}

      <div className="flex flex-col justify-between gap-4 py-4 sm:flex-row">
        <div className="sm:ml-auto sm:text-right">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Status
          </p>
          <div className="mt-1">
            <StatusPill status={invoice.status} />
          </div>
        </div>
      </div>

      <div className="border-t border-border pt-4">
        <div className="mb-2 flex items-end justify-between gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Bill breakdown
          </p>
          <p className="text-[11px] text-muted-foreground">
            {invoice.items.length}{" "}
            {invoice.items.length === 1 ? "line item" : "line items"}
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-y border-border text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="py-2 pr-3 font-semibold">Service / item</th>
              <th className="py-2 pr-3 text-right font-semibold">Qty</th>
              <th className="py-2 pr-3 text-right font-semibold">Unit price</th>
              <th className="py-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {invoice.items.length ? (
              invoice.items.map((item, index) => (
                <tr key={`${invoice.number}-${index}`}>
                  <td className="py-2.5 pr-3 text-foreground">
                    {item.description}
                  </td>
                  <td className="py-2.5 pr-3 text-right text-foreground">
                    {item.quantity}
                  </td>
                  <td className="py-2.5 pr-3 text-right text-foreground">
                    {money(item.unitPrice)}
                  </td>
                  <td className="py-2.5 text-right font-medium text-foreground">
                    {money(item.lineTotal)}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4} className="py-3 text-sm text-muted-foreground">
                  No itemised services recorded on this invoice.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-5 flex justify-end">
        <div className="w-full sm:w-72">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Payment summary
          </p>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd className="font-medium text-foreground">
                {money(invoice.grossAmount)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Discount</dt>
              <dd className="font-medium text-foreground">
                − {money(invoice.discountAmount)}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Tax</dt>
              <dd className="font-medium text-foreground">
                + {money(invoice.taxAmount)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-border pt-2 text-base font-semibold text-foreground">
              <dt>Total</dt>
              <dd>{money(invoice.amount)}</dd>
            </div>
            {invoice.paidAmount !== undefined &&
              invoice.outstanding !== undefined && (
                <>
                  <div className="flex justify-between gap-4 pt-1">
                    <dt className="text-muted-foreground">Paid</dt>
                    <dd className="font-medium text-foreground">
                      {money(invoice.paidAmount)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 border-t border-border pt-2 font-semibold text-foreground">
                    <dt>Balance due</dt>
                    <dd>{money(invoice.outstanding)}</dd>
                  </div>
                </>
              )}
          </dl>
        </div>
      </div>

      <p className="mt-6 border-t border-border pt-3 text-[11px] text-muted-foreground">
        This invoice was issued by {invoice.facilityName || "the hospital"}.
        Amounts reflect the services and items recorded for this patient. Please
        keep this invoice for your records.
      </p>
    </article>
  );
}
