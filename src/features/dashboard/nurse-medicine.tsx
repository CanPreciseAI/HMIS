import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { AlertTriangle, Loader2, PackagePlus, Send } from "lucide-react";
import { toast } from "sonner";
import {
  createMedicineRequest,
  loadMedicineCatalog,
  loadMedicineCatalogStock,
  loadMedicineRequests,
  LOW_STOCK_THRESHOLD,
  type MedicineCatalogEntry,
  type MedicineCatalogStock,
  type MedicineRequestRow,
  type StaffContext,
} from "./data";
import { EmptyState, Panel, StatCard, StatusPill } from "./ui";

const fieldClass =
  "mt-1 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60";

function formatQuantity(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function approvalNote(row: MedicineRequestRow) {
  if (row.status === "pending") {
    return "Waiting for the hospital administrator to approve";
  }
  if (row.status === "approved") {
    return row.vendorOrderId
      ? `Approved · sent to ${row.vendorName ?? "the medicine vendor"}`
      : "Approved by the hospital administrator";
  }
  if (row.status === "declined")
    return "Declined by the hospital administrator";
  if (row.status === "fulfilled")
    return "Fulfilled — the medicine reached the pharmacy";
  return row.status;
}

/**
 * The nurse's medicine workspace: medicines that are running low, a request
 * form, and the approval state of every request this nurse raised.
 */
export function NurseMedicineSection({ ctx }: { ctx: StaffContext }) {
  const tenantId = ctx.tenantId ?? "";
  const [catalog, setCatalog] = useState<MedicineCatalogEntry[] | null>(null);
  const [stock, setStock] = useState<Map<string, MedicineCatalogStock>>(
    new Map(),
  );
  const [requests, setRequests] = useState<MedicineRequestRow[] | null>(null);
  const [error, setError] = useState("");
  const [medicineId, setMedicineId] = useState("");
  const [quantity, setQuantity] = useState(String(LOW_STOCK_THRESHOLD));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(async () => {
    setError("");
    if (!tenantId) {
      setCatalog([]);
      setStock(new Map());
      setRequests([]);
      setError("Your workspace is missing its hospital ID.");
      return;
    }
    try {
      const [entries, stockRows, requestRows] = await Promise.all([
        loadMedicineCatalog(tenantId, true),
        loadMedicineCatalogStock(tenantId),
        loadMedicineRequests(ctx),
      ]);
      setCatalog(entries);
      setStock(new Map(stockRows.map((row) => [row.medicine_id, row])));
      setRequests(requestRows);
      setMedicineId((current) => current || entries[0]?.id || "");
    } catch (cause) {
      setCatalog([]);
      setStock(new Map());
      setRequests([]);
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load medicines and stock for this hospital.",
      );
    }
  }, [ctx, tenantId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function availableFor(entry: MedicineCatalogEntry): number | null {
    const row = stock.get(entry.id);
    return row?.is_mapped ? Number(row.available_quantity) : null;
  }

  const lowStock = useMemo(() => {
    return (catalog ?? [])
      .map((entry) => {
        const row = stock.get(entry.id);
        return row?.is_mapped
          ? { entry, available: Number(row.available_quantity) }
          : null;
      })
      .filter(
        (row): row is { entry: MedicineCatalogEntry; available: number } =>
          row !== null && row.available <= LOW_STOCK_THRESHOLD,
      )
      .sort((a, b) => a.available - b.available);
  }, [catalog, stock]);

  const mine = useMemo(
    () =>
      (requests ?? []).filter((row) => row.requestedByUserId === ctx.userId),
    [requests, ctx.userId],
  );
  const awaitingApproval = mine.filter(
    (row) => row.status === "pending",
  ).length;

  function medicineLabel(entry: MedicineCatalogEntry) {
    const available = availableFor(entry);
    const stockLabel =
      available === null
        ? "stock not linked"
        : `${formatQuantity(Math.max(available, 0))} available`;
    return `${entry.name} · ${entry.strength} · ${stockLabel}`;
  }

  function startRequest(entry: MedicineCatalogEntry, available: number | null) {
    setMedicineId(entry.id);
    setQuantity(
      String(
        Math.max(
          1,
          Math.ceil(LOW_STOCK_THRESHOLD - Math.max(available ?? 0, 0)),
        ),
      ),
    );
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!medicineId) {
      toast.error("Choose the medicine you need.");
      return;
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error("Enter a quantity greater than zero.");
      return;
    }

    setSaving(true);
    try {
      await createMedicineRequest(ctx, medicineId, qty, note);
      setNote("");
      await refresh();
      toast.success(
        "Request sent — the hospital administrator needs to approve it",
      );
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : "Could not send the medicine request.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard
          icon={AlertTriangle}
          label="Medicines low on stock"
          value={catalog === null ? "—" : lowStock.length}
          hint={`At or below ${LOW_STOCK_THRESHOLD} available`}
          tone="amber"
        />
        <StatCard
          icon={PackagePlus}
          label="Awaiting admin approval"
          value={requests === null ? "—" : awaitingApproval}
          hint="Your requests with the administrator"
          tone="violet"
        />
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}

      <Panel
        title="Low stock medicines"
        subtitle="Request what the wards are about to run out of"
      >
        {catalog === null ? (
          <p className="text-sm text-muted-foreground" role="status">
            Checking medicine stock…
          </p>
        ) : lowStock.length === 0 ? (
          <EmptyState
            icon={AlertTriangle}
            title="Nothing running low"
            description={`No active medicine is at or below ${LOW_STOCK_THRESHOLD} available. You can still request any medicine below.`}
          />
        ) : (
          <ul className="divide-y divide-border">
            {lowStock.map(({ entry, available }) => (
              <li
                key={entry.id}
                className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {entry.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {entry.medicine_code} · {entry.strength} ·{" "}
                    {entry.dosage_form}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`text-sm font-semibold ${
                      available <= 0 ? "text-destructive" : "text-amber-600"
                    }`}
                  >
                    {formatQuantity(Math.max(available, 0))} available
                  </span>
                  <button
                    type="button"
                    onClick={() => startRequest(entry, available)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    <PackagePlus className="size-3.5" /> Request
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div ref={formRef}>
        <Panel
          title="Request medicine"
          subtitle="Your hospital administrator reviews and approves every request."
        >
          <form
            onSubmit={(event) => void submit(event)}
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
          >
            <label className="text-xs font-medium text-foreground sm:col-span-2">
              Medicine
              <select
                required
                value={medicineId}
                onChange={(event) => setMedicineId(event.currentTarget.value)}
                disabled={saving || !catalog?.length}
                className={fieldClass}
              >
                <option value="">
                  {catalog?.length
                    ? "Choose a medicine"
                    : "No medicines in the catalog"}
                </option>
                {(catalog ?? []).map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {medicineLabel(entry)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-foreground">
              Quantity
              <input
                type="number"
                min="1"
                step="1"
                required
                value={quantity}
                onChange={(event) => setQuantity(event.currentTarget.value)}
                disabled={saving}
                className={fieldClass}
              />
            </label>
            <label className="text-xs font-medium text-foreground">
              Note for the administrator (optional)
              <input
                value={note}
                onChange={(event) => setNote(event.currentTarget.value)}
                placeholder="e.g. ward 3 runs out tomorrow"
                disabled={saving}
                className={fieldClass}
              />
            </label>
            <div className="sm:col-span-2 xl:col-span-4">
              <button
                type="submit"
                disabled={saving || !catalog?.length}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
                {saving ? "Sending…" : "Send request for approval"}
              </button>
            </div>
          </form>
        </Panel>
      </div>

      <Panel
        title="Your requests"
        subtitle="Track what the administrator approved"
      >
        {requests === null ? (
          <p className="text-sm text-muted-foreground" role="status">
            Loading your requests…
          </p>
        ) : mine.length === 0 ? (
          <EmptyState
            icon={PackagePlus}
            title="No requests yet"
            description="Ask for a low-stock medicine above and follow its approval here."
          />
        ) : (
          <ul className="divide-y divide-border">
            {mine.map((row) => {
              const medicine = (catalog ?? []).find(
                (entry) => entry.id === row.medicineId,
              );
              return (
                <li
                  key={row.id}
                  className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {medicine
                        ? `${medicine.name} ${medicine.strength}`
                        : "Medicine no longer in the catalog"}{" "}
                      · {formatQuantity(row.quantity)}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {approvalNote(row)} ·{" "}
                      {new Date(row.createdAt).toLocaleDateString()}
                      {row.note ? ` · ${row.note}` : ""}
                    </p>
                  </div>
                  <StatusPill status={row.status} />
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
