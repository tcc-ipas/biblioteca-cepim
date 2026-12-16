const path = require('path');
const dotenv = require('dotenv');
const { z } = require('zod');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    HOST: z.string().min(1).default('0.0.0.0'),
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).optional(),
    FORCE_HTTPS: z
      .string()
      .optional()
      .transform((v) => v === 'true'),

    DATABASE_URL: z.string().min(1).optional(),
    DB_HOST: z.string().min(1).optional(),
    DB_PORT: z.coerce.number().int().min(1).max(65535).default(5432),
    DB_NAME: z.string().min(1).optional(),
    DB_USER: z.string().min(1).optional(),
    DB_PASSWORD: z.string().min(12, 'DB_PASSWORD deve ter pelo menos 12 caracteres').optional(),
    DB_SSL: z
      .string()
      .optional()
      .transform((v) => v === 'true'),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET deve ter pelo menos 32 caracteres'),
    JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET deve ter pelo menos 32 caracteres'),
    CSRF_SECRET: z.string().min(32, 'CSRF_SECRET deve ter pelo menos 32 caracteres'),
    PAYMENT_WEBHOOK_SECRET: z.string().min(32, 'PAYMENT_WEBHOOK_SECRET deve ter pelo menos 32 caracteres'),

    CORS_ALLOWED_ORIGINS: z.string().min(1),
    LOAN_DURATION_DAYS: z.coerce.number().int().min(1).max(60).default(7),
    DAILY_FINE_AOA: z.coerce.number().int().min(0).max(100000).default(250),
    COOKIE_DOMAIN: z.string().optional().default(''),
  })
  .superRefine((val, ctx) => {
    if (!val.DATABASE_URL) {
      for (const field of ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD']) {
        if (!val[field]) {
          ctx.addIssue({
            code: 'custom',
            path: [field],
            message: `${field} é obrigatório quando DATABASE_URL não está definida.`,
          });
        }
      }
    }
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('[CEPIM] Erro de configuração nas variáveis de ambiente:');
  for (const issue of parsed.error.issues) {
    console.error(` - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

const data = parsed.data;
const trustProxy = data.TRUST_PROXY ?? (data.NODE_ENV === 'production' ? 1 : 0);

const allowedOrigins = data.CORS_ALLOWED_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean);

if (allowedOrigins.includes('*')) {
  console.error('[CEPIM] CORS_ALLOWED_ORIGINS não pode conter wildcard (*).');
  process.exit(1);
}

if (data.NODE_ENV === 'production') {
  const secrets = [
    data.JWT_ACCESS_SECRET,
    data.JWT_REFRESH_SECRET,
    data.CSRF_SECRET,
    data.PAYMENT_WEBHOOK_SECRET,
  ];
  if (secrets.some((s) => s.includes('SUBSTITUIR'))) {
    console.error('[CEPIM] Segredos padrão proibidos em produção.');
    process.exit(1);
  }
  if (!data.FORCE_HTTPS) {
    console.warn('[CEPIM] Aviso: recomenda-se FORCE_HTTPS=true em produção.');
  }
}

module.exports = Object.freeze({
  ...data,
  TRUST_PROXY: trustProxy,
  isProd: data.NODE_ENV === 'production',
  allowedOrigins,
});
