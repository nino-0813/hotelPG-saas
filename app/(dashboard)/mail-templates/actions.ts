"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCachedSupabaseAuth } from "@/lib/supabase/server";
import {
  THANK_YOU_BODY_MAX,
  THANK_YOU_SUBJECT_MAX,
  thankYouTemplateKey,
} from "@/lib/mail/thank-you";

export async function saveThankYouTemplate(form: FormData) {
  const { supabase, user } = await getCachedSupabaseAuth();
  if (!user) redirect("/login");
  const { data: staff } = await supabase.from("staff").select("role").eq("id", user.id).maybeSingle();
  if (staff?.role !== "admin") redirect("/rooms");

  const language = form.get("language") === "en" ? "en" : "ja";
  const back = `/mail-templates#thank-you-${language}`;
  const subject = String(form.get("subject") ?? "").trim();
  // 本文は行頭・行末の空白も意図があり得るので、前後の空行だけ落とす
  const body = String(form.get("body") ?? "").replace(/\r\n/g, "\n").replace(/^\n+|\s+$/g, "");
  if (!subject || subject.length > THANK_YOU_SUBJECT_MAX) redirect(back.replace("#", `?error=subject&lang=${language}#`));
  if (!body || body.length > THANK_YOU_BODY_MAX) redirect(back.replace("#", `?error=body&lang=${language}#`));

  const { error } = await supabase.from("guest_mail_templates").upsert(
    { key: thankYouTemplateKey(language), subject, body, updated_at: new Date().toISOString(), updated_by: user.id },
    { onConflict: "key" },
  );
  if (error) {
    console.error("[mail-templates] save failed", error);
    redirect(back.replace("#", `?error=save&lang=${language}#`));
  }
  revalidatePath("/mail-templates");
  redirect(back.replace("#", `?saved=${language}#`));
}
