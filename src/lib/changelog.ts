import { Array as Arr, Data, Effect, Order, Result, SemVer } from 'effect';

export class InvalidVersionError extends Data.TaggedError('InvalidVersionError')<{
  readonly app: string;
  readonly version: string;
  readonly message: string;
}> {}

export class DuplicateVersionError extends Data.TaggedError('DuplicateVersionError')<{
  readonly app: string;
  readonly version: string;
}> {}

export class InvalidDateError extends Data.TaggedError('InvalidDateError')<{
  readonly app: string;
  readonly version: string;
  readonly value: string;
  readonly message: string;
}> {}

export class EntryIdMismatchError extends Data.TaggedError('EntryIdMismatchError')<{
  readonly app: string;
  readonly version: string;
  readonly entryId: string;
  readonly expectedId: string;
}> {}

export type ChangelogError =
  | InvalidVersionError
  | DuplicateVersionError
  | InvalidDateError
  | EntryIdMismatchError;

export interface ChangelogReleaseInput {
  readonly id?: string | undefined;
  readonly app: string;
  readonly version: string;
  readonly publishedAt?: string | undefined;
  readonly dateLabel?: string | undefined;
  readonly summary: string;
  readonly published?: boolean | undefined;
}

export interface PreparedRelease<T extends ChangelogReleaseInput> {
  readonly entry: T;
  readonly version: string;
  readonly semver: SemVer.SemVer;
  readonly anchorId: string;
  readonly isLatest: boolean;
  readonly pubDate: Date | undefined;
  readonly dateDisplay: string;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const formatDisplayDate = (date: Date): string =>
  `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;

/**
 * Scope Markdown heading `id` attributes with the release version so rendering
 * multiple releases on one changelog page never produces duplicate DOM IDs.
 */
export const scopeHeadingIds = (html: string, anchorId: string): string =>
  html.replace(
    /<(h[1-6])(\s[^>]*?(?<=\s))id="([^"]+)"/g,
    (_match, tag: string, attrs: string, id: string) =>
      `<${tag}${attrs}id="${anchorId}-${id}"`,
  );

export const parsePlainSemVer = (
  app: string,
  version: string,
): Effect.Effect<SemVer.SemVer, InvalidVersionError> =>
  Effect.gen(function* () {
    const trimmed = version.trim();
    if (trimmed !== version || trimmed.length === 0) {
      return yield* Effect.fail(
        new InvalidVersionError({
          app,
          version,
          message: 'Version must be non-empty without surrounding whitespace',
        }),
      );
    }
    if (/^[vV]/.test(trimmed)) {
      return yield* Effect.fail(
        new InvalidVersionError({
          app,
          version,
          message: 'Version must omit any leading "v" prefix (use plain semver like "0.3.1")',
        }),
      );
    }

    const parsed = SemVer.parse(trimmed);
    if (Result.isFailure(parsed)) {
      return yield* Effect.fail(
        new InvalidVersionError({
          app,
          version,
          message: parsed.failure.message,
        }),
      );
    }

    return parsed.success;
  });

export const parseIsoDate = (
  app: string,
  version: string,
  value: string,
): Effect.Effect<Date, InvalidDateError> =>
  Effect.gen(function* () {
    const match = ISO_DATE_RE.exec(value);
    if (!match) {
      return yield* Effect.fail(
        new InvalidDateError({
          app,
          version,
          value,
          message: 'publishedAt must use YYYY-MM-DD format',
        }),
      );
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return yield* Effect.fail(
        new InvalidDateError({
          app,
          version,
          value,
          message: `"${value}" is not a valid calendar date`,
        }),
      );
    }

    return date;
  });

const descendingSemVerOrder = Order.mapInput(
  Order.flip(SemVer.Order),
  (item: { readonly semver: SemVer.SemVer }) => item.semver,
);

export const prepareReleases = <T extends ChangelogReleaseInput>(
  app: string,
  entries: ReadonlyArray<T>,
): Effect.Effect<ReadonlyArray<PreparedRelease<T>>, ChangelogError> =>
  Effect.gen(function* () {
    // Verify file path / entry ID consistency for any entry belonging to this app
    // by either its frontmatter or its directory prefix.
    yield* Effect.forEach(entries, (entry) => {
      if (entry.id === undefined) return Effect.void;
      const normalizedId = entry.id.replace(/\.md$/, '');
      const belongsToApp =
        entry.app === app || normalizedId.startsWith(`${app}/`);
      if (!belongsToApp) return Effect.void;

      const expectedId = `${entry.app}/${entry.version}`;
      if (normalizedId !== expectedId) {
        return Effect.fail(
          new EntryIdMismatchError({
            app: entry.app,
            version: entry.version,
            entryId: entry.id,
            expectedId,
          }),
        );
      }
      return Effect.void;
    });

    const visible = entries.filter(
      (entry) => entry.app === app && entry.published !== false,
    );

    const validated = yield* Effect.forEach(visible, (entry) =>
      Effect.gen(function* () {
        const semver = yield* parsePlainSemVer(app, entry.version);
        const pubDate =
          entry.publishedAt !== undefined
            ? yield* parseIsoDate(app, entry.version, entry.publishedAt)
            : undefined;

        const dateDisplay =
          entry.dateLabel ??
          (pubDate !== undefined ? formatDisplayDate(pubDate) : '');

        if (dateDisplay.trim().length === 0) {
          return yield* Effect.fail(
            new InvalidDateError({
              app,
              version: entry.version,
              value: '',
              message: 'Release must provide either publishedAt or dateLabel',
            }),
          );
        }

        return {
          entry,
          version: entry.version,
          semver,
          anchorId: entry.version,
          pubDate,
          dateDisplay,
        };
      }),
    );

    const seen = new Set<string>();
    for (const item of validated) {
      if (seen.has(item.version)) {
        return yield* Effect.fail(
          new DuplicateVersionError({ app, version: item.version }),
        );
      }
      seen.add(item.version);
    }

    const sorted = Arr.sort(validated, descendingSemVerOrder);
    const firstStableIndex = sorted.findIndex(
      (item) => !SemVer.isPrerelease(item.semver),
    );
    const latestIndex = firstStableIndex >= 0 ? firstStableIndex : 0;

    return sorted.map((item, index) => ({
      ...item,
      isLatest: index === latestIndex,
    }));
  });
