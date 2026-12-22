import type { NightlyRate } from "../reservations/nightly-rates";

export type RoomType =
  | "family"
  | "single"
  | "standard"
  /** HOTEL PG-III 楽天プラン別（和モダン 最大4名） */
  | "washitsu_modern_4"
  /** HOTEL PG-III 楽天プラン別（和モダン 最大3名・長期滞在） */
  | "washitsu_modern_3"
  /** HOTEL PG-III 楽天プラン別（メゾネット洋室 最大6名） */
  | "maisonette_6";
export type StaffRole = "admin" | "staff";
export type PaymentMethod = "online" | "onsite" | "accounts_receivable";
export type ReservationStatus =
  | "confirmed"
  | "checked_in"
  | "checked_out"
  | "cancelled"
  /** Rakuten ICS block only; excluded from web inventory cap */
  | "blocked";
export type TaskType = "cleaning" | "prep" | "key_setup" | "special_check";
export type TaskStatus = "todo" | "in_progress" | "done";
export type RoomStatusValue = "uncleaned" | "cleaning" | "ready" | "occupied";

export type Property = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  display_order: number;
  created_at: string;
};

export type Room = {
  id: string;
  property_id: string;
  room_number: string;
  room_type: RoomType;
  smart_key_code: string | null;
  display_order: number;
  created_at: string;
};

export type Staff = {
  id: string;
  display_name: string;
  role: StaffRole;
  line_user_id: string | null;
  assigned_property_ids: string[];
  created_at: string;
};

export type Reservation = {
  id: string;
  room_id: string | null;
  guest_name: string;
  guest_phone: string | null;
  guest_email: string | null;
  guest_count: number;
  check_in_date: string;
  check_out_date: string;
  check_in_time: string;
  check_out_time: string;
  payment_method: PaymentMethod;
  smart_key_code: string | null;
  special_notes: string | null;
  nightly_rates?: NightlyRate[] | null;
  source: string | null;
  status: ReservationStatus;
  external_uid: string | null;
  external_source: string | null;
  external_calendar_id: string | null;
  requested_property_id: string | null;
  requested_room_type: RoomType | null;
  stripe_session_id?: string | null;
  /** Dashboard Gmail: last check-in guidance mail sent at */
  guest_mail_check_in_sent_at?: string | null;
  /** Dashboard Gmail: last reservation-confirmed mail sent at */
  guest_mail_reservation_confirmed_sent_at?: string | null;
  /** Dashboard Gmail: last thank-you (review request) mail sent at */
  guest_mail_thank_you_sent_at?: string | null;
  created_at: string;
  updated_at: string;
  guest_cancellation_token?: string;
  guest_cancelled_at?: string | null;
};

export type RoomBlock = {
  id: string;
  room_id: string;
  start_date: string;
  end_date: string;
  reason: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ExternalCalendarSource = "rakuten_oyado" | "booking_com" | "airbnb";

export type ExternalCalendar = {
  id: string;
  source: ExternalCalendarSource | string;
  external_id: string;
  ics_url: string;
  property_id: string;
  target_room_type: RoomType;
  display_name: string | null;
  enabled: boolean;
  last_synced_at: string | null;
  last_sync_status: "success" | "error" | null;
  last_sync_error: string | null;
  last_sync_imported: number;
  last_sync_created: number;
  last_sync_updated: number;
  last_sync_cancelled: number;
  created_at: string;
  updated_at: string;
};

export type Task = {
  id: string;
  reservation_id: string | null;
  room_id: string;
  type: TaskType;
  status: TaskStatus;
  assignee_id: string | null;
  scheduled_for: string;
  priority: number;
  note: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type RoomStatusRow = {
  room_id: string;
  status: RoomStatusValue;
  updated_by: string | null;
  updated_at: string;
};
