"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCachedSupabaseAuth } from "@/lib/supabase/server";
import {
  THANK_YOU_BODY_MAX,
  THANK_YOU_SUBJECT_MAX,
  THANK_YOU_TEMPLATE_KEY,
} from "@/lib/mail/thank-you";

export async function saveThankYouTemplate(form: FormData) {
  const { supabase, user } = await getCachedSupabaseAuth();
  if (!user) redirect("/login");
  const { data: staff } = await supabase.from("staff").select("role").eq("id", user.id).maybeSingle();
  if (staff?.role !== "admin") redirect("/rooms");

  const subject = String(form.get("subject") ?? "").trim();
  // 本文は行頭・行末の空白も意図があり得るので、前後の空行だけ落とす
  const body = String(form.get("body") ?? "").replace(/\r\n/g, "\n").replace(/^\n+|\s+$/g, "");
  if (!subject || subject.length > THANK_YOU_SUBJECT_MAX) redirect("/mail-templates?error=subject");
  if (!body || body.length > THANK_YOU_BODY_MAX) redirect("/mail-templates?error=body");

  const { error } = await supabase.from("guest_mail_templates").upsert(
    { key: THANK_YOU_TEMPLATE_KEY, subject, body, updated_at: new Date().toISOString(), updated_by: user.id },
    { onConflict: "key" },
  );
  if (error) {
    console.error("[mail-templates] save failed", error);
    redirect("/mail-templates?error=save");
  }
  revalidatePath("/mail-templates");
  redirect("/mail-templates?saved=1");
}
