import { redirect } from "next/navigation";
import { format, parseISO } from "date-fns";
import { getCachedSupabaseAuth } from "@/lib/supabase/server";
import {
  DEFAULT_THANK_YOU_BODY,
  DEFAULT_THANK_YOU_SUBJECT,
  THANK_YOU_BODY_MAX,
  THANK_YOU_PLACEHOLDERS,
  THANK_YOU_SUBJECT_MAX,
  THANK_YOU_TEMPLATE_KEY,
} from "@/lib/mail/thank-you";
import { saveThankYouTemplate } from "./actions";

type SearchParams = Promise<{ saved?: string; error?: string }>;

const ERROR_MESSAGES: Record<string, string> = {
  subject: `件名を入力してください（${THANK_YOU_SUBJECT_MAX}文字まで）。`,
  body: `本文を入力してください（${THANK_YOU_BODY_MAX.toLocaleString("ja-JP")}文字まで）。`,
  save: "保存できませんでした。時間をおいてもう一度お試しください。続く場合は管理者に連絡してください。",
};

export default async function MailTemplatesPage({ searchParams }: { searchParams: SearchParams }) {
  const { supabase, user } = await getCachedSupabaseAuth();
  if (!user) redirect("/login");
  const { data: staff } = await supabase.from("staff").select("role").eq("id", user.id).maybeSingle();
  if (staff?.role !== "admin") redirect("/rooms");

  const [{ data: template, error: readError }, params] = await Promise.all([
    supabase
      .from("guest_mail_templates")
      .select("subject, body, updated_at")
      .eq("key", THANK_YOU_TEMPLATE_KEY)
      .maybeSingle(),
    searchParams,
  ]);
  if (readError) console.error("[mail-templates] read failed", readError);

  const subject = template?.subject ?? DEFAULT_THANK_YOU_SUBJECT;
  const body = template?.body ?? DEFAULT_THANK_YOU_BODY;
  const errorMessage = params.error ? ERROR_MESSAGES[params.error] ?? ERROR_MESSAGES.save : null;
  const field = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100";

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 lg:py-8">
      <div>
        <p className="text-sm font-medium text-blue-700">管理者設定</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-950">メール文面</h1>
        <p className="mt-2 text-sm leading-6 text-neutral-500">
          予約カードの「サンキューメール送信」を押したときに入る文面です。送信画面でその都度直すこともできます。
        </p>
      </div>

      {params.saved ? (
        <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          文面を保存しました。次にサンキューメールを開いたときから使われます。
        </p>
      ) : null}
      {errorMessage ? (
        <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          {errorMessage}
        </p>
      ) : null}
      {readError ? (
        <p className="mt-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          文面の保存先がまだ準備されていません。今は初期の文面を表示しています（保存はできません）。
        </p>
      ) : null}

      <form action={saveThankYouTemplate} className="mt-6 space-y-5 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">サンキューメール</h2>
          {template?.updated_at ? (
            <p className="text-xs text-neutral-500">最終更新 {format(parseISO(template.updated_at), "yyyy/MM/dd HH:mm")}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="thank-you-subject" className="text-sm font-medium text-neutral-800">件名</label>
          <input id="thank-you-subject" name="subject" defaultValue={subject} required maxLength={THANK_YOU_SUBJECT_MAX} className={`${field} min-h-11`} />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="thank-you-body" className="text-sm font-medium text-neutral-800">本文</label>
          <textarea id="thank-you-body" name="body" defaultValue={body} required maxLength={THANK_YOU_BODY_MAX} rows={22} className={`${field} resize-y font-mono text-[13px] leading-relaxed`} />
        </div>

        <div className="rounded-lg bg-neutral-50 p-4 text-sm text-neutral-700">
          <p className="font-medium text-neutral-900">差し込み</p>
          <p className="mt-1 text-xs text-neutral-500">次の文字は、送信画面を開いたときにその予約の内容に置き換わります。</p>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {THANK_YOU_PLACEHOLDERS.map((p) => (
              <li key={p.token}>
                <code className="rounded bg-white px-1.5 py-0.5 text-xs text-neutral-900 ring-1 ring-neutral-200">{p.token}</code>
                <span className="ml-2 text-xs text-neutral-500">{p.description}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs leading-5 text-amber-950">
          Googleのルールにより、割引・特典と引き換えにクチコミをお願いすることや、「良い評価を」とお願いすることはできません。
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={Boolean(readError)} className="min-h-11 rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
            保存する
          </button>
        </div>
      </form>
    </main>
  );
}
