import { formatDate, money } from "./data";
import { StatusPill } from "./ui";
import type { PurchaseOrderDocumentItem } from "./purchase-order-document";

export type VendorInvoiceDocumentData = {
  vendorName: string;
  vendorCode?: string | null;
  vendorEmail?: string | null;
  vendorPhone?: string | null;
  hospitalName: string;
  number: string;
  issuedAt: string | null;
  dueDate: string | null;
  status: string;
  purchaseOrderNumber?: string | null;
  items: PurchaseOrderDocumentItem[];
  total: number;
  paidAmount?: number;
  outstanding?: number;
};

/**
 * The supplier's invoice for a medicine purchase order, payable by the
 * hospital administrator. It uses the same layout as the other printable
 * documents so it reads like the rest of the facility's paperwork.
 */
export function VendorInvoiceDocument({
  invoice,
  id = "vendor-invoice-print-area",
}: {
  invoice: VendorInvoiceDocumentData;
  id?: string;
}) {
  return (
    <article
      id={id}
      className="rounded-xl border border-border bg-white p-5 text-foreground sm:p-7 print:rounded-none print:border-0 print:p-0"
    >
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-start">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Issued by
          </p>
          <p className="mt-1 font-display text-lg font-semibold text-foreground">
            {invoice.vendorName}
          </p>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
            {[invoice.vendorCode, invoice.vendorEmail, invoice.vendorPhone]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Medicine supplier invoice
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="font-display text-base font-semibold tracking-wide text-foreground">
            TAX INVOICE
          </p>
          <p className="mt-1 text-sm font-medium text-foreground">
            {invoice.number}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {invoice.issuedAt
              ? `Issued ${formatDate(invoice.issuedAt)}`
              : "Not issued"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {invoice.dueDate
              ? `Due ${formatDate(invoice.dueDate)}`
              : "No due date"}
          </p>
        </div>
      </header>

      <div className="flex flex-col justify-between gap-4 py-4 sm:flex-row">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Billed to
          </p>
          <p className="mt-1 text-sm font-semibold text-foreground">
            {invoice.hospitalName || "Hospital"}
          </p>
          {invoice.purchaseOrderNumber ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Against purchase order {invoice.purchaseOrderNumber}
            </p>
          ) : null}
        </div>
        <div className="sm:text-right">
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
            Invoice breakdown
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
              <th className="py-2 pr-3 font-semibold">Medicine</th>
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
                    {Number(item.quantity).toLocaleString()}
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
                  No medicines recorded on this invoice.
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
                {money(invoice.total)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-border pt-2 text-base font-semibold text-foreground">
              <dt>Total</dt>
              <dd>{money(invoice.total)}</dd>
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
        This invoice was raised by {invoice.vendorName} for medicines supplied
        to {invoice.hospitalName || "the hospital"}. Payment settles the
        purchase order it references.
      </p>
    </article>
  );
}
