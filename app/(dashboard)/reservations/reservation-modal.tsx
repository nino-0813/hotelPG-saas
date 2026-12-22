"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { ja } from "date-fns/locale";
import clsx from "clsx";
import type {
  PaymentMethod,
  Property,
  Reservation,
  ReservationStatus,
  Room,
} from "@/lib/types/database";
import {
  changeReservationStatus,
  createReservation,
  deleteReservation,
  getCheckInEmailDraft,
  getReservationConfirmedEmailDraft,
  getThankYouEmailDraft,
  syncExternalCalendars,
  updateReservation,
  type GuestEmailDraft,
  type GuestEmailLanguage,
} from "./actions";
import { cancelReservation } from "@/app/actions/cancelReservation";
import { BulkNightlyRates } from "./bulk-nightly-rates";
import { CancellationNotice } from "@/app/reservation/cancel/cancellation-notice";
import {
  THANK_YOU_SEGMENTS,
  leftoverNoteMarker,
  type ThankYouSegment,
} from "@/lib/mail/thank-you";
import { summarizeMultipleSyncResults } from "@/lib/ical/sync-summary";
import { roomTypeLabel } from "@/lib/room-type-labels";
import {
  reservationBreakfastFee,
  reservationMemo,
  reservationNightlyRates,
  reservationRevenue,
  withReservationAmounts,
} from "@/lib/revenue";
import { hotelToday, nightlyRoomAmount, stayDates, sumNightlyRates, validateNightlyRates, type NightlyRate } from "@/lib/reservations/nightly-rates";

function reservationSourceLabel(s: string | null | undefined): string {
  if (!s) return "—";
  const map: Record<string, string> = {
    stripe_web: "公式Web（Stripe）",
    rakuten_oyado: "楽天（楽天お宿）",
    manual: "手入力",
  };
  return map[s] ?? s;
}

function guestMailSentLabel(iso: string | null | undefined): string {
  if (!iso) return "未送信";
  try {
    return `${format(parseISO(iso), "yyyy/MM/dd HH:mm", { locale: ja })} 送信済み`;
  } catch {
    return "送信済み";
  }
}

export type ModalState =
  | { mode: "closed" }
  | { mode: "new"; roomId: string; date: string }
  | { mode: "view"; reservation: Reservation };

type Props = {
  state: ModalState;
  onClose: () => void;
  properties: Property[];
  rooms: Room[];
};

