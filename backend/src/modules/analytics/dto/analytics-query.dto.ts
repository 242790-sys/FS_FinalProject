import { IsIn, IsOptional } from 'class-validator';
import {
  ANALYTICS_RANGES,
  AnalyticsRange,
  DEFAULT_RANGE,
} from '../analytics-range';

/** `?range=7d|30d|90d` (default 30d); anything else → 400 VALIDATION_FAILED. */
export class AnalyticsQueryDto {
  @IsOptional()
  @IsIn(ANALYTICS_RANGES, { message: 'range must be 7d, 30d or 90d.' })
  range: AnalyticsRange = DEFAULT_RANGE;
}
