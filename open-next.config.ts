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
		regionalCache: true,
		regionalCacheTtlSec: 30,
		regionalCacheDangerouslyPersistMissingTags: true,
	}),
	enableCacheInterception: true,
});
