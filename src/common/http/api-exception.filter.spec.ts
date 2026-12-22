import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { ArgumentsHost } from '@nestjs/common';
import { ApiExceptionFilter } from './api-exception.filter.js';

describe('ApiExceptionFilter', () => {
  it('returns a safe retryable message for unavailable services', () => {
    const loggerSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ originalUrl: '/ai/chat' }),
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    try {
      new ApiExceptionFilter().catch(
        new ServiceUnavailableException('provider key missing'),
        host,
      );

      expect(response.status).toHaveBeenCalledWith(503);
      expect(response.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message:
              'This service is temporarily unavailable. Please try again later.',
          },
          path: '/ai/chat',
        }),
      );
    } finally {
      loggerSpy.mockRestore();
    }
  });
});
