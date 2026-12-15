import { NextResponse } from "next/server";
import { createServiceRoleSupabase } from "@/lib/supabase/service-role";

export const runtime = "nodejs";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers });
}

/**
 * Base list prices set in the pricing screen, for the website's room pages.
 * Only public fields of active rows; seasonal rates are not included.
 */
export async function GET() {
  try {
    const { data, error } = await createServiceRoleSupabase()
      .from("public_room_settings")
      .select(
        "property_code, room_type, weekday_price, friday_price, saturday_price, included_guests, extra_guest_fee, max_guests",
      )
      .eq("is_active", true)
      .order("property_code")
      .order("room_type");
    if (error) throw error;
    return NextResponse.json(
      { rates: data ?? [] },
      { headers: { ...headers, "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } },
    );
  } catch (e) {
    console.error("[public/room-rates]", e);
    return NextResponse.json({ error: "Internal error" }, { status: 500, headers });
  }
}
