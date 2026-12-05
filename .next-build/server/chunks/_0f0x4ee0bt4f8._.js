module.exports=[28045,e=>{"use strict";var t=e.i(92936),a=e.i(95274),r=e.i(96817),s=e.i(58234),i=e.i(30814),o=e.i(53591),n=e.i(69007),d=e.i(58699),l=e.i(86853),c=e.i(75880),u=e.i(1963),p=e.i(10357),E=e.i(70030),h=e.i(60669),S=e.i(8779),T=e.i(93695),A=e.i(9820);e.i(26839);var R=e.i(76353);let C=new t.AppRouteRouteModule({definition:{kind:a.f.APP_ROUTE,page:"/api/public-stats/route",pathname:"/api/public-stats",filename:"route",bundlePath:""},distDir:".next-build",relativeProjectDir:"",resolvedPagePath:"[project]/src/app/api/public-stats/route.js",nextConfigOutput:"",userland:()=>e.r(55589),...{}}),{workAsyncStorage:v,workUnitAsyncStorage:y,serverHooks:g}=C;async function w(e,t,a){a.requestMeta&&(0,s.R)(e,a.requestMeta),C.isDev&&(0,s.i)(e,"devRequestTimingInternalsEnd",process.hrtime.bigint());let r="/api/public-stats/route";r=r.replace(/\/index$/,"")||"/";let{instrumentation:o}=await C.ensureInstrumentation(e,{deferSpans:!0});return C.traceRequest(e,{tracer:(0,i.v)(),spanName:`${e.method||"GET"} ${r}`,httpTarget:e.url,instrumentation:o},(s,i)=>O(e,t,a,r,!1,s,i))}async function O(e,t,r,v,y,g,w){let O=await C.prepare(e,t,{srcPage:v,multiZoneDraftMode:y});if(!O)return t.statusCode=400,t.end("Bad Request"),null==r.waitUntil||r.waitUntil.call(r,Promise.resolve()),null;let{buildId:N,deploymentId:m,params:b,nextConfig:f,parsedUrl:L,isDraftMode:I,prerenderManifest:_,routerServerContext:U,isOnDemandRevalidate:x,revalidateOnlyGenerated:M,resolvedPathname:P,clientReferenceManifest:H,serverActionsManifest:D,previewProps:F}=O,W=(0,n.f)(v),k=!!_.routes[P]&&(C.isDev||(0,A.f)(P,C.cacheOwner,_.routes[P])),j=!!(_.dynamicRoutes[W]||k),q=async()=>((null==U?void 0:U.render404)?await U.render404(e,t,L,!1):t.end("This page could not be found"),null);if(j&&!I){let e=_.dynamicRoutes[W];if(e&&!1===e.fallback&&!k){if(f.adapterPath)return await q();throw new T.NoFallbackError}}let B=null;!j||C.isDev||I||(B="/index"===(B=P)?"/":B),D&&H&&(0,o.f)({page:v,clientReferenceManifest:H,serverActionsManifest:D});let G=e.method||"GET",V=(0,i.v)(),K=!!(null==U?void 0:U.isWrappedByNextServer),Y=!!(0,s.w)(e,"minimalMode"),$=(0,s.w)(e,"incrementalCache")||await C.getIncrementalCache(e,f,F,_,Y);null==$||$.resetRequestCache(),globalThis.__incrementalCache=$;let J={params:b,previewProps:F,renderOpts:{experimental:{authInterrupts:!!f.experimental.authInterrupts,useCacheTimeout:f.experimental.useCacheTimeout,durableUseCacheEntries:!!f.experimental.durableUseCacheEntries},cacheComponents:!!f.cacheComponents,validationLevel:f.experimental.instantInsights.validationLevel,isDraftMode:I,incrementalCache:$,hmrRefreshHash:(0,s.w)(e,"hmrRefreshHash"),cacheLifeProfiles:f.cacheLife,staticPageGenerationTimeout:f.staticPageGenerationTimeout,waitUntil:r.waitUntil,onClose:e=>{t.on("close",e)},onAfterTaskError:void 0},sharedContext:{buildId:N,deploymentId:m}},X=new d.x(e),Z=new d.e(t),Q=l.k.fromNodeNextRequest(X,(0,l.t)(t)),z=async({previousCacheEntry:a})=>{try{if(!Y&&x&&M&&!a)return t.statusCode=404,t.setHeader("x-nextjs-cache","REVALIDATED"),t.end("This page could not be found"),null;let s=null===B?await C.handle(Q,J):await C.prerender(Q,J);e.fetchMetrics=J.renderOpts.fetchMetrics;let i=J.renderOpts.pendingWaitUntil;i&&r.waitUntil&&(r.waitUntil(i),i=void 0);let o=J.renderOpts.collectedTags;if(!j)return await (0,p.f)(X,Z,s,i),null;{let e=await s.blob(),t=(0,E.S)(s.headers);o&&(t[S.M]=o),!t["content-type"]&&e.type&&(t["content-type"]=e.type);let a=void 0!==J.renderOpts.collectedRevalidate&&!(J.renderOpts.collectedRevalidate>=S.Q)&&J.renderOpts.collectedRevalidate,r=void 0===J.renderOpts.collectedExpire||J.renderOpts.collectedExpire>=S.Q?!1!==a&&a>0?f.expireTime:void 0:J.renderOpts.collectedExpire;return{value:{kind:R.x.APP_ROUTE,status:s.status,body:Buffer.from(await e.arrayBuffer()),headers:t},cacheControl:{revalidate:a,expire:r}}}}catch(t){throw(null==a?void 0:a.isStale)&&await C.onRequestError(e,t,{routerKind:"App Router",routePath:v,routeType:"route",revalidateReason:(0,u.f)({isStaticGeneration:null!==B,isOnDemandRevalidate:x})},!1,U),t}},ee=async s=>{try{var o,n;let s=await C.handleResponse({req:e,nextConfig:f,cacheKey:B,routeKind:a.f.APP_ROUTE,isFallback:!1,previewProps:F,prerenderManifest:_,isRoutePPREnabled:!1,isOnDemandRevalidate:x,revalidateOnlyGenerated:M,responseGenerator:z,waitUntil:r.waitUntil,isMinimalMode:Y});if(null!==s&&"error"in s)throw s.error;if(!j)return;if((null==s||null==(o=s.value)?void 0:o.kind)!==R.x.APP_ROUTE)throw Error(`Invariant: app-route received invalid cache entry ${null==s||null==(n=s.value)?void 0:n.kind}`);Y||t.setHeader("x-nextjs-cache",x?"REVALIDATED":s.isMiss?"MISS":s.isStale?"STALE":"HIT"),I&&t.setHeader("Cache-Control","private, no-cache, no-store, max-age=0, must-revalidate");let i=(0,E.G)(s.value.headers);Y&&j||i.delete(S.M),!s.cacheControl||t.getHeader("Cache-Control")||i.get("Cache-Control")||i.set("Cache-Control",(0,h.f)(s.cacheControl)),await (0,p.f)(X,Z,new Response(s.value.body,{headers:i,status:s.value.status||200}));return}catch(a){if(a instanceof T.NoFallbackError||await C.onRequestError(e,a,{routerKind:"App Router",routePath:W,routeType:"route",revalidateReason:(0,u.f)({isStaticGeneration:null!==B,isOnDemandRevalidate:x})},!1,U),j)throw a;if(t.headersSent){if(s){let e=a instanceof Error?a:Error("Unknown app route error");s.recordException(e),s.setStatus({code:i.J.ERROR,message:e.message}),s.setAttribute("error.type",e.name)}t.writableEnded||t.destroyed||t.end()}else await (0,p.f)(X,Z,new Response(null,{status:500}));return}finally{(()=>{if(!s)return;let e=t.statusCode;s.setAttributes({"http.status_code":e,"next.rsc":!1}),e&&e>=500&&(s.setStatus({code:i.J.ERROR}),s.setAttribute("error.type",e.toString()));let a=V.getRootSpanAttributes();if(!a)return;if(a.get("next.span_type")!==c.q.handleRequest)return console.warn(`Unexpected root span type '${a.get("next.span_type")}'. Please report this Next.js issue https://github.com/vercel/next.js`);let r=a.get("next.route")||W,o=`${G} ${r}`;s.setAttributes({"next.route":r,"http.route":r,"next.span_name":o}),s.updateName(o),w&&w!==s&&(w.setAttribute("http.route",r),w.updateName(o))})()}};K||void 0===e.url||null==g||g.setAttribute("http.target",e.url),await ee(g)}e.s(["handler",0,w,"patchFetch",0,function(){return(0,r.f)({workAsyncStorage:v,workUnitAsyncStorage:y})},"routeModule",0,C,"serverHooks",0,g,"workAsyncStorage",0,v,"workUnitAsyncStorage",0,y])},55589,e=>e.a(async(t,a)=>{try{var r=e.i(51978),s=e.i(4791),i=t([s]);[s]=i.then?(await i)():i;let l={payload:null,expiresAt:0},c=null;function o(e,t){return r.NextResponse.json(e,{headers:{"Cache-Control":"public, max-age=60, s-maxage=300, stale-while-revalidate=3600, stale-if-error=86400","X-Robots-Tag":"noindex","X-Stats-Cache":t}})}async function n(){let[e,t]=await Promise.all([s.f.$queryRaw`
            WITH params AS (
                SELECT date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AS today_ist
            ),
            base AS (
                SELECT
                    bp.id,
                    bp."ipAddress",
                    bp."theme",
                    bp."source",
                    bp."viewCount",
                    bp."loves",
                    bp."shares",
                    (bp."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' AS ist_created
                FROM "BirthdayPage" bp
                WHERE ("ipAddress" IS NULL OR "ipAddress" NOT IN ('::1', '127.0.0.1', 'localhost'))
            ),
            lifetime AS (
                SELECT
                    COUNT(*)::int AS cards,
                    COUNT(DISTINCT "ipAddress")::int AS creators,
                    COALESCE(SUM("viewCount"), 0)::int AS views,
                    COALESCE(SUM("loves"), 0)::int AS loves,
                    COALESCE(SUM("shares"), 0)::int AS legacy_shares
                FROM base
            ),
            windows AS (
                SELECT
                    COUNT(*) FILTER (
                        WHERE ist_created >= today_ist - INTERVAL '29 days'
                    )::int AS last30_cards,
                    COUNT(DISTINCT "ipAddress") FILTER (
                        WHERE ist_created >= today_ist - INTERVAL '29 days'
                    )::int AS last30_creators,
                    COALESCE(SUM("viewCount") FILTER (
                        WHERE ist_created >= today_ist - INTERVAL '29 days'
                    ), 0)::int AS last30_views,
                    COALESCE(SUM("loves") FILTER (
                        WHERE ist_created >= today_ist - INTERVAL '29 days'
                    ), 0)::int AS last30_loves,
                    COUNT(*) FILTER (
                        WHERE ist_created >= today_ist - INTERVAL '59 days'
                          AND ist_created < today_ist - INTERVAL '29 days'
                    )::int AS prev30_cards,
                    COUNT(DISTINCT "ipAddress") FILTER (
                        WHERE ist_created >= today_ist - INTERVAL '59 days'
                          AND ist_created < today_ist - INTERVAL '29 days'
                    )::int AS prev30_creators
                FROM base, params
            ),
            days AS (
                SELECT generate_series(
                    today_ist - INTERVAL '29 days',
                    today_ist,
                    INTERVAL '1 day'
                )::date AS day
                FROM params
            ),
            daily AS (
                SELECT
                    TO_CHAR(d.day, 'YYYY-MM-DD') AS day,
                    COUNT(bp.id)::int AS cards,
                    COUNT(DISTINCT bp."ipAddress")::int AS creators,
                    COALESCE(SUM(bp."viewCount"), 0)::int AS views,
                    COALESCE(SUM(bp."loves"), 0)::int AS loves
                FROM days d
                LEFT JOIN base bp ON bp.ist_created::date = d.day
                GROUP BY d.day
                ORDER BY d.day
            ),
            themes AS (
                SELECT "theme", COUNT(*)::int AS cards
                FROM base
                WHERE "theme" IS NOT NULL
                GROUP BY "theme"
                ORDER BY cards DESC
                LIMIT 8
            ),
            sources AS (
                SELECT
                    CASE
                        WHEN "source" LIKE 'wishes/%' THEN 'Birthday wish pages'
                        WHEN "source" = 'utm:recipient' THEN 'Recipient referrals'
                        WHEN "source" LIKE '%googlequicksearchbox%' THEN 'Android search'
                        WHEN "source" LIKE '%gemini.google.com%' THEN 'Gemini'
                        WHEN "source" LIKE '%chatgpt.com%' THEN 'ChatGPT'
                        WHEN "source" LIKE 'ref:google.%' THEN 'Google Search'
                        ELSE 'Other tracked'
                    END AS label,
                    COUNT(*)::int AS cards
                FROM base
                WHERE "source" IS NOT NULL AND "source" <> ''
                GROUP BY label
                ORDER BY cards DESC
                LIMIT 8
            ),
            photos AS (
                SELECT COUNT(*)::int AS photos
                FROM "Photo" p
                JOIN base bp ON bp.id = p."pageId"
            ),
            paid AS (
                -- Real paid orders only: never a card made from a local/test IP.
                SELECT
                    COUNT(*)::int AS paid_upgrades,
                    COUNT(DISTINCT po."pageId") FILTER (
                        WHERE po.tier IN ('card_vip', 'card_premiere', 'group_card')
                    )::int AS cards_upgraded
                FROM "PremiumOrder" po
                LEFT JOIN "BirthdayPage" bp ON bp.id = po."pageId"
                WHERE po.status = 'paid'
                  AND (bp."ipAddress" IS NULL OR bp."ipAddress" NOT IN ('::1', '127.0.0.1', 'localhost'))
            )
            SELECT
                (SELECT json_build_object(
                    'cards', cards,
                    'creators', creators,
                    'views', views,
                    'loves', loves,
                    'legacyShares', legacy_shares
                ) FROM lifetime) AS lifetime,
                (SELECT json_build_object(
                    'last30Cards', last30_cards,
                    'last30Creators', last30_creators,
                    'last30Views', last30_views,
                    'last30Loves', last30_loves,
                    'prev30Cards', prev30_cards,
                    'prev30Creators', prev30_creators
                ) FROM windows) AS windows,
                (SELECT json_agg(daily) FROM daily) AS daily,
                (SELECT json_agg(themes) FROM themes) AS themes,
                (SELECT json_agg(sources) FROM sources) AS sources,
                (SELECT photos FROM photos) AS photos,
                (SELECT paid_upgrades FROM paid) AS paid_upgrades,
                (SELECT cards_upgraded FROM paid) AS cards_upgraded
        `,s.f.$queryRaw`
            SELECT COUNT(*)::int AS shares
            FROM "ShareEvent" se
            JOIN "BirthdayPage" bp ON bp.id = se."pageId"
            WHERE (bp."ipAddress" IS NULL OR bp."ipAddress" NOT IN ('::1', '127.0.0.1', 'localhost'))
        `.catch(e=>(console.error("Public stats: ShareEvent unavailable:",e?.message||e),null))]),a=e[0];if(!a?.lifetime||!a?.windows)throw Error("Public stats query returned no aggregate row");let r=a.lifetime,i=a.windows,o=t?.[0]?.shares??null??r.legacyShares??0,n=Math.round((i.last30Cards||0)/30),d=Math.round((i.last30Creators||0)/30);return{success:!0,generatedAt:new Date().toISOString(),definitions:{cards:"Birthday pages created, excluding local/test IPs.",creators:"Distinct creator IPs. Lifetime is deduplicated across all time; 30-day windows within the window; daily counts within that day.",views:"Card page views.",loves:"Card love reactions.",shares:"Deduplicated share events (legacy counter only if ShareEvent is unavailable).",photos:"Photos uploaded to non-test cards.",paidUpgrades:"Paid orders (card upgrades and Love Letter universes), all time, excluding local/test cards.",cardsUpgraded:"Distinct cards with a paid upgrade (VIP, Premiere or Group), all time, excluding local/test cards.",sources:"Normalized tracked acquisition source. Untagged traffic is excluded and raw referrer/UTM values are never returned."},totals:{cards:r.cards||0,creators:r.creators||0,views:r.views||0,loves:r.loves||0,shares:o,photos:a.photos||0,paidUpgrades:a.paid_upgrades||0,cardsUpgraded:a.cards_upgraded||0},last30Days:{cards:i.last30Cards||0,creators:i.last30Creators||0,views:i.last30Views||0,loves:i.last30Loves||0,cardsPerDay:n,creatorsPerDay:d},previous30Days:{cards:i.prev30Cards||0,creators:i.prev30Creators||0},daily:a.daily||[],themes:a.themes||[],sources:a.sources||[]}}async function d(){let e=Date.now();if(l.payload&&l.expiresAt>e)return o(l.payload,"HIT");c||(c=n().then(e=>(l={payload:e,expiresAt:Date.now()+6e4},e)).finally(()=>{c=null}));try{let e=await c;return o(e,"MISS")}catch(e){return console.error("Public stats error:",e?.message||e),r.NextResponse.json({success:!1,error:"Stats unavailable"},{status:503,headers:{"Cache-Control":"no-store","X-Robots-Tag":"noindex"}})}}e.s(["GET",0,d,"dynamic",0,"force-dynamic"]),a()}catch(e){a(e)}},!1)];

//# sourceMappingURL=_0f0x4ee0bt4f8._.js.map