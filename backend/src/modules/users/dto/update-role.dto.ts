import { IsEnum } from 'class-validator';
import { Role } from '../../../common/enums/role.enum';

export class UpdateRoleDto {
  @IsEnum(Role, { message: 'role must be ADMIN, EDITOR, WRITER or READER.' })
  role: Role;
}
