import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../common/decorators/roles.decorator';
import { RequiresSuperuser } from '../common/decorators/superuser.decorator';
import { CompaniesService } from './companies.service';
import { CompanyResponse, CreateCompanyDto, UpdateCompanyDto } from './dto/company.dto';

/**
 * Empresas atendidas. Técnico lista (seletor de empresa ativa); cadastro e
 * parâmetros do contrato são de superuser, como os demais parâmetros.
 */
@ApiTags('companies')
@ApiBearerAuth('access-token')
@Roles('technician')
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companiesService: CompaniesService) {}

  @Get()
  @ApiOperation({ summary: 'Lista as empresas atendidas (técnico)' })
  @ApiOkResponse({ type: [CompanyResponse] })
  list(): Promise<CompanyResponse[]> {
    return this.companiesService.list();
  }

  @Post()
  @RequiresSuperuser()
  @ApiOperation({ summary: 'Cadastra uma empresa (superuser)' })
  @ApiOkResponse({ type: CompanyResponse })
  create(@Body() dto: CreateCompanyDto): Promise<CompanyResponse> {
    return this.companiesService.create(dto);
  }

  @Patch(':id')
  @RequiresSuperuser()
  @ApiOperation({ summary: 'Atualiza nome ou parâmetros do contrato (superuser)' })
  @ApiOkResponse({ type: CompanyResponse })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCompanyDto,
  ): Promise<CompanyResponse> {
    return this.companiesService.update(id, dto);
  }

  @Delete(':id')
  @RequiresSuperuser()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Exclui uma empresa sem vínculos (superuser)' })
  remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.companiesService.remove(id);
  }
}
