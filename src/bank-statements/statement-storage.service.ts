import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

@Injectable()
export class StatementStorageService {
  private readonly rootDirectory: string;

  constructor(configService: ConfigService) {
    const configuredDirectory = configService
      .get<string>('STATEMENT_STORAGE_DIR')
      ?.trim();
    this.rootDirectory = path.resolve(
      configuredDirectory || path.join(process.cwd(), 'private-statements'),
    );
  }

  async store(buffer: Buffer): Promise<string> {
    await mkdir(this.rootDirectory, { recursive: true, mode: 0o700 });
    const key = `${randomUUID()}.pdf`;
    await writeFile(this.resolveKey(key), buffer, {
      flag: 'wx',
      mode: 0o600,
    });
    return key;
  }

  read(key: string): Promise<Buffer> {
    return readFile(this.resolveKey(key));
  }

  async remove(key: string): Promise<void> {
    await rm(this.resolveKey(key), { force: true });
  }

  private resolveKey(key: string): string {
    if (!/^[0-9a-f-]{36}\.pdf$/i.test(key)) {
      throw new Error('Invalid private statement storage key.');
    }
    return path.join(this.rootDirectory, key);
  }
}
