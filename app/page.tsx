import { createClient } from '@/lib/supabase/server';
import type { Metadata } from 'next';
import RecordsGrid, { Album } from './RecordsGrid';

export const metadata: Metadata = {
  title: "Today's records",
};

// Always render on request so the "today" date reflects the current day.
export const dynamic = 'force-dynamic';

function getTodayDateString() {
  const today = new Date();
  return today.toISOString().slice(0, 10);
}

function ordinalSuffix(n: number) {
  const j = n % 10, k = n % 100;
  if (j === 1 && k !== 11) return 'st';
  if (j === 2 && k !== 12) return 'nd';
  if (j === 3 && k !== 13) return 'rd';
  return 'th';
}

function formatIsoDateHuman(iso: string) {
  const [yearStr, monthStr, dayStr] = iso.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  return `${day}${ordinalSuffix(day)} ${months[month - 1]} ${year}`;
}

async function fetchAlbumsExcludingDismissed(
  supabase: Awaited<ReturnType<typeof createClient>>,
  featureDate: string
): Promise<Album[]> {
  const { data: dismissedArtists } = await supabase
    .from('spotify_artists')
    .select('spotify_id')
    .not('dismissed_at', 'is', null);

  const dismissedIds = new Set((dismissedArtists || []).map(a => a.spotify_id));

  const { data: albums, error } = await supabase
    .from('spotify_featured_albums')
    .select('*')
    .eq('feature_date', featureDate)
    .limit(20);

  if (error || !albums) return [];

  return albums.filter(a => !dismissedIds.has(a.artist_spotify_id)) as Album[];
}

export default async function HomePage() {
  const supabase = await createClient();
  const today = getTodayDateString();
  const todayHuman = formatIsoDateHuman(today);

  let todayRows = await fetchAlbumsExcludingDismissed(supabase, today);

  if (todayRows.length === 0) {
    const { data: latestDateRow } = await supabase
      .from('spotify_featured_albums')
      .select('feature_date')
      .order('feature_date', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestDateRow?.feature_date) {
      todayRows = await fetchAlbumsExcludingDismissed(supabase, latestDateRow.feature_date);
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-6 pt-10 pb-24">
      <h1 className="text-3xl font-semibold mb-1">Today&apos;s records</h1>
      <p className="text-sm text-muted-foreground mb-6">{todayHuman}</p>
      <RecordsGrid initialAlbums={todayRows} />
    </div>
  );
}
