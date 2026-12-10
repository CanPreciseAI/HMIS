import { useCallback, useEffect, useRef, useState } from "react";
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import { z } from "zod";
import {
  Activity,
  Archive,
  CalendarDays,
  CreditCard,
  FileText,
  FlaskConical,
  HeartPulse,
  History,
  LayoutDashboard,
  Loader2,
  LogOut,
  Pencil,
  Pill,
  Printer,
  ReceiptText,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import logo from "@/assets/canprecise-logo-DKiSxahp.png";
import {
  loadPatientPortalData,
  type PatientHospitalRecord,
  type PatientPortalData,
} from "@/features/patient-portal/data";
import { ErrorBlock, LoadingBlock } from "@/features/dashboard/doctor";
import {
  Avatar,
  EmptyState,
  Panel,
  StatCard,
  StatusPill,
} from "@/features/dashboard/ui";
import { ArogyaBot } from "@/features/arogya-bot/arogya-bot";
import { PatientHealthDocumentsPanel } from "@/features/patient-portal/health-documents";
import { HospitalRecordUploadPanel } from "@/features/patient-portal/hospital-records";
import { getPatientHealthDocumentUrl } from "@/features/dashboard/health-records-data";
import { InvoiceDocument } from "@/features/dashboard/invoice-document";
import { buildPatientDemographics } from "@/features/dashboard/patient-demographics";
import { PatientDemographicsBlock } from "@/features/dashboard/patient-demographics-block";
import { PdfViewer } from "@/features/dashboard/pdf-viewer";
import { PrescriptionDocument } from "@/features/dashboard/prescription-document";
import { printDocument } from "@/features/dashboard/print-document";
import {
  startInvoicePayment,
  syncInvoicePayment,
} from "@/features/payments/server";

function portalDemographics(
  patient:
    | {
        name: string;
        number: string;
        dateOfBirth: string;
        sex: string;
        address: string | null;
        ethnicity: string | null;
        healthIdentifier: string | null;
      }
    | undefined,
  fallbackName: string,
) {
  if (!patient) return buildPatientDemographics({ name: fallbackName });
  return buildPatientDemographics({
    name: patient.name,
    gender: patient.sex,
    dateOfBirth: patient.dateOfBirth,
    address: patient.address,
    ethnicity: patient.ethnicity,
    hospitalNumber: patient.number,
    healthNumber: patient.healthIdentifier,
  });
}

function PatientDemographicsPanel({
  patient,
  fallbackName,
}: {
  patient: Parameters<typeof portalDemographics>[0];
  fallbackName: string;
}) {
  return (
    <Panel
      title="Patient demographics"
      subtitle="Your details as held on your hospital record."
    >
      <PatientDemographicsBlock
        demographics={portalDemographics(patient, fallbackName)}
        showHeading={false}
      />
    </Panel>
  );
}

const SECTIONS = [
  {
    id: "overview",
    label: "Overview",
    icon: LayoutDashboard,
    title: "Overview",
    subtitle: "Your upcoming care, medicines and account at a glance.",
  },
  {
    id: "appointments",
    label: "Appointments",
    icon: CalendarDays,
    title: "Appointments",
    subtitle: "Everything reception has booked with your care team.",
  },
  {
    id: "health-records",
    label: "Health records",
    icon: HeartPulse,
    title: "Health records",
    subtitle:
      "Conditions, allergies, recent observations and reports uploaded by your care team.",
  },
  {
    id: "test-results",
    label: "Test results",
    icon: FlaskConical,
    title: "Test results",
    subtitle: "Laboratory results your care team has verified and released.",
  },
  {
    id: "prescriptions",
    label: "Prescriptions",
    icon: Pill,
    title: "Prescriptions",
    subtitle: "Active medicines and the instructions from your visits.",
  },
  {
    id: "visits",
    label: "Visits",
    icon: Stethoscope,
    title: "Visits and admissions",
    subtitle: "Your recent consultations and hospital stays.",
  },
  {
    id: "hospital-records",
    label: "Hospital records",
    icon: Archive,
    title: "Hospital records",
    subtitle:
      "Records archived by every hospital that has treated you, filed under the hospital name.",
  },
  {
    id: "billing",
    label: "Billing",
    icon: CreditCard,
    title: "Billing",
    subtitle:
      "Invoices issued for your care. Pay an open bill online and print the document.",
  },
  {
    id: "payment-history",
    label: "Payment history",
    icon: ReceiptText,
    title: "Payment history",
    subtitle:
      "Every payment made towards your bills, online or at the hospital.",
  },
] as const;

type PatientSectionId = (typeof SECTIONS)[number]["id"];

const SECTION_IDS = SECTIONS.map((item) => item.id) as [
  PatientSectionId,
  ...PatientSectionId[],
];

const inr = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

function money(value: number) {
  return inr.format(Number.isFinite(value) ? value : 0);
}

const RECORD_TYPE_LABELS: Record<string, string> = {
  discharge_summary: "Discharge summary",
  diagnosis: "Diagnosis",
  lab_report: "Laboratory report",
  imaging: "Scan or imaging",
  prescription: "Prescription",
  admission: "Admission record",
  vaccination: "Vaccination",
  other: "Record",
};

function recordTypeLabel(recordType: string) {
  return RECORD_TYPE_LABELS[recordType] ?? "Record";
}

function paymentMethodLabel(method: string) {
  const value = method.trim().toLowerCase();
  if (!value) return "Payment";
  if (value === "online" || value === "razorpay") return "Online payment";
  if (value === "upi") return "UPI";
  if (value === "card") return "Card";
  if (value === "cash") return "Cash at hospital";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export const Route = createFileRoute("/patient")({
  ssr: false,
  validateSearch: z.object({
    section: z.enum(SECTION_IDS).optional(),
    // Razorpay appends its payment link id when it redirects back here.
    payment_link: z.string().optional(),
  }),
  beforeLoad: async () => {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) {
      throw redirect({ to: "/patient-auth" });
    }

    const { data: patient, error: patientError } = await supabase
      .from("patient_profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle();
    if (patientError) throw patientError;
    if (patient) {
      return { fullName: patient.full_name, email: user.email ?? "" };
    }

    const { data: staff, error: staffError } = await supabase
      .from("user_roles")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (staffError) throw staffError;
    if (staff) throw redirect({ to: "/dashboard" });

    throw redirect({ to: "/patient-auth" });
  },
  component: PatientPortal,
});

function PatientPortal() {
  const { fullName, email } = Route.useRouteContext();
  const { section: rawSection, payment_link: paymentLink } = Route.useSearch();
  const section: PatientSectionId = rawSection ?? "overview";
  const activeSection =
    SECTIONS.find((item) => item.id === section) ?? SECTIONS[0];
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<PatientPortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [invoiceId, setInvoiceId] = useState("");
  const [payingId, setPayingId] = useState("");
  const [editingRecord, setEditingRecord] =
    useState<PatientHospitalRecord | null>(null);
  const [removingRecordId, setRemovingRecordId] = useState("");
  // Record id → the file path that could not be restored, so a newly attached
  // PDF (a different path) is never hidden behind the stale marker.
  const [unavailableFiles, setUnavailableFiles] = useState<Map<string, string>>(
    new Map(),
  );

  const fetchData = useCallback(async () => {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError) throw userError;
    if (!user) throw new Error("Your session expired. Please sign in again.");
    return loadPatientPortalData(user.id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchData()
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load your patient record.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchData]);

  // The gateway redirects back with its payment link id. Confirm the payment,
  // record it on the bill and show the history.
  const syncedLink = useRef<string | null>(null);
  useEffect(() => {
    if (!paymentLink || syncedLink.current === paymentLink) return;
    syncedLink.current = paymentLink;
    let cancelled = false;
    void (async () => {
      try {
        const { data: session, error: sessionError } =
          await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session.session) {
          throw new Error("Your session expired. Please sign in again.");
        }
        const result = await syncInvoicePayment({
          data: {
            paymentLinkId: paymentLink,
            accessToken: session.session.access_token,
          },
        });
        if (cancelled) return;
        if (result.settled) {
          toast.success(`Payment received · ${money(result.amount)}`);
        } else if (result.status !== "paid") {
          toast.message("Payment was not completed. You can try again.");
        }
        const refreshed = await fetchData();
        if (!cancelled) {
          setData(refreshed);
          setError(null);
        }
      } catch (cause) {
        if (!cancelled) {
          toast.error(
            cause instanceof Error
              ? cause.message
              : "Could not confirm the payment.",
          );
        }
      } finally {
        if (!cancelled) {
          await navigate({
            to: "/patient",
            search: { section: "payment-history" },
            replace: true,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
      if (syncedLink.current === paymentLink) syncedLink.current = null;
    };
  }, [paymentLink, fetchData, navigate]);

  async function openRecordFile(filePath: string) {
    try {
      const url = await getPatientHealthDocumentUrl(filePath);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Could not open that file.",
      );
    }
  }

  /**
   * Puts a deleted archive PDF back after the row delete failed, or, when that
   * is not possible, stops the row pointing at a file that no longer exists.
   */
  async function recoverRemovedArchiveFile(
    record: PatientHospitalRecord,
    cachedFile: Blob | null,
  ): Promise<"restored" | "gone" | "cleared" | "unavailable"> {
    const { data: current, error: lookupError } = await supabase
      .from("patient_hospital_records")
      .select("id")
      .eq("id", record.id)
      .maybeSingle();
    if (lookupError) return "unavailable";
    if (!current) return "gone";

    if (cachedFile && record.filePath) {
      const { error: restoreError } = await supabase.storage
        .from("patient-health-records")
        .upload(record.filePath, cachedFile, {
          contentType: "application/pdf",
          upsert: true,
        });
      if (!restoreError) return "restored";
    }

    // The PDF cannot be recovered. Keep the record, but clear the attachment
    // fields so it does not advertise a file that is gone; the patient can
    // re-attach one by editing the record.
    const { error: clearError } = await supabase
      .from("patient_hospital_records")
      .update({
        file_path: null,
        file_name: null,
        mime_type: null,
        file_size: null,
      })
      .eq("id", record.id)
      .eq("provided_by", "patient");
    return clearError ? "unavailable" : "cleared";
  }

  async function removeHospitalRecord(record: PatientHospitalRecord) {
    if (
      !window.confirm(
        `Remove "${record.title}" from your archive? This cannot be undone.`,
      )
    ) {
      return;
    }
    setRemovingRecordId(record.id);
    let cachedFile: Blob | null = null;
    let fileRemoved = false;
    try {
      if (record.filePath) {
        // Keep a copy before deleting: the storage policy needs the row to
        // still exist, so the file goes first, and if the row delete then
        // fails the attachment can be put back instead of leaving a dead link.
        const { data: blob, error: downloadError } = await supabase.storage
          .from("patient-health-records")
          .download(record.filePath);
        if (downloadError && !/not found/i.test(downloadError.message)) {
          throw new Error(
            `Could not read the attached PDF: ${downloadError.message}. Nothing was removed — try again.`,
          );
        }
        cachedFile = blob ?? null;

        const { error: fileError } = await supabase.storage
          .from("patient-health-records")
          .remove([record.filePath]);
        if (fileError && !/not found/i.test(fileError.message)) {
          throw new Error(
            `Could not remove the attached PDF: ${fileError.message}. The record was kept.`,
          );
        }
        fileRemoved = true;
      }

      const { data: deleted, error: deleteError } = await supabase
        .from("patient_hospital_records")
        .delete()
        .eq("id", record.id)
        .eq("provided_by", "patient")
        .select("id");
      if (deleteError) {
        throw new Error(`Could not remove that record: ${deleteError.message}`);
      }
      if (!deleted?.length) {
        throw new Error(
          "That record cannot be removed. Only records you added yourself can be deleted.",
        );
      }
      if (editingRecord?.id === record.id) setEditingRecord(null);
      setUnavailableFiles((current) => {
        const next = new Map(current);
        next.delete(record.id);
        return next;
      });
      toast.success("Record removed from your archive");
      const refreshed = await fetchData();
      setData(refreshed);
      setError(null);
    } catch (cause) {
      if (fileRemoved) {
        const outcome = await recoverRemovedArchiveFile(record, cachedFile);
        if (outcome === "restored") {
          toast.error(
            "Could not remove that record, so its attached PDF was restored. Nothing was lost — try again.",
          );
        } else if (outcome === "gone") {
          toast.success("Record removed from your archive");
        } else if (outcome === "cleared") {
          toast.error(
            "Could not remove that record, and its PDF could not be restored. The record is still here without the file — edit it to attach the PDF again.",
          );
        } else {
          setUnavailableFiles((current) =>
            new Map(current).set(record.id, record.filePath ?? ""),
          );
          toast.error(
            "Could not remove that record, and its PDF could not be restored. Edit the record to attach the file again.",
          );
        }
        try {
          const refreshed = await fetchData();
          setData(refreshed);
          setError(null);
        } catch {
          // The row stays on screen; the message says what the patient can do.
        }
        return;
      }
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not remove that record.",
      );
    } finally {
      setRemovingRecordId("");
    }
  }

  function startEditingRecord(record: PatientHospitalRecord) {
    setEditingRecord(record);
    window.requestAnimationFrame(() => {
      document
        .getElementById("hospital-record-form")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  async function handlePayInvoice(invoiceToPay: string) {
    setPayingId(invoiceToPay);
    try {
      const { data: session, error: sessionError } =
        await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session.session) {
        throw new Error("Your session expired. Please sign in again.");
      }
      const result = await startInvoicePayment({
        data: {
          invoiceId: invoiceToPay,
          accessToken: session.session.access_token,
          origin: window.location.origin,
        },
      });
      window.location.assign(result.url);
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Could not start the payment.",
      );
      setPayingId("");
    }
  }

  async function handleSignOut() {
    setBusy(true);
    const { error } = await supabase.auth.signOut();
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    await navigate({ to: "/patient-auth" });
  }

  const upcomingAppointments = (data?.appointments ?? []).filter(
    (row) =>
      row.scheduledAt >= new Date().toISOString() &&
      ["scheduled", "checked_in"].includes(row.status),
  );

  // Small per-section counts so the patient can see what is waiting on them.
  const counts: Partial<Record<PatientSectionId, number>> = data
    ? {
        appointments: upcomingAppointments.length,
        "health-records": data.diagnoses.length + data.allergies.length,
        "test-results": data.labResults.length,
        prescriptions: data.prescriptions.length,
        visits: data.visits.length,
        billing: data.invoices.filter((row) => row.status !== "paid").length,
        "payment-history": data.payments.length,
        "hospital-records": data.hospitalRecords.length,
      }
    : {};
  const today = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const selectedInvoice =
    data?.invoices.find((row) => row.id === invoiceId) ??
    data?.invoices[0] ??
    null;
  const openInvoices = (data?.invoices ?? []).filter(
    (row) => row.outstanding > 0,
  );
  const primaryPatient = data?.patients[0] ?? null;
  const hospitalRecordGroups = new Map<
    string,
    PatientPortalData["hospitalRecords"]
  >();
  for (const record of data?.hospitalRecords ?? []) {
    const group = hospitalRecordGroups.get(record.hospitalName) ?? [];
    group.push(record);
    hospitalRecordGroups.set(record.hospitalName, group);
  }
  // Prescription lines share a prescription id; group them so the patient gets
  // one PDF per prescription instead of one per medicine.
  const prescriptionGroups = new Map<
    string,
    PatientPortalData["prescriptions"]
  >();
  for (const item of data?.prescriptions ?? []) {
    const group = prescriptionGroups.get(item.prescriptionId) ?? [];
    group.push(item);
    prescriptionGroups.set(item.prescriptionId, group);
  }

  return (
    <div className="min-h-screen bg-[oklch(0.975_0.01_185)]">
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-[252px] shrink-0 flex-col border-r border-border bg-card lg:flex">
          <div className="flex items-center justify-center px-5 py-4">
            <Link to="/">
              <img
                src={logo}
                alt="CanPreciseAI"
                width={154}
                height={83}
                className="h-10 w-auto shrink-0 object-contain"
              />
            </Link>
          </div>

          <div className="mx-4 rounded-xl bg-secondary/70 px-3 py-2.5">
            <p className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Portal
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-secondary-foreground">
              {data?.patientName ?? fullName}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {email || "Patient account"}
            </p>
          </div>

          <nav
            aria-label="Patient portal sections"
            className="mt-5 flex-1 space-y-0.5 px-3"
          >
            {SECTIONS.map((item) => {
              const active = item.id === section;
              return (
                <Link
                  key={item.id}
                  to="/patient"
                  search={{ section: item.id }}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground ${
                    active
                      ? "bg-secondary font-semibold text-primary shadow-sm"
                      : ""
                  }`}
                >
                  <item.icon className="size-4 shrink-0" aria-hidden="true" />
                  {item.label}
                  {counts[item.id] ? (
                    <span
                      className={`ml-auto inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                        item.id === "billing"
                          ? "bg-amber-500/15 text-amber-700"
                          : "bg-muted text-muted-foreground"
                      }`}
                      aria-label={`${counts[item.id]} ${item.label.toLowerCase()}`}
                    >
                      {counts[item.id]}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>

          <div className="m-3 rounded-xl border border-border p-3">
            <div className="flex items-center gap-2.5">
              <Avatar name={data?.patientName ?? fullName} />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">
                  {data?.patientName ?? fullName}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {email || "Patient account"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={busy}
              className="mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-input text-xs font-medium text-foreground transition hover:bg-accent disabled:opacity-60"
            >
              <LogOut className="size-3.5" /> Sign out
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-border bg-card/85 backdrop-blur">
            <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
              <div className="flex items-center gap-2.5">
                <Link to="/" className="lg:hidden">
                  <img
                    src={logo}
                    alt="CanPreciseAI"
                    width={154}
                    height={83}
                    className="h-9 w-auto shrink-0 object-contain"
                  />
                </Link>
                <div>
                  <p className="font-display text-sm font-semibold leading-none text-foreground">
                    Patient portal
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {data?.patients.length
                      ? `${data.patients.length} linked record${data.patients.length === 1 ? "" : "s"}`
                      : "CanPreciseAI"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="hidden items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-[11px] font-medium text-muted-foreground sm:inline-flex">
                  <ShieldCheck className="size-3.5 text-primary" /> {today}
                </span>
                <Avatar name={data?.patientName ?? fullName} />
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={busy}
                  aria-label="Sign out"
                  className="grid size-8 place-items-center rounded-lg border border-input text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:opacity-60 lg:hidden"
                >
                  <LogOut className="size-4" />
                </button>
              </div>
            </div>
          </header>

          <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-6xl">
              <nav
                aria-label="Patient portal sections"
                className="mb-4 flex gap-2 overflow-x-auto pb-1 lg:hidden"
              >
                {SECTIONS.map((item) => {
                  const active = item.id === section;
                  return (
                    <Link
                      key={item.id}
                      to="/patient"
                      search={{ section: item.id }}
                      aria-current={active ? "page" : undefined}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-input px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? "border-transparent bg-secondary font-semibold text-primary"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground"
                      }`}
                    >
                      <item.icon className="size-3.5" aria-hidden="true" />
                      {item.label}
                      {counts[item.id] ? (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            item.id === "billing"
                              ? "bg-amber-500/15 text-amber-700"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {counts[item.id]}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </nav>

              {section === "overview" ? (
                <section className="rounded-3xl border border-border bg-card p-6 shadow-sm sm:p-8">
                  <span className="grid size-12 place-items-center rounded-2xl bg-secondary text-secondary-foreground">
                    <UserRound className="size-6" />
                  </span>
                  <p className="mt-7 text-sm font-medium text-primary">
                    Patient portal
                  </p>
                  <h1 className="mt-2 font-display text-3xl font-semibold text-foreground sm:text-4xl">
                    Welcome, {data?.patientName ?? fullName}
                  </h1>
                  <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
                    Your account is {email ? `connected to ${email}` : "active"}
                    . Use the menu to view your appointments, records, results,
                    prescriptions and bills.
                  </p>
                  {data?.patients.length ? (
                    <div className="mt-5 flex flex-wrap gap-2">
                      {data.patients.map((patient) => (
                        <span
                          key={patient.id}
                          className="rounded-full bg-secondary px-3 py-1.5 text-xs font-medium text-secondary-foreground"
                        >
                          {patient.name} · {patient.number}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </section>
              ) : (
                <div>
                  <h1 className="font-display text-2xl font-semibold text-foreground sm:text-3xl">
                    {activeSection.title}
                  </h1>
                  <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                    {activeSection.subtitle}
                  </p>
                </div>
              )}

              <div className="mt-6">
                {loading && <LoadingBlock />}
                {error && <ErrorBlock message={error} />}
                {data?.accessPending && (
                  <Panel
                    title="Your registration is waiting for reception approval"
                    subtitle="Your account is secure. Reception must approve your registration and link your patient record before your dashboard opens."
                  >
                    <EmptyState
                      icon={HeartPulse}
                      title="Waiting for reception approval"
                      description="Please visit the reception desk with your ID. Your dashboard will appear here as soon as they approve your account."
                    />
                  </Panel>
                )}
                {data && !data.accessPending && (
                  <>
                    {section === "overview" && (
                      <>
                        <PatientDemographicsPanel
                          patient={data.patients[0]}
                          fallbackName={data.patientName}
                        />

                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                          <StatCard
                            icon={CalendarDays}
                            label="Upcoming appointments"
                            value={upcomingAppointments.length}
                            hint="Scheduled or checked in"
                          />
                          <StatCard
                            icon={FileText}
                            label="Recent visits"
                            value={data.visits.length}
                            hint="Visits and admissions"
                            tone="blue"
                          />
                          <StatCard
                            icon={Pill}
                            label="Active medicines"
                            value={data.prescriptions.length}
                            hint="Current prescriptions"
                            tone="violet"
                          />
                          <StatCard
                            icon={CreditCard}
                            label="Open invoices"
                            value={
                              data.invoices.filter(
                                (row) => row.status !== "paid",
                              ).length
                            }
                            hint="Issued or partly paid"
                            tone="amber"
                          />
                        </div>

                        <div className="mt-5 grid gap-5 lg:grid-cols-2">
                          <Panel
                            title="Next appointments"
                            subtitle="Your upcoming scheduled visits"
                          >
                            {upcomingAppointments.length ? (
                              <ul className="divide-y divide-border">
                                {upcomingAppointments.slice(0, 3).map((row) => (
                                  <li
                                    key={row.id}
                                    className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-sm font-medium text-foreground">
                                        {new Date(
                                          row.scheduledAt,
                                        ).toLocaleString()}
                                      </p>
                                      <p className="mt-1 text-xs text-muted-foreground">
                                        {row.doctor}
                                        {row.department
                                          ? ` · ${row.department}`
                                          : ""}
                                      </p>
                                    </div>
                                    <StatusPill status={row.status} />
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <EmptyState
                                icon={CalendarDays}
                                title="No upcoming appointments"
                                description="Appointments booked by reception will appear here."
                              />
                            )}
                          </Panel>

                          <Panel
                            title="Active medicines"
                            subtitle="What you are taking right now"
                          >
                            {data.prescriptions.length ? (
                              <ul className="divide-y divide-border">
                                {data.prescriptions.slice(0, 4).map((row) => (
                                  <li
                                    key={row.id}
                                    className="py-3 first:pt-0 last:pb-0"
                                  >
                                    <p className="text-sm font-semibold text-foreground">
                                      {row.medicine} {row.strength}
                                    </p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {row.dose} · {row.frequency}
                                    </p>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <EmptyState
                                icon={Pill}
                                title="No active prescriptions"
                                description="Current prescriptions from your visits will appear here."
                              />
                            )}
                          </Panel>
                        </div>
                      </>
                    )}

                    {section === "appointments" && (
                      <Panel
                        title="Appointments"
                        subtitle="Your latest scheduled visits"
                      >
                        {data.appointments.length ? (
                          <ul className="divide-y divide-border">
                            {data.appointments.map((row) => (
                              <li
                                key={row.id}
                                className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                              >
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-foreground">
                                    {new Date(row.scheduledAt).toLocaleString()}
                                  </p>
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    {row.doctor}
                                    {row.department
                                      ? ` · ${row.department}`
                                      : ""}
                                  </p>
                                  <p className="mt-0.5 text-xs text-muted-foreground">
                                    {row.reason ?? "Consultation"}
                                    {row.location ? ` · ${row.location}` : ""}
                                  </p>
                                </div>
                                <StatusPill status={row.status} />
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <EmptyState
                            icon={CalendarDays}
                            title="No appointments yet"
                            description="Appointments linked to your verified patient record will appear here."
                          />
                        )}
                      </Panel>
                    )}

                    {section === "health-records" && (
                      <div className="space-y-5">
                        <PatientDemographicsPanel
                          patient={data.patients[0]}
                          fallbackName={data.patientName}
                        />

                        <Panel
                          title="Conditions"
                          subtitle={`${data.diagnoses.length} condition${
                            data.diagnoses.length === 1 ? "" : "s"
                          } recorded in your patient record`}
                          action={
                            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                              <HeartPulse
                                className="size-4"
                                aria-hidden="true"
                              />
                            </span>
                          }
                        >
                          {data.diagnoses.length === 0 ? (
                            <EmptyState
                              icon={HeartPulse}
                              title="No conditions recorded"
                              description="Conditions diagnosed by your care team will be listed here."
                            />
                          ) : (
                            <ul className="divide-y divide-border">
                              {data.diagnoses.map((row) => (
                                <li
                                  key={row.id}
                                  className="py-3 first:pt-0 last:pb-0"
                                >
                                  <p className="text-sm font-semibold text-foreground">
                                    {row.description ?? row.code}
                                  </p>
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    {row.code} · {row.type.replaceAll("_", " ")}{" "}
                                    ·{" "}
                                    {new Date(
                                      row.createdAt,
                                    ).toLocaleDateString()}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          )}
                        </Panel>

                        <Panel
                          title="Allergies"
                          subtitle={`${data.allergies.length} recorded allerg${
                            data.allergies.length === 1 ? "y" : "ies"
                          }`}
                          action={
                            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                              <ShieldAlert
                                className="size-4"
                                aria-hidden="true"
                              />
                            </span>
                          }
                        >
                          {data.allergies.length === 0 ? (
                            <EmptyState
                              icon={ShieldAlert}
                              title="No allergies recorded"
                              description="Allergies and reactions noted by your care team will be listed here."
                            />
                          ) : (
                            <ul className="divide-y divide-border">
                              {data.allergies.map((row) => (
                                <li
                                  key={row.id}
                                  className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                                >
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-foreground">
                                      {row.substance}
                                    </p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {row.reaction}
                                    </p>
                                  </div>
                                  <span className="shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200 ring-inset">
                                    {row.severity}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </Panel>

                        <Panel
                          title="Recent observations"
                          subtitle={
                            data.observations.length > 0
                              ? `${Math.min(
                                  data.observations.length,
                                  5,
                                )} most recent measurement${
                                  Math.min(data.observations.length, 5) === 1
                                    ? ""
                                    : "s"
                                }`
                              : "Measurements recorded by your care team"
                          }
                          action={
                            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                              <Activity className="size-4" aria-hidden="true" />
                            </span>
                          }
                        >
                          {data.observations.length === 0 ? (
                            <EmptyState
                              icon={Activity}
                              title="No observations yet"
                              description="Measurements recorded by your care team will appear here."
                            />
                          ) : (
                            <ul className="divide-y divide-border">
                              {data.observations.slice(0, 5).map((row) => (
                                <li
                                  key={row.id}
                                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                                >
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium capitalize text-foreground">
                                      {row.name.replace(/[_-]+/g, " ")}
                                    </p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {new Date(
                                        row.observedAt,
                                      ).toLocaleDateString()}
                                    </p>
                                  </div>
                                  <span className="shrink-0 text-sm font-semibold text-foreground">
                                    {row.value} {row.unit}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </Panel>

                        {data.patients[0] && (
                          <PatientHealthDocumentsPanel
                            patientId={data.patients[0].id}
                            tenantId={data.patients[0].tenantId}
                          />
                        )}
                      </div>
                    )}

                    {section === "test-results" && (
                      <Panel
                        title="Test results"
                        subtitle="Released laboratory results from your care team"
                      >
                        {data.labResults.length === 0 ? (
                          <EmptyState
                            icon={FileText}
                            title="No results available"
                            description="Verified lab results will appear here when released."
                          />
                        ) : (
                          <div className="divide-y divide-border">
                            {data.labResults.map((row) => (
                              <div
                                key={row.id}
                                className="flex items-center justify-between gap-3 py-3 first:pt-0"
                              >
                                <div>
                                  <p className="text-sm font-medium text-foreground">
                                    {row.test}
                                  </p>
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    Reference range: {row.referenceRange}
                                  </p>
                                </div>
                                <span className="text-sm font-semibold text-foreground">
                                  {row.value} {row.unit}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </Panel>
                    )}

                    {section === "prescriptions" && (
                      <Panel
                        title="Prescriptions"
                        subtitle="Active medicines, their instructions and a PDF copy of each prescription."
                      >
                        {data.prescriptions.length ? (
                          <ul className="space-y-3">
                            {[...prescriptionGroups.entries()].map(
                              ([prescriptionId, items]) => {
                                const first = items[0];
                                if (!first) return null;
                                const patient =
                                  data.patients[0]?.name ?? data.patientName;
                                return (
                                  <li
                                    key={prescriptionId}
                                    className="rounded-xl border border-border bg-muted/20 p-4"
                                  >
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                      <div className="min-w-0">
                                        <p className="text-sm font-semibold text-foreground">
                                          {first.createdAt
                                            ? `Prescribed ${new Date(
                                                first.createdAt,
                                              ).toLocaleDateString()}`
                                            : "Prescription"}
                                        </p>
                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                          {items.length} medicine
                                          {items.length === 1 ? "" : "s"} ·{" "}
                                          {first.status}
                                        </p>
                                      </div>
                                      <PdfViewer
                                        label="View prescription PDF"
                                        title={`Prescription · ${patient}`}
                                        description="Your prescription, exactly as your care team issued it."
                                        documentId={`prescription-print-area-${prescriptionId}`}
                                      >
                                        <PrescriptionDocument
                                          id={`prescription-print-area-${prescriptionId}`}
                                          prescription={{
                                            facilityName: data.hospitalName,
                                            patient,
                                            patientNumber:
                                              data.patients[0]?.number ?? null,
                                            demographics: portalDemographics(
                                              data.patients[0],
                                              patient,
                                            ),
                                            prescribedAt:
                                              first.createdAt || null,
                                            status: first.status,
                                            items: items.map((item) => ({
                                              medicine:
                                                `${item.medicine} ${item.strength}`.trim(),
                                              dose: item.dose,
                                              route: item.route,
                                              frequency: item.frequency,
                                              duration: item.duration,
                                            })),
                                          }}
                                        />
                                      </PdfViewer>
                                    </div>

                                    <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-card">
                                      {items.map((row) => (
                                        <li
                                          key={row.id}
                                          className="px-3 py-2.5"
                                        >
                                          <p className="text-sm font-semibold text-foreground">
                                            {row.medicine} {row.strength}
                                          </p>
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            {row.dose} · {row.route} ·{" "}
                                            {row.frequency} · {row.duration}
                                          </p>
                                        </li>
                                      ))}
                                    </ul>
                                  </li>
                                );
                              },
                            )}
                          </ul>
                        ) : (
                          <EmptyState
                            icon={Pill}
                            title="No active prescriptions"
                            description="Current prescriptions from your visits will appear here."
                          />
                        )}
                      </Panel>
                    )}

                    {section === "visits" && (
                      <Panel
                        title="Visits and admissions"
                        subtitle="Your recent care history"
                      >
                        {data.visits.length ? (
                          <ul className="divide-y divide-border">
                            {data.visits.map((row) => (
                              <li
                                key={row.id}
                                className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                              >
                                <div>
                                  <p className="text-sm font-medium capitalize text-foreground">
                                    {row.type.replace(/[_-]+/g, " ")}
                                  </p>
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    {new Date(
                                      row.startedAt,
                                    ).toLocaleDateString()}
                                  </p>
                                </div>
                                <StatusPill status={row.status} />
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <EmptyState
                            icon={FileText}
                            title="No visits on file"
                            description="Your visits and admissions will appear here."
                          />
                        )}
                      </Panel>
                    )}

                    {section === "billing" && (
                      <div className="space-y-5">
                        <Panel
                          title="Invoice"
                          subtitle={`Issued by ${data.hospitalName} · the same bill reception prints, with every service and amount.`}
                          action={
                            selectedInvoice ? (
                              <div className="flex shrink-0 items-center gap-2 print:hidden">
                                {selectedInvoice.outstanding > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handlePayInvoice(selectedInvoice.id)
                                    }
                                    disabled={payingId === selectedInvoice.id}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
                                  >
                                    {payingId === selectedInvoice.id ? (
                                      <Loader2 className="size-4 animate-spin" />
                                    ) : (
                                      <CreditCard className="size-4" />
                                    )}
                                    Pay {money(selectedInvoice.outstanding)}
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() =>
                                    printDocument("invoice-print-area")
                                  }
                                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-input px-3 text-sm font-semibold text-foreground transition hover:bg-accent"
                                >
                                  <Printer className="size-4" /> Download PDF
                                </button>
                              </div>
                            ) : null
                          }
                        >
                          {data.invoices.length === 0 ? (
                            <EmptyState
                              icon={CreditCard}
                              title="No invoices yet"
                              description="Invoices issued for your linked patient record will appear here."
                            />
                          ) : (
                            <div className="divide-y divide-border">
                              {data.invoices.map((row) => (
                                <div
                                  key={row.id}
                                  className="flex items-center justify-between gap-3 py-3 first:pt-0"
                                >
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium text-foreground">
                                      Invoice {row.number}
                                    </p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {row.issuedAt
                                        ? new Date(
                                            row.issuedAt,
                                          ).toLocaleDateString()
                                        : "Issued date unavailable"}{" "}
                                      · {row.status}
                                      {row.outstanding > 0
                                        ? ` · ${money(row.outstanding)} still due`
                                        : ""}
                                    </p>
                                    {data.invoiceItems.some(
                                      (item) => item.invoiceId === row.id,
                                    ) && (
                                      <p className="mt-1 text-xs text-muted-foreground">
                                        {data.invoiceItems
                                          .filter(
                                            (item) => item.invoiceId === row.id,
                                          )
                                          .map(
                                            (item) =>
                                              `${item.description} × ${item.quantity}`,
                                          )
                                          .join(" · ")}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-3">
                                    <span className="text-sm font-semibold text-foreground">
                                      {money(row.amount)}
                                    </span>
                                    {row.outstanding > 0 ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handlePayInvoice(row.id)
                                        }
                                        disabled={payingId === row.id}
                                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-primary/30 bg-secondary px-2.5 text-xs font-semibold text-primary transition hover:bg-primary hover:text-primary-foreground disabled:opacity-60 print:hidden"
                                      >
                                        {payingId === row.id ? (
                                          <Loader2 className="size-3.5 animate-spin" />
                                        ) : (
                                          <CreditCard className="size-3.5" />
                                        )}
                                        {payingId === row.id
                                          ? "Opening"
                                          : "Pay now"}
                                      </button>
                                    ) : null}
                                    <StatusPill status={row.status} />
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          {selectedInvoice && (
                            <div className="mt-5 space-y-4">
                              <label className="block w-full max-w-md text-xs font-medium text-muted-foreground print:hidden">
                                Invoice to view
                                <select
                                  value={selectedInvoice.id}
                                  onChange={(event) =>
                                    setInvoiceId(event.currentTarget.value)
                                  }
                                  className="mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                >
                                  {data.invoices.map((row) => (
                                    <option key={row.id} value={row.id}>
                                      {row.number} · {row.status} ·{" "}
                                      {new Intl.NumberFormat(undefined, {
                                        style: "currency",
                                        currency: "INR",
                                        maximumFractionDigits: 0,
                                      }).format(row.amount)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <InvoiceDocument
                                invoice={{
                                  facilityName: data.hospitalName,
                                  number: selectedInvoice.number,
                                  patient:
                                    data.patients[0]?.name ?? data.patientName,
                                  demographics: portalDemographics(
                                    data.patients[0],
                                    data.patientName,
                                  ),
                                  issuedAt: selectedInvoice.issuedAt,
                                  status: selectedInvoice.status,
                                  items: data.invoiceItems
                                    .filter(
                                      (item) =>
                                        item.invoiceId === selectedInvoice.id,
                                    )
                                    .map((item) => ({
                                      description: item.description,
                                      quantity: item.quantity,
                                      unitPrice: item.unitPrice,
                                      lineTotal: item.amount,
                                    })),
                                  grossAmount: selectedInvoice.grossAmount,
                                  discountAmount:
                                    selectedInvoice.discountAmount,
                                  taxAmount: selectedInvoice.taxAmount,
                                  amount: selectedInvoice.amount,
                                  paidAmount: selectedInvoice.paidAmount,
                                  outstanding: selectedInvoice.outstanding,
                                }}
                              />
                            </div>
                          )}
                        </Panel>

                        <Panel
                          title="Payments"
                          subtitle="Payments recorded by your hospital"
                        >
                          {data.payments.length === 0 ? (
                            <EmptyState
                              icon={CreditCard}
                              title="No payments yet"
                              description="Payments associated with your patient record will appear here."
                            />
                          ) : (
                            <div className="divide-y divide-border">
                              {data.payments.map((row) => (
                                <div
                                  key={row.id}
                                  className="flex items-center justify-between gap-3 py-3 last:pb-0"
                                >
                                  <div>
                                    <p className="text-sm font-medium text-foreground">
                                      Payment {row.reference}
                                    </p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {row.receivedAt
                                        ? new Date(
                                            row.receivedAt,
                                          ).toLocaleDateString()
                                        : "Date unavailable"}{" "}
                                      · {row.status}
                                    </p>
                                  </div>
                                  <span className="text-sm font-semibold text-foreground">
                                    {new Intl.NumberFormat(undefined, {
                                      style: "currency",
                                      currency: row.currency || "INR",
                                      maximumFractionDigits: 0,
                                    }).format(row.amount)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </Panel>
                      </div>
                    )}

                    {section === "hospital-records" && (
                      <div className="space-y-5">
                        <PatientDemographicsPanel
                          patient={data.patients[0]}
                          fallbackName={data.patientName}
                        />

                        <div id="hospital-record-form">
                          {primaryPatient ? (
                            <HospitalRecordUploadPanel
                              patientId={primaryPatient.id}
                              editing={editingRecord}
                              onCancelEdit={() => setEditingRecord(null)}
                              onSaved={async () => {
                                const refreshed = await fetchData();
                                setData(refreshed);
                                setError(null);
                              }}
                            />
                          ) : null}
                        </div>

                        {data.hospitalRecords.length === 0 ? (
                          <Panel
                            title="Hospital records"
                            subtitle="Records archived for you by earlier hospitals, filed under the hospital that issued them."
                          >
                            <EmptyState
                              icon={Archive}
                              title="No records from other hospitals yet"
                              description="Records you add above, or that a hospital archives for you, appear here and follow you to your next hospital."
                            />
                          </Panel>
                        ) : (
                          [...hospitalRecordGroups.entries()].map(
                            ([hospitalName, rows]) => (
                              <Panel
                                key={hospitalName}
                                title={hospitalName}
                                subtitle={`${rows.length} record${
                                  rows.length === 1 ? "" : "s"
                                } archived for you`}
                                action={
                                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                                    <Archive
                                      className="size-4"
                                      aria-hidden="true"
                                    />
                                  </span>
                                }
                              >
                                <ul className="divide-y divide-border">
                                  {rows.map((row) => {
                                    const filePath = row.filePath;
                                    return (
                                      <li
                                        key={row.id}
                                        className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                                      >
                                        <div className="min-w-0">
                                          <p className="text-sm font-semibold text-foreground">
                                            {row.title}
                                          </p>
                                          <p className="mt-1 text-xs text-muted-foreground">
                                            {recordTypeLabel(row.recordType)}
                                            {row.recordedOn
                                              ? ` · ${new Date(
                                                  row.recordedOn,
                                                ).toLocaleDateString()}`
                                              : ""}{" "}
                                            ·{" "}
                                            {row.providedBy === "patient"
                                              ? "Added by you"
                                              : "Provided by the hospital"}
                                          </p>
                                          {row.summary ? (
                                            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                                              {row.summary}
                                            </p>
                                          ) : null}
                                          {row.fileName ? (
                                            <p className="mt-1 text-[11px] text-muted-foreground">
                                              {row.fileName}
                                            </p>
                                          ) : null}
                                        </div>
                                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                                          {filePath &&
                                          unavailableFiles.get(row.id) ===
                                            filePath ? (
                                            <span
                                              title="This PDF could not be restored. Edit the record to attach a new file."
                                              className="inline-flex h-8 items-center rounded-lg border border-dashed border-destructive/40 px-2.5 text-xs font-medium text-destructive"
                                            >
                                              File unavailable
                                            </span>
                                          ) : filePath ? (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void openRecordFile(filePath)
                                              }
                                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input px-2.5 text-xs font-medium text-foreground transition hover:bg-accent"
                                            >
                                              <FileText className="size-3.5" />
                                              Open file
                                            </button>
                                          ) : null}
                                          {row.providedBy === "patient" ? (
                                            <>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  startEditingRecord(row)
                                                }
                                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input px-2.5 text-xs font-medium text-foreground transition hover:bg-accent"
                                              >
                                                <Pencil className="size-3.5" />
                                                Edit
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  void removeHospitalRecord(row)
                                                }
                                                disabled={
                                                  removingRecordId === row.id
                                                }
                                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-destructive/40 px-2.5 text-xs font-medium text-destructive transition hover:bg-destructive/10 disabled:opacity-60"
                                              >
                                                <Trash2 className="size-3.5" />
                                                Remove
                                              </button>
                                            </>
                                          ) : null}
                                        </div>
                                      </li>
                                    );
                                  })}
                                </ul>
                              </Panel>
                            ),
                          )
                        )}

                        <Panel
                          title="Who can see these records"
                          subtitle="Records follow the patient, not the hospital."
                        >
                          <ul className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                            <li>
                              You can always open every record from every
                              hospital you have been treated at.
                            </li>
                            <li>
                              Your current hospital can see them, so your care
                              continues without repeating tests.
                            </li>
                            <li>
                              A hospital you have left can no longer open this
                              archive once your record moves to your new
                              hospital.
                            </li>
                          </ul>
                        </Panel>
                      </div>
                    )}

                    {section === "payment-history" && (
                      <div className="space-y-5">
                        <Panel
                          title="Payment history"
                          subtitle="Every payment recorded for your bills, with the invoice it settled."
                        >
                          {data.payments.length === 0 ? (
                            <EmptyState
                              icon={History}
                              title="No payments yet"
                              description="Payments made online or at the hospital will appear here."
                            />
                          ) : (
                            <div className="divide-y divide-border">
                              {data.payments.map((row) => (
                                <div
                                  key={row.id}
                                  className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                                >
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium text-foreground">
                                      {row.reference}
                                    </p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {row.receivedAt
                                        ? new Date(
                                            row.receivedAt,
                                          ).toLocaleString()
                                        : "Date unavailable"}{" "}
                                      · {paymentMethodLabel(row.method)}
                                    </p>
                                    {row.invoices.length ? (
                                      <p className="mt-1 text-xs text-muted-foreground">
                                        Invoice {row.invoices.join(", ")}
                                      </p>
                                    ) : null}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-3">
                                    <span className="text-sm font-semibold text-foreground">
                                      {money(row.amount)}
                                    </span>
                                    <StatusPill status={row.status} />
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </Panel>

                        {openInvoices.length ? (
                          <Panel
                            title="Bills to pay"
                            subtitle="Pay online with card, UPI or netbanking. Your hospital receives the payment straight away."
                          >
                            <div className="divide-y divide-border">
                              {openInvoices.map((row) => (
                                <div
                                  key={row.id}
                                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                                >
                                  <div className="min-w-0">
                                    <p className="text-sm font-medium text-foreground">
                                      Invoice {row.number}
                                    </p>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {money(row.paidAmount)} of{" "}
                                      {money(row.amount)} paid ·{" "}
                                      {money(row.outstanding)} due
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handlePayInvoice(row.id)
                                    }
                                    disabled={payingId === row.id}
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
                                  >
                                    {payingId === row.id ? (
                                      <Loader2 className="size-4 animate-spin" />
                                    ) : (
                                      <CreditCard className="size-4" />
                                    )}
                                    Pay now
                                  </button>
                                </div>
                              ))}
                            </div>
                          </Panel>
                        ) : null}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </main>
        </div>
      </div>
      <ArogyaBot patientData={data} />
    </div>
  );
}
