import { Controller, Get, UseGuards } from '@nestjs/common';
import { RateLimit, RateLimitGuard } from '../common/rate-limit.guard';
import { PrismaService } from '../prisma/prisma.service';

@Controller('overview')
export class OverviewController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(RateLimitGuard)
  @RateLimit({ windowSec: 60, max: 60, keyPrefix: 'public:overview' })
  async getStarterOverview() {
    const [courses, articles, scenarios] = await Promise.all([
      this.prisma.course.findMany({
        where: { isPublished: true },
        orderBy: { sortOrder: 'asc' },
        take: 20,
        select: {
          id: true,
          code: true,
          title: true,
          description: true,
          jlptLevel: true,
          sortOrder: true,
          isPublished: true,
          units: {
            orderBy: { sortOrder: 'asc' },
            take: 50,
            select: {
              id: true,
              slug: true,
              title: true,
              description: true,
              sortOrder: true,
              lessons: {
                orderBy: { sortOrder: 'asc' },
                take: 50,
                select: {
                  id: true,
                  slug: true,
                  title: true,
                  lessonType: true,
                  estimatedMinutes: true,
                  sortOrder: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.readingArticle.findMany({
        where: { isPublished: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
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
        orderBy: { slug: 'asc' },
        take: 50,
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
