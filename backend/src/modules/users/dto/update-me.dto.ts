import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateMeDto {
  @IsOptional()
  @Transform(trim)
  @IsString({ message: 'Name must be text.' })
  @IsNotEmpty({ message: 'Name cannot be empty.' })
  @MaxLength(80, { message: 'Name can be at most 80 characters.' })
  name?: string;

  /** Send null or "" to clear the bio. */
  @IsOptional()
  @Transform(trim)
  @ValidateIf((_o, v) => v !== null)
  @IsString({ message: 'Bio must be text.' })
  @MaxLength(300, { message: 'Bio can be at most 300 characters.' })
  bio?: string | null;
}
