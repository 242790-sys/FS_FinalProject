import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { API_PREFIX, configureApp } from './app.setup';
import { AppConfig } from './config/configuration';
import { AiIndexerService } from './modules/ai/ai-indexer.service';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);

  const logger = new Logger('Bootstrap');
  process.on('unhandledRejection', (reason) => {
    logger.error(
      'Unhandled promise rejection',
      reason instanceof Error ? reason.stack : String(reason),
    );
  });

  const port = app
    .get<ConfigService<AppConfig, true>>(ConfigService)
    .get('port', { infer: true });
  await app.listen(port);
  logger.log(`Sonder API listening on http://localhost:${port}/${API_PREFIX}`);
  // Non-blocking: rebuild the AI related-articles index (skipped when AI_REINDEX_ON_START=false).
  app.get(AiIndexerService).scheduleStartupReindex();
}

void bootstrap();
