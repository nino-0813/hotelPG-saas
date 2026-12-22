/**
 * サンキューメール（チェックアウト後のお礼とGoogleクチコミのお願い）。
 * 文面はスタッフが「メール文面」画面で編集し、guest_mail_templates に保存する。
 * 保存先がまだ無い・読めないときは、ここの既定文面を使う（DBの初期値と同じ内容）。
 */

import { DEFAULT_THANK_YOU_TEMPLATES, THANK_YOU_NOTE_MARKERS } from "./thank-you-defaults";

export type ThankYouLanguage = "ja" | "en";

/** お客さまの種類。送信画面とメール文面画面で選ぶ */
export type ThankYouSegment = "general" | "cyclist" | "family" | "business";

export const THANK_YOU_SEGMENTS: { segment: ThankYouSegment; label: string }[] = [
  { segment: "general", label: "一般" },
  { segment: "cyclist", label: "サイクリスト" },
  { segment: "family", label: "家族・グループ" },
  { segment: "business", label: "お仕事" },
];

export function isThankYouSegment(value: unknown): value is ThankYouSegment {
  return THANK_YOU_SEGMENTS.some((s) => s.segment === value);
}

/** guest_mail_templates の key。一般は従来どおり thank_you / thank_you_en */
export function thankYouTemplateKey(language: ThankYouLanguage, segment: ThankYouSegment = "general") {
  const base = segment === "general" ? "thank_you" : `thank_you_${segment}`;
  return language === "en" ? `${base}_en` : base;
}

export function defaultThankYouTemplate(language: ThankYouLanguage, segment: ThankYouSegment = "general") {
  return DEFAULT_THANK_YOU_TEMPLATES[segment][language];
}

/** 本文に「ひと言」の書き換え用の行が残っていたら、その目印を返す（送信前の確認用） */
export function leftoverNoteMarker(body: string): string | null {
  return THANK_YOU_NOTE_MARKERS.find((marker) => body.includes(marker)) ?? null;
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
