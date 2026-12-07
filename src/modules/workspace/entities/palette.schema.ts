import {
  Schema,
  Types,
  type HydratedDocument,
  type InferSchemaType,
} from 'mongoose';

export const PaletteSchema = new Schema(
  {
    mode: { type: String },
    customName: { type: String },
    title: { type: String },
    active: { type: Boolean, default: false },
    background: { default: { type: String }, paper: { type: String } },
    primary: { main: { type: String }, contrastText: { type: String } },
    secondary: { main: { type: String }, contrastText: { type: String } },
    text: { primary: { type: String }, secondary: { type: String } },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);
PaletteSchema.index({ companyId: 1, active: 1 });

export type Palette = InferSchemaType<typeof PaletteSchema> & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
export type PaletteDocument = HydratedDocument<Palette>;
