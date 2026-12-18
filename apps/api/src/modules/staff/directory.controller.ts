import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  adminBranchSchema,
  adminClassTypeSchema,
  adminGoalSchema,
  adminRoomSchema,
  adminTrainerSchema,
  branchInputSchema,
  branchPatchSchema,
  classTypeInputSchema,
  classTypePatchSchema,
  goalInputSchema,
  goalPatchSchema,
  roomInputSchema,
  roomPatchSchema,
  trainerInputSchema,
  trainerPatchSchema,
  staffInputSchema,
  staffMemberSchema,
  staffRolesSchema,
  uuidSchema,
} from '@elastica/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiIdParam, ApiZodBody, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { DirectoryService } from './directory.service.js';
import { StaffService } from './staff.service.js';

/** Directories (class types, goals, trainers, rooms, branches) and staff roles. */
@ApiTags('admin-directory')
@ApiBearerAuth()
@Controller('admin')
export class DirectoryController {
  constructor(
    @Inject(DirectoryService) private readonly dir: DirectoryService,
    @Inject(StaffService) private readonly staff: StaffService,
  ) {}

  @Get('class-types')
  @Roles('admin')
  @ApiZodResponse(adminClassTypeSchema.array())
  listClassType() {
    return this.dir.classTypes();
  }

  @Post('class-types')
  @Roles('admin')
  @ApiZodBody(classTypeInputSchema)
  @ApiZodResponse(adminClassTypeSchema, 201)
  createClassType(
    @Body(zp(classTypeInputSchema)) body: z.infer<typeof classTypeInputSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dir.createClassType(body, user.id);
  }

  @Patch('class-types/:id')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodBody(classTypePatchSchema)
  @ApiZodResponse(adminClassTypeSchema)
  updateClassType(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(classTypePatchSchema)) body: z.infer<typeof classTypePatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dir.updateClassType(id, body, user.id);
  }

  @Get('goals')
  @Roles('admin')
  @ApiZodResponse(adminGoalSchema.array())
  listGoal() {
    return this.dir.goals();
  }

  @Post('goals')
  @Roles('admin')
  @ApiZodBody(goalInputSchema)
  @ApiZodResponse(adminGoalSchema, 201)
  createGoal(
    @Body(zp(goalInputSchema)) body: z.infer<typeof goalInputSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dir.createGoal(body, user.id);
  }

  @Patch('goals/:id')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodBody(goalPatchSchema)
  @ApiZodResponse(adminGoalSchema)
  updateGoal(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(goalPatchSchema)) body: z.infer<typeof goalPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dir.updateGoal(id, body, user.id);
  }

  @Get('trainers')
  @Roles('admin')
  @ApiZodResponse(adminTrainerSchema.array())
  listTrainer() {
    return this.dir.trainers();
  }

  @Post('trainers')
  @Roles('admin')
  @ApiZodBody(trainerInputSchema)
  @ApiZodResponse(adminTrainerSchema, 201)
  createTrainer(
    @Body(zp(trainerInputSchema)) body: z.infer<typeof trainerInputSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dir.createTrainer(body, user.id);
  }

  @Patch('trainers/:id')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodBody(trainerPatchSchema)
  @ApiZodResponse(adminTrainerSchema)
  updateTrainer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(trainerPatchSchema)) body: z.infer<typeof trainerPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dir.updateTrainer(id, body, user.id);
  }

  @Get('rooms')
  @Roles('admin')
  @ApiQuery({ name: 'branchId', required: false, schema: { type: 'string', format: 'uuid' } })
  @ApiZodResponse(adminRoomSchema.array())
  listRoom(@Query('branchId', zp(uuidSchema.optional())) branchId?: string) {
    return this.dir.rooms(branchId);
  }

  @Post('rooms')
  @Roles('admin')
  @ApiZodBody(roomInputSchema)
  @ApiZodResponse(adminRoomSchema, 201)
  createRoom(
    @Body(zp(roomInputSchema)) body: z.infer<typeof roomInputSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dir.createRoom(body, user.id);
  }

  @Patch('rooms/:id')
  @Roles('admin')
  @ApiIdParam()
  @ApiZodBody(roomPatchSchema)
  @ApiZodResponse(adminRoomSchema)
  updateRoom(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(roomPatchSchema)) body: z.infer<typeof roomPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dir.updateRoom(id, body, user.id);
  }

  @Get('branches')
  @Roles('trainer', 'admin')
  @ApiZodResponse(adminBranchSchema.array())
  listBranch() {
    return this.dir.branches();
  }

  @Post('branches')
  @Roles('owner')
  @ApiZodBody(branchInputSchema)
  @ApiZodResponse(adminBranchSchema, 201)
  createBranch(
    @Body(zp(branchInputSchema)) body: z.infer<typeof branchInputSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dir.createBranch(body, user.id);
  }

  @Patch('branches/:id')
  @Roles('owner')
  @ApiIdParam()
  @ApiZodBody(branchPatchSchema)
  @ApiZodResponse(adminBranchSchema)
  updateBranch(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(branchPatchSchema)) body: z.infer<typeof branchPatchSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.dir.updateBranch(id, body, user.id);
  }

  // ---------- staff (owner) ----------

  @Get('staff')
  @Roles('owner')
  @ApiZodResponse(staffMemberSchema.array())
  listStaff() {
    return this.staff.list();
  }

  @Post('staff')
  @Roles('owner')
  @ApiZodBody(staffInputSchema)
  @ApiZodResponse(staffMemberSchema, 201)
  addStaff(
    @Body(zp(staffInputSchema)) body: z.infer<typeof staffInputSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.staff.add(body, user.id);
  }

  @Put('staff/:id/roles')
  @Roles('owner')
  @ApiIdParam()
  @ApiZodBody(staffRolesSchema)
  @ApiZodResponse(staffMemberSchema)
  setRoles(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zp(staffRolesSchema)) body: z.infer<typeof staffRolesSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.staff.setRoles(id, body.roles, user.id);
  }
}
