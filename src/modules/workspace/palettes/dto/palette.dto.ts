import { z } from 'zod';
import { booleanish } from '../../../../common/dto/common.schemas.js';
import type { Palette } from '../../entities/palette.schema.js';

const text = (message: string) =>
  z.string({ error: message }).max(100, message);
const color = (label: string) =>
  z
    .string({ error: `${label} must be a string` })
    .min(1, `${label} color cannot be empty`)
    .max(100, `${label} must be a string`);

export const paletteSchema = z.object({
  mode: text('Mode must be a string').optional(),
  customName: text('Custom name must be a string').optional(),
  title: text('Title must be a string').optional(),
  active: booleanish('Active must be true or false').optional(),
  background: z
    .object({
      default: color('Background default').optional(),
      paper: color('Background paper').optional(),
    })
    .optional(),
  primary: z
    .object({
      main: color('Primary main').optional(),
      contrastText: color('Primary contrastText').optional(),
    })
    .optional(),
  secondary: z
    .object({
      main: color('Secondary main').optional(),
      contrastText: color('Secondary contrastText').optional(),
    })
    .optional(),
  text: z
    .object({
      primary: color('Text primary').optional(),
      secondary: color('Text secondary').optional(),
    })
    .optional(),
});
export type PaletteDto = z.infer<typeof paletteSchema>;

/** The legacy routes returned the stored document itself; this keeps its field names (`_id` included). */
export function toPaletteResponse(palette: Palette) {
  return {
    _id: palette._id,
    mode: palette.mode,
    customName: palette.customName,
    title: palette.title,
    active: palette.active,
    background: palette.background,
    primary: palette.primary,
    secondary: palette.secondary,
    text: palette.text,
    createdBy: palette.createdBy,
    updatedBy: palette.updatedBy,
    companyId: palette.companyId,
    createdAt: palette.createdAt,
    updatedAt: palette.updatedAt,
  };
}