export function ReservationModal({ state, onClose, properties, rooms }: Props) {
  useEffect(() => {
    if (state.mode === "closed") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [state.mode, onClose]);

  if (state.mode === "closed") return null;

  return (
    <div
      className="fixed inset-0 z-50 flex bg-black/40 sm:items-center sm:justify-center sm:px-4 sm:py-8"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="h-full w-full overflow-auto bg-white shadow-xl sm:h-auto sm:max-h-full sm:max-w-2xl sm:rounded-lg">
        {state.mode === "new" ? (
          <NewReservationForm
            roomId={state.roomId}
            date={state.date}
            rooms={rooms}
            properties={properties}
            onClose={onClose}
          />
        ) : (
          <ReservationDetail
            reservation={state.reservation}
            rooms={rooms}
            properties={properties}
            onClose={onClose}
          />
        )}
      </div>
    </div>
  );
}

// ============================================================
// New reservation
// ============================================================

export function NewReservationForm({
  roomId,
  date,
  rooms,
  properties,
  onClose,
}: {
  roomId?: string;
  date: string;
  rooms: Room[];
  properties: Property[];
  onClose: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [syncing, startSync] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [syncSummary, setSyncSummary] = useState<{
    headline: string;
    detailLines: string[];
  } | null>(null);

  const room = rooms.find((r) => r.id === roomId);
  const property = properties.find((p) => p.id === room?.property_id);

  const handleSubmit = (formData: FormData) => {
    if (!syncedAt) {
      setError("先に外部カレンダーを同期してください");
      return;
    }
    startTransition(async () => {
      setError(null);
      const result = await createReservation({
        room_id: String(formData.get("room_id") || roomId || ""),
        guest_name: String(formData.get("guest_name")),
        guest_phone: String(formData.get("guest_phone") || ""),
        guest_email: String(formData.get("guest_email") || ""),
        guest_count: Number(formData.get("guest_count")) || 1,
        check_in_date: String(formData.get("check_in_date")),
        check_in_time: String(formData.get("check_in_time") || "15:00"),
        check_out_date: String(formData.get("check_out_date")),
        check_out_time: String(formData.get("check_out_time") || "10:00"),
        payment_method: String(formData.get("payment_method")) as PaymentMethod,
        smart_key_code: String(formData.get("smart_key_code") || ""),
        special_notes: withReservationAmounts(
          String(formData.get("special_notes") || ""),
          Number(formData.get("revenue_amount")) || 0,
          Number(formData.get("breakfast_fee")) || 0,
        ),
        source: String(formData.get("source") || ""),
      });
      if (result.error) {
        setError(result.error);
      } else {
        onClose();
      }
    });
  };

  const handleSync = () => {
    startSync(async () => {
      setError(null);
      setSyncSummary(null);
      try {
        const data = await syncExternalCalendars();
        setSyncSummary(summarizeMultipleSyncResults(data.results));
        setSyncedAt(new Date().toLocaleString("ja-JP"));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  };

  // Default check-out: next day
  const defaultCheckOut = (() => {
    const d = new Date(`${date}T00:00:00`);
    d.setDate(d.getDate() + 1);
    return format(d, "yyyy-MM-dd");
  })();

  return (
    <form action={handleSubmit}>
      <ModalHeader
        title="新規予約"
        subtitle={
          property && room
            ? `${property.name} / ${room.room_number}`
            : "部屋情報なし"
        }
        onClose={onClose}
      />

      <div className="space-y-4 px-4 py-4 sm:px-6 sm:py-5">
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          手入力予約の前に「外部カレンダーを同期」して、楽天などの最新予約を取り込んでください（在庫ズレ防止）。
        </div>
        {syncSummary ? (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
            <div className="font-semibold">{syncSummary.headline}</div>
            {syncSummary.detailLines.length > 0 ? (
              <ul className="mt-1.5 list-inside list-disc space-y-0.5 text-emerald-900">
                {syncSummary.detailLines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <Field label="部屋" required>
          {roomId && room && property ? (
            <>
              <input type="hidden" name="room_id" value={roomId} />
              <div className={`${inputCls} flex items-center bg-neutral-50 text-neutral-800`}>
                {property.name} / {room.room_number}号室 — {roomTypeLabel(room.room_type)}
              </div>
              <span className="mt-1 block text-xs text-neutral-500">
                カレンダーで選択した客室に予約を作成します。
              </span>
            </>
          ) : (
            <select
              name="room_id"
              required
              defaultValue=""
              className={inputCls}
            >
              <option value="" disabled>部屋を選択</option>
              <RoomOptions rooms={rooms} properties={properties} />
            </select>
          )}
        </Field>
        <Field label="ゲスト名" required>
          <input
            name="guest_name"
            required
            autoFocus
            className={inputCls}
            placeholder="山田 太郎"
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="電話番号">
            <input
              name="guest_phone"
              className={inputCls}
              placeholder="090-1234-5678"
            />
          </Field>
          <Field label="人数" required>
            <input
              name="guest_count"
              type="number"
              min={1}
              max={10}
              defaultValue={2}
              required
              className={inputCls}
            />
          </Field>
        </div>

        <Field label="メールアドレス">
          <input
            name="guest_email"
            type="email"
            autoComplete="email"
            className={inputCls}
            placeholder="guest@example.com"
          />
          <span className="mt-1 block text-xs text-neutral-500">
            登録するとチェックイン案内メールを送信できます。
          </span>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="チェックイン日" required>
            <input
              name="check_in_date"
              type="date"
              defaultValue={date}
              required
              className={inputCls}
            />
          </Field>
          <Field label="時刻">
            <input
              name="check_in_time"
              type="time"
              defaultValue="15:00"
              className={inputCls}
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="チェックアウト日" required>
            <input
              name="check_out_date"
              type="date"
              defaultValue={defaultCheckOut}
              required
              className={inputCls}
            />
          </Field>
          <Field label="時刻">
            <input
              name="check_out_time"
              type="time"
              defaultValue="10:00"
              className={inputCls}
            />
          </Field>
        </div>

        <Field label="支払方法" required>
          <div className="flex gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="payment_method"
                value="online"
                defaultChecked
                required
              />
              オンライン
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="payment_method" value="onsite" />
              現地決済
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="payment_method" value="accounts_receivable" />
              売掛
            </label>
          </div>
        </Field>

        <Field label="スマートキー番号">
          <input
            name="smart_key_code"
            className={inputCls}
            placeholder="1234"
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="朝食料金（税込）">
            <input
              name="breakfast_fee"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              placeholder="例：2000"
              className={inputCls}
            />
            <span className="mt-1 block text-xs text-neutral-500">
              予約全体の朝食料金を入力します。
            </span>
          </Field>
          <Field label="合計宿泊料金（税込）">
            <input
              name="revenue_amount"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              placeholder="例：18000"
              className={inputCls}
            />
            <span className="mt-1 block text-xs text-neutral-500">
              朝食料金を含む、予約の請求総額を入力します。
            </span>
          </Field>
        </div>

        <Field label="特記事項">
          <textarea
            name="special_notes"
            rows={2}
            className={inputCls}
            placeholder="バイク有 / アレルギー対応 など"
          />
        </Field>

        <Field label="予約元">
          <select name="source" className={inputCls} defaultValue="manual">
            <option value="manual">手入力・その他</option>
            <option value="phone">電話予約</option>
            <option value="onsite">現地予約</option>
            <option value="stripe_web">公式サイト</option>
            <option value="rakuten_oyado">楽天</option>
          </select>
        </Field>

        {error ? (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </div>

      <ModalFooter>
        <div className="flex flex-wrap items-center gap-2 sm:flex-1">
          <button type="button" onClick={onClose} className={btnSecondary}>
            キャンセル
          </button>
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-50 disabled:opacity-50"
          >
            {syncing ? "同期中..." : "🔄 外部カレンダーを同期"}
          </button>
          {syncedAt ? (
            <span className="text-xs text-neutral-500">
              同期済み: {syncedAt}
            </span>
          ) : (
            <span className="text-xs text-neutral-500">
              未同期（作成前に同期してください）
            </span>
          )}
        </div>
        <button
          type="submit"
          disabled={pending || syncing || !syncedAt}
          className={btnPrimary}
        >
          {pending ? "作成中..." : "予約を作成"}
        </button>
      </ModalFooter>
    </form>
  );
}

// ============================================================
// View / Edit reservation
// ============================================================

function ReservationDetail({
  reservation,
  rooms,
  properties,
  onClose,
}: {
  reservation: Reservation;
  rooms: Room[];
  properties: Property[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [sending, startSend] = useTransition();
  const [draftPending, startDraft] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState<GuestEmailDraft | null>(null);
  const [cancelConfirmationOpen, setCancelConfirmationOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const room = rooms.find((r) => r.id === reservation.room_id);
  const property = properties.find((p) => p.id === room?.property_id);

  const handleStatusChange = (status: ReservationStatus) => {
    startTransition(async () => {
      setError(null);
      const result = await changeReservationStatus(reservation.id, status);
      if (result.error) setError(result.error);
      else {
        router.refresh();
        if (status === "cancelled") onClose();
      }
    });
  };

  const handleCancel = () => {
    if (reservation.status === "cancelled") return;
    startTransition(async () => {
      setError(null);
      try {
        await cancelReservation(reservation.id);
        setCancelConfirmationOpen(false);
        router.refresh();
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  };

  const handleRestoreFromCancelled = () => {
    if (
      !confirm(
        "キャンセルを取り消し、予約を「確認済み」に戻します。カレンダーにも再表示されます。よろしいですか？",
      )
    )
      return;
    startTransition(async () => {
      setError(null);
      const result = await changeReservationStatus(
        reservation.id,
        "confirmed",
      );
      if (result.error) setError(result.error);
      else {
        router.refresh();
        onClose();
      }
    });
  };

  const handleDelete = () => {
    if (!confirm("この予約を完全に削除します。よろしいですか？")) return;
    startTransition(async () => {
      setError(null);
      const result = await deleteReservation(reservation.id);
      if (result.error) setError(result.error);
      else {
        router.refresh();
        onClose();
      }
    });
  };

  const handleSendCheckInEmail = () => {
    startDraft(async () => {
      setError(null);
      const res = await getCheckInEmailDraft(reservation.id);
      if (res?.error) setError(res.error);
      else if (res?.draft) setEmailDraft(res.draft);
    });
  };

  const handleSendReservationConfirmedEmail = () => {
    startDraft(async () => {
      setError(null);
      const res = await getReservationConfirmedEmailDraft(reservation.id);
      if (res?.error) setError(res.error);
      else if (res?.draft) setEmailDraft(res.draft);
    });
  };

  const handleSendThankYouEmail = () => {
    startDraft(async () => {
      setError(null);
      const res = await getThankYouEmailDraft(reservation.id);
      if (res?.error) setError(res.error);
      else if (res?.draft) setEmailDraft(res.draft);
    });
  };

  const handleEmailLanguageChange = (language: GuestEmailLanguage) => {
    if (!emailDraft || emailDraft.mailKind === "reservation_confirmed") return;
    const mailKind = emailDraft.mailKind;
    startDraft(async () => {
      setError(null);
      const res =
        mailKind === "thank_you"
          ? await getThankYouEmailDraft(reservation.id, language, emailDraft.segment)
          : await getCheckInEmailDraft(reservation.id, language);
      if (res?.error) {
        setError(res.error);
      } else if (res?.draft) {
        setEmailDraft({ ...res.draft, to: emailDraft.to });
      }
    });
  };

  const handleThankYouSegmentChange = (segment: ThankYouSegment) => {
    if (!emailDraft || emailDraft.mailKind !== "thank_you") return;
    const { language, to } = emailDraft;
    startDraft(async () => {
      setError(null);
      const res = await getThankYouEmailDraft(reservation.id, language, segment);
      if (res?.error) setError(res.error);
      else if (res?.draft) setEmailDraft({ ...res.draft, to });
    });
  };

  const handleConfirmSend = () => {
    startSend(async () => {
      setError(null);
      if (!emailDraft) return;

      if (emailDraft.mailKind === "thank_you") {
        const marker = leftoverNoteMarker(emailDraft.body);
        if (marker) {
          setError(`本文に「${marker}」の行が残っています。お客さま向けのひと言に書き換えるか、その行を消してから送信してください。`);
          return;
        }
      }

      const toTrimmed = emailDraft.to.trim();
      if (!toTrimmed) {
        setError("宛先メールアドレスを入力してください");
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toTrimmed)) {
        setError("宛先のメール形式が正しくないようです");
        return;
      }

      try {
        const res = await fetch("/api/send-mail", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            to: toTrimmed,
            subject: emailDraft.subject,
            message: emailDraft.body,
            reservationId: reservation.id,
            mailKind: emailDraft.mailKind,
          }),
        });

        const json = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          error?: string;
        };

        if (!res.ok || !json.success) {
          setError(
            typeof json.error === "string"
              ? json.error
              : "送信に失敗しました",
          );
          return;
        }

        setEmailDraft(null);
        router.refresh();
      } catch (e) {
        console.error("[check-in mail send]", e);
        setError("送信に失敗しました");
      }
    });
  };

  if (editing) {
    return (
      <EditReservationForm
        reservation={reservation}
        property={property}
        room={room}
        rooms={rooms}
        properties={properties}
        onCancel={() => setEditing(false)}
        onSaved={onClose}
      />
    );
  }

  return (
    <div>
      {cancelConfirmationOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="operation-cancel-title"
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
        >
          <div className="max-h-[92dvh] w-full overflow-auto rounded-t-2xl bg-white shadow-2xl sm:max-w-xl sm:rounded-2xl">
            <div className="border-b border-neutral-200 px-4 py-4 sm:px-6">
              <h2 id="operation-cancel-title" className="text-lg font-semibold text-neutral-950">
                予約キャンセルの確認
              </h2>
              <p className="mt-1 text-sm text-neutral-600">
                {reservation.guest_name} 様の予約をキャンセルします。
              </p>
            </div>
            <div className="px-4 py-5 sm:px-6">
              <CancellationNotice />
              {error ? (
                <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </p>
              ) : null}
            </div>
            <div className="flex flex-col-reverse gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-4 sm:flex-row sm:justify-end sm:px-6">
              <button
                type="button"
                onClick={() => setCancelConfirmationOpen(false)}
                disabled={pending}
                className="min-h-11 rounded-md border border-neutral-300 bg-white px-4 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                戻る
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={pending}
                className="min-h-11 rounded-md bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pending ? "キャンセル処理中..." : "上記の内容に同意してキャンセルする"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {emailDraft ? (
        <div
          className="fixed inset-0 z-[60] flex bg-black/40 sm:items-center sm:justify-center sm:px-4 sm:py-8"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEmailDraft(null);
          }}
        >
          <div className="h-full w-full overflow-auto bg-white shadow-xl sm:h-auto sm:max-h-full sm:max-w-2xl sm:rounded-lg">
            <div className="border-b border-neutral-200 px-4 py-3 sm:px-6">
              <div className="text-sm font-semibold">送信内容の確認</div>
              <div className="mt-0.5 text-xs text-neutral-500">
                {emailDraft.mailKind === "reservation_confirmed"
                  ? "この内容で予約確定のご案内メールを送信します（宛先は送信直前に変更できます）"
                  : emailDraft.mailKind === "thank_you"
                    ? "お客さまの種類と言語を選ぶと文面が切り替わります（切り替えると、この画面で直した内容は元に戻ります）。直した内容は今回の送信だけに使われ、いつもの文面は「メール文面」画面で変えられます"
                    : "この内容でチェックインメールを送信します（宛先は送信直前に変更できます）"}
              </div>
            </div>
            <div className="space-y-3 px-4 py-4 text-sm sm:px-6 sm:py-5">
              {emailDraft.mailKind === "thank_you" ? (
                <div className="grid gap-1.5 sm:grid-cols-[100px_1fr] sm:items-start sm:gap-3">
                  <div className="text-xs font-medium text-neutral-500 sm:pt-2">
                    お客さま
                  </div>
                  <div
                    className="flex w-fit flex-wrap gap-1 rounded-md border border-neutral-300 bg-neutral-100 p-1"
                    role="group"
                    aria-label="お客さまの種類"
                  >
                    {THANK_YOU_SEGMENTS.map(({ segment, label }) => (
                      <button
                        key={segment}
                        type="button"
                        aria-pressed={(emailDraft.segment ?? "general") === segment}
                        onClick={() => handleThankYouSegmentChange(segment)}
                        disabled={draftPending || sending}
                        className={clsx(
                          "min-h-9 rounded px-3 text-xs font-medium transition-colors disabled:opacity-50",
                          (emailDraft.segment ?? "general") === segment
                            ? "bg-white text-neutral-950 shadow-sm"
                            : "text-neutral-600 hover:text-neutral-950",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {emailDraft.mailKind !== "reservation_confirmed" ? (
                <div className="grid gap-1.5 sm:grid-cols-[100px_1fr] sm:items-start sm:gap-3">
                  <div className="text-xs font-medium text-neutral-500 sm:pt-2">
                    言語
                  </div>
                  <div
                    className="inline-flex w-fit rounded-md border border-neutral-300 bg-neutral-100 p-1"
                    role="group"
                    aria-label="メールの言語"
                  >
                    {(["ja", "en"] as const).map((language) => (
                      <button
                        key={language}
                        type="button"
                        aria-pressed={emailDraft.language === language}
                        onClick={() => handleEmailLanguageChange(language)}
                        disabled={draftPending || sending}
                        className={clsx(
                          "min-h-9 rounded px-3 text-xs font-medium transition-colors disabled:opacity-50",
                          emailDraft.language === language
                            ? "bg-white text-neutral-950 shadow-sm"
                            : "text-neutral-600 hover:text-neutral-950",
                        )}
                      >
                        {language === "ja" ? "日本語" : "English"}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <div className="grid gap-1.5 sm:grid-cols-[100px_1fr] sm:items-start sm:gap-3">
                <div className="text-xs font-medium text-neutral-500 sm:pt-2">
                  宛先
                </div>
                <div className="min-w-0">
                  <input
                    type="email"
                    autoComplete="email"
                    value={emailDraft.to}
                    onChange={(e) => {
                      setError(null);
                      setEmailDraft((d) =>
                        d ? { ...d, to: e.target.value } : null,
                      );
                    }}
                    className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 shadow-sm focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                    placeholder="example@..."
                  />
                </div>
              </div>
              <div className="grid gap-1.5 sm:grid-cols-[100px_1fr] sm:items-start sm:gap-3">
                <label htmlFor="guest-mail-subject" className="text-xs font-medium text-neutral-500 sm:pt-2">
                  件名
                </label>
                <input
                  id="guest-mail-subject"
                  type="text"
                  value={emailDraft.subject}
                  onChange={(e) => {
                    setError(null);
                    setEmailDraft((draft) =>
                      draft ? { ...draft, subject: e.target.value } : null,
                    );
                  }}
                  className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 shadow-sm focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                />
              </div>
              <div className="grid gap-1.5 sm:grid-cols-[100px_1fr] sm:items-start sm:gap-3">
                <label htmlFor="guest-mail-body" className="text-xs font-medium text-neutral-500 sm:pt-2">
                  本文
                </label>
                <textarea
                  id="guest-mail-body"
                  value={emailDraft.body}
                  onChange={(e) => {
                    setError(null);
                    setEmailDraft((draft) =>
                      draft ? { ...draft, body: e.target.value } : null,
                    );
                  }}
                  rows={20}
                  className="w-full resize-y rounded-md border border-neutral-300 bg-white px-3 py-2 font-mono text-[12px] leading-relaxed text-neutral-900 shadow-sm focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                />
              </div>
              {error ? (
                <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </p>
              ) : null}
            </div>
            <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-3 sm:px-6">
              <button
                type="button"
                onClick={() => setEmailDraft(null)}
                disabled={sending}
                className={btnSecondary}
              >
                戻る
              </button>
              <button
                type="button"
                onClick={handleConfirmSend}
                disabled={
                  sending ||
                  draftPending ||
                  !emailDraft.to.trim() ||
                  !emailDraft.subject.trim() ||
                  !emailDraft.body.trim()
                }
                className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
              >
                {sending ? "送信中..." : "送信"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {receiptOpen ? (
        <ReceiptDialog
          reservation={reservation}
          propertyName={property?.name ?? null}
          roomNumber={room?.room_number ?? null}
          onClose={() => setReceiptOpen(false)}
        />
      ) : null}

      <ModalHeader
        title="予約詳細"
        subtitle={
          property && room
            ? `${property.name} / ${room.room_number}`
            : "部屋情報なし"
        }
        onClose={onClose}
      />

      <div className="space-y-3 px-4 py-4 text-sm sm:px-6 sm:py-5">
        <StatusRow status={reservation.status} />

        {reservation.status === "cancelled" ? (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
            カレンダーには表示されません。誤ってキャンセルした場合は「予約を復元」で確認済みに戻せます。
          </p>
        ) : null}

        <Row label="ゲスト">{reservation.guest_name}</Row>
        <Row label="電話">{reservation.guest_phone ?? "—"}</Row>
        <Row label="メール">{reservation.guest_email ?? "—"}</Row>
        <Row label="人数">{reservation.guest_count}名</Row>
        <Row label="チェックイン">
          {reservation.check_in_date} {reservation.check_in_time?.slice(0, 5)}
        </Row>
        <Row label="チェックアウト">
          {reservation.check_out_date} {reservation.check_out_time?.slice(0, 5)}
        </Row>
        <Row label="支払方法">
          {reservation.payment_method === "onsite" ? (
            <span className="rounded bg-orange-100 px-1.5 py-0.5 text-orange-800">
              現地決済
            </span>
          ) : reservation.payment_method === "accounts_receivable" ? (
            <span className="rounded bg-violet-100 px-1.5 py-0.5 text-violet-800">
              売掛
            </span>
          ) : (
            "オンライン決済"
          )}
        </Row>
        <Row label="スマートキー">{reservation.smart_key_code ?? "—"}</Row>
        <Row label="朝食料金">
          {reservationBreakfastFee(reservation) > 0
            ? `${reservationBreakfastFee(reservation).toLocaleString("ja-JP")}円`
            : "—"}
        </Row>
        <Row label="合計宿泊料金">
          {reservationRevenue(reservation) > 0
            ? `${reservationRevenue(reservation).toLocaleString("ja-JP")}円`
            : "—"}
        </Row>
        <Row label="特記事項">
          {reservationMemo(reservation) ? (
            <span className="whitespace-pre-wrap">
              {reservationMemo(reservation)}
            </span>
          ) : (
            "—"
          )}
        </Row>
        <Row label="予約元">{reservationSourceLabel(reservation.source)}</Row>
        {reservation.guest_cancellation_token ? (
          <Row label="宿泊者キャンセルURL">
            <a className="break-all text-blue-700 underline" href={`/reservation/cancel?token=${reservation.guest_cancellation_token}`} target="_blank" rel="noreferrer">
              専用ページを開く
            </a>
          </Row>
        ) : null}

        <div className="rounded-md border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-xs text-neutral-800">
          <div className="font-semibold text-neutral-900">メール送信状況</div>
          <ul className="mt-1.5 space-y-1 text-neutral-700">
            <li>
              チェックイン案内:{" "}
              {guestMailSentLabel(reservation.guest_mail_check_in_sent_at)}
            </li>
            <li>
              予約確定案内:{" "}
              {guestMailSentLabel(
                reservation.guest_mail_reservation_confirmed_sent_at,
              )}
            </li>
            <li>
              サンキュー:{" "}
              {guestMailSentLabel(reservation.guest_mail_thank_you_sent_at)}
            </li>
          </ul>
          <p className="mt-1.5 text-[11px] leading-snug text-neutral-500">
            ダッシュボードから送信に成功したときのみ記録されます（再送するたびに日時が更新されます）。
          </p>
        </div>

        {error ? (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </div>

      <ModalFooter>
        <div className="flex flex-wrap gap-2 sm:flex-1">
          <button
            type="button"
            onClick={handleSendCheckInEmail}
            disabled={pending || sending || draftPending || !reservation.guest_email}
            className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50"
            title={
              reservation.guest_email
                ? "チェックイン案内メールを送信"
                : "メールアドレスがないため送信できません"
            }
          >
            {draftPending ? "作成中..." : "チェックインメール送信"}
          </button>
          <button
            type="button"
            onClick={handleSendReservationConfirmedEmail}
            disabled={pending || sending || draftPending || !reservation.guest_email}
            className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50"
            title={
              reservation.guest_email
                ? "予約確定（決済完了）の案内メールを送信"
                : "メールアドレスがないため送信できません"
            }
          >
            {draftPending ? "作成中..." : "予約確定メール送信"}
          </button>
          <button
            type="button"
            onClick={handleSendThankYouEmail}
            disabled={pending || sending || draftPending || !reservation.guest_email}
            className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            title={
              reservation.guest_email
                ? "お礼とGoogleクチコミのお願いのメールを送信"
                : "メールアドレスがないため送信できません"
            }
          >
            {draftPending ? "作成中..." : "サンキューメール送信"}
          </button>
          <button
            type="button"
            onClick={() => setReceiptOpen(true)}
            disabled={pending || sending || reservationRevenue(reservation) <= 0}
            className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
            title={
              reservationRevenue(reservation) > 0
                ? "領収書を発行、または発行してメール送信"
                : "合計宿泊料金を登録すると発行できます"
            }
          >
            領収書を発行
          </button>
          {reservation.status === "checked_in" && (
            <button
              type="button"
              onClick={() => handleStatusChange("checked_out")}
              disabled={pending}
              className="rounded-md bg-neutral-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-neutral-800"
            >
              チェックアウト
            </button>
          )}
          {reservation.status !== "cancelled" &&
          reservation.status !== "blocked" ? (
            <button
              type="button"
              onClick={() => {
                if (
                  !confirm(
                    "楽天向けICSにブロックを出します（公式Webの在庫には影響しません）。よろしいですか？",
                  )
                )
                  return;
                handleStatusChange("blocked");
              }}
              disabled={pending}
              className="rounded-md border border-violet-300 bg-violet-50 px-3 py-1.5 text-sm font-medium text-violet-900 hover:bg-violet-100"
            >
              楽天停止
            </button>
          ) : null}
          {reservation.status === "blocked" ? (
            <button
              type="button"
              onClick={() => handleStatusChange("confirmed")}
              disabled={pending}
              className="rounded-md border border-violet-300 bg-white px-3 py-1.5 text-sm font-medium text-violet-900 hover:bg-violet-50"
            >
              楽天停止を解除
            </button>
          ) : null}
          {reservation.status !== "cancelled" &&
          reservation.status !== "blocked" ? (
            <button
              type="button"
              onClick={() => setCancelConfirmationOpen(true)}
              disabled={pending}
              className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50"
            >
              予約をキャンセル
            </button>
          ) : null}
          {reservation.status === "cancelled" && (
            <>
              <button
                type="button"
                onClick={handleRestoreFromCancelled}
                disabled={pending}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
              >
                予約を復元
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={pending}
                className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700"
              >
                完全に削除
              </button>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className={btnSecondary}
        >
          編集
        </button>
        <button type="button" onClick={onClose} className={btnSecondary}>
          閉じる
        </button>
      </ModalFooter>
    </div>
  );
}

type ReceiptIssueResult = {
  receipt_number: string;
  downloadUrl: string;
  emailed_at: string | null;
  email_error: string | null;
  stored: boolean;
  recipient_name?: string;
  amount?: number;
};

type SplitReceiptEntry = {
  recipientName: string;
  email: string;
  amount: string;
};

function ReceiptDialog({
  reservation,
  propertyName,
  roomNumber,
  onClose,
}: {
  reservation: Reservation;
  propertyName: string | null;
  roomNumber: string | null;
  onClose: () => void;
}) {
  const reservationAmount = reservationRevenue(reservation);
  const firstHalf = Math.floor(reservationAmount / 2);
  const secondHalf = reservationAmount - firstHalf;
  const [receiptMode, setReceiptMode] = useState<"single" | "split">("single");
  const [recipientName, setRecipientName] = useState(reservation.guest_name);
  const [description, setDescription] = useState("宿泊代として");
  const [amount, setAmount] = useState(String(reservationRevenue(reservation) || ""));
  const [email, setEmail] = useState(reservation.guest_email ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReceiptIssueResult | null>(null);
  const [splitResults, setSplitResults] = useState<ReceiptIssueResult[] | null>(null);
  const [splitEntries, setSplitEntries] = useState<SplitReceiptEntry[]>([
    { recipientName: reservation.guest_name, email: reservation.guest_email ?? "", amount: String(firstHalf || "") },
    { recipientName: "", email: reservation.guest_email ?? "", amount: String(secondHalf || "") },
  ]);
  const [copied, setCopied] = useState(false);

  const issue = async (sendEmail: boolean) => {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reservationId: reservation.id,
          recipientName,
          description,
          amount: Number(amount),
          email,
          sendEmail,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        error?: string;
        receipt?: ReceiptIssueResult;
      };
      if (!response.ok || !json.receipt) {
        setError(json.error ?? "領収書の発行に失敗しました");
        return;
      }
      setResult(json.receipt);
    } catch (e) {
      console.error("[receipt issue]", e);
      setError(
        "通信が切断されました。領収書が発行済みの可能性があるため、再発行する前に画面を開き直して発行履歴を確認してください。",
      );
    } finally {
      setPending(false);
    }
  };

  const updateSplitEntry = (
    index: number,
    field: keyof SplitReceiptEntry,
    value: string,
  ) => {
    setSplitEntries((entries) =>
      entries.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, [field]: value } : entry,
      ),
    );
  };

  const issueSplit = async (sendEmail: boolean) => {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reservationId: reservation.id,
          description,
          sendEmail,
          receipts: splitEntries.map((entry) => ({
            recipientName: entry.recipientName,
            email: entry.email,
            amount: Number(entry.amount),
          })),
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        error?: string;
        receipts?: ReceiptIssueResult[];
      };
      if (!response.ok || !json.receipts) {
        setError(json.error ?? "分割領収書の発行に失敗しました");
        return;
      }
      setSplitResults(json.receipts);
    } catch (e) {
      console.error("[split receipt issue]", e);
      setError(
        "通信が切断されました。発行済みの可能性があるため、再発行する前に発行履歴を確認してください。",
      );
    } finally {
      setPending(false);
    }
  };

  const copyUrl = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.downloadUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-dialog-title"
      className="fixed inset-0 z-[80] flex bg-black/45 sm:items-center sm:justify-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
    >
      <div className="h-full w-full overflow-auto bg-white shadow-2xl sm:h-auto sm:max-h-[92dvh] sm:max-w-xl sm:rounded-xl">
        <div className="border-b border-neutral-200 px-4 py-4 sm:px-6">
          <h2 id="receipt-dialog-title" className="text-lg font-semibold text-neutral-950">
            {result || splitResults ? "領収書を発行しました" : "領収書を発行"}
          </h2>
          <p className="mt-1 text-sm text-neutral-600">
            {propertyName && roomNumber ? `${propertyName} / ${roomNumber}  ` : ""}
            {reservation.check_in_date} - {reservation.check_out_date}
          </p>
        </div>

        {splitResults ? (
          <div className="space-y-4 px-4 py-5 sm:px-6">
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              1名様分ずつ、2枚の領収書を発行しました。
            </p>
            {splitResults.map((splitResult) => (
              <div key={splitResult.receipt_number} className="rounded-lg border border-neutral-200 p-4">
                <div className="font-semibold text-neutral-950">
                  {splitResult.recipient_name} 様
                </div>
                <div className="mt-1 text-sm text-neutral-600">
                  {splitResult.amount?.toLocaleString("ja-JP")}円・{splitResult.receipt_number}
                </div>
                {splitResult.email_error ? (
                  <p className="mt-2 text-sm text-amber-700">{splitResult.email_error}</p>
                ) : splitResult.emailed_at ? (
                  <p className="mt-2 text-sm text-emerald-700">メール送信済み</p>
                ) : null}
                <a
                  href={splitResult.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-block rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800"
                >
                  PDFを確認
                </a>
              </div>
            ))}
          </div>
        ) : result ? (
          <div className="space-y-4 px-4 py-5 sm:px-6">
            <div className={clsx("rounded-lg border p-4", result.email_error ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50")}>
              <div className={clsx("text-sm font-semibold", result.email_error ? "text-amber-950" : "text-emerald-950")}>{result.receipt_number}</div>
              <p className={clsx("mt-1 text-sm", result.email_error ? "text-amber-900" : "text-emerald-800")}>
                {result.email_error
                  ? result.email_error
                  : result.emailed_at
                  ? `${email} へダウンロードURLを送信しました。`
                  : result.stored
                    ? "発行履歴に保存しました。必要に応じてURLをお客様へ送れます。"
                    : "領収書を発行しました。必要に応じてURLをお客様へ送れます。"}
              </p>
            </div>
            <div>
              <label className="text-xs font-medium text-neutral-600">専用ダウンロードURL</label>
              <div className="mt-1 break-all rounded-md border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700">
                {result.downloadUrl}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={result.downloadUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
              >
                PDFを確認
              </a>
              <button type="button" onClick={copyUrl} className={btnSecondary}>
                {copied ? "コピーしました" : "URLをコピー"}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 px-4 py-5 sm:px-6">
            <div className="inline-flex rounded-lg border border-neutral-300 bg-neutral-100 p-1" role="group" aria-label="領収書の発行方法">
              <button
                type="button"
                aria-pressed={receiptMode === "single"}
                onClick={() => setReceiptMode("single")}
                className={clsx("rounded-md px-3 py-2 text-sm font-medium", receiptMode === "single" ? "bg-white text-neutral-950 shadow-sm" : "text-neutral-600")}
              >
                通常発行
              </button>
              <button
                type="button"
                aria-pressed={receiptMode === "split"}
                disabled={reservation.guest_count !== 2}
                onClick={() => setReceiptMode("split")}
                className={clsx("rounded-md px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40", receiptMode === "split" ? "bg-white text-neutral-950 shadow-sm" : "text-neutral-600")}
              >
                2名分を分割
              </button>
            </div>
            {reservation.guest_count !== 2 ? (
              <p className="text-xs text-neutral-500">分割発行は2名予約の場合に利用できます。</p>
            ) : null}
            <label className="block text-sm font-medium text-neutral-800">
              但し書き <span className="text-red-600">*</span>
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="mt-1.5 w-full rounded-md border border-neutral-300 px-3 py-2.5 font-normal shadow-sm focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-400"
              />
            </label>
            {receiptMode === "single" ? (
              <>
                <label className="block text-sm font-medium text-neutral-800">
                  宛名 <span className="text-red-600">*</span>
                  <input
                    value={recipientName}
                    onChange={(event) => setRecipientName(event.target.value)}
                    className="mt-1.5 w-full rounded-md border border-neutral-300 px-3 py-2.5 font-normal shadow-sm focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                  />
                </label>
                <label className="block text-sm font-medium text-neutral-800">
                  金額（税込） <span className="text-red-600">*</span>
                  <div className="relative mt-1.5">
                    <span className="pointer-events-none absolute left-3 top-2.5 text-neutral-500">¥</span>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                      className="w-full rounded-md border border-neutral-300 py-2.5 pl-7 pr-3 font-normal shadow-sm focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                    />
                  </div>
                </label>
                <label className="block text-sm font-medium text-neutral-800">
                  送信先メール
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="発行のみの場合は空欄でも可"
                    className="mt-1.5 w-full rounded-md border border-neutral-300 px-3 py-2.5 font-normal shadow-sm focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                  />
                </label>
              </>
            ) : (
              <div className="space-y-3">
                {splitEntries.map((entry, index) => (
                  <fieldset key={index} className="rounded-lg border border-neutral-200 p-4">
                    <legend className="px-1 text-sm font-semibold text-neutral-950">{index + 1}人目</legend>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-sm font-medium text-neutral-800 sm:col-span-2">
                        宛名 <span className="text-red-600">*</span>
                        <input
                          value={entry.recipientName}
                          onChange={(event) => updateSplitEntry(index, "recipientName", event.target.value)}
                          className="mt-1.5 w-full rounded-md border border-neutral-300 px-3 py-2.5 font-normal shadow-sm focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                        />
                      </label>
                      <label className="text-sm font-medium text-neutral-800">
                        金額（税込） <span className="text-red-600">*</span>
                        <div className="relative mt-1.5">
                          <span className="pointer-events-none absolute left-3 top-2.5 text-neutral-500">¥</span>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={entry.amount}
                            onChange={(event) => updateSplitEntry(index, "amount", event.target.value)}
                            className="w-full rounded-md border border-neutral-300 py-2.5 pl-7 pr-3 font-normal shadow-sm focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                          />
                        </div>
                      </label>
                      <label className="text-sm font-medium text-neutral-800">
                        送信先メール
                        <input
                          type="email"
                          value={entry.email}
                          onChange={(event) => updateSplitEntry(index, "email", event.target.value)}
                          placeholder="発行のみの場合は空欄でも可"
                          className="mt-1.5 w-full rounded-md border border-neutral-300 px-3 py-2.5 font-normal shadow-sm focus:border-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-400"
                        />
                      </label>
                    </div>
                  </fieldset>
                ))}
                <div className="flex justify-between rounded-md bg-neutral-100 px-3 py-2 text-sm">
                  <span>2枚の合計</span>
                  <span className={clsx("font-semibold", splitEntries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0) === reservationAmount ? "text-emerald-700" : "text-red-700")}>
                    {splitEntries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0).toLocaleString("ja-JP")}円 / 予約総額 {reservationAmount.toLocaleString("ja-JP")}円
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-neutral-500">各領収書には1名分の宿泊税（1泊200円）が表示されます。</p>
              </div>
            )}
            <p className="rounded-md bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
              発行後の内容は変更されません。訂正が必要な場合は、正しい内容で再発行してください。
            </p>
            {error ? <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
          </div>
        )}

        <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-4 sm:px-6">
          <button type="button" onClick={onClose} disabled={pending} className={btnSecondary}>
            {result || splitResults ? "閉じる" : "キャンセル"}
          </button>
          {!result && !splitResults ? (
            <>
              <button
                type="button"
                onClick={() => receiptMode === "split" ? issueSplit(false) : issue(false)}
                disabled={
                  pending ||
                  !description.trim() ||
                  (receiptMode === "single"
                    ? !recipientName.trim() || Number(amount) <= 0
                    : splitEntries.some((entry) => !entry.recipientName.trim() || Number(entry.amount) <= 0) ||
                      splitEntries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0) !== reservationAmount)
                }
                className={btnSecondary}
              >
                {pending ? "発行中..." : receiptMode === "split" ? "2枚を発行" : "発行のみ"}
              </button>
              <button
                type="button"
                onClick={() => receiptMode === "split" ? issueSplit(true) : issue(true)}
                disabled={
                  pending ||
                  !description.trim() ||
                  (receiptMode === "single"
                    ? !recipientName.trim() || Number(amount) <= 0 || !email.trim()
                    : splitEntries.some((entry) => !entry.recipientName.trim() || Number(entry.amount) <= 0 || !entry.email.trim()) ||
                      splitEntries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0) !== reservationAmount)
                }
                className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pending ? "発行・送信中..." : receiptMode === "split" ? "2枚を発行してメール送信" : "発行してメール送信"}
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function EditReservationForm({
  reservation,
  property,
  room,
  rooms,
  properties,
  onCancel,
  onSaved,
}: {
  reservation: Reservation;
  property: Property | undefined;
  room: Room | undefined;
  rooms: Room[];
  properties: Property[];
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [checkIn, setCheckIn] = useState(reservation.check_in_date);
  const [checkOut, setCheckOut] = useState(reservation.check_out_date);
  const [ratesOpen, setRatesOpen] = useState(false);
  const [ratesEdited, setRatesEdited] = useState(false);
  const [{ rates: initialRates, estimated }] = useState(() => reservationNightlyRates(reservation));
  const [draft, setDraft] = useState(() => new Map(initialRates.map((rate) => [rate.date, rate])));
  const ratesId = useId();
  const dates = stayDates(checkIn, checkOut);
  const rates = dates.map((date) => draft.get(date) ?? { date, amount: null, breakfast: 0 });
  const totals = sumNightlyRates(rates);
  const missing = rates.filter((rate) => rate.amount === null).length;
  const today = hotelToday();
  const todayRate = rates.find((rate) => rate.date === today);
  const datesChanged = checkIn !== reservation.check_in_date || checkOut !== reservation.check_out_date;

  function editRate(rate: NightlyRate, field: "room" | "breakfast", value: string) {
    const room = field === "room" ? (value === "" ? null : Number(value)) : nightlyRoomAmount(rate);
    const breakfast = field === "breakfast" ? Number(value) : rate.breakfast;
    applyRateUpdates([{ date: rate.date, breakfast, amount: room === null ? null : room + breakfast }]);
  }

  function applyRateUpdates(updates: NightlyRate[]) {
    setDraft((previous) => {
      const updated = new Map(previous);
      for (const rate of updates) updated.set(rate.date, rate);
      return updated;
    });
    setRatesEdited(true);
  }

  const handleSubmit = (formData: FormData) => {
    const checkInDate = String(formData.get("check_in_date"));
    const checkOutDate = String(formData.get("check_out_date"));
    if (!dates.length) {
      setError("チェックアウト日はチェックイン日より後にしてください。");
      return;
    }
    const saveRates = ratesEdited || datesChanged;
    if (saveRates) {
      const issue = validateNightlyRates(rates, dates) ?? (datesChanged && missing && reservationRevenue(reservation) > 0
        ? "日程を変更する場合は、新しい宿泊日すべての料金を入力してください。"
        : null);
      if (issue) {
        setRatesOpen(true);
        setError(issue);
        return;
      }
    }

    startTransition(async () => {
      setError(null);
      try {
        const nextRoomId = String(formData.get("room_id") || "");
        const result = await updateReservation({
          id: reservation.id,
          expectedUpdatedAt: reservation.updated_at,
          nightlyRates: saveRates ? rates : undefined,
          room_id: nextRoomId,
          guest_name: String(formData.get("guest_name")),
          guest_phone: String(formData.get("guest_phone") || ""),
          guest_email: String(formData.get("guest_email") || ""),
          guest_count: Number(formData.get("guest_count")) || 1,
          check_in_date: checkInDate,
          check_in_time: String(formData.get("check_in_time") || "15:00"),
          check_out_date: checkOutDate,
          check_out_time: String(formData.get("check_out_time") || "10:00"),
          payment_method: String(formData.get("payment_method")) as PaymentMethod,
          smart_key_code: String(formData.get("smart_key_code") || ""),
          special_notes: String(formData.get("special_notes") || ""),
          source: String(formData.get("source") || ""),
        });
        if (result.error) setError(result.error);
        else onSaved();
      } catch (submitError) {
        console.error("[EditReservationForm] submit failed", submitError);
        setError("通信に失敗しました。接続を確認して、もう一度保存してください。");
      }
    });
  };

  return (
    <form action={handleSubmit}>
      <ModalHeader
        title="予約を編集"
        subtitle={
          property && room
            ? `${property.name} / ${room.room_number}`
            : "部屋情報なし"
        }
        onClose={onCancel}
      />

      <div className="space-y-4 px-4 py-4 sm:px-6 sm:py-5">
        <Field label="ゲスト名" required>
          <input
            name="guest_name"
            required
            defaultValue={reservation.guest_name}
            className={inputCls}
          />
        </Field>

        <Field label="部屋" required>
          <select
            name="room_id"
            required
            defaultValue={reservation.room_id ?? ""}
            className={inputCls}
          >
            <option value="" disabled>部屋を選択</option>
            <RoomOptions rooms={rooms} properties={properties} />
          </select>
          <span className="mt-1 block text-xs text-neutral-500">
            スマートフォンではここから部屋を変更できます。
          </span>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="電話番号">
            <input
              name="guest_phone"
              defaultValue={reservation.guest_phone ?? ""}
              className={inputCls}
            />
          </Field>
          <Field label="人数" required>
            <input
              name="guest_count"
              type="number"
              min={1}
              max={10}
              defaultValue={reservation.guest_count}
              required
              className={inputCls}
            />
          </Field>
        </div>

        <Field label="メールアドレス">
          <input
            name="guest_email"
            type="email"
            autoComplete="email"
            defaultValue={reservation.guest_email ?? ""}
            className={inputCls}
            placeholder="guest@example.com"
          />
          <span className="mt-1 block text-xs text-neutral-500">
            登録するとチェックイン案内メールを送信できます。
          </span>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="チェックイン日" required>
            <input
              name="check_in_date"
              type="date"
              value={checkIn}
              onChange={(event) => setCheckIn(event.target.value)}
              required
              className={inputCls}
            />
          </Field>
          <Field label="時刻">
            <input
              name="check_in_time"
              type="time"
              defaultValue={reservation.check_in_time?.slice(0, 5)}
              className={inputCls}
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="チェックアウト日" required>
            <input
              name="check_out_date"
              type="date"
              value={checkOut}
              onChange={(event) => setCheckOut(event.target.value)}
              required
              className={inputCls}
            />
          </Field>
          <Field label="時刻">
            <input
              name="check_out_time"
              type="time"
              defaultValue={reservation.check_out_time?.slice(0, 5)}
              className={inputCls}
            />
          </Field>
        </div>

        <Field label="支払方法" required>
          <div className="flex gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="payment_method"
                value="online"
                defaultChecked={reservation.payment_method === "online"}
                required
              />
              オンライン
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="payment_method"
                value="onsite"
                defaultChecked={reservation.payment_method === "onsite"}
              />
              現地決済
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="payment_method"
                value="accounts_receivable"
                defaultChecked={reservation.payment_method === "accounts_receivable"}
              />
              売掛
            </label>
          </div>
        </Field>

        <Field label="スマートキー番号">
          <input
            name="smart_key_code"
            defaultValue={reservation.smart_key_code ?? ""}
            className={inputCls}
          />
        </Field>

        <section className="rounded-lg border border-neutral-200" aria-label="宿泊料金">
          <div className="space-y-3 p-3 sm:p-4">
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-sm font-medium text-neutral-700">当日宿泊料金（税込）</dt>
                <dd className="mt-1 font-semibold tabular-nums">
                  {todayRate?.amount != null ? `${todayRate.amount.toLocaleString("ja-JP")}円` : todayRate ? "未設定" : "対象外"}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-neutral-700">合計宿泊料金（税込）</dt>
                <dd className="mt-1 font-semibold tabular-nums" aria-live="polite">
                  {rates.length > missing ? `${totals.amount.toLocaleString("ja-JP")}円` : "未設定"}
                </dd>
              </div>
            </dl>
            {estimated && !ratesEdited ? <p className="text-sm text-amber-900">既存の総額を泊数で仮配分しています。日別の金額を入力して保存すると確定します。</p> : null}
            {missing > 0 ? <p className="text-sm text-neutral-700">料金未設定：{missing}泊</p> : null}
            <button type="button" className={`${btnSecondary} min-h-11`} aria-expanded={ratesOpen} aria-controls={ratesId} disabled={!dates.length} onClick={() => setRatesOpen(!ratesOpen)}>
              {ratesOpen ? "日ごとの料金を閉じる" : `日ごと宿泊料金を設定（${dates.length}泊）`}
            </button>
          </div>
          {ratesOpen ? <div id={ratesId} className="border-t border-neutral-200 px-3 py-3 sm:px-4">
            <p className="mb-3 text-sm text-neutral-700">朝食代と宿泊代を入力すると、朝食込みの合計金額が自動で更新されます。</p>
            <BulkNightlyRates rates={rates} disabled={pending} onApply={applyRateUpdates} />
            <table className="w-full table-fixed text-left text-sm">
              <thead className="bg-neutral-50 text-neutral-700">
                <tr>
                  <th scope="col" className="w-[26%] px-1 py-2 font-medium sm:px-2">宿泊日</th>
                  <th scope="col" className="w-[23%] px-1 py-2 font-medium sm:px-2">朝食代</th>
                  <th scope="col" className="w-[25%] px-1 py-2 font-medium sm:px-2">宿泊代</th>
                  <th scope="col" className="px-1 py-2 text-right font-medium sm:px-2">合計金額</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200">
                {rates.map((rate) => <tr key={rate.date}>
                  <th scope="row" className="break-words px-1 py-2 text-xs font-medium tabular-nums sm:px-2 sm:text-sm">{rate.date.replaceAll("-", "/")}</th>
                  <td className="px-1 py-2 sm:px-2"><input type="number" min={0} step={1} inputMode="numeric" aria-label={`${rate.date}の朝食代`} value={rate.breakfast} onChange={(event) => editRate(rate, "breakfast", event.target.value)} className={nightlyAmountInputCls} /></td>
                  <td className="px-1 py-2 sm:px-2"><input type="number" min={0} step={1} inputMode="numeric" aria-label={`${rate.date}の宿泊代`} value={nightlyRoomAmount(rate) ?? ""} placeholder="未設定" onChange={(event) => editRate(rate, "room", event.target.value)} className={nightlyAmountInputCls} /></td>
                  <td className="break-words px-1 py-2 text-right font-medium tabular-nums sm:px-2">{rate.amount === null ? "未設定" : `${rate.amount.toLocaleString("ja-JP")}円`}</td>
                </tr>)}
              </tbody>
              <tfoot className="border-t border-neutral-200 bg-neutral-50 font-semibold tabular-nums">
                <tr>
                  <th scope="row" className="px-1 py-2 sm:px-2">合計</th>
                  <td className="break-words px-1 py-2 sm:px-2">{totals.breakfast.toLocaleString("ja-JP")}円</td>
                  <td className="break-words px-1 py-2 sm:px-2">{rates.length > missing ? `${totals.room.toLocaleString("ja-JP")}円` : "未設定"}</td>
                  <td className="break-words px-1 py-2 text-right sm:px-2">{rates.length > missing ? `${totals.amount.toLocaleString("ja-JP")}円` : "未設定"}</td>
                </tr>
              </tfoot>
            </table>
            {estimated && !ratesEdited ? <button type="button" className={`${btnSecondary} mt-3 min-h-11`} onClick={() => setRatesEdited(true)}>この日別料金を使う</button> : null}
          </div> : null}
        </section>

        <Field label="特記事項">
          <textarea
            name="special_notes"
            rows={2}
            defaultValue={reservationMemo(reservation)}
            className={inputCls}
          />
        </Field>

        <Field label="予約元">
          <select name="source" defaultValue={reservation.source ?? "manual"} className={inputCls}>
            {reservation.source && !["manual", "phone", "onsite", "stripe_web", "rakuten_oyado"].includes(reservation.source) ? <option value={reservation.source}>{reservation.source}（既存値）</option> : null}
            <option value="manual">手入力・その他</option>
            <option value="phone">電話予約</option>
            <option value="onsite">現地予約</option>
            <option value="stripe_web">公式サイト</option>
            <option value="rakuten_oyado">楽天</option>
          </select>
        </Field>

      </div>

      <ModalFooter>
        {error ? (
          <p
            role="alert"
            aria-live="assertive"
            className="w-full rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {error}
          </p>
        ) : null}
        <button type="button" onClick={onCancel} className={btnSecondary}>
          戻る
        </button>
        <button type="submit" disabled={pending} className={btnPrimary}>
          {pending ? "保存中..." : "保存"}
        </button>
      </ModalFooter>
    </form>
  );
}

// ============================================================
// Shared bits
// ============================================================

function ModalHeader({
  title,
  subtitle,
  onClose,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
}) {
  return (
    <div className="sticky top-0 z-10 flex items-start justify-between border-b border-neutral-200 bg-white px-4 py-3.5 sm:px-6 sm:py-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {subtitle ? (
          <p className="mt-0.5 text-sm text-neutral-500">{subtitle}</p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onClose}
        className="-m-1 rounded-md p-2 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
        aria-label="閉じる"
      >
        ✕
      </button>
    </div>
  );
}

function ModalFooter({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-3 sm:px-6">
      {children}
    </div>
  );
}

function RoomOptions({ rooms, properties }: { rooms: Room[]; properties: Property[] }) {
  const sortedProperties = [...properties].sort(
    (a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name, "ja"),
  );
  const knownPropertyIds = new Set(sortedProperties.map((item) => item.id));
  const ungroupedRooms = rooms.filter((candidate) => !knownPropertyIds.has(candidate.property_id));

  const renderRoom = (candidate: Room) => (
    <option key={candidate.id} value={candidate.id}>
      {candidate.room_number}号室 — {roomTypeLabel(candidate.room_type)}
    </option>
  );

  return (
    <>
      {sortedProperties.map((hotel) => {
        const hotelRooms = rooms
          .filter((candidate) => candidate.property_id === hotel.id)
          .sort(
            (a, b) =>
              a.display_order - b.display_order ||
              a.room_number.localeCompare(b.room_number, "ja", { numeric: true }),
          );
        if (hotelRooms.length === 0) return null;
        return (
          <optgroup key={hotel.id} label={`── ${hotel.name} ──`}>
            {hotelRooms.map(renderRoom)}
          </optgroup>
        );
      })}
      {ungroupedRooms.length > 0 ? (
        <optgroup label="── その他の施設 ──">
          {ungroupedRooms
            .sort((a, b) => a.room_number.localeCompare(b.room_number, "ja", { numeric: true }))
            .map(renderRoom)}
        </optgroup>
      ) : null}
    </>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-neutral-700">
        {label}
        {required ? <span className="ml-1 text-red-500">*</span> : null}
      </span>
      {children}
    </label>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[120px_1fr] items-baseline gap-3">
      <span className="text-xs text-neutral-500">{label}</span>
      <span>{children}</span>
    </div>
  );
}

function StatusRow({ status }: { status: ReservationStatus }) {
  const map: Record<
    ReservationStatus,
    { label: string; cls: string }
  > = {
    confirmed: { label: "予約確定", cls: "bg-sky-100 text-sky-800" },
    checked_in: {
      label: "チェックイン済み",
      cls: "bg-emerald-100 text-emerald-800",
    },
    checked_out: {
      label: "チェックアウト済み",
      cls: "bg-neutral-100 text-neutral-700",
    },
    cancelled: { label: "キャンセル", cls: "bg-red-100 text-red-800" },
    blocked: {
      label: "楽天停止（ICSブロック）",
      cls: "bg-violet-100 text-violet-900",
    },
  };
  const { label, cls } = map[status];
  return (
    <div className="grid grid-cols-[120px_1fr] items-baseline gap-3">
      <span className="text-xs text-neutral-500">ステータス</span>
      <span
        className={clsx(
          "inline-block rounded-md px-2 py-0.5 text-xs font-medium",
          cls,
        )}
      >
        {label}
      </span>
    </div>
  );
}

const inputCls =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-neutral-900 focus:outline-none";
const nightlyAmountInputCls = "min-h-11 w-full min-w-0 rounded-md border border-neutral-300 bg-white px-1 text-base tabular-nums shadow-sm [appearance:textfield] focus-visible:outline-2 focus-visible:outline-blue-700 sm:px-2 sm:text-sm [&::-webkit-inner-spin-button]:appearance-none";
const btnPrimary =
  "rounded-md bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50";
const btnSecondary =
  "rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50";
