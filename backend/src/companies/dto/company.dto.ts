import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCompanyDto {
  @ApiProperty({ maxLength: 120, example: 'GPC' })
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Informe o nome da empresa.' })
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({
    description: 'Franquia mensal de horas. Aceita vírgula decimal. Default 16.',
    example: '16',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  monthlyHoursAllowance?: string;

  @ApiPropertyOptional({
    description:
      'Valor cobrado por hora no relatório de atividades. Aceita vírgula decimal. Default 0.',
    example: '150,00',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  activityHourlyRate?: string;

  @ApiPropertyOptional({
    description: 'Data de fechamento do banco de horas, em AAAA-MM-DD.',
    example: '2026-01-01',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'Informe a data de fechamento no formato AAAA-MM-DD.',
  })
  hoursBankClosingDate?: string;
}

export class UpdateCompanyDto extends PartialType(CreateCompanyDto) {}

export class CompanyResponse {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty({ description: 'Sempre com 2 casas.' }) monthlyHoursAllowance!: string;
  @ApiProperty({ description: 'Sempre com 2 casas.' }) activityHourlyRate!: string;
  @ApiProperty({ description: 'AAAA-MM-DD.' }) hoursBankClosingDate!: string;
}
