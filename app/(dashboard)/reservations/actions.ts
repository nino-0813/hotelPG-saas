"use server";

import { revalidatePath } from "next/cache";
import { sendMail } from "@/lib/gmail";
import { buildReservationConfirmedEmail } from "@/lib/mail/reservation-confirmed";
import {
  defaultThankYouTemplate,
  fillThankYouTemplate,
  isThankYouSegment,
  thankYouTemplateKey,
  type ThankYouSegment,
} from "@/lib/mail/thank-you";
import { reservationBreakfastFee, reservationRevenue, withReservationAmounts } from "@/lib/revenue";
import { dateOrdinal, stayDates, sumNightlyRates, validateNightlyRates, type NightlyRate } from "@/lib/reservations/nightly-rates";
import { createClient } from "@/lib/supabase/server";
import type {
  PaymentMethod,
  ReservationStatus,
} from "@/lib/types/database";

export type CreateReservationInput = {
  room_id: string;
  guest_name: string;
  guest_phone?: string;
  guest_email?: string;
  guest_count: number;
  check_in_date: string;
  check_in_time?: string;
  check_out_date: string;
  check_out_time?: string;
  payment_method: PaymentMethod;
  smart_key_code?: string;
  special_notes?: string;
  source?: string;
};

export async function createReservation(input: CreateReservationInput) {
  const supabase = await createClient();

  const guestEmail = input.guest_email?.trim() || null;
  if (guestEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail)) {
    return { error: "メールアドレスの形式を確認してください。" };
  }

  const { data: blocked } = await supabase.from("room_blocks").select("id").eq("room_id", input.room_id).eq("is_active", true).lt("start_date", input.check_out_date).gte("end_date", input.check_in_date).limit(1);
  if (blocked?.length) return { error: "選択した部屋はこの期間、緊急用としてブロックされています。" };

  const payload = {
    room_id: input.room_id,
    guest_name: input.guest_name.trim(),
    guest_phone: input.guest_phone?.trim() || null,
    guest_email: guestEmail,
    guest_count: input.guest_count,
    check_in_date: input.check_in_date,
    check_in_time: input.check_in_time || "15:00",
    check_out_date: input.check_out_date,
    check_out_time: input.check_out_time || "10:00",
    payment_method: input.payment_method,
    smart_key_code: input.smart_key_code?.trim() || null,
    special_notes: input.special_notes?.trim() || null,
    source: input.source?.trim() || "manual",
    status: "confirmed" as const,
  };

  const { data, error } = await supabase
    .from("reservations")
    .insert(payload)
    .select("id")
    .single();

  console.log("[createReservation] insert result:", { data, error });
  console.log("[createReservation] insert ok:", !error);
  console.log("[createReservation] reservation id:", data?.id ?? null);

  if (error) return { error: error.message };

  if (data?.id) {
    const { error: logErr } = await supabase.from("reservation_logs").insert({
      reservation_id: data.id,
      action: "created",
    });
    if (logErr) console.error("[reservation_logs] insert failed", logErr.message);
  }

  revalidatePath("/reservations");
  revalidatePath("/tasks");
  return { ok: true, id: data?.id };
}

export type UpdateReservationInput = Partial<CreateReservationInput> & {
  id: string;
  expectedUpdatedAt?: string;
  nightlyRates?: NightlyRate[];
};

const editableReservationFields = [
  "room_id", "guest_name", "guest_phone", "guest_email", "guest_count", "check_in_date", "check_in_time",
  "check_out_date", "check_out_time", "payment_method", "smart_key_code", "special_notes", "source",
] as const satisfies ReadonlyArray<keyof CreateReservationInput>;

