import type { APIRoute } from 'astro';
import { getAbsoluteUrl } from '../lib/pricing';

export const GET: APIRoute = ({ site }) => {
  const sitemapUrl = getAbsoluteUrl('/sitemap-index.xml', site);
  const body = [
    'User-agent: *',
    'Allow: /',
    '',
    '# AI Search & Answer Engine Crawlers (AEO)',
    'User-agent: GPTBot',
    'Allow: /',
    '',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
    'User-agent: ChatGPT-User',
    'Allow: /',
    '',
    'User-agent: ClaudeBot',
    'Allow: /',
    '',
    'User-agent: anthropic-ai',
    'Allow: /',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    '',
    'User-agent: Google-Extended',
    'Allow: /',
    '',
    'User-agent: Applebot-Extended',
    'Allow: /',
    '',
    `Sitemap: ${sitemapUrl}`,
    '',
  ].join('\n');

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
