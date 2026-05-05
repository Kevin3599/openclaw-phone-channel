/**
 * bridge.ts — Fastify WebSocket 路由处理器
 *
 * GET /media-stream  （websocket: true）
 *
 * 每条连接创建一个 Session，Session 内部负责：
 *   Twilio ↔ audio conversion ↔ OpenAI Realtime
 */

import type { FastifyRequest } from 'fastify';
import type { SocketStream } from '@fastify/websocket';
import { Session } from './session';

export function handleMediaStream(
  connection: SocketStream,
  _request: FastifyRequest,
): void {
  // 每条 Twilio 来电对应一个独立 Session
  new Session(connection.socket);
}
