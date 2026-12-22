import Link from "next/link";
import clsx from "clsx";
import { redirect } from "next/navigation";
import { format, parseISO } from "date-fns";
import { getCachedSupabaseAuth } from "@/lib/supabase/server";
import {
  THANK_YOU_BODY_MAX,
  THANK_YOU_PLACEHOLDERS,
  THANK_YOU_SEGMENTS,
  THANK_YOU_SUBJECT_MAX,
  defaultThankYouTemplate,
  isThankYouSegment,
  thankYouTemplateKey,
  type ThankYouLanguage,
} from "@/lib/mail/thank-you";
import { saveThankYouTemplate } from "./actions";

type SearchParams = Promise<{ saved?: string; error?: string; lang?: string; segment?: string }>;
type TemplateRow = { key: string; subject: string; body: string; updated_at: string | null };

const ERROR_MESSAGES: Record<string, string> = {
  subject: `件名を入力してください（${THANK_YOU_SUBJECT_MAX}文字まで）。`,
  body: `本文を入力してください（${THANK_YOU_BODY_MAX.toLocaleString("ja-JP")}文字まで）。`,
  save: "保存できませんでした。時間をおいてもう一度お試しください。続く場合は管理者に連絡してください。",
};

const LANGUAGES: { language: ThankYouLanguage; title: string; note: string }[] = [
  { language: "ja", title: "日本語", note: "お名前が日本語の予約では、こちらが最初に開きます。" },
  { language: "en", title: "English", note: "お名前がローマ字の予約では、こちらが最初に開きます。送信画面で日本語と切り替えられます。" },
];

const field = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100";

export default async function MailTemplatesPage({ searchParams }: { searchParams: SearchParams }) {
  const { supabase, user } = await getCachedSupabaseAuth();
  if (!user) redirect("/login");
  const { data: staff } = await supabase.from("staff").select("role").eq("id", user.id).maybeSingle();
  if (staff?.role !== "admin") redirect("/rooms");

  const params = await searchParams;
  const segment = isThankYouSegment(params.segment) ? params.segment : "general";
  const segmentLabel = THANK_YOU_SEGMENTS.find((s) => s.segment === segment)?.label ?? "一般";
  const { data: rows, error: readError } = await supabase
    .from("guest_mail_templates")
    .select("key, subject, body, updated_at")
    .in("key", LANGUAGES.map((l) => thankYouTemplateKey(l.language, segment)))
    .returns<TemplateRow[]>();
  if (readError) console.error("[mail-templates] read failed", readError);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 lg:py-8">
      <div>
        <p className="text-sm font-medium text-blue-700">管理者設定</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-950">メール文面</h1>
        <p className="mt-2 text-sm leading-6 text-neutral-500">
          予約カードの「サンキューメール送信」を押したときに入る文面です。送信画面でお客さまの種類（一般・サイクリスト・家族/グループ・お仕事）と言語を選ぶと、ここで保存した文面が入ります。
        </p>
      </div>

      <nav aria-label="お客さまの種類" className="mt-5 flex flex-wrap gap-2">
        {THANK_YOU_SEGMENTS.map((s) => (
          <Link
            key={s.segment}
            href={`/mail-templates?segment=${s.segment}`}
            aria-current={s.segment === segment ? "page" : undefined}
            className={clsx(
              "inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium transition-colors",
              s.segment === segment
                ? "border-neutral-900 bg-neutral-900 text-white"
                : "border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50",
            )}
          >
            {s.label}
          </Link>
        ))}
      </nav>

      <div className="mt-5 rounded-lg bg-neutral-50 p-4 text-sm text-neutral-700 ring-1 ring-neutral-200">
        <p className="font-medium text-neutral-900">差し込み（日本語・英語共通）</p>
        <p className="mt-1 text-xs text-neutral-500">次の文字は、送信画面を開いたときにその予約の内容に置き換わります。</p>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
          {THANK_YOU_PLACEHOLDERS.map((p) => (
            <li key={p.token}>
              <code className="rounded bg-white px-1.5 py-0.5 text-xs text-neutral-900 ring-1 ring-neutral-200">{p.token}</code>
              <span className="ml-2 text-xs text-neutral-500">{p.description}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-neutral-500">
          「【ひと言】」「[Personal note]」で始まる行は、送信画面で書き換えるか消さないと送信できません（書き忘れ防止）。
        </p>
        <p className="mt-3 text-xs leading-5 text-amber-900">
          Googleのルールにより、割引・特典と引き換えにクチコミをお願いすることや、「良い評価を」とお願いすることはできません。
        </p>
      </div>

      {LANGUAGES.map(({ language, title, note }) => {
        const row = rows?.find((r) => r.key === thankYouTemplateKey(language, segment));
        const fallback = defaultThankYouTemplate(language, segment);
        // 行が無い＝保存先の準備（SQL）がまだ。初期文面を表示し、保存はできないようにする
        const notReady = Boolean(readError) || !row;
        const saved = params.saved === language;
        const errorMessage = params.error && params.lang === language ? ERROR_MESSAGES[params.error] ?? ERROR_MESSAGES.save : null;
        return (
          <form
            key={language}
            id={`thank-you-${language}`}
            action={saveThankYouTemplate}
            className="mt-6 scroll-mt-6 space-y-5 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm"
          >
            <input type="hidden" name="language" value={language} />
            <input type="hidden" name="segment" value={segment} />
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">{segmentLabel}（{title}）</h2>
                <p className="mt-1 text-xs text-neutral-500">{note}</p>
              </div>
              {row?.updated_at ? (
                <p className="text-xs text-neutral-500">最終更新 {format(parseISO(row.updated_at), "yyyy/MM/dd HH:mm")}</p>
              ) : null}
            </div>

            {saved ? (
              <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
                文面を保存しました。次にサンキューメールを開いたときから使われます。
              </p>
            ) : null}
            {errorMessage ? (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
                {errorMessage}
              </p>
            ) : null}
            {notReady ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                この文面の保存先がまだ準備されていません。今は初期の文面を表示しています（保存はできません）。
              </p>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor={`thank-you-subject-${language}`} className="text-sm font-medium text-neutral-800">件名</label>
              <input key={`${segment}-${language}-subject`} id={`thank-you-subject-${language}`} name="subject" defaultValue={row?.subject ?? fallback.subject} required maxLength={THANK_YOU_SUBJECT_MAX} className={`${field} min-h-11`} />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={`thank-you-body-${language}`} className="text-sm font-medium text-neutral-800">本文</label>
              <textarea key={`${segment}-${language}-body`} id={`thank-you-body-${language}`} name="body" defaultValue={row?.body ?? fallback.body} required maxLength={THANK_YOU_BODY_MAX} rows={20} className={`${field} resize-y font-mono text-[13px] leading-relaxed`} />
            </div>

            <div className="flex justify-end">
              <button type="submit" disabled={notReady} className="min-h-11 rounded-lg bg-neutral-900 px-5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
                {segmentLabel}の{language === "en" ? "英語版" : "日本語版"}を保存する
              </button>
            </div>
          </form>
        );
      })}
    </main>
  );
}
