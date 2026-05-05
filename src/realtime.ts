import WebSocket from 'ws';

// OpenAI Realtime API 端点
const REALTIME_URL =
  'wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview-2024-10-01';

// AI 系统提示（第一版）
const SYSTEM_PROMPT =
  '你是一个友好的中文电话助手。用简短清晰的语句回答，适合语音通话。';

export interface RealtimeSession {
  ws: WebSocket;
  /** 向 OpenAI 追加原始 PCM16-24kHz base64 音频 */
  appendAudio(pcm16Base64: string): void;
  /** 关闭连接 */
  close(): void;
}

export interface RealtimeCallbacks {
  /** 收到 AI 音频 delta（PCM16 24kHz base64）*/
  onAudioDelta(base64: string): void;
  /** AI 开始说话 */
  onSpeechStarted?(): void;
  /** AI 说完一段 */
  onSpeechDone?(): void;
  /** 发生错误 */
  onError?(err: Error): void;
  /** 连接关闭 */
  onClose?(): void;
}

/**
 * 创建一个 OpenAI Realtime WebSocket 会话。
 * 连接成功后自动发送 session.update 配置 AI。
 */
export function createRealtimeSession(
  callbacks: RealtimeCallbacks,
): RealtimeSession {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY not set');

  const ws = new WebSocket(REALTIME_URL, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'OpenAI-Beta': 'realtime=v1',
    },
  });

  ws.on('open', () => {
    // 配置会话：输入/输出均用 pcm16，开启服务端 VAD（语音活动检测）
    sendEvent(ws, {
      type: 'session.update',
      session: {
        modalities: ['audio', 'text'],
        instructions: SYSTEM_PROMPT,
        voice: 'alloy',
        input_audio_format: 'pcm16',
        output_audio_format: 'pcm16',
        input_audio_transcription: { model: 'whisper-1' },
        turn_detection: {
          type: 'server_vad',
          threshold: 0.5,
          prefix_padding_ms: 300,
          silence_duration_ms: 500,
        },
      },
    });
  });

  ws.on('message', (raw) => {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    switch (event.type) {
      case 'response.audio.delta': {
        const delta = (event as { delta?: string }).delta;
        if (delta) callbacks.onAudioDelta(delta);
        break;
      }
      case 'input_audio_buffer.speech_started':
        callbacks.onSpeechStarted?.();
        break;
      case 'response.audio.done':
      case 'response.done':
        callbacks.onSpeechDone?.();
        break;
      case 'error': {
        const msg = (event as { error?: { message?: string } }).error?.message ?? 'Unknown OpenAI error';
        callbacks.onError?.(new Error(msg));
        break;
      }
    }
  });

  ws.on('error', (err) => callbacks.onError?.(err));
  ws.on('close', () => callbacks.onClose?.());

  return {
    ws,
    appendAudio(pcm16Base64: string) {
      if (ws.readyState !== WebSocket.OPEN) return;
      sendEvent(ws, {
        type: 'input_audio_buffer.append',
        audio: pcm16Base64,
      });
    },
    close() {
      if (ws.readyState === WebSocket.OPEN) ws.close();
    },
  };
}

function sendEvent(ws: WebSocket, event: unknown): void {
  ws.send(JSON.stringify(event));
}
