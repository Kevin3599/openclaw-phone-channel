# openclaw-phone-channel

> 将 Twilio 电话来电与 OpenAI Realtime API 实时桥接，让 AI 直接接听电话并与来电者进行语音对话。

---

## 架构概览

```
来电用户
   │  PSTN
   ▼
Twilio 电话号码
   │  POST /incoming-call（Webhook）
   ▼
openclaw-phone-channel（本项目）
   │  返回 TwiML → 建立 Media Stream WebSocket
   │
   ├── WS /media-stream ◄──► Twilio（μ-law 8kHz 音频）
   │        │
   │   Session（每通电话一个实例）
   │        │  audio.ts 编解码 + 重采样
   │        │
   └── WS ◄──► OpenAI Realtime API（PCM16 24kHz）
                  gpt-4o-realtime-preview
                  服务端 VAD（语音活动检测）
```

**音频格式转换**

| 方向 | 格式 |
|------|------|
| Twilio → 本服务 | μ-law 8kHz 8-bit mono |
| 本服务 → OpenAI | PCM16 24kHz 16-bit mono |
| OpenAI → 本服务 | PCM16 24kHz 16-bit mono |
| 本服务 → Twilio | μ-law 8kHz 8-bit mono |

---

## 目录结构

```
├── src/
│   ├── index.ts          # Fastify 服务入口，路由注册
│   ├── twilio.ts         # POST /incoming-call → 返回 TwiML
│   ├── bridge.ts         # GET /media-stream WebSocket 路由
│   ├── session.ts        # 核心：双向音频桥接，每通电话一个实例
│   ├── realtime.ts       # OpenAI Realtime WebSocket 封装
│   ├── audio.ts          # μ-law ↔ PCM16 编解码 + 8k/24k 重采样
│   └── tools/
│       └── openclaw.ts   # AI 可调用工具（查询 OpenClaw 状态）
├── scripts/
│   └── setup.mjs         # 交互式终端配置向导
├── Dockerfile
├── docker-compose.yml
└── .env.example
```

---

## 前置要求

| 依赖 | 说明 |
|------|------|
| **Node.js** ≥ 18 | 本地运行 / 构建 |
| **Twilio 账号** | [console.twilio.com](https://console.twilio.com)，需要一个可接听电话的号码 |
| **OpenAI API Key** | 需要 [Realtime API](https://platform.openai.com/docs/guides/realtime) 访问权限（`gpt-4o-realtime-preview`）|
| **公网地址** | 本地开发推荐 [ngrok](https://ngrok.com)；生产环境使用域名或云服务器 |
| **Docker**（可选）| 容器化部署时需要 |

---

## 快速开始

### 1. 克隆并安装依赖

```bash
git clone https://github.com/<your-org>/openclaw-phone-channel.git
cd openclaw-phone-channel
npm install
```

### 2. 配置环境变量（推荐使用向导）

```bash
npm run setup
```

向导会逐项提示并校验，完成后自动写入 `.env`。

也可以手动复制示例文件后编辑：

```bash
cp .env.example .env
```

`.env` 各字段说明：

| 变量 | 必填 | 说明 |
|------|------|------|
| `TWILIO_ACCOUNT_SID` | ✅ | Twilio 控制台首页，以 `AC` 开头 |
| `TWILIO_AUTH_TOKEN` | ✅ | Twilio 控制台首页 |
| `TWILIO_PHONE_NUMBER` | ✅ | 购买的 Twilio 号码，格式 `+1xxxxxxxxxx` |
| `OPENAI_API_KEY` | ✅ | 以 `sk-` 开头 |
| `PUBLIC_URL` | ✅ | 本服务的公网地址，不带末尾 `/`（如 `https://xxxx.ngrok-free.app`）|
| `PORT` | — | 监听端口，默认 `3000` |
| `OPENCLAW_API_URL` | — | OpenClaw API 地址，默认 `http://localhost:4000` |
| `OPENCLAW_API_KEY` | — | OpenClaw API 鉴权 Key，可留空 |

### 3. 暴露公网地址（本地开发）

```bash
ngrok http 3000
```

将 ngrok 输出的 `https://xxxx.ngrok-free.app` 填入 `.env` 的 `PUBLIC_URL`。

### 4. 启动开发服务

```bash
npm run dev
```

### 5. 配置 Twilio Webhook

进入 [Twilio Console](https://console.twilio.com) → **Phone Numbers** → 选择你的号码 → **Voice Configuration**：

- **A call comes in** → `Webhook` → `https://<PUBLIC_URL>/incoming-call`
- 方式选 **HTTP POST**

---

## Docker 部署

### 一键启动

```bash
# 先完成 .env 配置
npm run setup

# 构建镜像并后台启动
docker compose up -d --build
```

### 常用命令

```bash
# 查看日志
docker compose logs -f

# 重启服务
docker compose restart

# 停止并删除容器
docker compose down
```

### 健康检查

服务暴露 `GET /health` 端点，Docker Compose 每 30 秒自动检测：

```bash
curl http://localhost:3000/health
# {"status":"ok","ts":"2026-05-05T00:00:00.000Z"}
```

---

## 生产部署建议

- 将本服务部署到带固定公网 IP 或域名的云服务器（如 AWS / GCP / 阿里云）
- 在反向代理（Nginx / Caddy）终止 TLS，确保 Twilio 能访问 `https://` 地址
- 通过 Secret Manager 或环境变量注入方式管理密钥，不要将 `.env` 提交到 Git
- 生产日志建议挂载到宿主机目录或对接日志服务

---

## AI 工具扩展

`src/tools/openclaw.ts` 中定义了 AI 可调用的工具函数。在 `src/realtime.ts` 的 `session.update` 中注册 `OPENCLAW_TOOL_DEF` 即可让 AI 在对话中主动查询 OpenClaw 状态。

新增自定义工具步骤：

1. 在 `src/tools/` 下新建文件，导出工具定义（符合 OpenAI function calling schema）和处理函数
2. 在 `realtime.ts` 的 `session.update` 中将工具定义加入 `tools` 数组
3. 在 `response.function_call` 事件处理中调用对应处理函数，将结果通过 `function_call_output` 返回给 OpenAI

---

## 技术栈

- [Fastify](https://fastify.dev) — 高性能 HTTP / WebSocket 服务框架
- [OpenAI Realtime API](https://platform.openai.com/docs/guides/realtime) — 低延迟实时语音 AI
- [Twilio Media Streams](https://www.twilio.com/docs/voice/media-streams) — 电话音频实时流
- [TypeScript](https://www.typescriptlang.org) + [tsx](https://github.com/privatenumber/tsx) — 类型安全开发

---

## License

MIT