export async function updateReservation(input: UpdateReservationInput) {
  const supabase = await createClient();
  const { id, expectedUpdatedAt, nightlyRates, ...rest } = input;
  const changedError = "編集中に予約が更新されました。画面を更新してから入力し直してください。";

  const { data: current, error: fetchError } = await supabase
    .from("reservations")
    .select("id, room_id, check_in_date, check_out_date, status, updated_at, special_notes, nightly_rates")
    .eq("id", id)
    .maybeSingle();

  if (fetchError) return { error: `予約の読み込みに失敗しました: ${fetchError.message}` };
  if (!current) return { error: "予約が見つかりません。画面を更新してやり直してください。" };
  if (expectedUpdatedAt && expectedUpdatedAt !== current.updated_at) return { error: changedError };

  const guestName = input.guest_name?.trim();
  if (input.guest_name !== undefined && !guestName) {
    return { error: "ゲスト名を入力してください。" };
  }
  if (input.guest_count !== undefined && input.guest_count < 1) {
    return { error: "人数は1名以上で入力してください。" };
  }
  const guestEmail = input.guest_email?.trim();
  if (input.guest_email !== undefined && guestEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail)) {
    return { error: "メールアドレスの形式を確認してください。" };
  }

  const nextRoomId = input.room_id ?? current.room_id;
  const nextCheckIn = input.check_in_date ?? current.check_in_date;
  const nextCheckOut = input.check_out_date ?? current.check_out_date;

  if (!(dateOrdinal(nextCheckOut) > dateOrdinal(nextCheckIn))) {
    return { error: "チェックアウト日はチェックイン日より後にしてください。" };
  }

  const datesChanged = nextCheckIn !== current.check_in_date || nextCheckOut !== current.check_out_date;
  if (nightlyRates !== undefined) {
    const issue = validateNightlyRates(nightlyRates, stayDates(nextCheckIn, nextCheckOut));
    if (issue) return { error: issue };
    if (datesChanged && reservationRevenue(current) > 0 && nightlyRates.some((rate) => rate.amount === null)) {
      return { error: "日程を変更する場合は、新しい宿泊日すべての料金を入力してください。" };
    }
  } else if (datesChanged) {
    return { error: "日程を変更する場合は、日ごとの宿泊料金も確認してください。" };
  }

  if (nextRoomId && current.status !== "cancelled") {
    const { data: blocked } = await supabase.from("room_blocks").select("id").eq("room_id", nextRoomId).eq("is_active", true).lt("start_date", nextCheckOut).gte("end_date", nextCheckIn).limit(1);
    if (blocked?.length) return { error: "選択した部屋はこの期間、緊急用としてブロックされています。" };
    const { data: overlaps, error: overlapError } = await supabase
      .from("reservations")
      .select("id, guest_name")
      .eq("room_id", nextRoomId)
      .neq("status", "cancelled")
      .neq("id", id)
      .lt("check_in_date", nextCheckOut)
      .gt("check_out_date", nextCheckIn)
      .limit(1);

    if (overlapError) {
      return { error: `空室確認に失敗しました: ${overlapError.message}` };
    }
    if (overlaps && overlaps.length > 0) {
      return {
        error: `選択した部屋と日程に重なる予約があります（${overlaps[0].guest_name ?? "他予約"}）。部屋または日程を変更してください。`,
      };
    }
  }

  const payload: Record<string, unknown> = {};
  for (const k of editableReservationFields) {
    const v = rest[k];
    if (v === undefined) continue;
    if (typeof v === "string") {
      payload[k] = v.trim() || null;
    } else {
      payload[k] = v;
    }
  }

  const totals = nightlyRates === undefined
    ? { amount: reservationRevenue(current), breakfast: reservationBreakfastFee(current) }
    : sumNightlyRates(nightlyRates);
  if (rest.special_notes !== undefined || nightlyRates !== undefined) {
    payload.special_notes = withReservationAmounts(rest.special_notes ?? current.special_notes ?? "", totals.amount, totals.breakfast) || null;
  }
  if (nightlyRates !== undefined) {
    payload.nightly_rates = nightlyRates.map(({ date, amount, breakfast }) => ({ date, amount, breakfast }));
  }

  const { data: updated, error } = await supabase
    .from("reservations")
    .update(payload)
    .eq("id", id)
    .eq("updated_at", current.updated_at)
    .select("id")
    .maybeSingle();

  if (error) {
    if (error.code === "23P01" || /no_overlap|overlap/i.test(error.message)) {
      return {
        error: "保存中に他の予約が入り、日程が重なりました。画面を更新し、別の部屋または日程を選んでください。",
      };
    }
    console.error("[updateReservation] update failed", {
      reservationId: id,
      code: error.code,
      message: error.message,
    });
    return { error: `保存に失敗しました: ${error.message}` };
  }
  if (!updated) {
    return { error: changedError };
  }

  revalidatePath("/reservations");
  revalidatePath("/reservations/list");
  revalidatePath("/customers");
  revalidatePath("/reports");
  revalidatePath("/tasks");
  revalidatePath("/rooms");
  return { ok: true };
}

