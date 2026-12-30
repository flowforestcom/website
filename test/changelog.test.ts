import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Cause, Effect, Exit } from 'effect';
import {
  formatDisplayDate,
  parseIsoDate,
  parsePlainSemVer,
  prepareReleases,
  scopeHeadingIds,
} from '../src/lib/changelog.ts';
import { buildRssXml, escapeXml, formatRfc2822 } from '../src/lib/rss.ts';

describe('changelog ordering and validation', () => {
  it('sorts releases newest-first by SemVer, marks latest, and filters apps/drafts', () => {
    const prepared = Effect.runSync(
      prepareReleases('flare', [
        { app: 'flare', version: '0.1.0', dateLabel: 'September 2026', summary: 'Initial' },
        { app: 'flare', version: '0.10.0', publishedAt: '2026-12-20', summary: 'Tenth minor' },
        { app: 'flare', version: '0.2.0', dateLabel: '2026', summary: 'Second' },
        { app: 'flare', version: '0.3.1', publishedAt: '2026-12-08', summary: 'Latest patch' },
        { app: 'flare', version: '0.3.0', publishedAt: '2026-12-07', summary: 'Superseded' },
        { app: 'flare', version: '0.4.0', publishedAt: '2026-12-15', summary: 'Draft', published: false },
        { app: 'flare-sidekick', version: '9.9.9', publishedAt: '2026-12-01', summary: 'Other app' },
      ]),
    );

    assert.deepEqual(
      prepared.map((r) => r.version),
      ['0.10.0', '0.3.1', '0.3.0', '0.2.0', '0.1.0'],
    );
    assert.equal(prepared[0]?.isLatest, true);
    assert.equal(prepared[1]?.isLatest, false);
    assert.equal(prepared[0]?.anchorId, '0.10.0');
    assert.equal(prepared[1]?.dateDisplay, '8 December 2026');
    assert.equal(prepared[3]?.pubDate, undefined);
    assert.equal(prepared[4]?.dateDisplay, 'September 2026');
  });

  it('rejects versions with a leading v prefix or invalid semver', () => {
    const prefixed = Effect.runSyncExit(parsePlainSemVer('flare', 'v0.3.1'));
    assert.equal(Exit.isFailure(prefixed), true);
    if (Exit.isFailure(prefixed)) {
      const err = Cause.squash(prefixed.cause) as { _tag?: string };
      assert.equal(err._tag, 'InvalidVersionError');
    }

    const malformed = Effect.runSyncExit(parsePlainSemVer('flare', 'not-a-version'));
    assert.equal(Exit.isFailure(malformed), true);
  });

  it('rejects duplicate versions for the same app', () => {
    const exit = Effect.runSyncExit(
      prepareReleases('flare', [
        { app: 'flare', version: '0.3.1', publishedAt: '2026-12-08', summary: 'A' },
        { app: 'flare', version: '0.3.1', publishedAt: '2026-12-08', summary: 'B' },
      ]),
    );

    assert.equal(Exit.isFailure(exit), true);
    if (Exit.isFailure(exit)) {
      const err = Cause.squash(exit.cause) as { _tag?: string };
      assert.equal(err._tag, 'DuplicateVersionError');
    }
  });

  it('validates ISO calendar dates and rejects impossible dates', () => {
    const ok = Effect.runSync(parseIsoDate('flare', '0.3.1', '2026-12-08'));
    assert.equal(formatDisplayDate(ok), '8 December 2026');

    const badDay = Effect.runSyncExit(parseIsoDate('flare', '0.3.1', '2026-02-30'));
    assert.equal(Exit.isFailure(badDay), true);
    if (Exit.isFailure(badDay)) {
      const err = Cause.squash(badDay.cause) as { _tag?: string };
      assert.equal(err._tag, 'InvalidDateError');
    }

    const missingDate = Effect.runSyncExit(
      prepareReleases('flare', [{ app: 'flare', version: '0.1.0', summary: 'No date' }]),
    );
    assert.equal(Exit.isFailure(missingDate), true);
  });

  it('scopes heading IDs per release version to prevent duplicate DOM IDs', () => {
    const html = '<h3 id="added">Added</h3><ul><li>One</li></ul><h3 id="improved">Improved</h3>';
    assert.equal(
      scopeHeadingIds(html, '0.3.0'),
      '<h3 id="0.3.0-added">Added</h3><ul><li>One</li></ul><h3 id="0.3.0-improved">Improved</h3>',
    );
  });
});

