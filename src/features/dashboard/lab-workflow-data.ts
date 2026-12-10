import { supabase } from "@/integrations/supabase/client";
import type { StaffContext } from "./data";
import {
  buildPatientDemographics,
  type PatientDemographics,
} from "./patient-demographics";

export type LabReviewResult = {
  resultId: string;
  itemId: string;
  orderId: string;
  accession: string;
  test: string;
  patient: string;
  patientNumber: string;
  demographics: PatientDemographics;
  value: string;
  unit: string;
  referenceRange: string;
  critical: boolean;
  status: string;
  at: string;
  orderedAt: string | null;
  verifiedAt: string | null;
};

/**
 * Results the laboratory sent back for tests this doctor ordered. The database
 * only releases reports to the ordering doctor, so this list is that doctor's
 * own reports — preliminary ones await verification, verified ones are kept for
 * reference and download.
 */
export async function loadLabResultsForReview(
  ctx: StaffContext,
): Promise<LabReviewResult[]> {
  if (!ctx.employeeId || !ctx.tenantId) return [];

  // Only the doctor's own orders are read, so another clinician's reports are
  // never fetched into this page even before the row-level policy is applied.
  const { data: orders, error: orderError } = await supabase
    .from("lab_orders")
    .select("id, patient_id, ordered_by, ordered_at")
    .eq("tenant_id", ctx.tenantId)
    .eq("ordered_by", ctx.employeeId)
    .order("ordered_at", { ascending: false })
    .limit(100);
  if (orderError) {
    throw new Error(`Could not load your lab orders: ${orderError.message}`);
  }

  const myOrders = new Map(
    (orders ?? []).map((order) => [order.id, order] as const),
  );
  if (!myOrders.size) return [];

  const { data: items, error: itemError } = await supabase
    .from("lab_order_items")
    .select("id, lab_order_id, test_id, accession_number")
    .in("lab_order_id", [...myOrders.keys()]);
  if (itemError) {
    throw new Error(`Could not load the tested items: ${itemError.message}`);
  }
  const relevantItems = items ?? [];
  if (!relevantItems.length) return [];

  const { data: results, error } = await supabase
    .from("lab_results")
    .select(
      "id, lab_order_item_id, result_value, unit, reference_range, critical_flag, status, created_at, verified_at",
    )
    .eq("tenant_id", ctx.tenantId)
    .in(
      "lab_order_item_id",
      relevantItems.map((item) => item.id),
    )
    .in("status", ["preliminary", "verified"])
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    throw new Error(`Could not load results to verify: ${error.message}`);
  }
  if (!results?.length) return [];

  const testIds = [...new Set(relevantItems.map((item) => item.test_id))];
  const patientIds = [
    ...new Set(
      relevantItems
        .map((item) => myOrders.get(item.lab_order_id)?.patient_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const [testRes, patientRes] = await Promise.all([
    testIds.length
      ? supabase.from("lab_test_catalog").select("id, name").in("id", testIds)
      : Promise.resolve({ data: [], error: null }),
    patientIds.length
      ? supabase
          .from("patients")
          .select(
            "id, name, patient_number, date_of_birth, sex, address, ethnicity, health_identifier",
          )
          .in("id", patientIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (testRes.error) {
    throw new Error(`Could not load test names: ${testRes.error.message}`);
  }
  if (patientRes.error) {
    throw new Error(
      `Could not load patient names: ${patientRes.error.message}`,
    );
  }

  const tests = new Map(
    (testRes.data ?? []).map((test) => [test.id, test.name]),
  );
  const patients = new Map(
    (patientRes.data ?? []).map((patient) => [patient.id, patient]),
  );
  const itemsById = new Map(relevantItems.map((item) => [item.id, item]));

  return results.flatMap((result) => {
    const item = itemsById.get(result.lab_order_item_id);
    if (!item) return [];
    const order = myOrders.get(item.lab_order_id);
    if (!order) return [];
    const patient = patients.get(order.patient_id);
    return [
      {
        resultId: result.id,
        itemId: item.id,
        orderId: item.lab_order_id,
        accession: item.accession_number,
        test: tests.get(item.test_id) ?? "Lab test",
        patient: patient?.name ?? "Patient",
        patientNumber: patient?.patient_number ?? "No MRN",
        demographics: patient
          ? buildPatientDemographics({
              name: patient.name,
              gender: patient.sex,
              dateOfBirth: patient.date_of_birth,
              address: patient.address,
              ethnicity: patient.ethnicity,
              hospitalNumber: patient.patient_number,
              healthNumber: patient.health_identifier,
            })
          : buildPatientDemographics({ name: "Patient" }),
        value: result.result_value,
        unit: result.unit ?? "",
        referenceRange: result.reference_range ?? "",
        critical: Boolean(result.critical_flag),
        status: result.status,
        at: result.created_at,
        orderedAt: order.ordered_at,
        verifiedAt: result.verified_at,
      },
    ];
  });
}

export async function updateLabItemStatus(input: {
  itemId: string;
  status: string;
}): Promise<void> {
  const { error } = await supabase.rpc("update_lab_item_status", {
    _item_id: input.itemId,
    _status: input.status,
  });
  if (error) {
    throw new Error(`Could not update the test status: ${error.message}`);
  }
}

export async function recordLabResult(input: {
  itemId: string;
  value: string;
  unit?: string;
  referenceRange?: string;
  critical?: boolean;
}): Promise<void> {
  const { error } = await supabase.rpc("record_lab_result", {
    _item_id: input.itemId,
    _result_value: input.value,
    _unit: input.unit?.trim() || null,
    _reference_range: input.referenceRange?.trim() || null,
    _critical: input.critical ?? false,
  });
  if (error) {
    throw new Error(
      `Could not send the result to the doctor: ${error.message}`,
    );
  }
}

export async function verifyLabResult(resultId: string): Promise<void> {
  const { error } = await supabase.rpc("verify_lab_result", {
    _result_id: resultId,
  });
  if (error) {
    throw new Error(`Could not verify the result: ${error.message}`);
  }
}
