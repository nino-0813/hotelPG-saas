This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## 公式サイトの予約完了計測

公式サイトの決済完了画面は `POST /api/public/booking-confirmation` で予約を照合します。予約台帳で公式サイト経由のオンライン予約が確定し、Stripe が支払い済みである場合だけ、匿名の取引 ID、金額、通貨を返します。予約台帳への登録待ちは HTTP 202 で、公式サイトが再試行します。

2026年12月3日のリリースでは、支払い済み・未払い・台帳未登録・再照合の分岐をテストし、本番で不正な入力に HTTP 400、該当予約のない入力に HTTP 202 が返ることを確認しました。実際の広告経由予約の突合は初回決済後に行います。

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
