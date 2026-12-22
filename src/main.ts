
import { ConfigService } from '@nestjs/config';
import type { CorsOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });

  const configService = app.get(ConfigService);

  const allowedOrigins = configService.get<string[]>('CORS_ORIGINS', []);

  const corsOrigin: NonNullable<CorsOptions['origin']> = (
    origin,
    callback,
  ) => {
    callback(null, !origin || allowedOrigins.includes(origin));
  };

  app.enableCors({
    origin: corsOrigin,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  app.enableShutdownHooks();

  const port = Number(process.env.PORT || configService.get('PORT', 3000));

  await app.listen(port, '0.0.0.0');
}

bootstrap();
