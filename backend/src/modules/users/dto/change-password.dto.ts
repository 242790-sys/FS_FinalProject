import { IsNotEmpty, IsString } from 'class-validator';
import { IsStrongPassword } from '../../../common/validation/password-policy';

export class ChangePasswordDto {
  @IsString({ message: 'Enter your current password.' })
  @IsNotEmpty({ message: 'Enter your current password.' })
  currentPassword: string;

  @IsStrongPassword()
  newPassword: string;
}
