import { NextRequest, NextResponse } from 'next/server';
import { SpotifyAuth, SpotifyAuthError } from '@/lib/spotify-auth';

export const dynamic = 'force-dynamic';

/**
 * One-time Spotify OAuth setup.
 *
 * Usage:
 *   1. Set SETUP_SECRET in your environment.
 *   2. Set your Spotify app's redirect URI to:
 *        {your-origin}/api/spotify-auth
 *   3. Visit: {your-origin}/api/spotify-auth?secret=YOUR_SETUP_SECRET
 *      This will redirect you to Spotify, then back with a refresh_token.
 *   4. Copy the refresh_token into your env as SPOTIFY_REFRESH_TOKEN and redeploy.
 *
 * After setup, you can unset SETUP_SECRET to disable the route entirely.
 */
export async function GET(request: NextRequest) {
  const setupSecret = process.env.SETUP_SECRET;
  if (!setupSecret) {
    return NextResponse.json(
      { error: 'Setup disabled. Set SETUP_SECRET in env to enable this one-time flow.' },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const error = searchParams.get('error');
  const state = searchParams.get('state');
  const providedSecret = searchParams.get('secret');

  if (error) {
    return NextResponse.json(
      { error: `Spotify authorization failed: ${error}` },
      { status: 400 }
    );
  }

  // Initial visit: check secret and redirect to Spotify
  if (!code) {
    if (providedSecret !== setupSecret) {
      return NextResponse.json({ error: 'Invalid or missing ?secret=' }, { status: 401 });
    }

    try {
      const redirectUri = `${request.nextUrl.origin}/api/spotify-auth`;
      // Pass the secret through OAuth state so the callback can verify it without
      // requiring the secret in the query string (Spotify won't forward arbitrary params).
      const authUrl = SpotifyAuth.getAuthUrl(redirectUri, setupSecret);
      return NextResponse.redirect(authUrl);
    } catch {
      return NextResponse.json(
        { error: 'Failed to generate authorization URL. Check SPOTIFY_CLIENT_ID.' },
        { status: 500 }
      );
    }
  }

  // Spotify callback: verify state matches SETUP_SECRET, then exchange code.
  if (state !== setupSecret) {
    return NextResponse.json({ error: 'Invalid state parameter' }, { status: 401 });
  }

  try {
    const redirectUri = `${request.nextUrl.origin}/api/spotify-auth`;
    const tokenData = await SpotifyAuth.exchangeCodeForTokens(code, redirectUri);

    return NextResponse.json({
      message: 'Authentication successful! Copy the refresh_token into your environment.',
      refresh_token: tokenData.refresh_token,
      instructions: [
        '1. Copy the refresh_token value below.',
        '2. Add SPOTIFY_REFRESH_TOKEN=<refresh_token> to your environment variables.',
        '3. Redeploy your application.',
        '4. Unset SETUP_SECRET (or delete this route) to disable further setup.',
        '',
        'IMPORTANT: Keep this refresh token secret.',
      ],
    });
  } catch (err) {
    console.error('Token exchange failed:', err);
    if (err instanceof SpotifyAuthError) {
      return NextResponse.json(
        { error: `Token exchange failed: ${err.message}` },
        { status: err.status }
      );
    }
    return NextResponse.json(
      { error: 'Failed to exchange authorization code for tokens' },
      { status: 500 }
    );
  }
}
