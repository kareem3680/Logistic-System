import { Module } from '@nestjs/common';
import { PalettesModule } from './palettes/palettes.module.js';

@Module({
  imports: [PalettesModule],
})
export class WorkspaceModule {}
