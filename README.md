# Rover Multi-Account Dashboard（多账号寄养聚合看板）

聚合 3 个 Rover 账号的订单详情、日历视图（每天标注「第 X/Y 天」及接/送狗时间）、邮件解析与开放接口、外部 Webhook 推送提醒（Bark / Telegram / Discord / 企业微信 / 飞书 / 自定义 Webhook）。

---

## 本地运行（支持 Neon Postgres 或本地 SQLite）

```bash
npm install
npm --prefix client install
npm run build
npm start
```

- 如果项目根目录创建 `.env` 并填入 Neon 的 `DATABASE_URL=postgresql://...`，本地会直接连 Neon 数据库并自动建表！
- 如果不填 `.env`，本地自动使用 `./data/rover.db` SQLite 文件。

---

## 部署到 Vercel + Neon Postgres 指南

本项目已原生适配 **Vercel Serverless + Neon Postgres**：

### 第 1 步：创建 Neon 数据库
1. 登录 [Neon](https://neon.tech)（或直接在 Vercel Storage 市场一键添加 Neon），新建一个 Project。
2. 复制 Connection String（形如 `postgresql://neondb_owner:xxx@ep-xxx.aws.neon.tech/neondb?sslmode=require`）。

### 第 2 步：导入 Vercel 并配置环境变量
1. 将本仓库推到 GitHub，在 [Vercel](https://vercel.com) 导入仓库。
2. 在 Vercel 项目的 **Settings → Environment Variables** 添加：
   - `DATABASE_URL`：粘贴你的 Neon Connection String（如果通过 Vercel Storage 绑定 Neon，Vercel 会自动注入 `DATABASE_URL` / `POSTGRES_URL`，代码两者都支持！）
   - `CRON_SECRET`：任意随机密钥（用于保护 `/api/cron/*` 接口）
3. 部署完成后，首次访问会自动在 Neon 中建表并初始化 3 个 Rover 账号槽位。

### 第 3 步：配置精准的定时提醒触发
- `vercel.json` 默认已配置每日一次的 Vercel Cron（`/api/cron/reminders`，兼容免费 Hobby 计划，每天自动发晨报）。
- 如需 **5 分钟级**的提前接送提醒：
  - **Vercel Pro**：将 `vercel.json` 中 `crons` 的 `schedule` 改为 `*/5 * * * *`。
  - **Vercel 免费 Hobby**：在 [cron-job.org](https://cron-job.org) 新建每 5 分钟执行一次的 GET 请求：
    - `https://你的域名.vercel.app/api/cron/reminders?secret=你的CRON_SECRET`

### 第 4 步：对接 3 个 Rover 账号
- **Gmail Apps Script（推荐）**：打开看板 **「账号接口对接」**，复制脚本分别粘贴到 3 个 Gmail 的 [script.google.com](https://script.google.com)，每 5 分钟自动推送 Rover 邮件到看板。
- **IMAP 自动拉取**：在看板里填入 3 个邮箱的 IMAP 授权码即可直接同步。
