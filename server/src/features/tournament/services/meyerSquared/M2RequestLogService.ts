import { M2RequestLog } from '../../models';

export interface M2RequestLogEntry {
  m2EventId: number;
  eventName?: string;
  registrantId?: string;
  request: {
    method: string;
    url: string;
    body?: unknown;
  };
  startedAt: number;
  completedAt: number;
  responseReceived: boolean;
  response?: {
    status?: number;
    statusText?: string;
    headers?: Record<string, string>;
    body?: unknown;
  };
  error?: {
    name?: string;
    message?: string;
    code?: string;
  };
}

function stringifyBody(body: unknown): string | undefined {
  if (body === undefined) return undefined;
  if (typeof body === 'string') return body;

  try {
    return JSON.stringify(body);
  } catch {
    return String(body);
  }
}

export class M2RequestLogService {
  async logAddPersonToEventAttempt(entry: M2RequestLogEntry): Promise<void> {
    try {
      await M2RequestLog.create({
        operation: 'addPersonToEvent',
        m2EventId: entry.m2EventId,
        eventName: entry.eventName,
        registrantId: entry.registrantId,
        request: {
          method: entry.request.method,
          url: entry.request.url,
          body: stringifyBody(entry.request.body),
        },
        startedAt: new Date(entry.startedAt),
        completedAt: new Date(entry.completedAt),
        responseReceived: entry.responseReceived,
        response: entry.response ? {
          status: entry.response.status,
          statusText: entry.response.statusText,
          headers: entry.response.headers,
          body: stringifyBody(entry.response.body),
        } : undefined,
        error: entry.error,
      });
    } catch (error) {
      console.error('[M2RequestLogService] Failed to persist M2 request log:', error);
    }
  }
}

export const m2RequestLogService = new M2RequestLogService();
