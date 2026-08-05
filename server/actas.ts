import { createHmac } from "node:crypto";

export type ActAsIdentity = {
  sub: string;
  email: string;
  groups: string[];
  roles?: string[];
  claims?: Record<string, string>;
};

/** Demo employees from demo-hr. `sub` is the employee id for self-lookup rules. */
export const PERSONAS = {
  eva: {
    id: "eva" as const,
    label: "Eva Martinez",
    detail: "HR Director",
    sub: "E005",
    email: "eva@example.com",
    groups: ["hr"],
  },
  alice: {
    id: "alice" as const,
    label: "Alice Johnson",
    detail: "Senior Engineer",
    sub: "E001",
    email: "alice@example.com",
    groups: ["engineering"],
  },
  carol: {
    id: "carol" as const,
    label: "Carol Williams",
    detail: "Staff Engineer",
    sub: "E003",
    email: "carol@example.com",
    groups: ["engineering"],
  },
} as const;

export type PersonaId = keyof typeof PERSONAS;

export function resolvePersona(id: unknown): ActAsIdentity | null {
  if (id !== "eva" && id !== "alice" && id !== "carol") return null;
  const p = PERSONAS[id];
  return { sub: p.sub, email: p.email, groups: [...p.groups] };
}

export function actAsEnabled(): boolean {
  return Boolean(process.env.DOME_ACTAS_SECRET?.trim());
}

/** Sign an HMAC act-as envelope for `X-Dome-Act-As` (matches Python SDK / Go gateway). */
export function signHMACActAs(
  secret: string,
  identity: ActAsIdentity,
  ts = Math.floor(Date.now() / 1000),
): string {
  if (!identity.sub && !identity.email) {
    throw new Error("act-as identity requires sub or email");
  }

  const payload: Record<string, unknown> = { _ts: ts };
  if (identity.sub) payload.sub = identity.sub;
  if (identity.email) payload.email = identity.email;
  if (identity.roles?.length) payload.roles = identity.roles;
  if (identity.groups?.length) payload.groups = identity.groups;
  if (identity.claims && Object.keys(identity.claims).length) {
    payload.claims = identity.claims;
  }

  const canonical = `${canonicalJson(payload)}|${ts}`;
  const digest = createHmac("sha256", secret).update(canonical).digest();
  payload._signature = digest.toString("base64url");

  return Buffer.from(canonicalJson(payload)).toString("base64");
}

export function actAsHeaderValue(identity: ActAsIdentity): string | undefined {
  const secret = process.env.DOME_ACTAS_SECRET?.trim();
  if (!secret) return undefined;
  return signHMACActAs(secret, identity);
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      out[key] = sortKeys(obj[key]);
    }
    return out;
  }
  return value;
}
