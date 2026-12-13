import { Controller, Get, Query } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { SearchFacetsQueryDto } from '../articles/dto/article-query.dto';
import {
  AuthorsQueryDto,
  AuthorSuggestionDto,
  SearchFacetsDto,
} from './dto/search.dto';
import { SearchService } from './search.service';

@Controller()
export class SearchController {
  constructor(private readonly search: SearchService) {}

  /** Same query string as `GET /articles`; page, limit and sort are ignored. */
  @Public()
  @Get('search/facets')
  facets(@Query() query: SearchFacetsQueryDto): Promise<SearchFacetsDto> {
    return this.search.facets(query);
  }

  /** Author filter autocomplete: top 10 by published articles. */
  @Public()
  @Get('authors')
  authors(@Query() query: AuthorsQueryDto): Promise<AuthorSuggestionDto[]> {
    return this.search.authors(query.q);
  }
}
