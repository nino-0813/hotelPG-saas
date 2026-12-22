/**
 * サンキューメール（チェックアウト後のお礼とGoogleクチコミのお願い）。
 * 文面はスタッフが「メール文面」画面で編集し、guest_mail_templates に保存する。
 * 保存先がまだ無い・読めないときは、ここの既定文面を使う（DBの初期値と同じ内容）。
 */

export type ThankYouLanguage = "ja" | "en";

export const THANK_YOU_TEMPLATE_KEY = "thank_you";
export const THANK_YOU_EN_TEMPLATE_KEY = "thank_you_en";

export function thankYouTemplateKey(language: ThankYouLanguage) {
  return language === "en" ? THANK_YOU_EN_TEMPLATE_KEY : THANK_YOU_TEMPLATE_KEY;
}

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

export const DEFAULT_THANK_YOU_EN_SUBJECT = "Thank you for staying at HOTEL PG";

export const DEFAULT_THANK_YOU_EN_BODY = [
  "Dear {お名前},",
  "",
  "Thank you for staying with us at HOTEL PG.",
  "We hope you enjoyed your time on Innoshima.",
  "",
  "If you have a moment, we would love to hear about your stay in a Google review.",
  "Whether it is something you enjoyed or something we could do better, your honest feedback helps future guests choose HOTEL PG and helps us improve.",
  "",
  "▼ Write a Google review (takes about 1–2 minutes)",
  "https://g.page/r/CfqcXv7Y8NnHEAE/review",
  "",
  "If you left anything behind or have any comments, simply reply to this email.",
  "We look forward to welcoming you back to Innoshima on the Shimanami Kaido.",
  "",
  "HOTEL PG",
  "Phone: +81 70-8328-9154",
].join("\n");

export function defaultThankYouTemplate(language: ThankYouLanguage) {
  return language === "en"
    ? { subject: DEFAULT_THANK_YOU_EN_SUBJECT, body: DEFAULT_THANK_YOU_EN_BODY }
    : { subject: DEFAULT_THANK_YOU_SUBJECT, body: DEFAULT_THANK_YOU_BODY };
}

/** 画面に表示する差し込み項目の一覧（日本語版・英語版で共通） */
export const THANK_YOU_PLACEHOLDERS = [
  { token: "{お名前}", description: "予約のお名前" },
  { token: "{施設名}", description: "HOTEL PG I / II / III" },
  { token: "{チェックイン日}", description: "例: 2026年12月22日（英語版は December 22, 2026）" },
  { token: "{チェックアウト日}", description: "例: 2026年12月23日（英語版は December 23, 2026）" },
] as const;

export const THANK_YOU_SUBJECT_MAX = 200;
export const THANK_YOU_BODY_MAX = 10000;

const EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function stayDate(isoDate: string | null | undefined, language: ThankYouLanguage): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate ?? "");
  if (!m) return "";
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return language === "en" ? `${EN_MONTHS[month - 1]} ${day}, ${year}` : `${year}年${month}月${day}日`;
}

export function fillThankYouTemplate(
  text: string,
  values: {
    guestName: string | null | undefined;
    propertyName: string;
    checkInDate: string | null | undefined;
    checkOutDate: string | null | undefined;
  },
  language: ThankYouLanguage = "ja",
): string {
  const map: Record<string, string> = {
    "{お名前}": values.guestName?.trim() || (language === "en" ? "Guest" : "お客"),
    "{施設名}": values.propertyName,
    "{チェックイン日}": stayDate(values.checkInDate, language),
    "{チェックアウト日}": stayDate(values.checkOutDate, language),
  };
  return text.replace(/\{(お名前|施設名|チェックイン日|チェックアウト日)\}/g, (token) => map[token] ?? token);
}
