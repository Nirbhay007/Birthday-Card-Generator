// OpenNext Cloudflare config with R2 Incremental Cache, DO Queue and a
// Durable Object tag cache.
//
// The tag cache is what makes revalidatePath() work on Workers: without it
// OpenNext uses a dummy tag cache, so the 1h ISR copy of /b/[id] survived
// upgrades, Premiere setup (midnight reveal) and edits. Needs the
// NEXT_TAG_CACHE_DO_SHARDED binding and the DOShardedTagCache migration in
// wrangler.jsonc (worker.js re-exports the class).
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue";
import doShardedTagCache from "@opennextjs/cloudflare/overrides/tag-cache/do-sharded-tag-cache";

export default defineCloudflareConfig({
	buildCommand: "npm run build",
	incrementalCache: r2IncrementalCache,
	queue: doQueue,
	tagCache: doShardedTagCache({
		baseShardSize: 12,
		// Each colo remembers a tag's revalidation time for this long, so a
		// card edited through another colo can still be served stale here for
		// up to this many seconds (plus the 60 s worker edge copy). Persisting
		// "never revalidated" tags is what keeps most reads off the Durable
		// Object, which is why the TTL, not the cache, is what we shorten:
		// 5 s costs a few more DO reads per popular card and keeps the
		// cross-colo staleness window small.
		regionalCache: true,
		regionalCacheTtlSec: 5,
		regionalCacheDangerouslyPersistMissingTags: true,
	}),
	enableCacheInterception: true,
});
