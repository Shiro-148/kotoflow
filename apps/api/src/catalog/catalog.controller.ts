import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('Catalog Preview')
@Controller()
export class CatalogController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('courses')
  async listCourses() {
    const courses = await this.prisma.course.findMany({
      where: { isPublished: true },
      orderBy: { sortOrder: 'asc' },
      include: {
        units: {
          orderBy: { sortOrder: 'asc' },
          include: {
            _count: { select: { lessons: true } },
          },
        },
      },
    });
    return {
      success: true,
      data: courses,
      meta: { total: courses.length, timestamp: new Date().toISOString() },
      error: null,
    };
  }

  @Get('dictionary/search')
  async searchDictionary(
    @Query('q') q = '',
    @Query('level') level?: string,
  ) {
    const query = q.trim();
    const entries = await this.prisma.dictEntry.findMany({
      where: {
        AND: [
          level ? { jlptLevel: level.toUpperCase() } : {},
          query
            ? {
                OR: [
                  { lemma: { contains: query, mode: 'insensitive' } },
                  { reading: { contains: query, mode: 'insensitive' } },
                  { romaji: { contains: query, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
      orderBy: [{ frequencyRank: 'asc' }, { lemma: 'asc' }],
      take: 25,
    });

    return {
      success: true,
      data: entries,
      meta: { total: entries.length, timestamp: new Date().toISOString() },
      error: null,
    };
  }

  @Get('reading/articles')
  async listReadingArticles(@Query('level') level?: string) {
    const articles = await this.prisma.readingArticle.findMany({
      where: {
        isPublished: true,
        ...(level ? { jlptLevel: level.toUpperCase() } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        titleVi: true,
        jlptLevel: true,
        topic: true,
        contentFormat: true,
        wordCount: true,
        audioUrl: true,
        createdAt: true,
      },
    });

    return {
      success: true,
      data: articles,
      meta: { total: articles.length, timestamp: new Date().toISOString() },
      error: null,
    };
  }

  @Get('ai/scenarios')
  async listAiScenarios(@Query('level') level?: string) {
    const scenarios = await this.prisma.aiScenario.findMany({
      where: {
        isActive: true,
        ...(level ? { jlptLevel: level.toUpperCase() } : {}),
      },
      orderBy: { jlptLevel: 'desc' },
    });

    return {
      success: true,
      data: scenarios,
      meta: { total: scenarios.length, timestamp: new Date().toISOString() },
      error: null,
    };
  }
}
