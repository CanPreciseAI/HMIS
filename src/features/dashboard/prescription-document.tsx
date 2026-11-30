import { formatDate } from "./data";
import { StatusPill } from "./ui";

export type PrescriptionDocumentItem = {
  medicine: string;
  dose: string;
  route: string;
  frequency: string;
  duration: string;
  quantity?: number | null;
};

export type PrescriptionDocumentData = {
  facilityName: string;
  facilityAddress?: string | null;
  number?: string | null;
  patient: string;
  patientNumber?: string | null;
  prescribedAt: string | null;
  status?: string | null;
  prescriberName?: string | null;
  prescriberDepartment?: string | null;
  prescriberSpecialization?: string | null;
  prescriberCode?: string | null;
  items: PrescriptionDocumentItem[];
};

function prescriberDetails(prescription: PrescriptionDocumentData) {
  return [
    prescription.prescriberName,
    prescription.prescriberDepartment,
    prescription.prescriberSpecialization,
    prescription.prescriberCode ? `ID ${prescription.prescriberCode}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The printable prescription. The patient portal, the doctor's prescription
 * history and the pharmacy queue all render this component, so the document an
 * actor downloads is identical to the one the hospital prints.
 */
export function PrescriptionDocument({
  prescription,
  id = "prescription-print-area",
}: {
  prescription: PrescriptionDocumentData;
  id?: string;
}) {
  const prescriber = prescriberDetails(prescription);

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
            {prescription.facilityName || "Hospital"}
          </p>
          {prescription.facilityAddress ? (
            <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
              {prescription.facilityAddress}
            </p>
          ) : null}
          <p className="mt-1 text-xs text-muted-foreground">
            Patient prescription
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="font-display text-base font-semibold tracking-wide text-foreground">
            PRESCRIPTION
          </p>
          <p className="mt-1 text-sm font-medium text-foreground">
            {prescription.number ?? "Medicines and directions"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {prescription.prescribedAt
              ? `Prescribed ${formatDate(prescription.prescribedAt)}`
              : "Date unavailable"}
          </p>
        </div>
      </header>

      <div className="flex flex-col justify-between gap-4 py-4 sm:flex-row">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Prescribed to
          </p>
          <p className="mt-1 text-sm font-semibold text-foreground">
            {prescription.patient}
          </p>
          {prescription.patientNumber ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {prescription.patientNumber}
            </p>
          ) : null}
        </div>
        {prescription.status ? (
          <div className="sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Status
            </p>
            <div className="mt-1">
              <StatusPill status={prescription.status} />
            </div>
          </div>
        ) : null}
      </div>

      {prescriber ? (
        <div className="border-t border-border py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Prescribed by
          </p>
          <p className="mt-1 text-sm font-medium text-foreground">
            {prescriber}
          </p>
        </div>
      ) : null}

      <div className="border-t border-border pt-4">
        <div className="mb-2 flex items-end justify-between gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Medicines and directions
          </p>
          <p className="text-[11px] text-muted-foreground">
            {prescription.items.length}{" "}
            {prescription.items.length === 1 ? "medicine" : "medicines"}
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-y border-border text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="py-2 pr-3 font-semibold">Medicine</th>
              <th className="py-2 pr-3 font-semibold">Dose</th>
              <th className="py-2 pr-3 font-semibold">Route</th>
              <th className="py-2 pr-3 font-semibold">Frequency</th>
              <th className="py-2 pr-3 font-semibold">Duration</th>
              <th className="py-2 text-right font-semibold">Qty</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {prescription.items.length ? (
              prescription.items.map((item, index) => (
                <tr
                  key={`${prescription.number ?? prescription.patient}-${index}`}
                >
                  <td className="py-2.5 pr-3 font-medium text-foreground">
                    {item.medicine}
                  </td>
                  <td className="py-2.5 pr-3 text-foreground">{item.dose}</td>
                  <td className="py-2.5 pr-3 text-foreground">{item.route}</td>
                  <td className="py-2.5 pr-3 text-foreground">
                    {item.frequency}
                  </td>
                  <td className="py-2.5 pr-3 text-foreground">
                    {item.duration}
                  </td>
                  <td className="py-2.5 text-right text-foreground">
                    {item.quantity === null || item.quantity === undefined
                      ? "—"
                      : Number(item.quantity).toLocaleString(undefined, {
                          maximumFractionDigits: 2,
                        })}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="py-3 text-sm text-muted-foreground">
                  No medicines recorded on this prescription.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-6 border-t border-border pt-3 text-[11px] text-muted-foreground">
        This prescription was issued by{" "}
        {prescription.facilityName || "the hospital"}. Take the medicines
        exactly as directed by the prescriber. Please keep this prescription for
        your records.
      </p>
    </article>
  );
}
