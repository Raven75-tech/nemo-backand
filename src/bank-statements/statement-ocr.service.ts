import { Injectable, ServiceUnavailableException } from '@nestjs/common';

@Injectable()
export class StatementOcrService {
  async extractText(_buffer: Buffer): Promise<string> {
    throw new ServiceUnavailableException(
      'This PDF appears to be scanned and has no selectable text. OCR is not configured on this server. You can continue by entering transactions manually.',
    );
  }
}
