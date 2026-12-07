import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { idParam } from '../../../common/dto/common.schemas.js';
import { RolesPolicy } from '../../identity/auth/policies/roles.policy.js';
import { CommentsService } from './comments.service.js';
import {
  addCommentSchema,
  updateCommentSchema,
  type AddCommentDto,
  type UpdateCommentDto,
} from './dto/comment.dto.js';

const loadId = idParam('Invalid Load Id Format');
const commentId = idParam('Invalid Comment Id Format');

@Can(RolesPolicy, 'staffOrDriver')
@Controller('comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Post(':loadId')
  async add(
    @Param('loadId', { schema: loadId }) id: string,
    @Body({ schema: addCommentSchema }) body: AddCommentDto,
  ) {
    return {
      message: 'Comment added successfully',
      data: await this.comments.add(id, body),
    };
  }

  @Get(':loadId')
  async list(@Param('loadId', { schema: loadId }) id: string) {
    return {
      message: 'Comments retrieved successfully',
      ...(await this.comments.list(id)),
    };
  }

  @Patch(':loadId/:commentId')
  async update(
    @Param('loadId', { schema: loadId }) id: string,
    @Param('commentId', { schema: commentId }) comment: string,
    @Body({ schema: updateCommentSchema }) body: UpdateCommentDto,
  ) {
    return {
      message: 'Comment updated successfully',
      data: await this.comments.update(id, comment, body),
    };
  }

  @Delete(':loadId/:commentId')
  async remove(
    @Param('loadId', { schema: loadId }) id: string,
    @Param('commentId', { schema: commentId }) comment: string,
  ) {
    return {
      message: 'Comment deleted successfully',
      data: await this.comments.remove(id, comment),
    };
  }
}
