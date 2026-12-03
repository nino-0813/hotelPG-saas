import { createHash } from "node:crypto";
import { retrieveStripeCheckoutSessionForRefund } from "@/lib/stripe/stripe-api";
import { createServiceRoleSupabase } from "@/lib/supabase/service-role";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers });
}

export async function POST(request: Request) {
  const input = await request.json().catch(() => null);
  const sessionId = input?.sessionId;
  const prefix = process.env.VERCEL_ENV === "production" ? /^cs_live_/ : /^cs_(live|test)_/;
  if (typeof sessionId !== "string" || !prefix.test(sessionId) ||
      !/^cs_(live|test)_[A-Za-z0-9]{12,240}$/.test(sessionId)) {
    return new Response(null, { status: 400, headers });
  }

  try {
    const { data, error } = await createServiceRoleSupabase()
      .from("reservations").select("id")
      .eq("stripe_session_id", sessionId).eq("source", "stripe_web")
      .eq("payment_method", "online").eq("status", "confirmed").maybeSingle();
    if (error) return new Response(null, { status: 503, headers });
    // The guest can return before Stripe's webhook finishes saving the reservation.
    if (!data) return new Response(null, { status: 202, headers });
    const session = await retrieveStripeCheckoutSessionForRefund(sessionId);
    if (session.payment_status !== "paid" || session.currency !== "jpy" ||
        session.amount_total === null || session.amount_total <= 0) {
      return new Response(null, { status: 202, headers });
    }
    const transactionId = createHash("sha256").update("hotelpg:booking:" + data.id).digest("hex").slice(0, 32);
    return Response.json({ transactionId, value: session.amount_total, currency: "JPY" }, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
