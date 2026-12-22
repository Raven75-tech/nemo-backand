import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';

@Injectable()
export class OpenAiProvider {
  private client: OpenAI | null = null;

  constructor(private readonly configService: ConfigService) {}

  async complete(
    messages: ChatCompletionMessageParam[],
    jsonResponse = false,
  ): Promise<string> {
    const client = this.getClient();
    try {
      const completion = await client.chat.completions.create({
        model: this.configService.get<string>('OPENAI_MODEL') || 'gpt-4o-mini',
        messages,
        max_completion_tokens: 700,
        ...(jsonResponse
          ? { response_format: { type: 'json_object' as const } }
          : {}),
      });
      const content = completion.choices[0]?.message.content?.trim();
      if (!content) {
        throw new ServiceUnavailableException(
          'Nemo could not produce a response. Please try again.',
        );
      }
      return content;
    } catch (error) {
      if (error instanceof OpenAI.APIError) {
        throw new ServiceUnavailableException(
          'Nemo is temporarily unavailable. Please try again shortly.',
        );
      }
      throw error;
    }
  }

  private getClient(): OpenAI {
    if (this.client) {
      return this.client;
    }
    const apiKey = this.configService.get<string>('OPENAI_API_KEY')?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Nemo is not configured yet. Please try again later.',
      );
    }
    this.client = new OpenAI({ apiKey, timeout: 30_000, maxRetries: 1 });
    return this.client;
  }
}
