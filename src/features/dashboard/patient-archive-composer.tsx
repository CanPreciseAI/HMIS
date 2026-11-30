import { useEffect, useRef, useState, type FormEvent } from "react";
import { Archive, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const BUCKET = "patient-health-records";
const MAX_PDF_BYTES = 10 * 1024 * 1024;

const fieldClass =
  "mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60";

const RECORD_TYPES = [
  { value: "discharge_summary", label: "Discharge summary" },
  { value: "diagnosis", label: "Diagnosis" },
  { value: "lab_report", label: "Laboratory report" },
  { value: "imaging", label: "Scan or imaging" },
  { value: "prescription", label: "Prescription" },
  { value: "admission", label: "Admission record" },
  { value: "vaccination", label: "Vaccination" },
  { value: "other", label: "Other" },
];

function todayInputValue() {
  return new Date().toISOString().slice(0, 10);
}

export type ArchivePrefill = {
  recordType: string;
  title: string;
  /** Date of the encounter the suggestion came from, as YYYY-MM-DD. */
  recordedOn: string | null;
  summary: string;
};

/**
 * Files a record into the patient's cross-hospital archive on behalf of the
 * current hospital, typically at discharge. The row is written with
 * provided_by = 'hospital', which the archive insert policy accepts only from
 * a member of the tenant on the patient record, so the hospital on the row is
 * always the clinician's own.
 */
export function PatientArchiveComposer({
  patientId,
  tenantId,
  hospitalName,
  onSaved,
  prefill = null,
}: {
  patientId: string;
  tenantId: string | null;
  hospitalName: string;
  onSaved: () => Promise<void> | void;
  prefill?: ArchivePrefill | null;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [recordType, setRecordType] = useState(
    prefill?.recordType ?? "discharge_summary",
  );
  const [recordedOn, setRecordedOn] = useState(
    prefill?.recordedOn ?? todayInputValue(),
  );
  const [title, setTitle] = useState(prefill?.title ?? "");
  const [notes, setNotes] = useState(prefill?.summary ?? "");
  const [file, setFile] = useState<File | null>(null);

  // The history loads with the panel, but a refresh can replace it: follow the
  // new latest encounter unless the clinician has already started editing.
  const prefillType = prefill?.recordType;
  const prefillTitle = prefill?.title;
  const prefillSummary = prefill?.summary;
  const prefillDate = prefill?.recordedOn;
  useEffect(() => {
    if (!prefillType) return;
    setRecordType(prefillType);
    setTitle(prefillTitle ?? "");
    setNotes(prefillSummary ?? "");
    setRecordedOn(prefillDate ?? todayInputValue());
  }, [prefillType, prefillTitle, prefillSummary, prefillDate]);

  if (!tenantId) return null;

  function reset() {
    formRef.current?.reset();
    setRecordType(prefill?.recordType ?? "discharge_summary");
    setRecordedOn(prefill?.recordedOn ?? todayInputValue());
    setTitle(prefill?.title ?? "");
    setNotes(prefill?.summary ?? "");
    setFile(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      toast.error("Give this archived record a title.");
      return;
    }

    setSaving(true);
    let uploadedPath: string | null = null;
    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("Your session expired. Please sign in again.");

      let filePath: string | null = null;
      let fileName: string | null = null;
      let fileSize: number | null = null;

      if (file) {
        if (file.type && file.type !== "application/pdf") {
          throw new Error("Attach a PDF. Other formats are not supported.");
        }
        if (file.size > MAX_PDF_BYTES) {
          throw new Error("Attach a PDF smaller than 10 MB.");
        }
        const safeName =
          file.name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-80) ||
          "record.pdf";
        filePath = `${patientId}/archives/${crypto.randomUUID()}-${safeName}`;
        const { error: uploadError } = await supabase.storage
          .from(BUCKET)
          .upload(filePath, file, {
            contentType: "application/pdf",
            upsert: false,
          });
        if (uploadError) {
          throw new Error(`Could not upload that PDF: ${uploadError.message}`);
        }
        uploadedPath = filePath;
        fileName = file.name;
        fileSize = file.size;
      }

      const { error: insertError } = await supabase
        .from("patient_hospital_records")
        .insert({
          patient_id: patientId,
          hospital_tenant_id: tenantId,
          hospital_name: hospitalName,
          record_type: recordType,
          title: trimmedTitle,
          summary: notes.trim() || null,
          recorded_on: recordedOn || null,
          provided_by: "hospital",
          file_path: filePath,
          file_name: fileName,
          mime_type: filePath ? "application/pdf" : null,
          file_size: fileSize,
          created_by: user.id,
        });
      if (insertError) {
        if (uploadedPath) {
          await supabase.storage.from(BUCKET).remove([uploadedPath]);
        }
        throw new Error(`Could not file that record: ${insertError.message}`);
      }

      reset();
      setOpen(false);
      toast.success("Record filed to the patient's archive");
      await onSaved();
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not file that hospital record.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mb-3 rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">
            File a record to this patient&apos;s archive
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Saved under {hospitalName}. The patient keeps it when they move to
            another hospital.
            {prefill ? " Prefilled from the latest visit and diagnosis." : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-input px-2.5 text-xs font-medium text-foreground transition hover:bg-accent"
        >
          <Archive className="size-3.5" />
          {open ? "Close" : "Add record"}
        </button>
      </div>

      {open && (
        <form
          ref={formRef}
          onSubmit={(event) => void save(event)}
          className="grid gap-3 border-t border-border px-3 py-3 sm:grid-cols-2"
        >
          <label className="text-xs font-medium text-foreground">
            Record type
            <select
              value={recordType}
              onChange={(event) => setRecordType(event.currentTarget.value)}
              className={fieldClass}
              disabled={saving}
            >
              {RECORD_TYPES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-foreground">
            Date of the record
            <input
              type="date"
              required
              max={todayInputValue()}
              value={recordedOn}
              onChange={(event) => setRecordedOn(event.currentTarget.value)}
              className={fieldClass}
              disabled={saving}
            />
          </label>
          {prefill ? (
            <p className="rounded-lg bg-secondary/60 px-2.5 py-1.5 text-[11px] text-muted-foreground sm:col-span-2">
              Review the prefilled details from the latest encounter and
              diagnosis, then attach the PDF.
            </p>
          ) : null}
          <label className="text-xs font-medium text-foreground sm:col-span-2">
            Title
            <input
              required
              value={title}
              onChange={(event) => setTitle(event.currentTarget.value)}
              placeholder="e.g. Discharge summary - acute pancreatitis"
              className={fieldClass}
              disabled={saving}
            />
          </label>
          <label className="text-xs font-medium text-foreground sm:col-span-2">
            Summary (optional)
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.currentTarget.value)}
              placeholder="Diagnosis, treatment given and advice at discharge"
              rows={2}
              maxLength={1000}
              className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
              disabled={saving}
            />
          </label>
          <label className="text-xs font-medium text-foreground sm:col-span-2">
            PDF (optional)
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(event) =>
                setFile(event.currentTarget.files?.[0] ?? null)
              }
              disabled={saving}
              className="mt-1 block w-full text-xs text-foreground file:mr-3 file:h-8 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:text-xs file:font-medium file:text-secondary-foreground"
            />
            <span className="mt-1 block text-[11px] font-normal text-muted-foreground">
              One PDF, up to 10 MB. Leave empty to archive the details without a
              file.
            </span>
          </label>
          <div className="flex items-center gap-2 sm:col-span-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Archive className="size-3.5" />
              )}
              {saving ? "Filing…" : "File to archive"}
            </button>
            <button
              type="button"
              onClick={() => {
                reset();
                setOpen(false);
              }}
              disabled={saving}
              className="inline-flex h-8 items-center rounded-lg border border-input px-3 text-xs font-medium text-foreground transition hover:bg-accent disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