export async function moveReservationRoom(input: {
  id: string;
  room_id: string;
}) {
  const supabase = await createClient();

  const { data: r, error: fetchErr } = await supabase
    .from("reservations")
    .select("id, room_id, check_in_date, check_out_date, status, guest_name")
    .eq("id", input.id)
    .single();

  if (fetchErr || !r) return { error: fetchErr?.message ?? "予約が見つかりません" };
  if (r.status === "cancelled") {
    return { error: "キャンセル済みの予約は移動できません" };
  }
  if (!r.room_id) {
    return { error: "部屋未割当の予約は予約一覧の「部屋割当」から割り当ててください" };
  }
  if (r.room_id === input.room_id) {
    return { ok: true as const };
  }

  const { data: blocked } = await supabase.from("room_blocks").select("id").eq("room_id", input.room_id).eq("is_active", true).lt("start_date", r.check_out_date).gte("end_date", r.check_in_date).limit(1);
  if (blocked?.length) return { error: "移動先の部屋はこの期間、緊急用としてブロックされています。" };

  const { data: overlaps, error: overlapErr } = await supabase
    .from("reservations")
    .select("id, guest_name")
    .eq("room_id", input.room_id)
    .neq("status", "cancelled")
    .neq("id", input.id)
    .lt("check_in_date", r.check_out_date)
    .gt("check_out_date", r.check_in_date);

  if (overlapErr) return { error: overlapErr.message };
  if (overlaps && overlaps.length > 0) {
    const other = overlaps[0].guest_name ?? "他予約";
    return {
      error: `移動先の部屋に重なる予約があります（${other}）`,
    };
  }

  const { error } = await supabase
    .from("reservations")
    .update({ room_id: input.room_id })
    .eq("id", input.id);

  if (error) return { error: error.message };

  revalidatePath("/reservations");
  revalidatePath("/tasks");
  revalidatePath("/rooms");
  return { ok: true as const };
}

export async function changeReservationStatus(
  id: string,
  status: ReservationStatus,
) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("reservations")
    .update({ status })
    .eq("id", id);

  if (error) return { error: error.message };

  revalidatePath("/reservations");
  revalidatePath("/tasks");
  return { ok: true };
}

export async function deleteReservation(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("reservations").delete().eq("id", id);

  if (error) return { error: error.message };

  revalidatePath("/reservations");
  revalidatePath("/tasks");
  return { ok: true };
}

export type AssignReservationInput = {
  id: string;
  room_id: string;
  smart_key_code?: string;
  special_notes?: string;
};

/**
 * Assign a room and key code to a pending (room_id = NULL) reservation.
 * The DB trigger fires task generation as soon as room_id transitions to a value.
 */
export async function assignReservationRoom(input: AssignReservationInput) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("reservations")
    .update({
      room_id: input.room_id,
      smart_key_code: input.smart_key_code?.trim() || null,
      special_notes: input.special_notes?.trim() || null,
    })
    .eq("id", input.id);

  if (error) return { error: error.message };

  revalidatePath("/reservations");
  revalidatePath("/tasks");
  return { ok: true };
}

