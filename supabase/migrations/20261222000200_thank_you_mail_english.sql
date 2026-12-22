-- サンキューメールの英語版を追加する（guest_mail_templates に key 'thank_you_en' を許可して初期文面を入れる）
alter table public.guest_mail_templates
  drop constraint if exists guest_mail_templates_key_check;

alter table public.guest_mail_templates
  add constraint guest_mail_templates_key_check
  check (key in ('thank_you', 'thank_you_en'));

insert into public.guest_mail_templates (key, subject, body)
values (
  'thank_you_en',
  'Thank you for staying at HOTEL PG',
  $body$Dear {お名前},

Thank you for staying with us at HOTEL PG.
We hope you enjoyed your time on Innoshima.

If you have a moment, we would love to hear about your stay in a Google review.
Whether it is something you enjoyed or something we could do better, your honest feedback helps future guests choose HOTEL PG and helps us improve.

▼ Write a Google review (takes about 1–2 minutes)
https://g.page/r/CfqcXv7Y8NnHEAE/review

If you left anything behind or have any comments, simply reply to this email.
We look forward to welcoming you back to Innoshima on the Shimanami Kaido.

HOTEL PG
Phone: +81 70-8328-9154$body$
)
on conflict (key) do nothing;
