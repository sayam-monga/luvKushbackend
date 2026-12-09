import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';

async function main() {
  const app = configureApp(await NestFactory.create(AppModule));
  // Behind a load balancer req.ip must come from X-Forwarded-For for rate limiting/audit
  (app.getHttpAdapter().getInstance() as { set: (k: string, v: unknown) => void }).set('trust proxy', 1);
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port);
  console.log(`WholesaleOS API listening on :${port}/api/v1`);
}
main();