/**
 * Safety: sync external calendars before creating manual reservations.
 * This reduces the chance of double booking due to stale OTA data.
 */
export async function syncExternalCalendars() {
  const { syncAllEnabledCalendars } = await import("@/lib/ical/sync");
  const supabase = await createClient();
  const results = await syncAllEnabledCalendars(supabase);
  revalidatePath("/reservations");
  revalidatePath("/external-calendars");
  return {
    ok: true as const,
    results,
  };
}

function propertyLabelFromCode(code: string | null | undefined) {
  if (code === "PG1") return "HOTEL PG I";
  if (code === "PG2") return "HOTEL PG II";
  if (code === "PG3") return "HOTEL PG III";
  return "HOTEL PG";
}

function templateFooterContacts() {
  return [
    "",
    "ご不明な点やお困りの際は、お電話またはメッセージにて、サポートいたします。",
    "どうぞお気軽にご連絡ください。",
    "",
    "電話対応は18:00まで",
    "",
    "HOTEL PG -Ⅰ-",
    "住所: 尾道市因島土生町1896-17",
    "旅館業法に基づく営業許可番号: 尾市環指令第301号",
    "電話: 070-8328-9154",
    "チェックイン: 15:00〜18:00 / チェックアウト: 10:00",
    "",
    "HOTEL PG -Ⅱ-",
    "住所: 尾道市因島土生町1896-8",
    "旅館業法に基づく営業許可番号: 尾市環指令第753号",
    "電話: 070-8328-9154",
    "チェックイン: 15:00〜18:00 / チェックアウト: 10:00",
    "",
    "HOTEL PG -Ⅲ-",
    "住所: 広島県尾道市因島土生町1747-5",
    "旅館業法に基づく営業許可番号: 尾市環指令第083142号",
    "電話: 070-8328-9154",
    "チェックイン: 15:00〜18:00 / チェックアウト: 10:00",
  ].join("\n");
}

function templateFooterContactsEn() {
  return [
    "",
    "If you have any questions or need assistance, please contact us by phone or message.",
    "Telephone support is available until 6:00 PM.",
    "",
    "HOTEL PG I",
    "Address: 1896-17 Habu-cho, Innoshima, Onomichi, Hiroshima",
    "Phone: 070-8328-9154",
    "Check-in: 3:00 PM–6:00 PM / Check-out: by 10:00 AM",
    "",
    "HOTEL PG II",
    "Address: 1896-8 Habu-cho, Innoshima, Onomichi, Hiroshima",
    "Phone: 070-8328-9154",
    "Check-in: 3:00 PM–6:00 PM / Check-out: by 10:00 AM",
    "",
    "HOTEL PG III",
    "Address: 1747-5 Habu-cho, Innoshima, Onomichi, Hiroshima",
    "Phone: 070-8328-9154",
    "Check-in: 3:00 PM–6:00 PM / Check-out: by 10:00 AM",
  ].join("\n");
}

/** HOTEL PG I エントランス共用ロック（部屋キーとは別） */
const PG1_ENTRANCE_UNLOCK = "4228＊";

