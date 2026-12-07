import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import {
  listQuerySchema,
  type ListQuery,
} from '../../../common/dto/list-query.schema.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import { paletteSchema, type PaletteDto } from './dto/palette.dto.js';
import { PalettesService } from './palettes.service.js';

const paletteId = idParam('Invalid palette id format');

/** Every member of a company reads its palettes (the app's theme); only admins change them. */
@Controller('ui-settings/palette')
export class PalettesController {
  constructor(private readonly palettes: PalettesService) {}

  @Get()
  @Can(RolesPolicy, 'member')
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    return {
      message: 'Palettes fetched successfully',
      ...(await this.palettes.list(query)),
    };
  }

  @Post()
  @Can(RolesPolicy, 'admin')
  async create(@Body({ schema: paletteSchema }) body: PaletteDto) {
    return {
      message: 'Palette created successfully',
      data: await this.palettes.create(body),
    };
  }

  @Get(':id')
  @Can(RolesPolicy, 'member')
  async findOne(@Param('id', { schema: paletteId }) id: string) {
    return {
      message: 'Palette fetched successfully',
      data: await this.palettes.findOne(id),
    };
  }

  @Patch(':id')
  @Can(RolesPolicy, 'admin')
  async update(
    @Param('id', { schema: paletteId }) id: string,
    @Body({ schema: paletteSchema }) body: PaletteDto,
  ) {
    return {
      message: 'Palette updated successfully',
      data: await this.palettes.update(id, body),
    };
  }

  @Delete(':id')
  @Can(RolesPolicy, 'admin')
  async remove(@Param('id', { schema: paletteId }) id: string) {
    await this.palettes.remove(id);
    return { message: 'Palette deleted successfully' };
  }
}
