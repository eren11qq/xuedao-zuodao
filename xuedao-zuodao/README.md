This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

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

## 限流部署边界（Rate Limiting Boundary）

`POST /api/check` 依赖 `src/lib/rateLimit/rateLimiter.ts`（`InMemoryRateLimiter`），
计数存在**进程内内存**，因此：

- **仅对单个 Node 进程有效**：`next start`（Node 单实例）部署形态下限流生效；
- **多副本部署不共享计数**：Vercel 等平台横向扩容后，每个实例各自计数，
  实际限流上限 = 实例数 × 单实例上限，且分布式瞬时突刺无法被拦截；
- 如需多副本精确限流，需替换为共享存储实现（如 Redis 固定窗口），本项目未包含。

单实例语义下窗口参数见 `hit(key, windowMs, limit)` 注释。

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
