-- スタッフが画面から編集できるゲスト向けメール文面（現在はサンキューメールのみ）
create table if not exists public.guest_mail_templates (
  key text primary key check (key in ('thank_you')),
  subject text not null check (char_length(subject) between 1 and 200),
  body text not null check (char_length(body) between 1 and 10000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.staff(id) on delete set null
);

alter table public.guest_mail_templates enable row level security;

drop policy if exists guest_mail_templates_admin_all on public.guest_mail_templates;
create policy guest_mail_templates_admin_all on public.guest_mail_templates
  for all to authenticated
  using (
    exists (
      select 1 from public.staff
      where staff.id = auth.uid() and staff.role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from public.staff
      where staff.id = auth.uid() and staff.role = 'admin'
    )
  );

comment on table public.guest_mail_templates is
  'Staff-editable guest mail wording. {お名前} などの差し込みは送信画面を開くときに置き換える。';

insert into public.guest_mail_templates (key, subject, body)
values (
  'thank_you',
  'HOTEL PGにお泊まりいただき、ありがとうございました',
  $body${お名前} 様

このたびはHOTEL PGにお泊まりいただき、ありがとうございました。
因島での時間は、いかがでしたか。

よろしければ、Googleのクチコミで感想をお聞かせください。
良かったことも、気になったことも、率直な声をうかがえるとうれしいです。
これからHOTEL PGを選ぶ方の参考になり、私たちの改善にもつながります。

▼ Googleのクチコミを書く（1〜2分ほどです）
https://g.page/r/CfqcXv7Y8NnHEAE/review

お忘れ物やお気づきの点がありましたら、このメールにご返信ください。
またしまなみ海道・因島へお越しの際は、お待ちしております。

HOTEL PG
電話: 070-8328-9154$body$
)
on conflict (key) do nothing;

-- サンキューメールの送信記録
alter table public.reservations
  add column if not exists guest_mail_thank_you_sent_at timestamptz;

comment on column public.reservations.guest_mail_thank_you_sent_at is
  'Last time staff sent the thank-you (review request) email from dashboard (Gmail API).';

alter table public.reservation_logs
  drop constraint if exists reservation_logs_action_check;

alter table public.reservation_logs
  add constraint reservation_logs_action_check
  check (
    action in (
      'created',
      'cancelled',
      'cancelled_external_sync',
      'mail_check_in_sent',
      'mail_reservation_confirmed_sent',
      'mail_thank_you_sent'
    )
  );
