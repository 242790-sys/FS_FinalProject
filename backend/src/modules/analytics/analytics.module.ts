import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { ArticleView } from './entities/article-view.entity';
import { ViewsController } from './views.controller';
import { ViewsService } from './views.service';

/** M8: view tracking (`POST /articles/:id/view`) and the analytics dashboards. */
@Module({
  imports: [TypeOrmModule.forFeature([ArticleView])],
  controllers: [ViewsController, AnalyticsController],
  providers: [ViewsService, AnalyticsService],
  exports: [ViewsService],
})
export class AnalyticsModule {}
