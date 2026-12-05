import { DEV_MEDIA_TOKEN_SECRET } from "../src/lib/signedToken.js";
import { handlePartyUpgrade, PARTY_WS_PATH_RE } from "./upgrade.js";

export { PartyRoom } from "./PartyRoom.js";

/**
 * Local stand-in for the production edge: runs the real PartyRoom Durable Object
 * under `wrangler dev` so `next dev` and Playwright can talk to it (workerd is
 * the only place Durable Objects and 101 responses exist).
 *
 *   npx wrangler dev -c party/wrangler.dev.jsonc --port 8788 --ip 127.0.0.1
 *
 * The page opens `NEXT_PUBLIC_PARTY_WS_ORIGIN` (ws://127.0.0.1:8788) directly.
 * Outside workerd, src/lib/party/roomClient.js reads a room's status from
 * `PARTY_DEV_ORIGIN/__dev/status/<cardId>`. Never deployed.
 */
const STATUS_PATH_RE = /^\/__dev\/status\/([A-Za-z0-9_-]{6,40})$/;

function json(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
}

const worker = {
    async fetch(request, env) {
        const { pathname } = new URL(request.url);

        if (pathname === "/__dev/health") return new Response("ok");

        const status = request.method === "GET" ? STATUS_PATH_RE.exec(pathname) : null;
        if (status) {
            const room = env.PARTY_ROOM.get(env.PARTY_ROOM.idFromName(status[1]));
            return json(await room.status());
        }

        const socket = request.method === "GET" ? PARTY_WS_PATH_RE.exec(pathname) : null;
        if (socket) {
            return handlePartyUpgrade(request, env, socket[1], {
                secret: env.MEDIA_TOKEN_SECRET || DEV_MEDIA_TOKEN_SECRET,
            });
        }

        return new Response("Not Found", { status: 404 });
    },
};

export default worker;
