import { formatDate } from "./data";
import { StatusPill } from "./ui";

export type LabReportTestRow = {
  test: string;
  accession: string;
  value: string;
  unit: string;
  referenceRange: string;
  critical: boolean;
  status: string;
};

export type LabReportDocumentData = {
  id: string;
  facilityName: string;
  patient: string;
  patientNumber: string;
  orderedAt: string | null;
  resultedAt: string;
  verifiedAt: string | null;
  orderedBy: string;
  status: string;
  tests: LabReportTestRow[];
};

/**
 * The laboratory report a technician sends back for a doctor's order. One
 * document covers the whole order and lists every resulted test with its
 * accession, so the doctor previews and downloads a single report per order.
 */
export function LabReportDocument({
  report,
}: {
  report: LabReportDocumentData;
}) {
  return (
    <article
      id={report.id}
      className="rounded-xl border border-border bg-white p-5 text-foreground sm:p-7 print:rounded-none print:border-0 print:p-0"
    >
      <header className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-start">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Issued by
          </p>
          <p className="mt-1 font-display text-lg font-semibold text-foreground">
            {report.facilityName || "Hospital"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Department of Laboratory Medicine
          </p>
        </div>
        <div className="text-left sm:text-right">
          <p className="font-display text-base font-semibold tracking-wide text-foreground">
            LABORATORY REPORT
          </p>
          <p className="mt-1 text-sm font-medium text-foreground">
            {report.tests.length} {report.tests.length === 1 ? "test" : "tests"}{" "}
            resulted
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Resulted {formatDate(report.resultedAt)}
          </p>
        </div>
      </header>

      <div className="grid gap-4 py-4 sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Patient
          </p>
          <p className="mt-1 text-sm font-semibold text-foreground">
            {report.patient}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {report.patientNumber}
          </p>
        </div>
        <div className="sm:text-right">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Ordered by
          </p>
          <p className="mt-1 text-sm font-medium text-foreground">
            {report.orderedBy}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {report.orderedAt
              ? `Ordered ${formatDate(report.orderedAt)}`
              : "Order date not recorded"}
          </p>
        </div>
      </div>

      <div className="overflow-x-auto border-t border-border pt-4">
        <table className="w-full min-w-[560px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-y border-border text-[11px] uppercase tracking-wide text-muted-foreground">
              <th className="py-2 pr-3 font-semibold">Test</th>
              <th className="py-2 pr-3 font-semibold">Accession</th>
              <th className="py-2 pr-3 text-right font-semibold">Result</th>
              <th className="py-2 pr-3 text-right font-semibold">
                Reference range
              </th>
              <th className="py-2 pr-3 font-semibold">Flag</th>
              <th className="py-2 text-right font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {report.tests.map((test, index) => (
              <tr key={`${test.accession}-${index}`}>
                <td className="py-2.5 pr-3 text-foreground">{test.test}</td>
                <td className="py-2.5 pr-3 font-mono text-xs text-foreground">
                  {test.accession}
                </td>
                <td className="py-2.5 pr-3 text-right font-medium text-foreground">
                  {test.value}
                  {test.unit ? ` ${test.unit}` : ""}
                </td>
                <td className="py-2.5 pr-3 text-right text-foreground">
                  {test.referenceRange || "—"}
                </td>
                <td className="py-2.5 pr-3">
                  {test.critical ? (
                    <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200">
                      Critical
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Normal
                    </span>
                  )}
                </td>
                <td className="py-2.5 text-right">
                  <StatusPill status={test.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex flex-col justify-between gap-3 border-t border-border pt-4 text-xs text-muted-foreground sm:flex-row sm:items-center">
        <div>
          <p className="font-semibold uppercase tracking-wide">Report status</p>
          <div className="mt-1">
            <StatusPill status={report.status} />
          </div>
          {report.verifiedAt ? (
            <p className="mt-1">Verified {formatDate(report.verifiedAt)}</p>
          ) : (
            <p className="mt-1">Awaiting the ordering doctor’s verification</p>
          )}
        </div>
        <p className="max-w-xs text-[11px] leading-relaxed sm:text-right">
          Confidential clinical record. Released only to the doctor who ordered
          these tests.
        </p>
      </div>
    </article>
  );
}
