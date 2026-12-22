/**
 * サンキューメール（チェックアウト後のお礼とGoogleクチコミのお願い）。
 * 文面はスタッフが「メール文面」画面で編集し、guest_mail_templates に保存する。
 * 保存先がまだ無い・読めないときは、ここの既定文面を使う（DBの初期値と同じ内容）。
 */

export const THANK_YOU_TEMPLATE_KEY = "thank_you";

export const DEFAULT_THANK_YOU_SUBJECT =
  "HOTEL PGにお泊まりいただき、ありがとうございました";

export const DEFAULT_THANK_YOU_BODY = [
  "{お名前} 様",
  "",
  "このたびはHOTEL PGにお泊まりいただき、ありがとうございました。",
  "因島での時間は、いかがでしたか。",
  "",
  "よろしければ、Googleのクチコミで感想をお聞かせください。",
  "良かったことも、気になったことも、率直な声をうかがえるとうれしいです。",
  "これからHOTEL PGを選ぶ方の参考になり、私たちの改善にもつながります。",
  "",
  "▼ Googleのクチコミを書く（1〜2分ほどです）",
  "https://g.page/r/CfqcXv7Y8NnHEAE/review",
  "",
  "お忘れ物やお気づきの点がありましたら、このメールにご返信ください。",
  "またしまなみ海道・因島へお越しの際は、お待ちしております。",
  "",
  "HOTEL PG",
  "電話: 070-8328-9154",
].join("\n");

/** 画面に表示する差し込み項目の一覧 */
export const THANK_YOU_PLACEHOLDERS = [
  { token: "{お名前}", description: "予約のお名前" },
  { token: "{施設名}", description: "HOTEL PG I / II / III" },
  { token: "{チェックイン日}", description: "例: 2026年12月22日" },
  { token: "{チェックアウト日}", description: "例: 2026年12月23日" },
] as const;

export const THANK_YOU_SUBJECT_MAX = 200;
export const THANK_YOU_BODY_MAX = 10000;

function japaneseDate(isoDate: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate ?? "");
  if (!m) return "";
  return `${Number(m[1])}年${Number(m[2])}月${Number(m[3])}日`;
}

export function fillThankYouTemplate(
  text: string,
  values: {
    guestName: string | null | undefined;
    propertyName: string;
    checkInDate: string | null | undefined;
    checkOutDate: string | null | undefined;
  },
): string {
  const map: Record<string, string> = {
    "{お名前}": values.guestName?.trim() || "お客",
    "{施設名}": values.propertyName,
    "{チェックイン日}": japaneseDate(values.checkInDate),
    "{チェックアウト日}": japaneseDate(values.checkOutDate),
  };
  return text.replace(/\{(お名前|施設名|チェックイン日|チェックアウト日)\}/g, (token) => map[token] ?? token);
}
