import * as oidc from "openid-client";

import type { OidcConfig } from "../../config.js";

export type OidcClaims = {
  issuer: string;
  subject: string;
  email: string | undefined;
  emailVerified: boolean | undefined;
  name: string | undefined;
};

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Thin wrapper around `openid-client` (authorization code flow + PKCE S256,
 * state, nonce). Discovery is cached and retried after failures.
 */
export class OidcClient {
  private configuration: Promise<oidc.Configuration> | undefined;

  constructor(private readonly options: OidcConfig) {}

  private discover(): Promise<oidc.Configuration> {
    if (!this.configuration) {
      const issuer = new URL(this.options.issuer);
      // Plain HTTP is only tolerated for loopback issuers (local development / tests).
      const insecure =
        issuer.protocol === "http:" && LOOPBACK.has(issuer.hostname);
      const pending = oidc.discovery(
        issuer,
        this.options.clientId,
        this.options.clientSecret,
        undefined,
        insecure ? { execute: [oidc.allowInsecureRequests] } : undefined,
      );
      pending.catch(() => {
        if (this.configuration === pending) this.configuration = undefined;
      });
      this.configuration = pending;
    }
    return this.configuration;
  }

  /** Generates the per-request secrets and the provider authorization URL. */
  async startAuthorization(): Promise<{
    url: string;
    state: string;
    nonce: string;
    codeVerifier: string;
  }> {
    const configuration = await this.discover();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const url = oidc.buildAuthorizationUrl(configuration, {
      redirect_uri: this.options.redirectUri,
      scope: this.options.scopes,
      code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: "S256",
      state,
      nonce,
    });
    return { url: url.href, state, nonce, codeVerifier };
  }

  /** Exchanges the callback for validated ID-token claims (state, nonce, PKCE checked). */
  async completeAuthorization(
    callbackUrl: URL,
    checks: { state: string; nonce: string; codeVerifier: string },
  ): Promise<OidcClaims> {
    const configuration = await this.discover();
    const tokens = await oidc.authorizationCodeGrant(
      configuration,
      callbackUrl,
      {
        pkceCodeVerifier: checks.codeVerifier,
        expectedState: checks.state,
        expectedNonce: checks.nonce,
        idTokenExpected: true,
      },
    );
    const claims = tokens.claims();
    if (!claims) throw new Error("provider returned no ID token");
    return {
      issuer: configuration.serverMetadata().issuer,
      subject: claims.sub,
      email: typeof claims.email === "string" ? claims.email : undefined,
      emailVerified:
        typeof claims.email_verified === "boolean"
          ? claims.email_verified
          : undefined,
      name: typeof claims.name === "string" ? claims.name : undefined,
    };
  }
}
