import type { FastifyRequest, FastifyReply } from 'fastify';

/**
 * POST /incoming-call
 *
 * Twilio 来电时请求这个 webhook。
 * 我们返回 TwiML，告诉 Twilio：
 *   1. 播放一段等待音（可选）
 *   2. 通过 <Connect><Stream> 把实时音频推送到我们的 WebSocket
 */
export async function handleIncomingCall(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const publicUrl = process.env.PUBLIC_URL;
  if (!publicUrl) {
    request.log.error('PUBLIC_URL not set');
    reply.status(500).send('Server misconfigured');
    return;
  }

  // wss:// 地址
  const wsUrl = publicUrl.replace(/^https?:\/\//, 'wss://') + '/media-stream';

  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="${wsUrl}">
      <Parameter name="encoding" value="audio/x-mulaw;rate=8000" />
    </Stream>
  </Connect>
</Response>`;

  reply
    .header('Content-Type', 'text/xml; charset=utf-8')
    .send(twiml);
}
