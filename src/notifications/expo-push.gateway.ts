import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, string>;
}

@Injectable()
export class ExpoPushGateway {
  private readonly accessToken: string | undefined;

  constructor(config: ConfigService) {
    const token = config.get<string>('EXPO_ACCESS_TOKEN')?.trim();
    this.accessToken = token || undefined;
  }

  get isConfigured(): boolean {
    return this.accessToken !== undefined;
  }

  async send(message: ExpoPushMessage): Promise<void> {
    if (!this.accessToken) {
      throw new Error('Expo push delivery is not configured.');
    }

    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: message.to,
        title: message.title,
        body: message.body,
        data: message.data,
        priority: 'default',
      }),
      signal: AbortSignal.timeout(5000),
    });

    const responseText = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error('Expo push service returned an invalid response.');
    }
    if (!response.ok) {
      throw new Error(`Expo push service returned HTTP ${response.status}.`);
    }

    const ticketError = getTicketError(payload);
    if (ticketError) {
      throw new Error(`Expo push ticket failed: ${ticketError}`);
    }
  }
}

function getTicketError(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return 'Invalid ticket response.';
  }
  const ticket = Array.isArray(payload.data) ? payload.data[0] : payload.data;
  if (!isRecord(ticket) || ticket.status !== 'error') {
    return null;
  }
  if (typeof ticket.message === 'string') {
    return ticket.message;
  }
  return 'The push notification was rejected.';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
