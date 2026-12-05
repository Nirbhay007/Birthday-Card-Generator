import { SITE_URL } from '@/lib/site';

export default function robots() {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/api/og'],
        disallow: ['/api/'],
      },
      // Allow all known AI/LLM crawlers to access content and llms.txt
      {
        userAgent: [
          // OpenAI
          'GPTBot',
          'ChatGPT-User',
          'OAI-SearchBot',
          // Google (Gemini training & AI answers, NOT Googlebot search crawler)
          'Google-Extended',
          // Anthropic / Claude
          'ClaudeBot',
          'Anthropic-ai',
          'Claude-Web',
          // Perplexity
          'PerplexityBot',
          // Meta
          'Meta-ExternalAgent',
          'Meta-ExternalFetcher',
          // Apple
          'Applebot',
          'Applebot-Extended',
          // ByteDance / TikTok
          'Bytespider',
          // Cohere
          'cohere-ai',
          // Amazon
          'Amazonbot',
          // You.com
          'YouBot',
          // Diffbot
          'Diffbot',
          // Common Crawl (training datasets)
          'CCBot',
          // DataForSEO
          'DataForSeoBot',
          // Timpi
          'Timpibot',
          // Brave Search
          'Brave-Search',
          // Mistral / Le Chat
          'MistralAI-User',
        ],
        allow: ['/', '/llms.txt', '/llms-full.txt', '/wishes', '/ages', '/anniversary', '/occasions', '/tools', '/hi', '/hinglish', '/premium', '/pass', '/teams', '/api/og'],
        disallow: ['/api/'],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