function buildCheckInBodyPG1(args: {
  guestName: string;
  checkInDate: string;
  roomNumber: string | null;
  smartKeyCode: string | null;
}) {
  const room = args.roomNumber ?? "◯";
  const roomKey = args.smartKeyCode ? `${args.smartKeyCode}＊` : "◯◯◯◯＊";
  const dateYmd = args.checkInDate.replace(/-/g, "/");

  return [
    "HOTELPG Iチェックインのご案内",
    "",
    `${args.guestName}様`,
    "",
    `この度は HOTEL PG I にご予約いただき、誠にありがとうございます。`,
    `${dateYmd}チェックインのご案内です。`,
    "",
    "当ホテルではフロントを設けておらず、常駐スタッフもおりません。",
    "そのため セルフチェックイン方式 でご案内させていただいております。",
    "チェックインは15:00〜18:00の間でお願いしております。",
    "セルフチェックインの方法につきまして、下記の通りご案内申し上げます。",
    "",
    "■ HOTEL入口のロック解除方法",
    "1.    パネルに手をかざしてください。",
    "2.    表示された2つの数字を押してください。",
    `3.    ロック解除番号「${PG1_ENTRANCE_UNLOCK}」を入力してください。`,
    "",
    "■ ご注意事項",
    "館内は 土足厳禁 となっております。",
    "お手数ですが、下駄箱にご用意しておりますスリッパをご利用ください。",
    "",
    "■ お部屋のご案内",
    `階段を上がって【${room}】のお部屋でございます。`,
    "お部屋のドアも、入口と同じ手順で解除いただけます。",
    "ロック解除番号は 下記の通りです。",
    `PG I【${room}】「${roomKey}」`,
    "",
    "■ お車でお越しのお客様へ",
    "駐車場をご用意させていただくため、お手数ですが お車の種類 をお知らせいただけますと幸いです。",
    "",
    "■ 自転車でお越しのお客様へ",
    "ホテル敷地内に駐車場があります。空いている駐車スペースをご利用下さい。",
    "",
    "■ ご朝食について",
    "ご朝食は、有料でご用意しております。",
    "ホテルの隣の建物にあるおばんざいアゲハ食堂にてお召し上がりいただけます。",
    "営業時間：8:00〜10:00",
    "月・水・金：【洋食】",
    "火・木・土・日：【和食】",
    "料金：880円（税込）",
    templateFooterContacts(),
  ].join("\n");
}

function buildCheckInBodyPG2(args: {
  guestName: string;
  checkInDate: string;
  roomNumber: string | null;
  smartKeyCode: string | null;
}) {
  const room = args.roomNumber ?? "◯";
  const key = args.smartKeyCode ?? "◯◯◯◯";
  const dateYmd = args.checkInDate.replace(/-/g, "/");

  const pg2Meta = (() => {
    const r = (room ?? "").trim().toUpperCase();
    const colorMap: Record<string, string> = {
      A: "青",
      B: "灰",
      C: "緑",
      D: "黒",
      E: "オレンジ",
    };
    const floor = r === "A" || r === "B" ? "2階" : r ? "1階" : "◯階";
    const color = colorMap[r] ?? "◯色";
    return { floor, color };
  })();

  return [
    "HOTELPG II チェックインのご案内",
    "",
    `${args.guestName}様`,
    "",
    `この度は HOTEL PG II にご予約いただき、誠にありがとうございます。`,
    `${dateYmd}チェックインのご案内です。`,
    "",
    "当ホテルではフロントを設けておらず、常駐スタッフもおりません。",
    "そのため セルフチェックイン方式 でご案内させていただいております。",
    "チェックインは15:00〜18:00の間でお願いしております。",
    "当ホテル1階エントランスにキーボックスを設けておりますので、下記をご参照下さいませ。",
    "",
    "■ チェックインのご案内",
    "ご到着されましたら、HOTEL PG II 1階、一番手前の入口 からエントランスへお入りください。",
    "エントランスにお進みいただきますと、階段の手すりに キーボックスが5つ 設置されております。",
    `このうち 「${pg2Meta.color}」のキーボックス にお客様のお部屋の鍵が入っております。`,
    `・解錠番号：${key}`,
    `・お部屋：PG II ${pg2Meta.floor}【${room}】`,
    "※ 2階へはエントランスからお上がり下さい。その際、土足厳禁となっております。靴を脱いでお上がりいただくようになりますので、ご注意ください。",
    "",
    "■ チェックアウトについて",
    "チェックアウトは、鍵を同じキーボックスにご返却いただくだけで完了となります。",
    "",
    "■ お車でお越しのお客様へ",
    "駐車場をご用意するため、",
    "お車の種類を事前にお知らせいただきますよう、ご協力をお願いいたします。",
    "",
    "■ 自転車でお越しのお客様へ",
    "ホテル敷地内に駐車場があります。空いている駐車スペースをご利用下さい。",
    "",
    "■ ご朝食について",
    "ご朝食は、有料でご用意しております。",
    "ホテルの隣の建物にあるおばんざいアゲハ食堂にてお召し上がりいただけます。",
    "営業時間：8:00〜10:00",
    "月・水・金：【洋食】",
    "火・木・土・日：【和食】",
    "料金：880円（税込）",
    templateFooterContacts(),
  ].join("\n");
}

