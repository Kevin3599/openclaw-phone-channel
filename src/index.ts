import 'dotenv/config';
import Fastify from 'fastify';
import fastifyFormBody from '@fastify/formbody';
import fastifyWs from '@fastify/websocket';
import { handleIncomingCall } from './twilio';
import { handleMediaStream } from './bridge';

const PORT = Number(process.env.PORT ?? 3000);

const app = Fastify({ logger: { level: 'info' } });

// ── 插件 ─────────────────────────────────────────────────────────────────────
app.register(fastifyFormBody);   // 解析 Twilio POST body（application/x-www-form-urlencoded）
app.register(fastifyWs);         // WebSocket 支持

// ── 路由 ─────────────────────────────────────────────────────────────────────

// 1. Twilio 来电 Webhook —— 返回 TwiML，指示 Twilio 开启 Media Stream
app.post('/incoming-call', handleIncomingCall);

// 2. Twilio Media Stream WebSocket —— 收 / 发实时音频
app.register(async (fastify) => {
  fastify.get('/media-stream', { websocket: true }, handleMediaStream);
});

// 3. 健康检查
app.get('/health', async () => ({ status: 'ok', ts: new Date().toISOString() }));

// ── 启动 ─────────────────────────────────────────────────────────────────────
app.listen({ port: PORT, host: '0.0.0.0' }, (err) => {
  if (err) {
    app.log.error(err);
    process.exit(1);
  }
  app.log.info(`openclaw-phone-channel listening on port ${PORT}`);
  app.log.info(`Public URL: ${process.env.PUBLIC_URL ?? '(not set)'}`);
});
