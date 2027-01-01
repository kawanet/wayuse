import {Hono} from "hono"
import type {WayuseClient} from "wayuse"
import type {AuthEnv} from "../../jwt/jwt-check-hono.ts"
import type {ServerDeps} from "../deps.ts"
import {TICKET_TTL, ticketProtocolsOf} from "./auth-ticket.ts"

/**
 * The routes of /auth/: what the token says of whoever sent it, and the ticket that stands in for it.
 */
export const createAuthApp = (deps: ServerDeps): Hono<AuthEnv> => {
    const app = new Hono<AuthEnv>()

    app.get("/auth/me", c => c.json({me: c.get("jwt")}))
    app.post("/auth/ticket", c => c.json({protocols: ticketProtocolsOf(deps.tickets.issue()), expires_in: TICKET_TTL} satisfies WayuseClient.AuthTicket))

    return app
}
