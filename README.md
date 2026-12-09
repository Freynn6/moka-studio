# MOKA 模卡工坊

一张照片拍写真、做模卡和证件照的网页应用（Next.js）。包含证件照、模卡制作、AI 写真三条可运行的流程。

## 本地运行

```bash
npm install
cp .env.example .env   # 默认 mock 模式，不需要任何密钥
npx prisma generate && npx prisma db push
npm run dev   # http://localhost:3100
```

开发环境登录不发真短信：点「获取验证码」后验证码会自动填入，同时打印在服务端日志里。

## 目录

| 路径 | 内容 |
| --- | --- |
| `src/lib/config.ts` | 每日额度、证件照规格、创意风格（提示词）、精修背景 |
| `src/lib/providers/image-model.ts` | 模型网关：`mock`、`sumone`、`zenmux`（OpenAI 兼容的图片接口） |
| `src/lib/providers/matting.ts` | 抠图与人脸定位：`mock` 与 `http`（侧车服务） |
| `src/lib/imaging.ts` | sharp 处理：证件照裁切、5 寸排版、叠字、AI 标识 |
| `src/lib/jobs/` | 任务队列（本地进程内）和三类任务的处理逻辑 |
| `src/app/api/` | 登录、上传、任务、作品接口 |
| `src/components/card-templates.tsx` | 5 套模卡模板（React），编辑和导出共用 |

## 还是占位实现、上线前要换掉的

- **模型**：`IMAGE_PROVIDER=mock` 只做抠图 + 合成，用来走通流程，不花钱。真实出图在 `.env` 里填自己的网关地址和密钥，并设置 `IMAGE_PROVIDER=sumone` 或 `zenmux`（任何 OpenAI 兼容 `/v1/images/edits` 的网关都可以）。
- **抠图与人脸**：mock 抠图只适合纯色墙面；人脸位置是按轮廓估算的。生产接 rembg + MediaPipe 侧车（`MATTING_PROVIDER=http`），接口为 `POST /remove-bg`（返回 PNG）和 `POST /face`（返回 `{faces:[{top,chin,cx}]}`）。
- **短信**：`src/app/api/auth/sms/route.ts` 里接阿里云短信。
- **内容审核**：`src/app/api/assets/route.ts` 里接阿里云内容安全。
- **存储与队列**：本地磁盘 + 进程内队列；生产换 OSS（实现 `Storage` 接口）和 BullMQ。
- **数据库**：SQLite；生产把 `prisma/schema.prisma` 的 provider 改成 `postgresql`。
- **过期清理**：原图 7 天过期的定时删除任务还没写。

## 抠图服务（证件照用）

`matting/server.py`，免费开源的 rembg（birefnet-portrait 模型）+ MediaPipe 人脸关键点，只监听本机 7001 端口。

```bash
cd matting && uv venv -p 3.12 .venv && uv pip install -p .venv/bin/python -r requirements.txt
.venv/bin/python server.py
```

`.env` 里 `MATTING_PROVIDER="http"`、`MATTING_URL="http://127.0.0.1:7001"`。首次启动会下载模型（约 1GB，放在 `~/.rembg`）。CPU 上一张约 10–20 秒。服务没起来时证件照会失败并提示稍后重试，不扣额度。

## 隐私与安全

- 密钥只放在本地 `.env`，该文件、数据库（`prisma/*.db`）和用户上传的照片（`storage/`）都不在仓库里。
- 部署前把 `AUTH_SECRET` 换成自己的随机串。
- 开发环境的短信验证码会直接返回给页面，仅用于本地调试；上线前接入真实短信服务。
- 处理真人照片前请取得本人同意。

## 素材来源与署名

- 人像配方、姿势库及其示例图来自 [Promicat](https://promicat.app) 的开源仓库 [leisure-cat/ai-photo-poses](https://github.com/leisure-cat/ai-photo-poses)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用；我们整理了中文名称和参数表，并把示例图转成了 JPG。
- `public/covers` 里的模板封面是 AI 生成的，画面中的人物均为虚构，不对应任何真实的人。

## 许可证

代码以 [AGPL-3.0](LICENSE) 开源：可以自由使用和修改；如果把修改后的版本作为网络服务对外提供，需要按同一许可证公开你的修改。来自 Promicat 的配方、姿势数据和示例图仍按 CC BY 4.0 授权。
