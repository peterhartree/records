import { NextRequest, NextResponse } from 'next/server';
import { SpotifyAuth } from '@/lib/spotify-auth';
import { createServiceClient } from '@/lib/supabase/service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type PlaylistArtistItem = {
  track: {
    artists?: { id: string; name: string }[] | null;
  } | null;
};

type PaginatedPlaylistArtists = {
  items: PlaylistArtistItem[];
  next: string | null;
  total: number;
};

export async function GET(request: NextRequest) {
  console.log('[spotify-sync-artists] START');
  const authHeader = request.headers.get('authorization');
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    console.warn('[spotify-sync-artists] Unauthorized request');
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const playlistIds = getConfiguredPlaylists();
    console.log('[spotify-sync-artists] Configured playlists:', playlistIds);
    if (playlistIds.length === 0) {
      return NextResponse.json({ success: true, message: 'No playlists configured', added: 0, totalArtistsFound: 0 });
    }

    // 1) Gather unique artist IDs from all configured playlists
    const artistIdSet = new Set<string>();
    for (const playlistId of playlistIds) {
      console.log('[spotify-sync-artists] Fetching artists for playlist', playlistId);
      for await (const item of fetchAllPlaylistArtistItems(playlistId)) {
        const artists = item.track?.artists ?? [];
        for (const a of artists) {
          if (a?.id) artistIdSet.add(a.id);
        }
      }
    }

    const allArtistIds = Array.from(artistIdSet);
    console.log('[spotify-sync-artists] Unique artists found across playlists:', allArtistIds.length);
    if (allArtistIds.length === 0) {
      return NextResponse.json({ success: true, message: 'No artists found in playlists', added: 0, totalArtistsFound: 0 });
    }

    // 2) Determine which artists are new (not yet in table)
    const supabase = createServiceClient();
    const existingIds = new Set<string>();
    const LOOKUP_CHUNK = 200;
    for (let i = 0; i < allArtistIds.length; i += LOOKUP_CHUNK) {
      const batch = allArtistIds.slice(i, i + LOOKUP_CHUNK);
      const { data: existingRows, error: existingErr } = await supabase
        .from('spotify_artists')
        .select('spotify_id')
        .in('spotify_id', batch);

      if (existingErr) {
        console.error('[spotify-sync-artists] Database lookup failed:', existingErr.message);
        return NextResponse.json({
          success: false,
          message: 'Database lookup failed. Ensure tables are created (see README).',
          error: existingErr.message,
        }, { status: 500 });
      }

      (existingRows || []).forEach(r => existingIds.add(r.spotify_id as string));
      if (i + LOOKUP_CHUNK < allArtistIds.length) {
        await new Promise(res => setTimeout(res, 50));
      }
    }

    const newArtistIds = allArtistIds.filter(id => !existingIds.has(id));
    console.log('[spotify-sync-artists] Existing artists:', existingIds.size, 'New artists to fetch:', newArtistIds.length);

    if (newArtistIds.length === 0) {
      return NextResponse.json({ success: true, message: 'No new artists to add', added: 0, totalArtistsFound: allArtistIds.length });
    }

    // 3) Fetch new artist details in batches of 50
    const newArtistsPayload: any[] = [];
    for (let i = 0; i < newArtistIds.length; i += 50) {
      const batch = newArtistIds.slice(i, i + 50);
      console.log('[spotify-sync-artists] Fetching artist details batch', i / 50 + 1, 'size:', batch.length);
      const response = await SpotifyAuth.apiRequest(`/artists?ids=${batch.join(',')}`);
      const { artists } = await response.json();
      for (const artist of artists as any[]) {
        newArtistsPayload.push({
          spotify_id: artist.id,
          name: artist.name,
          spotify_data: artist,
          is_classical: isClassicalArtist(artist),
          last_seen_in_playlist_at: new Date().toISOString(),
        });
      }
      if (i + 50 < newArtistIds.length) {
        await new Promise(res => setTimeout(res, 100));
      }
    }

    // 4) Insert only new artists
    let insertedCount = 0;
    const INSERT_CHUNK = 200;
    for (let i = 0; i < newArtistsPayload.length; i += INSERT_CHUNK) {
      const chunk = newArtistsPayload.slice(i, i + INSERT_CHUNK);
      const { error: insertErr } = await supabase
        .from('spotify_artists')
        .insert(chunk);
      if (insertErr) {
        console.error('[spotify-sync-artists] Insert failed:', insertErr.message);
        return NextResponse.json({ success: false, message: 'Insert failed', error: insertErr.message }, { status: 500 });
      }
      insertedCount += chunk.length;
      if (i + INSERT_CHUNK < newArtistsPayload.length) {
        await new Promise(res => setTimeout(res, 50));
      }
    }

    console.log('[spotify-sync-artists] Inserted new artists:', insertedCount);
    return NextResponse.json({
      success: true,
      message: 'New artists added',
      added: insertedCount,
      totalArtistsFound: allArtistIds.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[spotify-sync-artists] Unhandled error:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

function getConfiguredPlaylists(): string[] {
  const ids: string[] = [];
  if (process.env.SPOTIFY_PLAYLIST_ID) ids.push(process.env.SPOTIFY_PLAYLIST_ID);
  if (process.env.SPOTIFY_PLAYLIST_IDS) {
    ids.push(...process.env.SPOTIFY_PLAYLIST_IDS.split(',').map(s => s.trim()).filter(Boolean));
  }
  return Array.from(new Set(ids));
}

const CLASSICAL_GENRE_PATTERN = /(classical|orchestra|symphony|baroque|opera|chamber music|choral|philharmonic|conductor|pianist|violin|cello|composer)/i;

function isClassicalArtist(artist: { genres?: string[] }): boolean {
  const genres = artist.genres ?? [];
  return genres.some(genre => CLASSICAL_GENRE_PATTERN.test(genre));
}

async function* fetchAllPlaylistArtistItems(playlistId: string): AsyncGenerator<PlaylistArtistItem> {
  let next: string | null = `/playlists/${playlistId}/tracks?fields=items(track(artists(id,name))),next,total&limit=100`;
  while (next) {
    console.log('[spotify-sync-artists] Requesting playlist tracks page:', next);
    const response = await SpotifyAuth.apiRequest(next);
    const data: PaginatedPlaylistArtists = await response.json();
    for (const item of data.items) {
      yield item;
    }
    next = data.next ? data.next.replace('https://api.spotify.com/v1', '') : null;
  }
}
