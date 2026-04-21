import { NextRequest, NextResponse } from 'next/server';
import { SpotifyAuth } from '@/lib/spotify-auth';
import { createServiceClient } from '@/lib/supabase/service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Artist = { spotify_id: string; name: string; is_classical: boolean };

export async function GET(request: NextRequest) {
  const isDev = process.env.NODE_ENV === 'development';
  const authHeader = request.headers.get('authorization');
  if (!isDev && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = createServiceClient();
  const today = new Date();
  const featureDate = today.toISOString().slice(0, 10); // UTC YYYY-MM-DD

  try {
    // 1) Get already featured artists for today to avoid duplicates
    const { data: existingToday, error: existingErr } = await supabase
      .from('spotify_featured_albums')
      .select('artist_spotify_id')
      .eq('feature_date', featureDate);

    if (existingErr) {
      return NextResponse.json({ success: false, message: 'DB read failed', error: existingErr.message }, { status: 500 });
    }

    const alreadyFeaturedIds = new Set((existingToday || []).map(r => r.artist_spotify_id as string));

    // 2) Fetch a pool of artists and sample randomly (excluding dismissed artists)
    const { data: artistRows, error: artistErr } = await supabase
      .from('spotify_artists')
      .select('spotify_id,name,is_classical')
      .is('dismissed_at', null)
      .limit(5000);

    if (artistErr) {
      return NextResponse.json({ success: false, message: 'DB read failed', error: artistErr.message }, { status: 500 });
    }

    const candidates: Artist[] = (artistRows || [])
      .filter(r => r.spotify_id && !alreadyFeaturedIds.has(r.spotify_id))
      .map(r => ({ spotify_id: r.spotify_id as string, name: r.name as string, is_classical: r.is_classical === true }));

    if (candidates.length === 0) {
      return NextResponse.json({ success: true, message: 'No eligible artists to feature', featuredCount: 0 });
    }

    shuffleInPlace(candidates);

    const featured: any[] = [];
    const maxToFeature = Number(process.env.MAX_ALBUMS_PER_DAY || 9);
    const maxClassical = Number(process.env.MAX_CLASSICAL_PER_DAY || 1);
    let classicalCount = 0;

    for (const artist of candidates) {
      if (featured.length >= maxToFeature) break;

      if (artist.is_classical) {
        if (classicalCount >= maxClassical) continue;
      }

      const album = await pickRandomAlbumForArtist(artist.spotify_id);
      if (!album) continue;

      // Double-check not featured already (race safety)
      const { data: existing, error: existsErr } = await supabase
        .from('spotify_featured_albums')
        .select('id')
        .eq('feature_date', featureDate)
        .eq('artist_spotify_id', artist.spotify_id)
        .limit(1);

      if (existsErr) {
        return NextResponse.json({ success: false, message: 'DB read failed', error: existsErr.message }, { status: 500 });
      }
      if (existing && existing.length > 0) continue;

      const albumArtistName = (album.artists && album.artists[0]?.name) || artist.name;
      const row = {
        feature_date: featureDate,
        spotify_album_id: album.id,
        artist_spotify_id: artist.spotify_id,
        album_name: album.name,
        artist_name: albumArtistName,
        spotify_data: album,
      };

      const { error: insertErr } = await supabase
        .from('spotify_featured_albums')
        .insert(row);

      if (!insertErr) {
        featured.push(row);
        if (artist.is_classical) classicalCount++;
      } else {
        continue;
      }

      // Be polite to Spotify API
      await delay(100);
    }

    return NextResponse.json({ success: true, message: 'Featured albums selected', featuredCount: featured.length, date: featureDate });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

function shuffleInPlace<T>(arr: T[]) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

async function pickRandomAlbumForArtist(artistId: string) {
  const response = await SpotifyAuth.apiRequest(`/artists/${artistId}/albums?include_groups=album&limit=50`);
  const data = await response.json();
  const items = (data?.items as any[]) || [];
  if (items.length === 0) return null;
  const idx = Math.floor(Math.random() * items.length);
  return items[idx];
}

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
