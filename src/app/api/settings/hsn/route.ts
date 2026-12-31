import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { DEFAULT_HSN_MAPPINGS, parseHsnMappings, parseHsnCodeList } from '@/lib/hsn';

export async function GET() {
  try {
    const settings = await db.businessSettings.findUnique({
      where: { id: 'default' },
      select: { customHsnMappings: true },
    });
    const mappings = parseHsnMappings(settings?.customHsnMappings);
    return NextResponse.json({
      success: true,
      data: {
        mappings,
        defaults: DEFAULT_HSN_MAPPINGS,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const auth = await requireAdmin(request);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await request.json();
    const incoming = Array.isArray(body?.mappings) ? body.mappings : [];

    const cleaned = incoming
      .map((entry: any) => ({
        category: String(entry?.category || '').trim(),
        codes: parseHsnCodeList(entry?.codes ?? entry?.code ?? ''),
      }))
      .filter((entry: any) => entry.category && entry.codes.length > 0);

    await db.businessSettings.upsert({
      where: { id: 'default' },
      update: { customHsnMappings: JSON.stringify(cleaned) },
      create: {
        id: 'default',
        companyName: 'ASHIRWAD TECHNOLOGIES',
        customHsnMappings: JSON.stringify(cleaned),
      },
    });

    const merged = parseHsnMappings(cleaned);
    return NextResponse.json({
      success: true,
      data: {
        mappings: merged,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await requireAdmin(request);
    if (auth.errorResponse) return auth.errorResponse;

    await db.businessSettings.upsert({
      where: { id: 'default' },
      update: { customHsnMappings: null },
      create: {
        id: 'default',
        companyName: 'ASHIRWAD TECHNOLOGIES',
        customHsnMappings: null,
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        mappings: parseHsnMappings(null),
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