function buildCheckInBodyPG1En(args: {
  guestName: string;
  checkInDate: string;
  roomNumber: string | null;
  smartKeyCode: string | null;
}) {
  const room = args.roomNumber ?? "—";
  const roomKey = args.smartKeyCode ? `${args.smartKeyCode}*` : "—";
  const dateYmd = args.checkInDate.replace(/-/g, "/");

  return [
    "HOTEL PG I – Check-in Information",
    "",
    `Dear ${args.guestName},`,
    "",
    "Thank you for choosing HOTEL PG I.",
    `This is your check-in information for ${dateYmd}.`,
    "",
    "HOTEL PG does not have a front desk or resident staff. Please use self check-in between 3:00 PM and 6:00 PM.",
    "",
    "■ Hotel entrance",
    "1. Place your hand over the keypad.",
    "2. Press the two numbers displayed on the keypad.",
    `3. Enter the unlock code: ${PG1_ENTRANCE_UNLOCK.replace("＊", "*")}`,
    "",
    "■ Important",
    "Please remove your shoes inside the building and use the slippers provided at the shoe cabinet.",
    "",
    "■ Your room",
    `Your room is 【${room}】 upstairs.`,
    "Unlock the room door using the same keypad procedure.",
    `Room code: PG I 【${room}】 ${roomKey}`,
    "",
    "■ Parking",
    "Please let us know your vehicle type in advance so that we can arrange a parking space.",
    "",
    "■ Bicycles",
    "Bicycles may be parked in any available parking space on the hotel grounds.",
    "",
    "■ Breakfast (optional)",
    "Breakfast is served at Obanzai Ageha Shokudo next to the hotel from 8:00 AM to 10:00 AM.",
    "Western breakfast: Monday, Wednesday and Friday",
    "Japanese breakfast: Tuesday, Thursday, Saturday and Sunday",
    "Price: JPY 880 (tax included)",
    templateFooterContactsEn(),
  ].join("\n");
}

function buildCheckInBodyPG2En(args: {
  guestName: string;
  checkInDate: string;
  roomNumber: string | null;
  smartKeyCode: string | null;
}) {
  const room = args.roomNumber ?? "—";
  const key = args.smartKeyCode ?? "—";
  const dateYmd = args.checkInDate.replace(/-/g, "/");
  const normalizedRoom = room.trim().toUpperCase();
  const colorMap: Record<string, string> = {
    A: "blue",
    B: "gray",
    C: "green",
    D: "black",
    E: "orange",
  };
  const floor = normalizedRoom === "A" || normalizedRoom === "B" ? "2nd floor" : "1st floor";
  const color = colorMap[normalizedRoom] ?? "designated";

  return [
    "HOTEL PG II – Check-in Information",
    "",
    `Dear ${args.guestName},`,
    "",
    "Thank you for choosing HOTEL PG II.",
    `This is your check-in information for ${dateYmd}.`,
    "",
    "HOTEL PG does not have a front desk or resident staff. Please use self check-in between 3:00 PM and 6:00 PM.",
    "",
    "■ Check-in",
    "Enter HOTEL PG II through the first entrance on the ground floor.",
    "There are five key boxes attached to the stair railing in the entrance area.",
    `Your room key is in the ${color} key box.`,
    `Key box code: ${key}`,
    `Room: HOTEL PG II, ${floor}, 【${room}】`,
    "Please remove your shoes before going upstairs.",
    "",
    "■ Check-out",
    "Return the key to the same key box by 10:00 AM.",
    "",
    "■ Parking",
    "Please let us know your vehicle type in advance so that we can arrange a parking space.",
    "",
    "■ Bicycles",
    "Bicycles may be parked in any available parking space on the hotel grounds.",
    "",
    "■ Breakfast (optional)",
    "Breakfast is served at Obanzai Ageha Shokudo next to the hotel from 8:00 AM to 10:00 AM.",
    "Western breakfast: Monday, Wednesday and Friday",
    "Japanese breakfast: Tuesday, Thursday, Saturday and Sunday",
    "Price: JPY 880 (tax included)",
    templateFooterContactsEn(),
  ].join("\n");
}

