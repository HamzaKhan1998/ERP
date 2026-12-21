import './load-env.js';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { PrismaExceptionFilter } from './common/prisma-exception.filter.js';
import { resolveCorsOrigins } from './security/cors-origins.js';

function flattenValidationErrors(errors: ValidationError[], parent = ''): string[] {
  return errors.flatMap((error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {});
    return [...own, ...flattenValidationErrors(error.children ?? [], path)];
  });
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Behind a load balancer or reverse proxy, set TRUST_PROXY (for example "1") so request.ip is the
  // client's address; sign-in throttling keys on it.
  if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
  // Security headers (HSTS, nosniff, frame and content policies) and no X-Powered-By banner.
  app.use(helmet());
  // Only the configured frontend origins may call the API from a browser.
  app.enableCors({ origin: resolveCorsOrigins(), credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      // Drop properties that are not declared on the request DTO.
      whitelist: true,
      // Return a single readable message so the frontend can show it directly.
      exceptionFactory: (errors) => new BadRequestException(flattenValidationErrors(errors).join('; ')),
    }),
  );
  app.useGlobalFilters(new PrismaExceptionFilter());
  await app.listen(process.env.PORT ?? 3000);
}
// A startup failure (bad configuration, database unreachable) must stop the process with an error.
bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
