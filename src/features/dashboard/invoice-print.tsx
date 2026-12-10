import { useEffect, useState } from "react";
import { Loader2, Printer, Receipt } from "lucide-react";
import {
  loadFacilityInvoices,
  loadInvoiceBalances,
  money,
  type InvoiceBalance,
  type InvoiceRow,
  type StaffContext,
} from "./data";
import { EmptyState, Panel } from "./ui";
import { InvoiceDocument } from "./invoice-document";
import { printDocument } from "./print-document";

/**
 * Reception's printable invoice view. It uses the invoice's stored line items
 * and amounts, so the printed subtotal, discount, tax and total match the
 * patient's bill exactly. The document itself is shared with the patient
 * portal.
 */
export function ReceptionInvoicePanel({ ctx }: { ctx: StaffContext }) {
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [balances, setBalances] = useState<Record<string, InvoiceBalance>>({});
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    void Promise.all([
      loadFacilityInvoices(ctx),
      loadInvoiceBalances(ctx).catch(() => [] as InvoiceBalance[]),
    ])
      .then(([invoiceRows, balanceRows]) => {
        if (cancelled) return;
        setInvoices(invoiceRows);
        setBalances(
          Object.fromEntries(balanceRows.map((row) => [row.invoiceId, row])),
        );
        setSelectedId((current) =>
          invoiceRows.some((row) => row.id === current)
            ? current
            : (invoiceRows[0]?.id ?? ""),
        );
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load invoices for printing.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ctx]);

  const selected =
    invoices.find((invoice) => invoice.id === selectedId) ?? null;
  const balance = selected ? balances[selected.id] : undefined;

  return (
    <Panel
      title="Patient invoices"
      subtitle="Review the services and items assigned to a patient, then print the invoice with its subtotal and total."
      action={
        selected ? (
          <button
            type="button"
            onClick={() => printDocument("invoice-print-area")}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 print:hidden"
          >
            <Printer className="size-4" /> Download PDF
          </button>
        ) : null
      }
    >
      {error && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading invoices…
        </p>
      ) : invoices.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No invoices to print"
          description="Issued patient invoices will appear here with their itemised services and totals."
        />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-end gap-3 print:hidden">
            <label className="w-full max-w-md text-xs font-medium text-muted-foreground">
              Invoice to print
              <select
                value={selectedId}
                onChange={(event) => setSelectedId(event.currentTarget.value)}
                className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {invoices.map((invoice) => (
                  <option key={invoice.id} value={invoice.id}>
                    {invoice.number} · {invoice.patient} ·{" "}
                    {money(invoice.amount)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {selected && (
            <InvoiceDocument
              invoice={{
                facilityName: ctx.facilityName ?? ctx.tenantName ?? "Hospital",
                number: selected.number,
                patient: selected.patient,
                demographics: selected.demographics,
                issuedAt: selected.issuedAt,
                status: selected.status,
                items: selected.items,
                grossAmount: selected.grossAmount,
                discountAmount: selected.discountAmount,
                taxAmount: selected.taxAmount,
                amount: selected.amount,
                ...(balance
                  ? {
                      paidAmount: balance.paidAmount,
                      outstanding: balance.outstanding,
                    }
                  : {}),
              }}
            />
          )}
        </>
      )}
    </Panel>
  );
}
