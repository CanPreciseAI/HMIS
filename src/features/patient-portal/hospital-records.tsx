import { useEffect, useRef, useState, type FormEvent } from "react";
import { FileUp } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Panel } from "@/features/dashboard/ui";
import type { PatientHospitalRecord } from "./data";

const BUCKET = "patient-health-records";
const MAX_PDF_BYTES = 10 * 1024 * 1024;

const fieldClass =
  "mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60";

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

/**
 * Lets the patient archive a record they still hold from a hospital they were
 * treated at earlier. It is written with provided_by = 'patient', so the RLS
 * policies only accept it from the patient themselves, and the file goes into
 * the same private bucket as the rest of their health records.
 */
export function HospitalRecordUploadPanel({
  patientId,
  onSaved,
  editing = null,
  onCancelEdit,
}: {
  patientId: string;
  onSaved: () => Promise<void> | void;
  editing?: PatientHospitalRecord | null;
  onCancelEdit?: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [saving, setSaving] = useState(false);
  const [hospitalName, setHospitalName] = useState("");
  const [recordType, setRecordType] = useState("discharge_summary");
  const [recordedOn, setRecordedOn] = useState(todayInputValue);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [file, setFile] = useState<File | null>(null);

  // Bring the form in line with the record the patient chose to edit.
  useEffect(() => {
    if (!editing) return;
    setHospitalName(editing.hospitalName);
    setRecordType(editing.recordType);
    setRecordedOn(editing.recordedOn?.slice(0, 10) || todayInputValue());
    setTitle(editing.title);
    setNotes(editing.summary ?? "");
    setFile(null);
  }, [editing]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedHospital = hospitalName.trim();
    const trimmedTitle = title.trim();
    if (!trimmedHospital) {
      toast.error("Enter the name of the hospital.");
      return;
    }
    if (!trimmedTitle) {
      toast.error("Give this record a title.");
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
      let mimeType: string | null = null;
      let fileSize: number | null = null;

      if (file) {
        if (file.type && file.type !== "application/pdf") {
          throw new Error(
            "Choose a PDF file. Other formats are not supported.",
          );
        }
        if (file.size > MAX_PDF_BYTES) {
          throw new Error("Choose a PDF smaller than 10 MB.");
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
        mimeType = "application/pdf";
        fileSize = file.size;
      }

      if (editing) {
        const updates: {
          hospital_name: string;
          record_type: string;
          title: string;
          summary: string | null;
          recorded_on: string | null;
          file_path?: string;
          file_name?: string;
          mime_type?: string;
          file_size?: number;
        } = {
          hospital_name: trimmedHospital,
          record_type: recordType,
          title: trimmedTitle,
          summary: notes.trim() || null,
          recorded_on: recordedOn || null,
        };
        if (filePath) {
          updates.file_path = filePath;
          updates.file_name = fileName ?? "record.pdf";
          updates.mime_type = mimeType ?? "application/pdf";
          updates.file_size = fileSize ?? 0;
        }
        const { data: updated, error: updateError } = await supabase
          .from("patient_hospital_records")
          .update(updates)
          .eq("id", editing.id)
          .eq("provided_by", "patient")
          .select("id");
        if (updateError || !updated?.length) {
          if (uploadedPath) {
            await supabase.storage.from(BUCKET).remove([uploadedPath]);
          }
          throw new Error(
            updateError
              ? `Could not update that record: ${updateError.message}`
              : "That record can no longer be edited. Only records you added yourself can be changed.",
          );
        }
        if (
          uploadedPath &&
          editing.filePath &&
          editing.filePath !== uploadedPath
        ) {
          await supabase.storage.from(BUCKET).remove([editing.filePath]);
        }
      } else {
        const { error: insertError } = await supabase
          .from("patient_hospital_records")
          .insert({
            patient_id: patientId,
            hospital_name: trimmedHospital,
            record_type: recordType,
            title: trimmedTitle,
            summary: notes.trim() || null,
            recorded_on: recordedOn || null,
            provided_by: "patient",
            file_path: filePath,
            file_name: fileName,
            mime_type: mimeType,
            file_size: fileSize,
            created_by: user.id,
          });
        if (insertError) {
          if (uploadedPath) {
            await supabase.storage.from(BUCKET).remove([uploadedPath]);
          }
          throw new Error(`Could not save that record: ${insertError.message}`);
        }
      }

      formRef.current?.reset();
      setHospitalName("");
      setRecordType("discharge_summary");
      setRecordedOn(todayInputValue());
      setTitle("");
      setNotes("");
      setFile(null);
      if (editing) {
        toast.success("Record updated");
        onCancelEdit?.();
      } else {
        toast.success("Record added to your archive");
      }
      await onSaved();
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not save that hospital record.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel
      title={
        editing ? "Edit hospital record" : "Add a previous hospital record"
      }
      subtitle={
        editing
          ? "Only the records you added yourself can be changed. Records a hospital provided stay exactly as issued."
          : "Archive a discharge summary, report or prescription you still have from a hospital you visited before this one. It stays with you if you change hospitals again."
      }
    >
      <form
        ref={formRef}
        onSubmit={(event) => void save(event)}
        className="grid gap-3 sm:grid-cols-2"
      >
        <label className="text-xs font-medium text-foreground">
          Hospital name
          <input
            required
            value={hospitalName}
            onChange={(event) => setHospitalName(event.currentTarget.value)}
            placeholder="e.g. Ramaiah Medical Hospital"
            className={fieldClass}
            disabled={saving}
          />
        </label>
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
        <label className="text-xs font-medium text-foreground">
          Title
          <input
            required
            value={title}
            onChange={(event) => setTitle(event.currentTarget.value)}
            placeholder="e.g. Discharge summary after dengue"
            className={fieldClass}
            disabled={saving}
          />
        </label>
        <label className="text-xs font-medium text-foreground sm:col-span-2">
          Notes (optional)
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.currentTarget.value)}
            placeholder="Diagnosis, treatment or anything your care team should know"
            rows={2}
            maxLength={1000}
            className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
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
            className="mt-1 block w-full text-sm text-foreground file:mr-3 file:h-9 file:rounded-lg file:border-0 file:bg-secondary file:px-3 file:text-sm file:font-medium file:text-secondary-foreground"
          />
          <span className="mt-1 block text-[11px] font-normal text-muted-foreground">
            {editing
              ? "One PDF, up to 10 MB. Leave empty to keep the current file."
              : "One PDF, up to 10 MB. Leave empty to save the details without a file."}
          </span>
        </label>
        <div className="flex items-center gap-2 sm:col-span-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
          >
            <FileUp className="size-4" />
            {saving
              ? "Saving…"
              : editing
                ? "Save changes"
                : "Add to my archive"}
          </button>
          {editing ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                formRef.current?.reset();
                setHospitalName("");
                setRecordType("discharge_summary");
                setRecordedOn(todayInputValue());
                setTitle("");
                setNotes("");
                setFile(null);
                onCancelEdit?.();
              }}
              className="inline-flex h-9 items-center rounded-lg border border-input px-3 text-sm font-medium text-foreground transition hover:bg-accent disabled:opacity-60"
            >
              Cancel
            </button>
          ) : null}
        </div>
      </form>
    </Panel>
  );
}
