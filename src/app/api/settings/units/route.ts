import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuth, requireAdmin } from '@/lib/auth';
import { DEFAULT_INVOICE_UNITS, parseCustomUnits, getMergedUnits } from '@/lib/units';

export async function GET() {
  try {
    const settings = await db.businessSettings.findUnique({
      where: { id: 'default' },
      select: { customUnits: true },
    });
    const customUnits = parseCustomUnits(settings?.customUnits);
    return NextResponse.json({
      success: true,
      data: {
        defaultUnits: [...DEFAULT_INVOICE_UNITS],
        customUnits,
        allUnits: getMergedUnits(customUnits),
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await request.json();
    const rawUnit = String(body?.unit || '').trim();
    if (!rawUnit || rawUnit.length > 32) {
      return NextResponse.json(
        { success: false, error: 'Please provide a valid unit name (1–32 characters).' },
        { status: 400 }
      );
    }

    const settings = await db.businessSettings.findUnique({
      where: { id: 'default' },
      select: { customUnits: true },
    });

    const existing = parseCustomUnits(settings?.customUnits);
    const updatedCustom = parseCustomUnits([...existing, rawUnit]);

    await db.businessSettings.upsert({
      where: { id: 'default' },
      update: { customUnits: JSON.stringify(updatedCustom) },
      create: {
        id: 'default',
        companyName: 'ASHIRWAD TECHNOLOGIES',
        customUnits: JSON.stringify(updatedCustom),
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        unit: rawUnit,
        defaultUnits: [...DEFAULT_INVOICE_UNITS],
        customUnits: updatedCustom,
        allUnits: getMergedUnits(updatedCustom),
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

    const { searchParams } = new URL(request.url);
    const unitToRemove = (searchParams.get('unit') || '').trim();
    if (!unitToRemove) {
      return NextResponse.json({ success: false, error: 'Unit name is required.' }, { status: 400 });
    }

    const settings = await db.businessSettings.findUnique({
      where: { id: 'default' },
      select: { customUnits: true },
    });

    const existing = parseCustomUnits(settings?.customUnits);
    const updatedCustom = existing.filter(
      (u) => u.toLowerCase() !== unitToRemove.toLowerCase()
    );

    await db.businessSettings.upsert({
      where: { id: 'default' },
      update: { customUnits: JSON.stringify(updatedCustom) },
      create: {
        id: 'default',
        companyName: 'ASHIRWAD TECHNOLOGIES',
        customUnits: JSON.stringify(updatedCustom),
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        defaultUnits: [...DEFAULT_INVOICE_UNITS],
        customUnits: updatedCustom,
        allUnits: getMergedUnits(updatedCustom),
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
