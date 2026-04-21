interface SpotifyTokenResponse {
  access_token: string;
  token_type: string;
  scope: string;
  expires_in: number;
  refresh_token: string;
}

interface SpotifyRefreshResponse {
  access_token: string;
  token_type: string;
  scope: string;
  expires_in: number;
  refresh_token?: string;
}

export class SpotifyAuthError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'SpotifyAuthError';
  }
}

export class SpotifyAuth {
  private static readonly SPOTIFY_AUTH_URL = 'https://accounts.spotify.com/authorize';
  private static readonly SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
  private static readonly SPOTIFY_API_URL = 'https://api.spotify.com/v1';

  /**
   * Generate the authorization URL for the initial OAuth setup
   */
  static getAuthUrl(redirectUri: string, state?: string): string {
    const scopes = [
      'playlist-read-private',
      'playlist-modify-private',
      'playlist-modify-public'
    ];

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: process.env.SPOTIFY_CLIENT_ID!,
      scope: scopes.join(' '),
      redirect_uri: redirectUri,
      ...(state && { state })
    });

    return `${this.SPOTIFY_AUTH_URL}?${params.toString()}`;
  }

  /**
   * Exchange authorization code for access and refresh tokens
   */
  static async exchangeCodeForTokens(code: string, redirectUri: string): Promise<SpotifyTokenResponse> {
    const response = await fetch(this.SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${Buffer.from(`${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`).toString('base64')}`
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri
      })
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'unknown_error' }));
      throw new SpotifyAuthError(response.status, error.error_description || error.error || 'Token exchange failed');
    }

    return response.json();
  }

  /**
   * Refresh access token using refresh token
   */
  static async refreshAccessToken(refreshToken: string): Promise<SpotifyRefreshResponse> {
    const response = await fetch(this.SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${Buffer.from(`${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`).toString('base64')}`
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken
      })
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'unknown_error' }));
      throw new SpotifyAuthError(response.status, error.error_description || error.error || 'Token refresh failed');
    }

    return response.json();
  }

  /**
   * Get a valid access token, refreshing if necessary
   */
  static async getValidAccessToken(): Promise<string> {
    const refreshToken = process.env.SPOTIFY_REFRESH_TOKEN;
    if (!refreshToken) {
      throw new Error('No refresh token available. Please run the auth setup first.');
    }

    try {
      const tokenData = await this.refreshAccessToken(refreshToken);
      return tokenData.access_token;
    } catch (error) {
      if (error instanceof SpotifyAuthError && error.status === 400) {
        throw new Error('Refresh token expired. Please re-authenticate.');
      }
      throw error;
    }
  }

  /**
   * Make an authenticated request to the Spotify API
   */
  static async apiRequest(endpoint: string, options: RequestInit = {}): Promise<Response> {
    const accessToken = await this.getValidAccessToken();

    const response = await fetch(`${this.SPOTIFY_API_URL}${endpoint}`, {
      ...options,
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...options.headers
      }
    });

    if (!response.ok && response.status === 401) {
      // Token might be expired, try once more with a fresh token
      const newAccessToken = await this.getValidAccessToken();
      const retryResponse = await fetch(`${this.SPOTIFY_API_URL}${endpoint}`, {
        ...options,
        headers: {
          'Authorization': `Bearer ${newAccessToken}`,
          'Content-Type': 'application/json',
          ...options.headers
        }
      });

      if (!retryResponse.ok) {
        const error = await retryResponse.json().catch(() => ({ error: { message: 'Unknown error' } }));
        throw new SpotifyAuthError(retryResponse.status, error.error?.message || 'API request failed');
      }

      return retryResponse;
    }

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: { message: 'Unknown error' } }));
      throw new SpotifyAuthError(response.status, error.error?.message || 'API request failed');
    }

    return response;
  }
}
