import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import {
  DEFAULT_2027_SERIES,
  extractYearFromPrefix,
  parseYearlyInvoiceSeries,
  updateSeriesForYear,
} from '@/lib/invoice-numbering';

export async function GET() {
  try {
    let settings = await db.businessSettings.findUnique({ where: { id: 'default' } });
    if (!settings) {
      settings = await db.businessSettings.create({
        data: {
          id: 'default',
          companyName: 'ASHIRWAD TECH',
          tagline: 'Repair | Upgrade | Build | Service',
          address: 'Ashraya 10, GST compound, new ranip, Ahmedabad 382470.',
          phone: '9662278994',
          email: 'rajsoni2962@gmail.com',
          gstin: '',
          state: 'Gujarat',
          stateCode: '24',
          bankName: 'State Bank of India',
          accountNumber: '39485720194',
          ifscCode: 'SBIN0001234',
          upiId: '9662278994@upi',
          invoicePrefix: 'AT/2026/',
          nextInvoiceNumber: 110,
          purchasePrefix: 'PO/2026/',
          nextPurchaseNumber: 201,
          logoUrl: '/brand/logo.png',
          signatureUrl: '/brand/signature.jpeg',
          terms: `* Tested and working perfectly at the time of sale.
* Please inspect the laptop before purchase.
* 6 Months of warranty covers technical issues only and excludes physical or liquid damage.
* Battery backup may vary depending on usage.
* No return or refund after sale unless covered under warranty.
* Thank you for choosing us—we’re always here to help if you need support.`,
          footer: "Thank you for choosing us—we're always here to help if you need support.",
          authorizedSignatory: 'Ashirwad Tech\nRaj Soni\nProprietor',
        },
      });
    }
    const resolvedYearlySeries = parseYearlyInvoiceSeries(
      settings.yearlyInvoiceSeries,
      settings.invoicePrefix,
      settings.nextInvoiceNumber
    );

    return NextResponse.json({
      success: true,
      data: {
        ...settings,
        yearlyInvoiceSeries: JSON.stringify(resolvedYearlySeries),
        yearlyInvoiceSeriesMap: resolvedYearlySeries,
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

    // Load existing settings so updating one year's invoice series never overwrites another year
    const existing = await db.businessSettings.findUnique({ where: { id: 'default' } });
    let mergedSeries = parseYearlyInvoiceSeries(
      existing?.yearlyInvoiceSeries,
      existing?.invoicePrefix,
      existing?.nextInvoiceNumber
    );

    if (body.yearlyInvoiceSeries !== undefined) {
      let rawIncoming: Record<string, any> = {};
      if (typeof body.yearlyInvoiceSeries === 'string') {
        try {
          const parsed = JSON.parse(body.yearlyInvoiceSeries);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            rawIncoming = parsed;
          }
        } catch {}
      } else if (
        body.yearlyInvoiceSeries &&
        typeof body.yearlyInvoiceSeries === 'object' &&
        !Array.isArray(body.yearlyInvoiceSeries)
      ) {
        rawIncoming = body.yearlyInvoiceSeries;
      }

      for (const [yearKey, entry] of Object.entries(rawIncoming)) {
        if (!/^\d{4}$/.test(yearKey) || !entry || typeof entry !== 'object') continue;
        mergedSeries = updateSeriesForYear(mergedSeries, parseInt(yearKey, 10), {
          prefix: typeof (entry as any).prefix === 'string' ? (entry as any).prefix : undefined,
          nextNumber:
            (entry as any).nextNumber !== undefined
              ? parseInt(String((entry as any).nextNumber), 10) || 1
              : undefined,
        });
      }
    } else if (body.invoicePrefix !== undefined || body.nextInvoiceNumber !== undefined) {
      // Legacy caller updating invoicePrefix/nextInvoiceNumber: scope strictly to the prefix's year
      const targetYear =
        extractYearFromPrefix(body.invoicePrefix) ??
        extractYearFromPrefix(existing?.invoicePrefix) ??
        2027;
      mergedSeries = updateSeriesForYear(mergedSeries, targetYear, {
        ...(body.invoicePrefix ? { prefix: String(body.invoicePrefix).trim() } : {}),
        ...(body.nextInvoiceNumber !== undefined
          ? { nextNumber: parseInt(body.nextInvoiceNumber, 10) || 1 }
          : {}),
      });
    }

    const series2027 = mergedSeries['2027'] || DEFAULT_2027_SERIES;
    const serializedYearlySeries = JSON.stringify(mergedSeries);

    const updated = await db.businessSettings.upsert({
      where: { id: 'default' },
      update: {
        ...(body.companyName !== undefined ? { companyName: body.companyName } : {}),
        ...(body.tagline !== undefined ? { tagline: body.tagline } : {}),
        ...(body.address !== undefined ? { address: body.address } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.email !== undefined ? { email: body.email } : {}),
        ...(body.gstin !== undefined
          ? { gstin: body.gstin ? (body.gstin.trim() === 'null' ? '' : body.gstin.trim()) : '' }
          : {}),
        ...(body.state !== undefined ? { state: body.state } : {}),
        ...(body.stateCode !== undefined ? { stateCode: body.stateCode } : {}),
        ...(body.bankName !== undefined ? { bankName: body.bankName } : {}),
        ...(body.accountNumber !== undefined ? { accountNumber: body.accountNumber } : {}),
        ...(body.ifscCode !== undefined ? { ifscCode: body.ifscCode } : {}),
        ...(body.upiId !== undefined ? { upiId: body.upiId } : {}),
        invoicePrefix: series2027.prefix,
        nextInvoiceNumber: series2027.nextNumber,
        yearlyInvoiceSeries: serializedYearlySeries,
        ...(body.purchasePrefix !== undefined ? { purchasePrefix: body.purchasePrefix } : {}),
        ...(body.nextPurchaseNumber !== undefined
          ? { nextPurchaseNumber: parseInt(body.nextPurchaseNumber, 10) || 1 }
          : {}),
        ...(body.terms !== undefined ? { terms: body.terms } : {}),
        ...(body.footer !== undefined ? { footer: body.footer } : {}),
        ...(body.authorizedSignatory !== undefined ? { authorizedSignatory: body.authorizedSignatory } : {}),
        ...(body.logoUrl !== undefined ? { logoUrl: body.logoUrl } : {}),
        ...(body.signatureUrl !== undefined ? { signatureUrl: body.signatureUrl } : {}),
        invoiceDesign: body.invoiceDesign !== undefined ? (typeof body.invoiceDesign === 'object' ? JSON.stringify(body.invoiceDesign) : body.invoiceDesign) : undefined,
        customUnits: body.customUnits !== undefined ? (Array.isArray(body.customUnits) ? JSON.stringify(body.customUnits) : body.customUnits) : undefined,
        customHsnMappings: body.customHsnMappings !== undefined ? (Array.isArray(body.customHsnMappings) ? JSON.stringify(body.customHsnMappings) : body.customHsnMappings) : undefined,
      },
      create: {
        id: 'default',
        companyName: body.companyName || 'ASHIRWAD TECH',
        invoicePrefix: series2027.prefix,
        nextInvoiceNumber: series2027.nextNumber,
        yearlyInvoiceSeries: serializedYearlySeries,
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        ...updated,
        yearlyInvoiceSeries: serializedYearlySeries,
        yearlyInvoiceSeriesMap: mergedSeries,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
