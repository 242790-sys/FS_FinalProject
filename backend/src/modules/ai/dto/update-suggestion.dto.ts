import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsString,
  MaxLength,
} from 'class-validator';

/** `PATCH /ai/suggestions/:id`: what the writer used from a suggestion (for evaluation only). */
export class UpdateSuggestionDto {
  @IsBoolean({ message: 'acceptedCategory must be true or false.' })
  acceptedCategory: boolean;

  @IsArray({ message: 'acceptedTags must be a list of tags.' })
  @ArrayMaxSize(20, { message: 'acceptedTags can have at most 20 items.' })
  @IsString({ each: true, message: 'Each accepted tag must be text.' })
  @MaxLength(60, {
    each: true,
    message: 'Each accepted tag can be at most 60 characters.',
  })
  acceptedTags: string[];
}
