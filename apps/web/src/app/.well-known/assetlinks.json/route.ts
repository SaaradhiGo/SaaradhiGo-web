/** Android Digital Asset Links; the list is built in lib/assetLinks.ts from the server's environment. */
import { NextResponse } from 'next/server';
import { assetLinks } from '@/lib/assetLinks';

export const dynamic = 'force-dynamic';

export async function GET() {
  const links = assetLinks(process.env);
  if (!links.length) return new NextResponse('Not found', { status: 404 });
  return NextResponse.json(links, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
