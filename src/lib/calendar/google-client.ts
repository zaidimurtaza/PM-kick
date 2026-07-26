import { google } from "googleapis";
import { GOOGLE_CALENDAR_SCOPES, googleRedirectUri } from "./constants";

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date | null;
  calendarId: string;
}

/**
 * Creates an OAuth2 client configured from environment variables.
 * @returns {import('google-auth-library').OAuth2Client} OAuth2 client
 */
export function createOAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth is not configured");
  }
  return new google.auth.OAuth2(clientId, clientSecret, googleRedirectUri());
}

/**
 * Builds the Google consent URL for calendar access.
 * @param {string} state - CSRF state token
 * @returns {string} Authorization URL
 */
export function buildConsentUrl(state: string): string {
  const client = createOAuthClient();
  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [...GOOGLE_CALENDAR_SCOPES],
    state,
  });
}

/**
 * Exchanges an authorization code for tokens.
 * @param {string} code - Authorization code from callback
 * @returns {Promise<{ accessToken: string; refreshToken: string; expiresAt: Date | null; email: string | null }>}
 */
export async function exchangeCode(code: string) {
  const client = createOAuthClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  let email: string | null = null;
  try {
    const oauth2 = google.oauth2({ version: "v2", auth: client });
    const me = await oauth2.userinfo.get();
    email = me.data.email ?? null;
  } catch {
    // Email is optional metadata; tokens are what matter.
  }

  return {
    accessToken: tokens.access_token ?? "",
    refreshToken: tokens.refresh_token ?? "",
    expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
    email,
  };
}

/**
 * Returns an authenticated Calendar API client, refreshing tokens when needed.
 * @param {StoredTokens} stored - Stored connection tokens
 * @param {(tokens: { accessToken: string; refreshToken: string; expiresAt: Date | null }) => Promise<void>} onRefresh - Persist refreshed tokens
 * @returns {Promise<import('googleapis').calendar_v3.Calendar>} Calendar API client
 */
export async function getCalendarClient(
  stored: StoredTokens,
  onRefresh: (tokens: { accessToken: string; refreshToken: string; expiresAt: Date | null }) => Promise<void>,
) {
  const client = createOAuthClient();
  client.setCredentials({
    access_token: stored.accessToken,
    refresh_token: stored.refreshToken,
    expiry_date: stored.expiresAt?.getTime(),
  });

  client.on("tokens", tokens => {
    if (!tokens.access_token) return;
    void onRefresh({
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? stored.refreshToken,
      expiresAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
    });
  });

  const needsRefresh = stored.expiresAt && stored.expiresAt.getTime() < Date.now() + 60_000;
  if (needsRefresh && stored.refreshToken) {
    const { credentials } = await client.refreshAccessToken();
    client.setCredentials(credentials);
    await onRefresh({
      accessToken: credentials.access_token ?? stored.accessToken,
      refreshToken: credentials.refresh_token ?? stored.refreshToken,
      expiresAt: credentials.expiry_date ? new Date(credentials.expiry_date) : null,
    });
  }

  return google.calendar({ version: "v3", auth: client });
}
