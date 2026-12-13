import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Role } from '../../../common/enums/role.enum';
import { IsStrongPassword } from '../../../common/validation/password-policy';

/** Roles a person may pick for themselves. EDITOR and ADMIN are granted by an admin. */
export const SELF_REGISTER_ROLES = [Role.READER, Role.WRITER] as const;
export type SelfRegisterRole = (typeof SELF_REGISTER_ROLES)[number];

export class RegisterDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString({ message: 'Enter your name.' })
  @IsNotEmpty({ message: 'Enter your name.' })
  @MaxLength(80, { message: 'Name can be at most 80 characters.' })
  name: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254, { message: 'Email is too long.' })
  email: string;

  @IsStrongPassword()
  password: string;

  @IsOptional()
  @IsIn(SELF_REGISTER_ROLES, {
    message: 'role must be READER or WRITER.',
  })
  role?: SelfRegisterRole;
}
