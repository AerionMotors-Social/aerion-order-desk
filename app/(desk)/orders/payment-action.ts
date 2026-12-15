"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasAllowedEmailDomain } from "@/lib/supabase/config";
import { createSupabaseClient } from "@/lib/supabase/server";

const payment = z.object({
  order: z.uuid(),
  attempt: z.uuid(),
  kind: z.enum(["deposit", "balance", "refund"]),
  amount: z.string().regex(/^[1-9]\d{0,17}$/),
  date: z.iso.date(),
});

const extensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/pdf": "pdf",
};

export async function recordPayment(_state: string | null, form: FormData) {
  const values = payment.safeParse({
    order: form.get("order"),
    attempt: form.get("attempt"),
    kind: form.get("kind"),
    amount: form.get("amount"),
    date: form.get("date"),
  });
  if (!values.success)
    return "Choose an order, payment type, whole rupiah amount and valid date.";

  const { order, kind, amount, date, attempt } = values.data;
  const proof = form.get("proof");
  const client = await createSupabaseClient();
  const user = await client?.auth.getUser();
  if (!client || !user?.data.user) return "Sign in again to record a payment.";
  if (
    user.data.user.app_metadata.provider !== "google" ||
    !hasAllowedEmailDomain(
      user.data.user.email,
      process.env.ALLOWED_EMAIL_DOMAIN,
    )
  ) {
    return "Sign in with your Aerion Motors Google account.";
  }

  const profile = await client.from("profiles").select("role").maybeSingle();
  if (profile.data?.role !== "admin" && profile.data?.role !== "sales") {
    return "Your role cannot record payments.";
  }

  let path: string | undefined;
  const bucket = client.storage.from("payment-proofs");
  if (proof instanceof File && proof.size > 0) {
    const extension = extensions[proof.type];
    if (!extension || proof.size > 3 * 1024 * 1024) {
      return "Choose a JPG, PNG or PDF proof no larger than 3 MB.";
    }
    path = `${order}/${attempt}.${extension}`;
    const upload = await bucket.upload(path, proof, {
      contentType: proof.type,
    });
    if (upload.error) {
      // A retry may find the proof from its previous attempt.
      const existing = await bucket.info(path);
      if (existing.error) return "Payment proof could not be uploaded.";
    }
  }

  const result = await client.rpc("record_order_payment", {
    target_order: order,
    payment_id: attempt,
    payment_kind: kind,
    amount,
    payment_time: `${date}T00:00:00+07:00`,
    proof_path: path ?? null,
  });
  if (result.error) {
    if (path) await bucket.remove([path]);
    return "Payment could not be recorded. Check the order and try again.";
  }

  revalidatePath("/");
  revalidatePath("/orders");
  revalidatePath(`/orders/${order}`);
  return "Payment recorded.";
}
