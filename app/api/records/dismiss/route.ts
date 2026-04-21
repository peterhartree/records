import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/service';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { artistId } = body;

    if (!artistId || typeof artistId !== 'string') {
      return NextResponse.json(
        { error: 'artistId is required and must be a string' },
        { status: 400 }
      );
    }

    const supabase = createServiceClient();

    const { error } = await supabase
      .from('spotify_artists')
      .update({ dismissed_at: new Date().toISOString() })
      .eq('spotify_id', artistId);

    if (error) {
      console.error('Failed to dismiss artist:', error);
      return NextResponse.json(
        { error: 'Failed to dismiss artist' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('Error dismissing artist:', err);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
