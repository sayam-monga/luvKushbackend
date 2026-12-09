import { INestApplication } from '@nestjs/common';
import helmet from 'helmet';

/** Shared by main.ts and e2e tests so tests exercise the real HTTP setup. */
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.enableCors({
    origin: (process.env.CORS_ORIGINS ?? 'http://localhost:3000').split(','),
    credentials: true,
  });
  app.enableShutdownHooks();
  return app;
}
