/**
 * session.ts — 每通电话一个 Session 对象
 *
 * 生命周期：
 *   Twilio WS 连接 → new Session()
 *   Twilio WS 断开 → session.destroy()
 */

import type { WebSocket as FastifyWs } from 'ws';
import { createRealtimeSession, type RealtimeSession } from './realtime';
import { twilioToOpenAI, openAIToTwilio } from './audio';

interface TwilioMediaMessage {
  event: 'media';
  sequenceNumber: string;
  media: {
    track: string;
    chunk: string;
    timestamp: string;
    payload: string; // base64 mulaw
  };
  streamSid: string;
}

interface TwilioStartMessage {
  event: 'start';
  sequenceNumber: string;
  start: {
    streamSid: string;
    accountSid: string;
    callSid: string;
    tracks: string[];
    customParameters: Record<string, string>;
    mediaFormat: { encoding: string; sampleRate: number; channels: number };
  };
  streamSid: string;
}

interface TwilioStopMessage {
  event: 'stop';
  sequenceNumber: string;
  streamSid: string;
}

type TwilioMessage =
  | { event: 'connected' }
  | TwilioStartMessage
  | TwilioMediaMessage
  | TwilioStopMessage;

export class Session {
  private twilioWs: FastifyWs;
  private realtimeSession: RealtimeSession | null = null;
  private streamSid = '';
  private callSid = '';

  constructor(twilioWs: FastifyWs) {
    this.twilioWs = twilioWs;
    this.setupTwilio();
  }

  // ── Twilio WebSocket 连接处理 ─────────────────────────────────────────────

  private setupTwilio(): void {
    this.twilioWs.on('message', (raw: Buffer | string) => {
      let msg: TwilioMessage;
      try {
        msg = JSON.parse(raw.toString()) as TwilioMessage;
      } catch {
        return;
      }
      this.onTwilioMessage(msg);
    });

    this.twilioWs.on('close', () => this.destroy());
    this.twilioWs.on('error', (err: Error) => {
      console.error('[Session] Twilio WS error:', err.message);
      this.destroy();
    });
  }

  private onTwilioMessage(msg: TwilioMessage): void {
    switch (msg.event) {
      case 'connected':
        console.log('[Session] Twilio Media Stream connected');
        break;

      case 'start': {
        this.streamSid = msg.streamSid;
        this.callSid = msg.start.callSid;
        console.log(`[Session] Stream started — callSid=${this.callSid} streamSid=${this.streamSid}`);
        this.startRealtime();
        break;
      }

      case 'media': {
        // 来电人音频 → 转给 OpenAI
        if (!this.realtimeSession) return;
        const pcm24kBase64 = twilioToOpenAI(msg.media.payload);
        this.realtimeSession.appendAudio(pcm24kBase64);
        break;
      }

      case 'stop':
        console.log('[Session] Stream stopped');
        this.destroy();
        break;
    }
  }

  // ── OpenAI Realtime 连接 ─────────────────────────────────────────────────

  private startRealtime(): void {
    this.realtimeSession = createRealtimeSession({
      onAudioDelta: (pcm24kBase64) => {
        // AI 音频 → 转给 Twilio
        const mulawBase64 = openAIToTwilio(pcm24kBase64);
        this.sendToTwilio(mulawBase64);
      },
      onSpeechStarted: () => {
        console.log('[Session] AI speaking...');
      },
      onSpeechDone: () => {
        console.log('[Session] AI done speaking');
      },
      onError: (err) => {
        console.error('[Session] OpenAI Realtime error:', err.message);
      },
      onClose: () => {
        console.log('[Session] OpenAI Realtime closed');
      },
    });
  }

  // ── 向 Twilio 发送 AI 音频 ─────────────────────────────────────────────────

  private sendToTwilio(mulawBase64: string): void {
    if (this.twilioWs.readyState !== this.twilioWs.OPEN) return;
    const msg = {
      event: 'media',
      streamSid: this.streamSid,
      media: { payload: mulawBase64 },
    };
    this.twilioWs.send(JSON.stringify(msg));
  }

  // ── 清理 ─────────────────────────────────────────────────────────────────

  destroy(): void {
    this.realtimeSession?.close();
    this.realtimeSession = null;
    console.log(`[Session] Destroyed — callSid=${this.callSid}`);
  }
}
