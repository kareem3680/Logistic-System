declare module 'mongoose-sequence' {
  import type { Connection, Schema } from 'mongoose';

  interface SequenceOptions {
    inc_field: string;
    id?: string;
    start_seq?: number;
    reference_fields?: string[];
    disable_hooks?: boolean;
    collection_name?: string;
  }

  function AutoIncrementFactory(
    connection: Connection,
  ): (schema: Schema<any, any, any, any>, options: SequenceOptions) => void;
  export default AutoIncrementFactory;
}
