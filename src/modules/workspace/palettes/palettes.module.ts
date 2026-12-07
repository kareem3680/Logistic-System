import { Module } from '@nestjs/common';
import { PalettesController } from './palettes.controller.js';
import { PalettesService } from './palettes.service.js';
import { PalettesRepository } from './repository/palettes.repository.js';

@Module({
  controllers: [PalettesController],
  providers: [PalettesService, PalettesRepository],
})
export class PalettesModule {}
