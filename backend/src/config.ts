export interface Config {
  port: number;
  publicUrl: string;
  appReturnUrl: string;
  jwtSecret: string;
  databaseUrl: string | undefined;
  paystackSecretKey: string | undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === 'production';
  const jwtSecret = env.JWT_SECRET || (production ? '' : 'dev-only-secret-not-for-production-use');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');

  const paystackSecretKey = env.PAYSTACK_SECRET_KEY || undefined;
  if (production && !paystackSecretKey) throw new Error('PAYSTACK_SECRET_KEY is required in production');

  return {
    port: Number(env.PORT ?? 4000),
    publicUrl: (env.PUBLIC_URL ?? `http://localhost:${env.PORT ?? 4000}`).replace(/\/$/, ''),
    appReturnUrl: env.APP_RETURN_URL ?? 'splitit://wallet',
    jwtSecret,
    databaseUrl: env.DATABASE_URL || undefined,
    paystackSecretKey,
  };
}
