import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Article } from '../articles/entities/article.entity';
import {
  BookmarksController,
  MeBookmarksController,
} from './bookmarks.controller';
import { BookmarksService } from './bookmarks.service';
import { ArticleBookmark } from './entities/article-bookmark.entity';

/** Depends on the Article entity only, so ArticlesModule can import it without a cycle. */
@Module({
  imports: [TypeOrmModule.forFeature([ArticleBookmark, Article])],
  controllers: [BookmarksController, MeBookmarksController],
  providers: [BookmarksService],
  exports: [BookmarksService],
})
export class BookmarksModule {}
