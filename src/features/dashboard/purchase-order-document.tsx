import { formatDate, money } from "./data";
import { StatusPill } from "./ui";

export type PurchaseOrderDocumentItem = {
  description: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export type PurchaseOrderDocumentData = {
  facilityName: string;
  facilityAddress?: string | null;
  number: string;
  issuedAt: string | null;
  status: string;
  vendorName: string;
  vendorCode?: string | null;
  vendorEmail?: string | null;
  vendorPhone?: string | null;
  vendorTaxId?: string | null;
  items: PurchaseOrderDocumentItem[];
  total: number;
};

/**
 * The printable purchase order the hospital sends to a medicine supplier. It
 * is rendered from the stored order and its lines, so the PDF the supplier and
 * the administrator download is the same document.
 */
export function PurchaseOrderDocument({
  order,
  id = "purchase-order-print-area",
}: {
  order: PurchaseOrderDocumentData;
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
            {order.facilityName || "Hospital"}
          </p>
          {order.facilityAddress ? (
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
              {order.facilityAddress}
            </p>
          ) : null}
          <p className="mt-1 text-xs text-muted-foreground">
            Purchase order for medicines
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="font-display text-base font-semibold tracking-wide text-foreground">
            PURCHASE ORDER
          </p>
          <p className="mt-1 text-sm font-medium text-foreground">
            {order.number}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {order.issuedAt
              ? `Issued ${formatDate(order.issuedAt)}`
              : "Not issued"}
          </p>
        </div>
      </header>

      <div className="flex flex-col justify-between gap-4 py-4 sm:flex-row">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Supplier
          </p>
          <p className="mt-1 text-sm font-semibold text-foreground">
            {order.vendorName}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {[order.vendorCode, order.vendorEmail, order.vendorPhone]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {order.vendorTaxId ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              GSTIN {order.vendorTaxId}
            </p>
          ) : null}
        </div>
        <div className="sm:text-right">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Status
          </p>
          <div className="mt-1">
            <StatusPill status={order.status} />
          </div>
        </div>
      </div>

      <div className="border-t border-border pt-4">
        <div className="mb-2 flex items-end justify-between gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Order breakdown
          </p>
          <p className="text-[11px] text-muted-foreground">
            {order.items.length}{" "}
            {order.items.length === 1 ? "line item" : "line items"}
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
            {order.items.length ? (
              order.items.map((item, index) => (
                <tr key={`${order.number}-${index}`}>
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
                  No medicines recorded on this purchase order.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-5 flex justify-end">
        <div className="w-full sm:w-72">
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-4 border-t border-border pt-2 text-base font-semibold text-foreground">
              <dt>Order total</dt>
              <dd>{money(order.total)}</dd>
            </div>
          </dl>
        </div>
      </div>

      <p className="mt-6 border-t border-border pt-3 text-[11px] text-muted-foreground">
        This purchase order was issued by {order.facilityName || "the hospital"}
        . The supplier raises its invoice when the medicines are dispatched, and
        payment is settled against that invoice.
      </p>
    </article>
  );
}
