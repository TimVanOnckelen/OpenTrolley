import { createHash, randomBytes } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

import { SignJWT, exportJWK, generateKeyPair, type JWK } from "jose";

export type IdpClaims = {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
};

type IssuedCode = {
  claims: IdpClaims;
  nonce: string;
  codeChallenge: string;
  clientId: string;
};

/**
 * A tiny OpenID Provider for tests: discovery, JWKS and a token endpoint that
 * really verifies the PKCE verifier and client secret and signs ID tokens with
 * the nonce it was given, so the app's openid-client checks are exercised end
 * to end. Failure injection flags let tests break individual steps.
 */
export class MockIdp {
  readonly clientId = "ot-test-client";
  readonly clientSecret = "ot-test-client-secret-value";
  issuer = "";
  /** Overrides applied to the next ID token / token request. */
  tamper: {
    nonce?: string;
    failTokenEndpoint?: boolean;
    breakPkce?: boolean;
  } = {};
  /** Authorization requests seen (for assertions). */
  authorizationRequests: URLSearchParams[] = [];
  tokenRequests: URLSearchParams[] = [];

  private server!: Server;
  private codes = new Map<string, IssuedCode>();
  private privateKey!: Awaited<
    ReturnType<typeof generateKeyPair>
  >["privateKey"];
  private jwk!: JWK;

  async start(): Promise<void> {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    this.privateKey = privateKey;
    this.jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
    this.server = createServer((req, res) => {
      this.handle(req, res).catch((error: unknown) => {
        res.statusCode = 500;
        res.end(String(error));
      });
    });
    await new Promise<void>((resolve) =>
      this.server.listen(0, "127.0.0.1", resolve),
    );
    this.issuer = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise((resolve) => this.server.close(resolve));
  }

  reset(): void {
    this.tamper = {};
    this.authorizationRequests = [];
    this.tokenRequests = [];
    this.codes.clear();
  }

  /**
   * Plays the browser + user at the provider: validates the authorization
   * request the app produced, "logs in" as `claims`, and returns the callback
   * query string (`code` and `state`) the provider would redirect back with.
   */
  authorize(authorizationUrl: string, claims: IdpClaims): string {
    const url = new URL(authorizationUrl);
    if (url.origin !== this.issuer) throw new Error("wrong authorize origin");
    const q = url.searchParams;
    this.authorizationRequests.push(q);
    if (q.get("response_type") !== "code") throw new Error("not code flow");
    if (q.get("client_id") !== this.clientId) throw new Error("bad client");
    if (q.get("code_challenge_method") !== "S256") throw new Error("no PKCE");
    const challenge = q.get("code_challenge");
    const state = q.get("state");
    const nonce = q.get("nonce");
    if (!challenge || !state || !nonce) throw new Error("missing params");
    const code = randomBytes(16).toString("hex");
    this.codes.set(code, {
      claims,
      nonce,
      codeChallenge: this.tamper.breakPkce ? "AAAA" : challenge,
      clientId: this.clientId,
    });
    return `code=${code}&state=${encodeURIComponent(state)}`;
  }

  private async handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const url = new URL(req.url ?? "/", this.issuer);
    const json = (status: number, body: unknown) => {
      res.statusCode = status;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/.well-known/openid-configuration") {
      return json(200, {
        issuer: this.issuer,
        authorization_endpoint: `${this.issuer}/authorize`,
        token_endpoint: `${this.issuer}/token`,
        jwks_uri: `${this.issuer}/jwks`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        token_endpoint_auth_methods_supported: ["client_secret_post"],
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (url.pathname === "/jwks") return json(200, { keys: [this.jwk] });
    if (url.pathname === "/token" && req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      this.tokenRequests.push(form);
      if (this.tamper.failTokenEndpoint) {
        return json(500, { error: "server_error" });
      }
      const issued = this.codes.get(form.get("code") ?? "");
      if (
        !issued ||
        form.get("client_secret") !== this.clientSecret ||
        form.get("client_id") !== this.clientId
      ) {
        return json(400, { error: "invalid_grant" });
      }
      this.codes.delete(form.get("code")!); // codes are single use
      const verifier = form.get("code_verifier") ?? "";
      const expected = createHash("sha256")
        .update(verifier)
        .digest("base64url");
      if (expected !== issued.codeChallenge) {
        return json(400, {
          error: "invalid_grant",
          error_description: "PKCE verification failed",
        });
      }
      const idToken = await new SignJWT({
        ...issued.claims,
        nonce: this.tamper.nonce ?? issued.nonce,
      })
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer(this.issuer)
        .setAudience(issued.clientId)
        .setSubject(issued.claims.sub)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(this.privateKey);
      return json(200, {
        access_token: "mock-access-token",
        token_type: "Bearer",
        expires_in: 300,
        id_token: idToken,
      });
    }
    res.statusCode = 404;
    res.end();
  }
}
