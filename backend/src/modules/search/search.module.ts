import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Article } from '../articles/entities/article.entity';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';

/** FR-08 discovery helpers: facets and author autocomplete (the feed lives in articles). */
@Module({
  imports: [TypeOrmModule.forFeature([Article])],
  controllers: [SearchController],
  providers: [SearchService],
})
export class SearchModule {}
