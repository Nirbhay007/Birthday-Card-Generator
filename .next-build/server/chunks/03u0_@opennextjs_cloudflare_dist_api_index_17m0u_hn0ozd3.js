module.exports=[83808,e=>{"use strict";let t=Symbol.for("__cloudflare-context__");function n(e={async:!1}){return e.async?l():function(){let e=o();if(e)return e;if(function(){let e=globalThis;return e.__NEXT_DATA__?.nextExport===!0}())throw Error("\n\nERROR: `getCloudflareContext` has been called in sync mode in either a static route or at the top level of a non-static one, both cases are not allowed but can be solved by either:\n  - make sure that the call is not at the top level and that the route is not static\n  - call `getCloudflareContext({async: true})` to use the `async` mode\n  - avoid calling `getCloudflareContext` in the route\n");throw Error(a)}()}function o(){return globalThis[t]}async function l(){let e=o();if(e)return e;{var n;let e=await r();return n=e,globalThis[t]=n,e}}async function r(e){let{getPlatformProxy:t}=await import(`${"__wrangler".replaceAll("_","")}`),n=e?.environment??process.env.NEXT_DEV_WRANGLER_ENV,{env:o,cf:l,ctx:r}=await t({...e,envFiles:[],environment:n});return{env:o,cf:l,ctx:r}}let a=`

ERROR: \`getCloudflareContext\` has been called without having called \`initOpenNextCloudflareForDev\` from the Next.js config file.
You should update your Next.js config file as shown below:

   \`\`\`
   // next.config.mjs

   import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

   initOpenNextCloudflareForDev();

   const nextConfig = { ... };
   export default nextConfig;
   \`\`\`

`;e.s(["getCloudflareContext",0,n],56276),e.i(56276),e.s(["getCloudflareContext",0,n],83808)}];

//# sourceMappingURL=03u0_%40opennextjs_cloudflare_dist_api_index_17m0u_hn0ozd3.js.map