import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import {
  listQuerySchema,
  type ListQuery,
} from '../../../common/dto/list-query.schema.js';
import {
  PdfUploadInterceptor,
  type PdfUploads,
} from '../../../common/interceptors/pdf-upload.interceptor.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import {
  createLoadSchema,
  updateLoadSchema,
  updateLoadStatusSchema,
  type CreateLoadDto,
  type UpdateLoadDto,
  type UpdateLoadStatusDto,
} from './dto/load.dto.js';
import { LoadsService } from './loads.service.js';

const loadId = idParam('Invalid Load Id Format');

@Can(RolesPolicy, 'staff')
@Controller('loads')
export class LoadsController {
  constructor(private readonly loads: LoadsService) {}

  @Get()
  async list(@Query({ schema: listQuerySchema }) query: ListQuery) {
    return {
      message: 'Loads retrieved successfully',
      ...(await this.loads.list(query)),
    };
  }

  @Post()
  @UseInterceptors(PdfUploadInterceptor)
  async create(
    @Body({ schema: createLoadSchema }) body: CreateLoadDto,
    @UploadedFiles() files: PdfUploads | undefined,
  ) {
    return {
      message: 'Load created successfully',
      data: await this.loads.create(body, files?.documents ?? []),
    };
  }

  @Patch('status/:id')
  async updateStatus(
    @Param('id', { schema: loadId }) id: string,
    @Body({ schema: updateLoadStatusSchema }) body: UpdateLoadStatusDto,
  ) {
    return {
      message: 'Load status updated successfully',
      data: await this.loads.updateStatus(id, body),
    };
  }

  @Patch('update/:id')
  @UseInterceptors(PdfUploadInterceptor)
  async update(
    @Param('id', { schema: loadId }) id: string,
    @Body({ schema: updateLoadSchema }) body: UpdateLoadDto,
    @UploadedFiles() files: PdfUploads | undefined,
  ) {
    return {
      message: 'Load updated successfully',
      status: 'success',
      data: await this.loads.update(id, body, files?.documents ?? []),
    };
  }
}
