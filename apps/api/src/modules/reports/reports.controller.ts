import { Controller, Get, Inject, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import {
  clientsReportSchema,
  type ExportQuery,
  exportQuerySchema,
  exportQueryShape,
  noShowsReportSchema,
  occupancyReportSchema,
  type ReportQuery,
  reportQuerySchema,
  reportQueryShape,
  salesReportSchema,
  summaryReportSchema,
  visitsReportSchema,
} from '@elastica/shared';
import type { Response } from 'express';
import { type AuthUser, CurrentUser } from '../../common/auth/auth-user.js';
import { Roles } from '../../common/auth/roles.decorator.js';
import { ApiZodQuery, ApiZodResponse, zp } from '../../common/zod/zod.js';
import { ExportService } from './export.service.js';
import { ReportsService } from './reports.service.js';

@ApiTags('admin-reports')
@ApiBearerAuth()
@Roles('owner')
@Controller('admin/reports')
export class ReportsController {
  constructor(
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(ExportService) private readonly exporter: ExportService,
  ) {}

  @Get('summary')
  @ApiZodQuery(reportQueryShape)
  @ApiZodResponse(summaryReportSchema)
  summary(@Query(zp(reportQuerySchema)) q: ReportQuery) {
    return this.reports.summary(q);
  }

  @Get('occupancy')
  @ApiZodQuery(reportQueryShape)
  @ApiZodResponse(occupancyReportSchema)
  occupancy(@Query(zp(reportQuerySchema)) q: ReportQuery) {
    return this.reports.occupancy(q);
  }

  @Get('visits')
  @ApiZodQuery(reportQueryShape)
  @ApiZodResponse(visitsReportSchema)
  visits(@Query(zp(reportQuerySchema)) q: ReportQuery) {
    return this.reports.visits(q);
  }

  @Get('sales')
  @ApiZodQuery(reportQueryShape)
  @ApiZodResponse(salesReportSchema)
  sales(@Query(zp(reportQuerySchema)) q: ReportQuery) {
    return this.reports.sales(q);
  }

  @Get('no-shows')
  @ApiZodQuery(reportQueryShape)
  @ApiZodResponse(noShowsReportSchema)
  noShows(@Query(zp(reportQuerySchema)) q: ReportQuery) {
    return this.reports.noShows(q);
  }

  @Get('clients')
  @ApiZodQuery(reportQueryShape)
  @ApiZodResponse(clientsReportSchema)
  clients(@Query(zp(reportQuerySchema)) q: ReportQuery) {
    return this.reports.clients(q);
  }

  /** The same numbers as a file. Every download is written to the audit log. */
  @Get('export')
  @ApiZodQuery(exportQueryShape)
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv')
  async export(
    @Query(zp(exportQuerySchema)) q: ExportQuery,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    const f = await this.exporter.build(q, user.id);
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.end(f.body);
  }
}
