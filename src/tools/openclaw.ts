/**
 * tools/openclaw.ts — 第二版工具：查询 OpenClaw 状态
 *
 * 第一版中此文件为占位符，第二版在 realtime.ts 的 session.update
 * 中注册 tools 数组，并在 response.function_call 事件中调用这里的函数。
 */

const OPENCLAW_API_URL = process.env.OPENCLAW_API_URL ?? 'http://localhost:4000';
const OPENCLAW_API_KEY = process.env.OPENCLAW_API_KEY ?? '';

export interface OpenClawStatus {
  gateway: string;
  uptime: number;
  activeChannels: number;
}

/** 查询 OpenClaw gateway 当前状态 */
export async function getOpenClawStatus(): Promise<OpenClawStatus> {
  const res = await fetch(`${OPENCLAW_API_URL}/status`, {
    headers: OPENCLAW_API_KEY
      ? { Authorization: `Bearer ${OPENCLAW_API_KEY}` }
      : {},
  });
  if (!res.ok) {
    throw new Error(`OpenClaw API error: ${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<OpenClawStatus>;
}

/**
 * OpenAI Realtime Tools 定义（第二版注册到 session.update 时使用）
 *
 * 示例：
 *   session.tools = [OPENCLAW_TOOL_DEF]
 */
export const OPENCLAW_TOOL_DEF = {
  type: 'function',
  name: 'get_openclaw_status',
  description: '查询 OpenClaw gateway 的当前运行状态，包括在线状态和活跃通道数。',
  parameters: {
    type: 'object',
    properties: {},
    required: [],
  },
} as const;

/** 处理 OpenAI 发来的 function_call，返回 JSON 字符串作为 function_call_output */
export async function handleToolCall(name: string, _args: unknown): Promise<string> {
  if (name === 'get_openclaw_status') {
    try {
      const status = await getOpenClawStatus();
      return JSON.stringify(status);
    } catch (err) {
      return JSON.stringify({ error: (err as Error).message });
    }
  }
  return JSON.stringify({ error: `Unknown tool: ${name}` });
}
