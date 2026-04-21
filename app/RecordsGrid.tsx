'use client';

import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export type Album = {
  feature_date: string;
  spotify_album_id: string;
  artist_spotify_id: string;
  album_name: string;
  artist_name: string;
  spotify_data: {
    images?: { url: string }[];
    external_urls?: { spotify: string };
    release_date?: string;
  };
};

type RecordsGridProps = {
  initialAlbums: Album[];
};

export default function RecordsGrid({ initialAlbums }: RecordsGridProps) {
  const [albums, setAlbums] = useState<Album[]>(initialAlbums);
  const [dismissTarget, setDismissTarget] = useState<Album | null>(null);
  const [isDismissing, setIsDismissing] = useState(false);

  const handleDismiss = async () => {
    if (!dismissTarget) return;

    setIsDismissing(true);
    const artistId = dismissTarget.artist_spotify_id;

    try {
      const response = await fetch('/api/records/dismiss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ artistId }),
      });

      if (response.ok) {
        setAlbums((prev) => prev.filter((a) => a.artist_spotify_id !== artistId));
      } else {
        console.error('Failed to dismiss artist');
      }
    } catch (err) {
      console.error('Error dismissing artist:', err);
    } finally {
      setIsDismissing(false);
      setDismissTarget(null);
    }
  };

  if (albums.length === 0) {
    return <p className="text-muted-foreground">No featured records yet. Check back later.</p>;
  }

  return (
    <>
      <div className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
        {albums.map((row) => {
          const album = row.spotify_data || {};
          const image = album.images?.[0]?.url || '';
          const spotifyUrl = album.external_urls?.spotify || '#';
          const url = spotifyUrl.replace('https://open.spotify.com/', 'spotify://');
          const release = album.release_date || '';

          return (
            <div
              key={`${row.feature_date}-${row.spotify_album_id}`}
              className="group relative rounded-md border hover:shadow-md transition-shadow overflow-hidden bg-background"
            >
              <a href={url} target="_blank" rel="noopener noreferrer">
                {image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={image}
                    alt={row.album_name}
                    className="w-full aspect-square object-cover"
                  />
                )}
                <div className="p-4">
                  <div className="text-lg font-medium">{row.album_name}</div>
                  <div className="text-sm text-muted-foreground">
                    {row.artist_name}
                    {release ? ` • ${release.slice(0, 4)}` : ''}
                  </div>
                </div>
              </a>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDismissTarget(row);
                }}
                className="absolute top-2 right-2 p-2 rounded-full bg-black/50 text-white opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/70"
                aria-label={`Remove ${row.artist_name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>

      <AlertDialog open={!!dismissTarget} onOpenChange={(open) => !open && setDismissTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove artist</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove <strong>{dismissTarget?.artist_name}</strong>? None of
              their albums will be suggested again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDismissing}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDismiss} disabled={isDismissing}>
              {isDismissing ? 'Removing...' : 'Confirm'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
