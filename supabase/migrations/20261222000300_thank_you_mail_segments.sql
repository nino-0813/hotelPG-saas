-- サンキューメールを「一般・サイクリスト・家族/グループ・お仕事」から選べるようにする
-- （guest_mail_templates に各パターンの日本語・英語の key を許可し、初期文面を入れる。既にある文面（スタッフが編集した一般・英語など）は上書きしない）
alter table public.guest_mail_templates
  drop constraint if exists guest_mail_templates_key_check;

alter table public.guest_mail_templates
  add constraint guest_mail_templates_key_check
  check (key in ('thank_you', 'thank_you_en', 'thank_you_cyclist', 'thank_you_cyclist_en', 'thank_you_family', 'thank_you_family_en', 'thank_you_business', 'thank_you_business_en'));

insert into public.guest_mail_templates (key, subject, body)
values
  (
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
  ),
  (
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
  ),
  (
    'thank_you_cyclist',
    'しまなみ海道の旅、おつかれさまでした｜HOTEL PG',
    $body${お名前} 様

このたびはHOTEL PGにお泊まりいただき、ありがとうございました。
しまなみ海道の旅、おつかれさまでした。

【ひと言】このお客さま向けのひと言を書いてください（不要ならこの行を消してください）

よろしければ、Googleのクチコミで感想をお聞かせください。
自転車の預かりや、走ったあとの過ごしやすさなど、
良かったことも、気になったことも、率直な声をうかがえるとうれしいです。
これからしまなみを走る方の宿選びの参考になり、私たちの改善にもつながります。

▼ Googleのクチコミを書く（1〜2分ほどです）
https://g.page/r/CfqcXv7Y8NnHEAE/review

お忘れ物やお気づきの点がありましたら、このメールにご返信ください。
また因島を走りに来られる日を、お待ちしております。

HOTEL PG
電話: 070-8328-9154$body$
  ),
  (
    'thank_you_cyclist_en',
    'Thank you for riding the Shimanami Kaido with us | HOTEL PG',
    $body$Dear {お名前},

Thank you for staying at HOTEL PG during your Shimanami Kaido ride.
We hope you had a great time on the road.

[Personal note] Write a personal line for this guest here, or delete this line.

If you have a moment, we would love to hear about your stay in a Google review.
Bike storage, how easy it was to rest after riding, anything you enjoyed or anything we could do better — your honest feedback helps other cyclists plan their trip and helps us improve.

▼ Write a Google review (takes about 1–2 minutes)
https://g.page/r/CfqcXv7Y8NnHEAE/review

If you left anything behind or have any comments, simply reply to this email.
We hope to see you back on Innoshima for another ride.

HOTEL PG
Phone: +81 70-8328-9154$body$
  ),
  (
    'thank_you_family',
    '因島での時間はいかがでしたか｜HOTEL PG',
    $body${お名前} 様

このたびはHOTEL PGにお泊まりいただき、ありがとうございました。
ご家族・お仲間との因島での時間は、いかがでしたか。

【ひと言】このお客さま向けのひと言を書いてください（不要ならこの行を消してください）

よろしければ、Googleのクチコミで感想をお聞かせください。
キッチンでのお料理、お部屋の広さや過ごしやすさなど、
良かったことも、気になったことも、率直な声をうかがえるとうれしいです。
これから家族旅行やグループ旅行で宿を探す方の参考になり、私たちの改善にもつながります。

▼ Googleのクチコミを書く（1〜2分ほどです）
https://g.page/r/CfqcXv7Y8NnHEAE/review

お忘れ物やお気づきの点がありましたら、このメールにご返信ください。
また皆さまで因島へお越しの際は、お待ちしております。

HOTEL PG
電話: 070-8328-9154$body$
  ),
  (
    'thank_you_family_en',
    'How was your time on Innoshima? | HOTEL PG',
    $body$Dear {お名前},

Thank you for staying at HOTEL PG.
We hope you and your family or friends enjoyed your time on Innoshima.

[Personal note] Write a personal line for this guest here, or delete this line.

If you have a moment, we would love to hear about your stay in a Google review.
Cooking in the kitchen, the size and comfort of the room, anything you enjoyed or anything we could do better — your honest feedback helps other families and groups choose where to stay and helps us improve.

▼ Write a Google review (takes about 1–2 minutes)
https://g.page/r/CfqcXv7Y8NnHEAE/review

If you left anything behind or have any comments, simply reply to this email.
We look forward to welcoming you all back to Innoshima.

HOTEL PG
Phone: +81 70-8328-9154$body$
  ),
  (
    'thank_you_business',
    'ご出張おつかれさまでした｜HOTEL PG',
    $body${お名前} 様

このたびはHOTEL PGにお泊まりいただき、ありがとうございました。
因島でのお仕事、おつかれさまでした。

【ひと言】このお客さま向けのひと言を書いてください（不要ならこの行を消してください）

よろしければ、Googleのクチコミで感想をお聞かせください。
お仕事の合間の休みやすさ、キッチンや駐車場の使い勝手など、
良かったことも、気になったことも、率直な声をうかがえるとうれしいです。
同じように因島へお仕事で来られる方の宿選びの参考になります。

▼ Googleのクチコミを書く（1〜2分ほどです）
https://g.page/r/CfqcXv7Y8NnHEAE/review

領収書の再発行やお忘れ物などは、このメールにご返信ください。
またお仕事で因島へお越しの際は、どうぞご利用ください。

HOTEL PG
電話: 070-8328-9154$body$
  ),
  (
    'thank_you_business_en',
    'Thank you for staying with us on your business trip | HOTEL PG',
    $body$Dear {お名前},

Thank you for staying at HOTEL PG during your work in Innoshima.
We hope your trip went well.

[Personal note] Write a personal line for this guest here, or delete this line.

If you have a moment, we would love to hear about your stay in a Google review.
How easy it was to rest between work, the kitchen, parking, anything you found useful or anything we could do better — your honest feedback helps others coming to Innoshima for work.

▼ Write a Google review (takes about 1–2 minutes)
https://g.page/r/CfqcXv7Y8NnHEAE/review

For receipts, items left behind or any comments, simply reply to this email.
We would be glad to host you again on your next trip to Innoshima.

HOTEL PG
Phone: +81 70-8328-9154$body$
  )
on conflict (key) do nothing;