export type GuestEmailLanguage = "ja" | "en";

function detectGuestEmailLanguage(guestName: string): GuestEmailLanguage {
  return /[\u3040-\u30ff\u3400-\u9fff]/u.test(guestName) ? "ja" : "en";
}

export type GuestEmailDraft = {
  to: string;
  subject: string;
  body: string;
  from: string;
  mailKind: "check_in" | "reservation_confirmed" | "thank_you";
  language: GuestEmailLanguage;
  /** サンキューメールのお客さまの種類 */
  segment?: ThankYouSegment;
};

function splitReservationRoomJoin(r: {
  rooms?: unknown;
}): { propCode?: string; roomNumber: string | null } {
  const raw = r.rooms;
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row || typeof row !== "object") {
    return { roomNumber: null };
  }
  const room_number =
    "room_number" in row && typeof row.room_number === "string"
      ? row.room_number
      : null;
  const props = "properties" in row ? row.properties : undefined;
  let propCode: string | undefined;
  if (props && typeof props === "object") {
    if (Array.isArray(props)) {
      const c = props[0];
      if (c && typeof c === "object" && "code" in c) {
        propCode = String((c as { code: string }).code);
      }
    } else if ("code" in props) {
      propCode = String((props as { code: string }).code);
    }
  }
  return { propCode, roomNumber: room_number };
}

async function buildReservationConfirmedEmailDraft(
  reservationId: string,
): Promise<{ draft?: GuestEmailDraft; error?: string }> {
  const supabase = await createClient();
  const { data: r, error } = await supabase
    .from("reservations")
    .select(
      "id, guest_name, guest_email, guest_count, check_in_date, check_out_date, payment_method, requested_room_type, guest_cancellation_token, rooms(room_number, room_type, properties(code))",
    )
    .eq("id", reservationId)
    .single();

  if (error || !r) return { error: error?.message ?? "予約が見つかりません" };

  const built = buildReservationConfirmedEmail(r);
  if ("error" in built) return { error: built.error };

  const from = process.env.GMAIL_SENDER_EMAIL || "me";
  return {
    draft: {
      to: built.to,
      subject: built.subject,
      body: built.body,
      from,
      mailKind: "reservation_confirmed",
      language: "ja",
    },
  };
}

async function buildCheckInEmailDraft(
  reservationId: string,
  requestedLanguage?: GuestEmailLanguage,
): Promise<{ draft?: GuestEmailDraft; error?: string }> {
  const supabase = await createClient();
  const { data: r, error } = await supabase
    .from("reservations")
    .select(
      "id, guest_name, guest_email, check_in_date, check_in_time, check_out_date, check_out_time, smart_key_code, room_id, rooms(room_number, properties(code))",
    )
    .eq("id", reservationId)
    .single();

  if (error || !r) return { error: error?.message ?? "予約が見つかりません" };
  if (!r.guest_email) return { error: "メールアドレスが未設定です" };

  const from = process.env.GMAIL_SENDER_EMAIL || "me";
  const { propCode, roomNumber } = splitReservationRoomJoin(r);
  const language = requestedLanguage ?? detectGuestEmailLanguage(r.guest_name);
  const subject =
    language === "en"
      ? `【${propertyLabelFromCode(propCode)}】Check-in Information`
      : `【${propertyLabelFromCode(propCode)}】チェックインのご案内`;

  const templateArgs = {
    guestName: r.guest_name,
    checkInDate: r.check_in_date,
    roomNumber,
    smartKeyCode: r.smart_key_code,
  };
  const body =
    language === "en"
      ? propCode === "PG2"
        ? buildCheckInBodyPG2En(templateArgs)
        : buildCheckInBodyPG1En(templateArgs)
      : propCode === "PG2"
        ? buildCheckInBodyPG2(templateArgs)
        : buildCheckInBodyPG1(templateArgs);

  return {
    draft: {
      to: r.guest_email,
      subject,
      body,
      from,
      mailKind: "check_in",
      language,
    },
  };
}

