type Environment = Record<string, unknown> & {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  DATABASE_URL: string;
  CORS_ORIGINS: string[];
  JWT_SECRET: string;
  JWT_EXPIRES_IN_SECONDS: number;
  EXPO_ACCESS_TOKEN?: string;
};

export function validateEnvironment(
  config: Record<string, unknown>,
): Environment {
  const nodeEnv = config.NODE_ENV ?? 'development';
  if (!isNodeEnvironment(nodeEnv)) {
    throw new Error('NODE_ENV must be development, test, or production');
  }

  const port = Number(config.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const databaseUrl = config.DATABASE_URL;
  if (typeof databaseUrl !== 'string' || databaseUrl.length === 0) {
    throw new Error('DATABASE_URL is required');
  }

  let parsedDatabaseUrl: URL;
  try {
    parsedDatabaseUrl = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL');
  }
  if (!['postgres:', 'postgresql:'].includes(parsedDatabaseUrl.protocol)) {
    throw new Error(
      'DATABASE_URL must use the postgres or postgresql protocol',
    );
  }

  const jwtSecret = config.JWT_SECRET;
  if (
    typeof jwtSecret !== 'string' ||
    jwtSecret.trim() !== jwtSecret ||
    jwtSecret.length < 32
  ) {
    throw new Error('JWT_SECRET must be at least 32 characters long');
  }

  const jwtExpiresInSeconds = Number(config.JWT_EXPIRES_IN_SECONDS ?? 900);
  if (!Number.isInteger(jwtExpiresInSeconds) || jwtExpiresInSeconds < 1) {
    throw new Error('JWT_EXPIRES_IN_SECONDS must be a positive integer');
  }

  const expoAccessToken = config.EXPO_ACCESS_TOKEN;
  if (
    expoAccessToken !== undefined &&
    (typeof expoAccessToken !== 'string' ||
      expoAccessToken.trim() !== expoAccessToken)
  ) {
    throw new Error('EXPO_ACCESS_TOKEN must be a string without surrounding whitespace');
  }

  const originsValue = config.CORS_ORIGINS ?? '';
  if (typeof originsValue !== 'string') {
    throw new Error(
      'CORS_ORIGINS must be a comma-separated list of HTTP(S) origins',
    );
  }
  const corsOrigins = originsValue
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  for (const origin of corsOrigins) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      throw new Error(`Invalid CORS origin: ${origin}`);
    }

    if (
      !['http:', 'https:'].includes(parsedOrigin.protocol) ||
      parsedOrigin.origin !== origin
    ) {
      throw new Error(
        `CORS_ORIGINS entries must be HTTP(S) origins without paths: ${origin}`,
      );
    }
  }

  return {
    ...config,
    NODE_ENV: nodeEnv,
    PORT: port,
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: corsOrigins,
    JWT_SECRET: jwtSecret,
    JWT_EXPIRES_IN_SECONDS: jwtExpiresInSeconds,
    EXPO_ACCESS_TOKEN:
      typeof expoAccessToken === 'string' && expoAccessToken.length > 0
        ? expoAccessToken
        : undefined,
  };
}

function isNodeEnvironment(value: unknown): value is Environment['NODE_ENV'] {
  return value === 'development' || value === 'test' || value === 'production';
}
