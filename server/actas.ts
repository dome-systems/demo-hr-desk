import { createHash, randomBytes } from "node:crypto";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createRemoteJWKSet, jwtVerify } from "jose";

/**
 * Sign-in with OpenID Connect: authorization code with PKCE. The ID token it
 * returns goes to Dome as X-Dome-Act-As, and Dome verifies it with the same
 * provider. CLIENT_ID must match --actas-oidc-expected-audience.
 */
const CLIENT_ID = process.env.OIDC_CLIENT_ID?.trim() || "hr-desk";
const SESSION = "hr_desk_session";
const PENDING = "hr_desk_signin";

const issuer = () => (process.env.OIDC_ISSUER ?? "").trim().replace(/\/$/, "");
const appUrl = () => (process.env.APP_URL?.trim() || "http://localhost:5173").replace(/\/$/, "");
const redirectUri = () => `${appUrl()}/api/auth/callback`;
const cookie = () => ({ httpOnly: true, sameSite: "Lax" as const, secure: appUrl().startsWith("https:"), path: "/" });

/** Labels for the sign-in buttons. They decide nothing: the token does. */
export const PEOPLE = [
  { sub: "E005", label: "Eva Martinez", detail: "HR Director" },
  { sub: "E001", label: "Alice Johnson", detail: "Senior Engineer" },
  { sub: "E003", label: "Carol Williams", detail: "Staff Engineer" },
];

export type Session = { sub: string; name: string; groups: string[]; token: string };

export const signInEnabled = () => Boolean(issuer());

type Provider = { authorization_endpoint: string; token_endpoint: string; keys: ReturnType<typeof createRemoteJWKSet> };
let provider: Provider | undefined;

async function discover(): Promise<Provider> {
  if (!provider) {
    const res = await fetch(`${issuer()}/.well-known/openid-configuration`);
    if (!res.ok) throw new Error(`OIDC_ISSUER did not answer (${res.status})`);
    const doc = (await res.json()) as { authorization_endpoint: string; token_endpoint: string; jwks_uri: string };
    provider = { ...doc, keys: createRemoteJWKSet(new URL(doc.jwks_uri)) };
  }
  return provider;
}

async function verify(token: string) {
  const { keys } = await discover();
  return (await jwtVerify(token, keys, { issuer: issuer(), audience: CLIENT_ID })).payload;
}

/** Who is signed in, and the token that proves it. */
export async function readSession(c: Context): Promise<Session | null> {
  const token = getCookie(c, SESSION);
  if (!token || !signInEnabled()) return null;
  const claims = await verify(token).catch(() => null);
  if (!claims?.sub) return null;
  return {
    sub: claims.sub,
    name: String(claims.name ?? claims.sub),
    groups: Array.isArray(claims.groups) ? claims.groups.map(String) : [],
    token,
  };
}

export async function startSignIn(c: Context) {
  if (!signInEnabled()) return c.text("Set OIDC_ISSUER in .env, then restart the app.", 503);
  const { authorization_endpoint } = await discover();
  const random = () => randomBytes(32).toString("base64url");
  const pending = { verifier: random(), state: random(), nonce: random() };
  const to = new URL(authorization_endpoint);
  to.search = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid profile email",
    state: pending.state,
    nonce: pending.nonce,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(pending.verifier).digest("base64url"),
  }).toString();
  // Only the demo provider understands this. A real one shows its own sign-in page.
  const person = c.req.query("person");
  if (person) to.searchParams.set("person", person);
  setCookie(c, PENDING, JSON.stringify(pending), { ...cookie(), maxAge: 300 });
  return c.redirect(to.href);
}

export async function finishSignIn(c: Context) {
  const pending = JSON.parse(getCookie(c, PENDING) ?? "{}") as { verifier?: string; state?: string; nonce?: string };
  deleteCookie(c, PENDING, { path: "/" });
  if (!pending.state || !pending.verifier || c.req.query("state") !== pending.state) {
    return c.text("This sign-in expired. Go back and try again.", 400);
  }
  const { token_endpoint } = await discover();
  const res = await fetch(token_endpoint, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: c.req.query("code") ?? "",
      client_id: CLIENT_ID,
      redirect_uri: redirectUri(),
      code_verifier: pending.verifier,
    }),
  });
  const { id_token } = (await res.json().catch(() => ({}))) as { id_token?: string };
  const claims = id_token ? await verify(id_token).catch(() => null) : null;
  if (!id_token || !claims?.exp || claims.nonce !== pending.nonce) return c.text("Sign-in failed.", 400);
  setCookie(c, SESSION, id_token, { ...cookie(), expires: new Date(claims.exp * 1000) });
  return c.redirect(appUrl());
}

export function signOut(c: Context) {
  deleteCookie(c, SESSION, { path: "/" });
  return c.redirect(appUrl());
}
