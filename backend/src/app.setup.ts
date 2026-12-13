import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { requestContext } from './common/middleware/request-context';
import { AppConfig } from './config/configuration';

export const API_PREFIX = 'api/v1';

/** HTTP-level setup shared by main.ts and the e2e tests. Guards/pipes/filters live in AppModule. */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<AppConfig, true>>(ConfigService);
  const nodeEnv = config.get('nodeEnv', { infer: true });

  const trustProxy = config.get('trustProxy', { infer: true });
  if (trustProxy !== false) {
    (
      app.getHttpAdapter().getInstance() as { set(k: string, v: unknown): void }
    ).set('trust proxy', trustProxy);
  }
  app.setGlobalPrefix(API_PREFIX);
  app.use(requestContext({ log: nodeEnv !== 'test' }));
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: config.get('corsOrigins', { infer: true }),
    credentials: true,
  });
  app.enableShutdownHooks();
}
