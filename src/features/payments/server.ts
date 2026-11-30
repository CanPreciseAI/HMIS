import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

const RAZORPAY_API = "https://api.razorpay.com/v1";

type RazorpayPaymentLink = {
  id: string;
  short_url: string;
  status: string;
  amount: number;
  amount_paid: number;
  currency: string;
  reference_id: string | null;
  notes?: Record<string, string> | null;
  payments?: { payment_id: string; status: string; amount: number }[] | null;
};

function razorpayHeaders() {
  const keyId = process.env["RAZORPAY_KEY_ID"]?.trim();
  const keySecret = process.env["RAZORPAY_KEY_SECRET"]?.trim();
  if (!keyId || !keySecret) {
    throw new Error(
      "Online payments are not enabled yet. Your hospital needs to add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the server environment.",
    );
  }
  return {
    "content-type": "application/json",
    authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
  };
}

async function razorpayRequest<T>(
  path: string,
  init?: { method: string; body: string },
): Promise<T> {
  const headers = razorpayHeaders();
  let response: Response;
  try {
    response = await fetch(`${RAZORPAY_API}${path}`, {
      method: init?.method ?? "GET",
      headers,
      body: init?.body ?? null,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (cause) {
    console.error("[Payments] Razorpay request failed", cause);
    throw new Error(
      "The payment gateway could not be reached. Check the connection and try again.",
    );
  }

  const text = await response.text();
  if (!response.ok) {
    console.error(
      `[Payments] Razorpay ${path} returned ${response.status}: ${text.slice(0, 500)}`,
    );
    let detail = "";
    try {
      const parsed = JSON.parse(text) as {
        error?: { description?: string; reason?: string };
      };
      detail = parsed.error?.description ?? parsed.error?.reason ?? "";
    } catch {
      detail = "";
    }
    throw new Error(
      detail
        ? `The payment gateway rejected the request: ${detail}`
        : "The payment gateway is temporarily unavailable. Please try again.",
    );
  }

  return JSON.parse(text) as T;
}

/** Supabase client scoped to the patient's own session, so RLS applies. */
function supabaseForToken(accessToken: string) {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) {
    throw new Error(
      "Missing Supabase configuration on the server. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.",
    );
  }
  return createClient<Database>(url, key, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: {
      storage: undefined,
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

const startSchema = z.object({
  invoiceId: z.string().uuid(),
  accessToken: z.string().min(20).max(4096),
  origin: z.string().url().max(300),
});

/**
 * Creates a Razorpay Payment Link for whatever is still due on one invoice.
 * The invoice is read with the patient's own token, so a patient can only pay
 * bills that belong to their linked record.
 */
export const startInvoicePayment = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => startSchema.parse(input))
  .handler(async ({ data }) => {
    const supabase = supabaseForToken(data.accessToken);
    const { data: invoice, error } = await supabase
      .from("invoices")
      .select("id, invoice_number, net_amount, status, patient_id")
      .eq("id", data.invoiceId)
      .maybeSingle();
    if (error) {
      throw new Error(`Could not load that invoice: ${error.message}`);
    }
    if (!invoice) {
      throw new Error("That invoice is not available in your account.");
    }
    if (invoice.status === "paid") {
      throw new Error("This invoice is already paid.");
    }
    if (!["issued", "partially_paid"].includes(invoice.status)) {
      throw new Error("This invoice cannot be paid online yet.");
    }

    const { data: allocations, error: allocationError } = await supabase
      .from("payment_allocations")
      .select("allocated_amount")
      .eq("invoice_id", invoice.id);
    if (allocationError) {
      throw new Error(
        `Could not check what is still due: ${allocationError.message}`,
      );
    }
    const paid = (allocations ?? []).reduce(
      (sum, row) => sum + Number(row.allocated_amount),
      0,
    );
    const outstanding = Number(invoice.net_amount) - paid;
    if (outstanding <= 0.0001) {
      throw new Error("Nothing is due on this invoice.");
    }

    const { data: patient } = await supabase
      .from("patients")
      .select("name")
      .eq("id", invoice.patient_id)
      .maybeSingle();

    const link = await razorpayRequest<RazorpayPaymentLink>("/payment_links", {
      method: "POST",
      body: JSON.stringify({
        amount: Math.round(outstanding * 100),
        currency: "INR",
        accept_partial: false,
        reference_id: invoice.invoice_number.slice(0, 40),
        description: `Invoice ${invoice.invoice_number}`.slice(0, 255),
        customer: { name: patient?.name ?? "Patient" },
        notify: { email: false, sms: false },
        reminder_enable: false,
        notes: { invoice_id: invoice.id },
        callback_url: `${data.origin.replace(/\/+$/, "")}/patient?section=payment-history`,
        callback_method: "get",
      }),
    });

    if (!link.short_url) {
      throw new Error("The payment gateway did not return a payment page.");
    }

    return { url: link.short_url, reference: link.id, amount: outstanding };
  });

const syncSchema = z.object({
  paymentLinkId: z.string().min(4).max(64),
  accessToken: z.string().min(20).max(4096),
});

/**
 * Confirms a payment after the gateway redirect, then records it on the bill
 * exactly as reception would: one payment row plus its allocation. Safe to call
 * repeatedly — the Razorpay payment id keeps it idempotent.
 */
export const syncInvoicePayment = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => syncSchema.parse(input))
  .handler(async ({ data }) => {
    const link = await razorpayRequest<RazorpayPaymentLink>(
      `/payment_links/${encodeURIComponent(data.paymentLinkId)}`,
    );

    if (link.status !== "paid" || Number(link.amount_paid) <= 0) {
      return { settled: false, status: link.status, amount: 0 };
    }

    const invoiceId = link.notes?.["invoice_id"];
    if (!invoiceId) {
      throw new Error("This payment is not linked to an invoice.");
    }

    // The payment must belong to an invoice the signed-in patient can see.
    const supabase = supabaseForToken(data.accessToken);
    const { data: visible, error: visibleError } = await supabase
      .from("invoices")
      .select("id")
      .eq("id", invoiceId)
      .maybeSingle();
    if (visibleError) {
      throw new Error(`Could not verify that invoice: ${visibleError.message}`);
    }
    if (!visible) {
      throw new Error("This payment does not belong to your account.");
    }

    const { supabaseAdmin } =
      await import("@/integrations/supabase/client.server");
    const { data: invoice, error: invoiceError } = await supabaseAdmin
      .from("invoices")
      .select("id, tenant_id, patient_id, invoice_number, net_amount, status")
      .eq("id", invoiceId)
      .maybeSingle();
    if (invoiceError || !invoice) {
      throw new Error(
        `Could not load that invoice: ${invoiceError?.message ?? "not found"}`,
      );
    }

    const paidToGateway = Number(link.amount_paid) / 100;
    const razorpayPayment =
      link.payments?.find((payment) => payment.status === "captured") ??
      link.payments?.[0];
    const reference = (
      razorpayPayment?.payment_id
        ? `RZP-${razorpayPayment.payment_id}`
        : `RZP-${link.id}`
    ).slice(0, 120);

    const { data: existing } = await supabaseAdmin
      .from("payments")
      .select("id")
      .eq("tenant_id", invoice.tenant_id)
      .eq("payment_reference", reference)
      .maybeSingle();

    let paymentId = existing?.id ?? "";
    if (!paymentId) {
      const { data: inserted, error: insertError } = await supabaseAdmin
        .from("payments")
        .insert({
          tenant_id: invoice.tenant_id,
          payment_reference: reference,
          patient_id: invoice.patient_id,
          method: "online",
          amount: paidToGateway,
          currency: "INR",
          status: "allocated",
          received_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (insertError || !inserted) {
        throw new Error(
          `Could not record the payment: ${insertError?.message ?? "unknown error"}`,
        );
      }
      paymentId = inserted.id;
    }

    const { data: existingAllocation } = await supabaseAdmin
      .from("payment_allocations")
      .select("id")
      .eq("payment_id", paymentId)
      .eq("invoice_id", invoice.id)
      .maybeSingle();

    if (!existingAllocation) {
      const { data: allocations } = await supabaseAdmin
        .from("payment_allocations")
        .select("allocated_amount")
        .eq("invoice_id", invoice.id);
      const alreadyPaid = (allocations ?? []).reduce(
        (sum, row) => sum + Number(row.allocated_amount),
        0,
      );
      const net = Number(invoice.net_amount);
      const amountToAllocate = Math.min(
        paidToGateway,
        Math.max(net - alreadyPaid, 0),
      );
      if (amountToAllocate > 0) {
        const { error: allocationError } = await supabaseAdmin
          .from("payment_allocations")
          .insert({
            payment_id: paymentId,
            invoice_id: invoice.id,
            allocated_amount: amountToAllocate,
          });
        if (allocationError) {
          throw new Error(
            `Could not apply the payment to your bill: ${allocationError.message}`,
          );
        }
      }
    }

    const { data: finalAllocations } = await supabaseAdmin
      .from("payment_allocations")
      .select("allocated_amount")
      .eq("invoice_id", invoice.id);
    const paid = (finalAllocations ?? []).reduce(
      (sum, row) => sum + Number(row.allocated_amount),
      0,
    );
    const status =
      paid >= Number(invoice.net_amount) - 0.0001 ? "paid" : "partially_paid";

    if (invoice.status !== status) {
      const { error: updateError } = await supabaseAdmin
        .from("invoices")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", invoice.id);
      if (updateError) {
        throw new Error(
          `Payment received, but the bill could not be updated: ${updateError.message}`,
        );
      }
    }

    return { settled: true, status, amount: paidToGateway };
  });
