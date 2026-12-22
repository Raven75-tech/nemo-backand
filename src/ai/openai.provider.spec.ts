import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { OpenAiProvider } from './openai.provider.js';

describe('OpenAiProvider', () => {
  it('fails clearly without a server-side API key', async () => {
    const configService = {
      get: vi.fn().mockReturnValue(undefined),
    };
    const provider = new OpenAiProvider(
      configService as unknown as ConfigService,
    );

    await expect(
      provider.complete([{ role: 'user', content: 'Hello Nemo' }]),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(configService.get).toHaveBeenCalledWith('OPENAI_API_KEY');
  });
});
