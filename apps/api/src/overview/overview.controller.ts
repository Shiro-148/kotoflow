import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller('overview')
export class OverviewController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async getStarterOverview() {
    const [courses, articles, scenarios] = await Promise.all([
      this.prisma.course.findMany({
        orderBy: { sortOrder: 'asc' },
        include: {
          units: {
            orderBy: { sortOrder: 'asc' },
            include: { lessons: { orderBy: { sortOrder: 'asc' } } },
          },
        },
      }),
      this.prisma.readingArticle.findMany({
        where: { isPublished: true },
        select: {
          id: true,
          title: true,
          titleVi: true,
          jlptLevel: true,
          topic: true,
          contentFormat: true,
          wordCount: true,
        },
      }),
      this.prisma.aiScenario.findMany({
        where: { isActive: true },
        select: {
          id: true,
          slug: true,
          titleVi: true,
          jlptLevel: true,
          aiRoleName: true,
          starterMessageJp: true,
          starterSuggestionsJson: true,
        },
      }),
    ]);

    return {
      success: true,
      data: { courses, articles, scenarios },
      meta: { timestamp: new Date().toISOString() },
      error: null,
    };
  }
}
