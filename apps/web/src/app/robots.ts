import type { MetadataRoute } from 'next';

const PRIVATE_DISALLOW_PATHS = [
  '/admin',
  '/api/',
  '/dashboard',
  '/courses',
  '/lessons',
  '/exams',
  '/srs',
  '/ai',
  '/onboarding',
];

const AI_SCRAPER_AGENTS = [
  'GPTBot',
  'CCBot',
  'ClaudeBot',
  'anthropic-ai',
  'Bytespider',
  'Google-Extended',
  'Scrapy',
  'Amazonbot',
  'Omgilibot',
  'Diffbot',
  'PetalBot',
  'AhrefsBot',
  'SemrushBot',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: PRIVATE_DISALLOW_PATHS,
      },
      ...AI_SCRAPER_AGENTS.map((userAgent) => ({
        userAgent,
        disallow: '/',
      })),
    ],
  };
}
