import { IsBoolean } from 'class-validator';

export class UpdateStatusDto {
  @IsBoolean({ message: 'isActive must be true or false.' })
  isActive: boolean;
}
