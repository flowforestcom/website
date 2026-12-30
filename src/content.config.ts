import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/**
 * Page-level metadata: <title>, meta description, and anything else the
 * layout needs. The page body is rendered from the section and product
 * collections below.
 */
const pages = defineCollection({
  loader: glob({ base: './src/content/pages', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    canonical: z.string().optional(),
    /** Human-readable date shown on policy pages, e.g. "9 September 2026". */
    updated: z.string().optional(),
    /** H1 for pages whose heading is not part of the Markdown body. */
    heading: z.string().optional(),
    author: z.string().optional(),
  }),
});

/**
 * The landing page is a sequence of typed sections. Each entry's Markdown
 * body holds its prose or list items; the type picks the markup in
 * `src/components/Section.astro`.
 */
const sectionBase = <T extends string>(type: T) =>
  z.object({
    type: z.literal(type),
    order: z.number().int(),
  });

const sections = defineCollection({
  loader: glob({ base: './src/content/sections', pattern: '*.md' }),
  schema: z.discriminatedUnion('type', [
    sectionBase('hero').extend({
      lines: z.array(z.string()).min(2),
      sub: z.string(),
    }),
    sectionBase('introduction').extend({
      eyebrow: z.string(),
      title: z.string(),
    }),
    sectionBase('products').extend({
      eyebrow: z.string(),
      title: z.string(),
    }),
    sectionBase('beliefs').extend({
      eyebrow: z.string(),
      title: z.string(),
    }),
    sectionBase('method').extend({
      eyebrow: z.string(),
      title: z.string(),
      nameNote: z.array(z.object({ term: z.string(), note: z.string() })),
    }),
    sectionBase('boundaries').extend({
      eyebrow: z.string(),
      title: z.string(),
    }),
  ]),
});

/** Only allow root-relative paths or https:// URLs for site links. */
const safeHref = z
  .string()
  .regex(/^(\/|https:\/\/)/, 'href must start with "/" or "https://"');

/** One entry per product card. The Markdown body is the description. */
const products = defineCollection({
  loader: glob({ base: './src/content/products', pattern: '*.md' }),
  schema: z.object({
    order: z.number().int(),
    name: z.string(),
    step: z.string(),
    lede: z.string(),
    features: z.array(z.string()),
    status: z.string(),
    /** Selects the product's visual in `src/components/Section.astro`. */
    visual: z.enum(['flare', 'runway', 'slate']),
    links: z
      .array(
        z.object({
          label: z.string(),
          href: safeHref,
        }),
      )
      .optional(),
    /** Public store listing, rendered as the card's primary call to action. */
    store: z
      .object({
        label: z.string(),
        href: z.url(),
      })
      .optional(),
  }),
});

/** App-level metadata for public changelog pages (`/<app>/changelog/`). */
const changelogApps = defineCollection({
  loader: glob({ base: './src/content/changelog-apps', pattern: '*.md' }),
  schema: z.object({
    app: z.enum(['flare', 'flare-sidekick']),
    name: z.string(),
    title: z.string(),
    description: z.string(),
    eyebrow: z.string(),
    heading: z.string(),
    intro: z.string(),
    platform: z.string(),
    primaryAction: z
      .object({
        label: z.string(),
        href: z.url(),
      })
      .optional(),
    links: z
      .array(
        z.object({
          label: z.string(),
          href: safeHref,
          external: z.boolean().optional(),
        }),
      )
      .optional(),
  }),
});

/** Curated, user-facing release entries rendered on `/<app>/changelog/`. */
const changelogs = defineCollection({
  loader: glob({
    base: './src/content/changelogs',
    pattern: '**/*.md',
    // Preserve dots in version filenames so entry.id matches `${app}/${version}`.
    generateId: ({ entry }) => entry.replace(/\.md$/, ''),
  }),
  schema: z.object({
    app: z.enum(['flare', 'flare-sidekick']),
    /** Plain semantic version without a leading "v" (e.g. "0.3.1"). */
    version: z.string(),
    /** Verified ISO release date (YYYY-MM-DD) used for display and RSS pubDate. */
    publishedAt: z.string().optional(),
    /** Display date when an exact day-of-month is not verified (e.g. "September 2026"). */
    dateLabel: z.string().optional(),
    /** One-to-two sentence user-facing lead shown above the release notes body. */
    summary: z.string(),
    /** Optional per-release platform override. */
    platform: z.string().optional(),
    /** Optional muted status badge shown in the sticky rail (e.g. "Superseded"). */
    statusBadge: z.string().optional(),
    /** Optional release-specific links shown in the sticky rail. */
    links: z
      .array(
        z.object({
          label: z.string(),
          href: safeHref,
          external: z.boolean().optional(),
        }),
      )
      .optional(),
    published: z.boolean().default(true),
  }),
});

export const collections = { pages, sections, products, changelogApps, changelogs };
