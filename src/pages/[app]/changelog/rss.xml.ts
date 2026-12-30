import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import type { CollectionEntry } from 'astro:content';
import { Effect } from 'effect';
import { prepareReleases } from '../../../lib/changelog';
import { buildRssXml } from '../../../lib/rss';

export async function getStaticPaths() {
  const apps = await getCollection('changelogApps');
  return apps.map((appEntry) => ({
    params: { app: appEntry.data.app },
    props: { appEntry },
  }));
}

interface RouteProps {
  appEntry: CollectionEntry<'changelogApps'>;
}

export const GET: APIRoute<RouteProps> = async ({ props, site }) => {
  const app = props.appEntry.data;
  const siteUrl = (site ?? new URL('https://flowforest.com')).toString();

  const allEntries = await getCollection('changelogs');
  const htmlByVersion = new Map<string, string | undefined>();
  const releaseInputs = allEntries.map((entry) => {
    if (entry.data.app === app.app && entry.data.published) {
      htmlByVersion.set(entry.data.version, entry.rendered?.html);
    }
    return { ...entry.data, id: entry.id };
  });

  const xml = Effect.runSync(
    Effect.gen(function* () {
      const prepared = yield* prepareReleases(app.app, releaseInputs);
      return yield* buildRssXml({
        siteUrl,
        pagePath: `/${app.app}/changelog/`,
        feedPath: `/${app.app}/changelog/rss.xml`,
        title: `${app.name} changelog — Flowforest`,
        description: app.description,
        items: prepared.map((release) => ({
          title: `${app.name} ${release.version}`,
          anchorId: release.anchorId,
          summary: release.entry.summary,
          bodyHtml: htmlByVersion.get(release.version),
          pubDate: release.pubDate,
        })),
      });
    }),
  );

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
    },
  });
};
