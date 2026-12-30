import { Data, Effect } from 'effect';

export class RssBuildError extends Data.TaggedError('RssBuildError')<{
  readonly reason: string;
}> {}

export interface RssItemInput {
  readonly title: string;
  readonly anchorId: string;
  readonly summary: string;
  readonly bodyHtml?: string | undefined;
  readonly pubDate?: Date | undefined;
}

export interface RssFeedInput {
  readonly siteUrl: string;
  readonly pagePath: string;
  readonly feedPath: string;
  readonly title: string;
  readonly description: string;
  readonly language?: string | undefined;
  readonly items: ReadonlyArray<RssItemInput>;
}

// Strip XML 1.0 illegal control characters while preserving tab, LF, CR.
const INVALID_XML_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export const escapeXml = (input: string): string =>
  input
    .replace(INVALID_XML_CHARS_RE, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const formatRfc2822 = (date: Date): string => date.toUTCString();

const resolveUrl = (
  path: string,
  base: string,
  label: string,
): Effect.Effect<string, RssBuildError> =>
  Effect.try({
    try: () => new URL(path, base).toString(),
    catch: () => new RssBuildError({ reason: `Invalid ${label} URL: ${path} (base: ${base})` }),
  });

const escapeHtmlText = (input: string): string =>
  input
    .replace(INVALID_XML_CHARS_RE, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export const absolutizeRelativeUrls = (html: string, origin: string): string => {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  return html.replace(
    /(\b(?:href|src)=)(["'])(\/(?!\/)[^"']*)\2/gi,
    (_match, attr: string, quote: string, path: string) =>
      `${attr}${quote}${normalizedOrigin}${path}${quote}`,
  );
};

const buildDescriptionHtml = (
  summary: string,
  origin: string,
  bodyHtml?: string,
): string => {
  const lead = `<p>${escapeHtmlText(summary)}</p>`;
  const trimmedBody = bodyHtml?.trim();
  return trimmedBody
    ? `${lead}\n${absolutizeRelativeUrls(trimmedBody, origin)}`
    : lead;
};

export const buildRssXml = (
  feed: RssFeedInput,
): Effect.Effect<string, RssBuildError> =>
  Effect.gen(function* () {
    if (feed.title.trim().length === 0) {
      return yield* Effect.fail(new RssBuildError({ reason: 'RSS channel title must not be empty' }));
    }
    if (feed.description.trim().length === 0) {
      return yield* Effect.fail(
        new RssBuildError({ reason: 'RSS channel description must not be empty' }),
      );
    }

    const pageUrl = yield* resolveUrl(feed.pagePath, feed.siteUrl, 'channel link');
    const feedUrl = yield* resolveUrl(feed.feedPath, feed.siteUrl, 'feed self');
    const siteOrigin = new URL(pageUrl).origin;
    const language = feed.language ?? 'en';

    const latestPubDate = feed.items.reduce<Date | undefined>((latest, item) => {
      if (!item.pubDate) return latest;
      if (!latest || item.pubDate.getTime() > latest.getTime()) return item.pubDate;
      return latest;
    }, undefined);

    const renderedItems = yield* Effect.forEach(feed.items, (item) =>
      Effect.gen(function* () {
        if (item.title.trim().length === 0) {
          return yield* Effect.fail(
            new RssBuildError({ reason: 'RSS item title must not be empty' }),
          );
        }
        const itemUrl = `${pageUrl}#${encodeURIComponent(item.anchorId)}`;
        const descriptionHtml = buildDescriptionHtml(
          item.summary,
          siteOrigin,
          item.bodyHtml,
        );
        const lines = [
          '    <item>',
          `      <title>${escapeXml(item.title)}</title>`,
          `      <link>${escapeXml(itemUrl)}</link>`,
          `      <guid isPermaLink="true">${escapeXml(itemUrl)}</guid>`,
        ];
        if (item.pubDate) {
          lines.push(`      <pubDate>${formatRfc2822(item.pubDate)}</pubDate>`);
        }
        lines.push(`      <description>${escapeXml(descriptionHtml)}</description>`);
        lines.push('    </item>');
        return lines.join('\n');
      }),
    );

    const channelLines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
      '  <channel>',
      `    <title>${escapeXml(feed.title)}</title>`,
      `    <link>${escapeXml(pageUrl)}</link>`,
      `    <description>${escapeXml(feed.description)}</description>`,
      `    <language>${escapeXml(language)}</language>`,
      `    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />`,
    ];

    if (latestPubDate) {
      channelLines.push(`    <lastBuildDate>${formatRfc2822(latestPubDate)}</lastBuildDate>`);
    }

    if (renderedItems.length > 0) {
      channelLines.push(renderedItems.join('\n'));
    }

    channelLines.push('  </channel>', '</rss>', '');
    return channelLines.join('\n');
  });