describe('RSS 2.0 XML generation', () => {
  it('escapes XML special characters and strips invalid control chars', () => {
    assert.equal(
      escapeXml(`Tom & Jerry <"test"> 'ok'\u0000\u0007`),
      'Tom &amp; Jerry &lt;&quot;test&quot;&gt; &apos;ok&apos;',
    );
  });

  it('generates valid RSS 2.0 with atom:link, guid, RFC 2822 pubDate, and escaped HTML', () => {
    const dec8 = new Date(Date.UTC(2026, 11, 8));
    assert.equal(formatRfc2822(dec8), 'Tue, 08 Dec 2026 00:00:00 GMT');

    const xml = Effect.runSync(
      buildRssXml({
        siteUrl: 'https://flowforest.com',
        pagePath: '/flare/changelog/',
        feedPath: '/flare/changelog/rss.xml',
        title: 'Flare changelog — Flowforest',
        description: "Release notes for Flare's on-device voice & Markdown app.",
        items: [
          {
            title: 'Flare 0.3.1',
            anchorId: '0.3.1',
            summary: "Flare's models & privacy updates.",
            bodyHtml: '<h3>Improved</h3><ul><li>Direct downloads</li></ul>',
            pubDate: dec8,
          },
          {
            title: 'Flare 0.1.0',
            anchorId: '0.1.0',
            summary: 'First release.',
          },
        ],
      }),
    );

    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
    assert.match(xml, /<rss version="2\.0" xmlns:atom="http:\/\/www\.w3\.org\/2005\/Atom">/);
    assert.match(
      xml,
      /<atom:link href="https:\/\/flowforest\.com\/flare\/changelog\/rss\.xml" rel="self" type="application\/rss\+xml" \/>/,
    );
    assert.match(xml, /<link>https:\/\/flowforest\.com\/flare\/changelog\/<\/link>/);
    assert.match(xml, /<lastBuildDate>Tue, 08 Dec 2026 00:00:00 GMT<\/lastBuildDate>/);
    assert.match(
      xml,
      /<guid isPermaLink="true">https:\/\/flowforest\.com\/flare\/changelog\/#0\.3\.1<\/guid>/,
    );
    assert.match(xml, /<pubDate>Tue, 08 Dec 2026 00:00:00 GMT<\/pubDate>/);
    assert.match(xml, /Release notes for Flare&apos;s on-device voice &amp; Markdown app\./);
    assert.match(xml, /&lt;p&gt;Flare&apos;s models &amp;amp; privacy updates\.&lt;\/p&gt;/);
    assert.doesNotMatch(xml, /&amp;apos;/);
    // Item without verified pubDate must not emit an invented <pubDate>
    const pubDateCount = xml.match(/<pubDate>/g)?.length ?? 0;
    assert.equal(pubDateCount, 1);
  });

  it('fails with RssBuildError when required fields or URLs are invalid', () => {
    const exit = Effect.runSyncExit(
      buildRssXml({
        siteUrl: 'not-a-url',
        pagePath: '/flare/changelog/',
        feedPath: '/flare/changelog/rss.xml',
        title: 'Flare changelog',
        description: 'Notes',
        items: [],
      }),
    );

    assert.equal(Exit.isFailure(exit), true);
    if (Exit.isFailure(exit)) {
      const err = Cause.squash(exit.cause) as { _tag?: string };
      assert.equal(err._tag, 'RssBuildError');
    }
  });
});
