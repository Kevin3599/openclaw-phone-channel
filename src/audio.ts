/**
 * audio.ts — μ-law ↔ PCM16 编解码 + 8kHz ↔ 24kHz 重采样
 *
 * Twilio Media Streams 发送：μ-law 8kHz 8-bit mono
 * OpenAI Realtime 需要：  PCM16  24kHz 16-bit mono
 *
 * 方向 A（Twilio → OpenAI）：mulaw8k → pcm16_8k → pcm16_24k
 * 方向 B（OpenAI → Twilio）：pcm16_24k → pcm16_8k → mulaw8k
 */

// ── μ-law 解码表（256 个固定值，运行时只初始化一次）─────────────────────────
const MULAW_DECODE_TABLE: Int16Array = (() => {
  const table = new Int16Array(256);
  for (let i = 0; i < 256; i++) {
    let val = ~i & 0xff;                    // 取反
    const sign = val & 0x80;
    val &= 0x7f;
    const exp = (val >> 4) & 0x07;
    const mantissa = val & 0x0f;
    let magnitude = ((mantissa | 0x10) << (exp + 3)) - 132;
    // 上面是标准 G.711 μ-law decode，结果范围约 ±32124
    table[i] = sign ? -magnitude : magnitude;
  }
  return table;
})();

/** μ-law 字节 → PCM16 有符号整数 */
function mulawToPcm16(b: number): number {
  return MULAW_DECODE_TABLE[b & 0xff] as number;
}

/** PCM16 有符号整数 → μ-law 字节 */
function pcm16ToMulaw(pcm: number): number {
  // clamp
  if (pcm > 32767) pcm = 32767;
  if (pcm < -32768) pcm = -32768;

  const sign = pcm < 0 ? 0x80 : 0;
  if (pcm < 0) pcm = -pcm;

  pcm += 132;                       // bias
  if (pcm > 32767) pcm = 32767;

  // 找最高有效位
  let exp = 7;
  for (let expMask = 0x4000; exp > 0; exp--, expMask >>= 1) {
    if (pcm & expMask) break;
  }
  const mantissa = (pcm >> (exp + 3)) & 0x0f;
  return ~(sign | (exp << 4) | mantissa) & 0xff;
}

// ── 重采样 ──────────────────────────────────────────────────────────────────

/** PCM16 8kHz → 24kHz（线性插值，3倍上采样）*/
function upsample8to24(src: Int16Array): Int16Array {
  const out = new Int16Array(src.length * 3);
  for (let i = 0; i < src.length; i++) {
    const a = src[i] as number;
    const b = i + 1 < src.length ? (src[i + 1] as number) : a;
    out[i * 3] = a;
    out[i * 3 + 1] = Math.round(a + (b - a) / 3);
    out[i * 3 + 2] = Math.round(a + ((b - a) * 2) / 3);
  }
  return out;
}

/** PCM16 24kHz → 8kHz（简单 3-tap 平均，3倍下采样）*/
function downsample24to8(src: Int16Array): Int16Array {
  const outLen = Math.floor(src.length / 3);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const a = src[i * 3] as number;
    const b = (src[i * 3 + 1] ?? a) as number;
    const c = (src[i * 3 + 2] ?? a) as number;
    out[i] = Math.round((a + b + c) / 3);
  }
  return out;
}

// ── 公开转换函数 ─────────────────────────────────────────────────────────────

/**
 * Twilio → OpenAI
 * 输入：μ-law 8kHz base64 字符串（Twilio media payload）
 * 输出：PCM16 24kHz base64 字符串（OpenAI input_audio_buffer.append）
 */
export function twilioToOpenAI(mulawBase64: string): string {
  const mulawBytes = Buffer.from(mulawBase64, 'base64');
  // 解码为 PCM16 8kHz
  const pcm8k = new Int16Array(mulawBytes.length);
  for (let i = 0; i < mulawBytes.length; i++) {
    pcm8k[i] = mulawToPcm16(mulawBytes[i] as number);
  }
  // 上采样到 24kHz
  const pcm24k = upsample8to24(pcm8k);
  return Buffer.from(pcm24k.buffer).toString('base64');
}

/**
 * OpenAI → Twilio
 * 输入：PCM16 24kHz base64 字符串（OpenAI response.audio.delta）
 * 输出：μ-law 8kHz base64 字符串（Twilio media payload）
 */
export function openAIToTwilio(pcm24kBase64: string): string {
  const rawBuf = Buffer.from(pcm24kBase64, 'base64');
  // Buffer → Int16Array（注意字节对齐：每 2 bytes = 1 sample）
  const pcm24k = new Int16Array(
    rawBuf.buffer,
    rawBuf.byteOffset,
    Math.floor(rawBuf.byteLength / 2),
  );
  // 下采样到 8kHz
  const pcm8k = downsample24to8(pcm24k);
  // 编码为 μ-law
  const mulawBytes = Buffer.alloc(pcm8k.length);
  for (let i = 0; i < pcm8k.length; i++) {
    mulawBytes[i] = pcm16ToMulaw(pcm8k[i] as number);
  }
  return mulawBytes.toString('base64');
}