export async function getCheckInEmailDraft(
  reservationId: string,
  language?: GuestEmailLanguage,
) {
  return await buildCheckInEmailDraft(reservationId, language);
}

/** サンキューメール：「メール文面」画面で保存した文面に、お名前などを差し込んで開く */
async function buildThankYouEmailDraft(
  reservationId: string,
  requestedLanguage?: GuestEmailLanguage,
  requestedSegment?: ThankYouSegment,
): Promise<{ draft?: GuestEmailDraft; error?: string }> {
  const segment: ThankYouSegment = isThankYouSegment(requestedSegment) ? requestedSegment : "general";
  const supabase = await createClient();
  const { data: r, error } = await supabase
    .from("reservations")
    .select("id, guest_name, guest_email, check_in_date, check_out_date, rooms(room_number, properties(code))")
    .eq("id", reservationId)
    .single();

  if (error || !r) return { error: error?.message ?? "予約が見つかりません" };
  if (!r.guest_email) return { error: "メールアドレスが未設定です" };

  // 言語は指定がなければお名前から推定（チェックインメールと同じ）
  const language = requestedLanguage ?? detectGuestEmailLanguage(r.guest_name);

  // 保存先がまだ無い（SQL未実行）・読めないときは既定の文面で開く
  const { data: template, error: templateError } = await supabase
    .from("guest_mail_templates")
    .select("subject, body")
    .eq("key", thankYouTemplateKey(language, segment))
    .maybeSingle();
  if (templateError) {
    console.error("[thank-you mail] template read failed", templateError);
  }

  const { propCode } = splitReservationRoomJoin(r);
  const values = {
    guestName: r.guest_name,
    propertyName: propertyLabelFromCode(propCode),
    checkInDate: r.check_in_date,
    checkOutDate: r.check_out_date,
  };

  const fallback = defaultThankYouTemplate(language, segment);

  return {
    draft: {
      to: r.guest_email,
      subject: fillThankYouTemplate(template?.subject ?? fallback.subject, values, language),
      body: fillThankYouTemplate(template?.body ?? fallback.body, values, language),
      from: process.env.GMAIL_SENDER_EMAIL || "me",
      mailKind: "thank_you",
      language,
      segment,
    },
  };
}

export async function getThankYouEmailDraft(
  reservationId: string,
  language?: GuestEmailLanguage,
  segment?: ThankYouSegment,
) {
  return await buildThankYouEmailDraft(reservationId, language, segment);
}

export async function getReservationConfirmedEmailDraft(
  reservationId: string,
) {
  return await buildReservationConfirmedEmailDraft(reservationId);
}

export async function sendCheckInEmail(reservationId: string) {
  const draftRes = await buildCheckInEmailDraft(reservationId);
  if (draftRes.error || !draftRes.draft) return { error: draftRes.error ?? "メールを作成できません" };

  try {
    const fromOverride =
      draftRes.draft.from !== "me" ? draftRes.draft.from : undefined;

    await sendMail(draftRes.draft.to, draftRes.draft.subject, draftRes.draft.body, {
      from: fromOverride ?? null,
    });

    return { ok: true as const };
  } catch (e) {
    console.error("[sendCheckInEmail]", e);
    const msg =
      e instanceof Error ? e.message : "Gmail送信に失敗しました";
    return { error: msg };
  }
}
