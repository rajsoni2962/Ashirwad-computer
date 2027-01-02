import { jsPDF } from 'jspdf';
import { numberToWords, formatDate, getInvoiceTypeTitle, getInvoiceNumberLabel } from './utils';
import { getInvoiceDesign, resolveShowHsnInInvoice } from './invoice-design';
import { getInvoiceTotalUnitLabel } from './units';
import { sortInvoiceItems } from './invoice-items';

// Refined Navy, Silver, White & Light-Grey Palette for Ashirwad Technologies
export const PDF_COLORS = {
  mainText: [15, 23, 42],         // #0F172A (Deep navy headings & business name)
  accent: [30, 58, 138],          // #1E3A8A (Royal deep navy section titles & Grand Total)
  bodyText: [51, 65, 85],         // #334155 (Slate-700 body text / labels / values)
  secondaryText: [100, 116, 139], // #64748B (Secondary text / muted labels)
  muted: [100, 116, 139],         // #64748B (Muted labels)
  tableHeaderBg: [238, 242, 249], // #EEF2F9 (Subtle navy-tinted table & top banner header)
  sectionBg: [248, 250, 252],     // #F8FAFC (Light-grey / silver-white section box)
  alternateBg: [251, 252, 253],   // #FBFCFD
  tableBorder: [203, 213, 225],   // #CBD5E1 (Crisp silver / light-grey table grid borders)
  thinDivider: [226, 232, 240],   // #E2E8F0 (Silver-grey thin dividers & box borders)
  infoBoxBg: [248, 250, 252],     // #F8FAFC (Clean light-grey information box)
  infoBoxBorder: [203, 213, 225], // #CBD5E1 (Silver information box border)
  received: [5, 150, 105],        // #059669 (Amount received / paid)
  balanceDueRed: [225, 29, 72],   // #E11D48 (Balance due / negative amounts)
  totalRowBg: [241, 245, 249],    // #F1F5F9 (Silver-grey table total row)
  sigAccentLine: [203, 213, 225], // #CBD5E1 (Silver authorized signatory line)
  footerText: [100, 116, 139],    // #64748B (Footer thank-you message)
};

// In-memory cache for fonts and brand assets
let cachedArialRegular: string | null = null;
let cachedArialBold: string | null = null;
let cachedArialItalic: string | null = null;
let cachedArialBoldItalic: string | null = null;
let cachedLogoBase64: string | null = null;
let cachedSignatureBase64: string | null = null;
let cachedPaymentQrBase64: string | null = null;

/**
 * Fast, memory-safe conversion of ArrayBuffer to base64 string in browser environments.
 */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000; // 32KB chunks to avoid call stack or O(N^2) string allocation issues
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize) as unknown as number[]));
  }
  return btoa(chunks.join(''));
}

export function normalizePhoneNumber(rawPhone?: string | null, defaultCountryCode = '91') {
  if (!rawPhone) {
    return { isValid: false, normalized: '', display: '' };
  }

  const cleaned = rawPhone.replace(/\D/g, '');
  if (!cleaned) {
    return { isValid: false, normalized: '', display: '' };
  }

  let normalized = cleaned;
  if (cleaned.length === 10) {
    normalized = `${defaultCountryCode}${cleaned}`;
  } else if (cleaned.length === 11 && cleaned.startsWith('0')) {
    normalized = `${defaultCountryCode}${cleaned.slice(1)}`;
  } else if (cleaned.length === 12 && cleaned.startsWith('91')) {
    normalized = cleaned;
  }

  const isValid = normalized.length >= 10 && normalized.length <= 15;
  let display = `+${normalized}`;
  if (normalized.startsWith('91') && normalized.length === 12) {
    display = `+91 ${normalized.slice(2, 7)} ${normalized.slice(7)}`;
  }

  return { isValid, normalized, display };
}

export function getSanitizedInvoiceFilename(invoiceNumber: string) {
  const sanitized = (invoiceNumber || 'INV').replace(/[^a-zA-Z0-9_-]/g, '-');
  return `Ashirwad_Technologies_${sanitized}.pdf`;
}

/**
 * Resolves per-item manual warranty display state across PDF, preview, print, and WhatsApp exports.
 * - If showWarranty is explicitly false, hides warranty label & text completely.
 * - If showWarranty is explicitly true, displays custom warrantyLabel & warranty text.
 * - Preserves backward compatibility for historical invoices saved before showWarranty existed.
 */
export function resolveItemWarrantyDisplay(item: any): {
  show: boolean;
  label: string;
  text: string;
  formatted: string;
} {
  let snap: any = {};
  if (item?.itemSnapshot) {
    try {
      snap =
        typeof item.itemSnapshot === 'string'
          ? JSON.parse(item.itemSnapshot)
          : item.itemSnapshot;
    } catch {}
  }

  const explicitShow =
    typeof item?.showWarranty === 'boolean'
      ? item.showWarranty
      : typeof snap?.showWarranty === 'boolean'
      ? snap.showWarranty
      : undefined;

  if (explicitShow === false) {
    return { show: false, label: '', text: '', formatted: '' };
  }

  const rawLabel =
    item?.warrantyLabel !== undefined && item?.warrantyLabel !== null
      ? String(item.warrantyLabel)
      : snap?.warrantyLabel !== undefined && snap?.warrantyLabel !== null
      ? String(snap.warrantyLabel)
      : 'Warranty';
  const cleanLabel = rawLabel.replace(/:+$/, '').trim();

  const rawWarranty =
    explicitShow === true
      ? String(item?.warranty ?? snap?.warranty ?? '').trim()
      : String(item?.warranty || snap?.warranty || item?.product?.warranty || '').trim();

  const isBlankWarranty =
    !rawWarranty ||
    rawWarranty === 'null' ||
    rawWarranty === '-' ||
    (explicitShow !== true && (rawWarranty === 'No Warranty' || rawWarranty === 'None'));

  if (isBlankWarranty) {
    return { show: false, label: cleanLabel, text: '', formatted: '' };
  }

  const formatted = cleanLabel ? `${cleanLabel}: ${rawWarranty}` : rawWarranty;
  return { show: true, label: cleanLabel, text: rawWarranty, formatted };
}

/**
 * Checks whether a business GSTIN is genuinely configured and valid
 * (never accepts null, empty, or placeholder '24AANPA0000A1Z5').
 */
export function isValidBusinessGstin(gstin?: string | null): boolean {
  if (!gstin || typeof gstin !== 'string') return false;
  const cleaned = gstin.trim().toUpperCase();
  if (!cleaned || cleaned === 'NULL' || cleaned === 'UNDEFINED' || cleaned === '24AANPA0000A1Z5') {
    return false;
  }
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleaned) || cleaned.length === 15;
}

/**
 * Checks if a historical invoice requires accounting review because it was issued as a
 * GST Tax Invoice or collected GST while the business profile had no valid registered GSTIN.
 */
export function requiresGstAccountingReview(invoice: any, settings?: any): boolean {
  if (!invoice) return false;
  let bizSnapshot: any = {};
  if (invoice.businessSnapshot) {
    try {
      bizSnapshot =
        typeof invoice.businessSnapshot === 'string'
          ? JSON.parse(invoice.businessSnapshot)
          : invoice.businessSnapshot;
    } catch {}
  }
  const effectiveGstin =
    bizSnapshot?.gstin || invoice?.businessProfile?.gstin || settings?.gstin || '';
  const hasRegisteredGstin = isValidBusinessGstin(effectiveGstin);
  const taxCollected =
    (Number(invoice.cgst) || 0) + (Number(invoice.sgst) || 0) + (Number(invoice.igst) || 0);
  const isMarkedTaxInvoice = invoice.invoiceType === 'TAX_INVOICE';

  return !hasRegisteredGstin && (isMarkedTaxInvoice || taxCollected > 0);
}

/**
 * Resolves dynamic category-aware Terms & Conditions and Description & Condition
 * based on the actual items and invoice type.
 * - Never displays laptop terms on CCTV, service, or accessory invoices.
 * - Never displays battery terms on non-battery products.
 * - Eliminates duplicate thank-you lines (since the footer already renders the thank-you message).
 */
export function resolveInvoiceDynamicContent(invoice: any, business: any) {
  const items: any[] = Array.isArray(invoice?.items) ? invoice.items : [];

  let hasLaptop = false;
  let hasCctv = false;
  let hasService = false;
  let hasBattery = false;
  let hasDesktop = false;
  let hasAccessory = false;
  const itemWarranties: string[] = [];

  for (const item of items) {
    let snap: any = {};
    if (item?.itemSnapshot) {
      try {
        snap = typeof item.itemSnapshot === 'string' ? JSON.parse(item.itemSnapshot) : item.itemSnapshot;
      } catch {}
    }

    const text = [
      item?.description,
      item?.productName,
      snap?.productName,
      snap?.description,
      item?.product?.name,
      item?.product?.category,
      item?.product?.description,
    ]
      .filter(Boolean)
      .join(' ');

    const hsn = String(item?.hsn || item?.hsnCode || snap?.hsn || item?.product?.hsn || '').trim();
    const warranty = String(item?.warranty || snap?.warranty || item?.product?.warranty || '').trim();
    if (warranty && warranty !== 'No Warranty' && warranty !== 'None' && warranty !== '-') {
      itemWarranties.push(warranty);
    }

    if (
      /\b(laptop|notebook|macbook|thinkpad|latitude|inspiron|pavilion|elitebook|probook|ideapad|vivobook|zenbook|chromebook|ultrabook|t480|t490|l480|x1\s*carbon)\b/i.test(
        text
      )
    ) {
      hasLaptop = true;
      hasBattery = true;
    }

    if (
      /\b(cctv|camera|cp\s*plus|hikvision|dahua|dvr|nvr|surveillance|night\s*vision|pt\s*camera|bullet\s*camera|dome\s*camera|ip\s*camera|wifi\s*camera)\b/i.test(
        text
      ) ||
      hsn.startsWith('8525')
    ) {
      hasCctv = true;
    }

    if (
      item?.isService ||
      item?.product?.productType === 'SERVICE' ||
      hsn.startsWith('99') ||
      /\b(repair|service|installation|formatting|windows\s*install|motherboard\s*repair|hinge\s*repair|screen\s*replace|labor|diagnostics|troubleshooting|maintenance|amc|remote\s*support|networking\s*setup)\b/i.test(
        text
      )
    ) {
      hasService = true;
    }

    if (/\b(battery|ups|inverter|power\s*bank|cmos\s*battery|laptop\s*battery)\b/i.test(text)) {
      hasBattery = true;
    }

    if (/\b(desktop|custom\s*pc|gaming\s*pc|workstation|all-in-one|aio|tower\s*pc|monitor|cpu\s*cabinet)\b/i.test(text)) {
      hasDesktop = true;
    }

    if (
      /\b(mouse|keyboard|ram|ddr3|ddr4|ddr5|ssd|hdd|hard\s*drive|nvme|pendrive|flash\s*drive|cable|adapter|charger|router|switch|headphone|earphone|speaker|webcam|enclosure|caddy|toner|cartridge|bag)\b/i.test(
        text
      )
    ) {
      hasAccessory = true;
    }
  }

  const primaryWarranty = itemWarranties[0] || '6 Months';
  const isQuotation = invoice?.invoiceType === 'QUOTATION' || invoice?.invoiceType === 'PROFORMA';

  const rawTerms = String(invoice?.terms || business?.terms || '').trim();
  const isDefaultLaptopTerms =
    !rawTerms ||
    /inspect the laptop before purchase/i.test(rawTerms) ||
    /Battery backup may vary depending on usage/i.test(rawTerms);

  let termsList: string[] = [];

  if (isQuotation && isDefaultLaptopTerms) {
    termsList = [
      '* This document is an official price quotation / estimate and not a tax invoice.',
      '* Quoted prices and stock availability are valid for 7 days from the date of issue.',
      '* Applicable warranty terms take effect upon final billing and product delivery.',
      '* Confirmed orders require agreed payment prior to dispatch or installation.',
    ];
  } else if (isDefaultLaptopTerms) {
    if (hasCctv && !hasLaptop) {
      termsList = [
        '* Tested and verified in working condition at the time of sale.',
        '* Please inspect the camera/surveillance equipment and verify model specifications before purchase.',
        `* ${primaryWarranty} warranty covers manufacturing or technical defects only and excludes physical, water, surge, or lightning damage.`,
        '* Power adapters, cables, and mounting accessories are not covered under camera warranty unless specified.',
        '* No return or refund after sale unless covered under applicable warranty.',
      ];
    } else if (hasService && !hasLaptop && !hasCctv && !hasDesktop && !hasAccessory) {
      termsList = [
        '* Repair and technical service work has been tested and verified at the time of delivery.',
        '* Service warranty (where specified) applies strictly to the specific component repaired or replaced.',
        '* Physical damage, liquid damage, power surge, or software corruption is excluded from warranty.',
        '* Customers are advised to maintain data backups; the business is not liable for data loss during service.',
        '* Charges for completed diagnostics, software installation, or service labor are non-refundable.',
      ];
    } else if (!hasLaptop && (hasAccessory || hasDesktop)) {
      termsList = [
        '* Tested and verified in working condition at the time of sale.',
        '* Please inspect the hardware/accessory and verify compatibility before purchase.',
        `* ${primaryWarranty} warranty covers technical manufacturing defects only and excludes physical, burn, surge, or liquid damage.`,
        ...(hasBattery ? ['* Battery backup depends on load and usage conditions.'] : []),
        '* No return or refund after sale unless covered under applicable warranty.',
      ];
    } else {
      // Laptop sale (or general hardware with laptop)
      termsList = [
        '* Tested and working perfectly at the time of sale.',
        '* Please inspect the laptop and verify specifications before purchase.',
        `* ${primaryWarranty} of warranty covers technical issues only and excludes physical or liquid damage.`,
        '* Battery backup may vary depending on usage.',
        '* No return or refund after sale unless covered under warranty.',
      ];
    }
  } else {
    // Custom terms provided — sanitize against category mismatches and duplicate thank-you lines
    termsList = rawTerms
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((line) => {
        if (!hasLaptop && /inspect the laptop/i.test(line)) {
          return '* Please inspect the product and verify specifications before purchase.';
        }
        return line;
      })
      .filter((line) => {
        if (!hasLaptop && !hasBattery && /battery\s*backup/i.test(line)) {
          return false;
        }
        // Avoid duplicating the footer thank-you message
        if (/thank\s+you\s+for\s+choosing\s+us/i.test(line)) {
          return false;
        }
        return true;
      });
  }

  // Final pass to guarantee no duplicate thank-you line in termsList
  termsList = termsList.filter((line) => !/thank\s+you\s+for\s+choosing\s+us/i.test(line));

  // Resolve Description & Condition note
  const legacyDefaultNote =
    'Professionally refurbished, fully tested, and ready to use. Clean, reliable, and backed by quality service.';
  const rawNote = invoice?.notes !== undefined && invoice?.notes !== null ? String(invoice.notes).trim() : '';
  const isLegacyDefaultNote = !rawNote || rawNote === legacyDefaultNote;

  let descriptionNote = rawNote;
  if (isLegacyDefaultNote) {
    if (hasCctv && !hasLaptop) {
      descriptionNote =
        'Tested and verified security & surveillance equipment. Reliable performance backed by quality technical support.';
    } else if (hasService && !hasLaptop && !hasCctv && !hasDesktop && !hasAccessory) {
      descriptionNote =
        'Professional diagnostics, repair, and technical service completed and verified by qualified technicians.';
    } else if (!hasLaptop && (hasAccessory || hasDesktop)) {
      descriptionNote =
        'Quality IT hardware and accessories, tested and verified in working condition at the time of sale.';
    } else {
      descriptionNote = legacyDefaultNote;
    }
  }

  const footerMessage =
    business?.footer || "Thank you for choosing us—we're always here to help if you need support.";

  return {
    termsList,
    descriptionNote,
    footerMessage,
    categories: { hasLaptop, hasCctv, hasService, hasBattery, hasDesktop, hasAccessory },
  };
}

/**
 * Formats a currency amount into standard Indian numbering system with Rupee symbol (₹).
 * e.g., 2200 -> ₹2,200.00 | 123456.78 -> ₹1,23,456.78
 */
export function formatPdfCurrency(amount: number | null | undefined, symbol = '₹'): string {
  if (amount === null || amount === undefined || isNaN(amount)) return `${symbol}0.00`;
  const num = Math.abs(Number(amount));
  const sign = amount < 0 ? '-' : '';
  const parts = num.toFixed(2).split('.');
  const intPart = parts[0];
  const decPart = parts[1];

  let lastThree = intPart.substring(intPart.length - 3);
  const otherNumbers = intPart.substring(0, intPart.length - 3);
  if (otherNumbers !== '') {
    lastThree = ',' + lastThree;
  }
  const formattedInt = otherNumbers.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + lastThree;
  return `${sign}${symbol}${formattedInt}.${decPart}`;
}

export interface InvoicePdfOptions {
  logoBase64?: string;
  signatureBase64?: string;
  qrBase64?: string;
  design?: any;
  showHsn?: boolean;
  doc?: jsPDF;
  baseUrl?: string;
  fonts?: {
    regular?: string;
    bold?: string;
    italic?: string;
    boldItalic?: string;
  };
}

/**
 * Embeds TrueType Arial font for 100% vector typography and native Indian Rupee symbol (₹) support.
 * Runs seamlessly in both Node.js (server / Vercel) and modern browser environments.
 */
async function loadAndSetupFonts(doc: jsPDF, options: InvoicePdfOptions = {}): Promise<string> {
  try {
    if (options.fonts?.regular) cachedArialRegular = options.fonts.regular;
    if (options.fonts?.bold) cachedArialBold = options.fonts.bold;
    if (options.fonts?.italic) cachedArialItalic = options.fonts.italic;
    if (options.fonts?.boldItalic) cachedArialBoldItalic = options.fonts.boldItalic;

    if (typeof window === 'undefined') {
      // Node.js Server Environment
      try {
        const fs = eval('require')('fs');
        const path = eval('require')('path');
        const fontsDir = path.join(process.cwd(), 'public', 'fonts');

        if (!cachedArialRegular && fs.existsSync(path.join(fontsDir, 'arial.ttf'))) {
          cachedArialRegular = fs.readFileSync(path.join(fontsDir, 'arial.ttf')).toString('base64');
        }
        if (!cachedArialBold && fs.existsSync(path.join(fontsDir, 'arialbd.ttf'))) {
          cachedArialBold = fs.readFileSync(path.join(fontsDir, 'arialbd.ttf')).toString('base64');
        }
        if (!cachedArialItalic && fs.existsSync(path.join(fontsDir, 'ariali.ttf'))) {
          cachedArialItalic = fs.readFileSync(path.join(fontsDir, 'ariali.ttf')).toString('base64');
        }
        if (!cachedArialBoldItalic && fs.existsSync(path.join(fontsDir, 'arialbi.ttf'))) {
          cachedArialBoldItalic = fs.readFileSync(path.join(fontsDir, 'arialbi.ttf')).toString('base64');
        }
      } catch {}

      // Serverless CDN fallback if local fs did not have the font files bundled
      if ((!cachedArialRegular || !cachedArialBold) && options.baseUrl) {
        const fetchFontB64 = async (file: string) => {
          try {
            const res = await fetch(`${options.baseUrl}/fonts/${file}`, { cache: 'force-cache' });
            if (res.ok) {
              const ab = await res.arrayBuffer();
              return Buffer.from(ab).toString('base64');
            }
          } catch {}
          return null;
        };
        const [reg, bold, ital, bi] = await Promise.all([
          cachedArialRegular ? Promise.resolve(cachedArialRegular) : fetchFontB64('arial.ttf'),
          cachedArialBold ? Promise.resolve(cachedArialBold) : fetchFontB64('arialbd.ttf'),
          cachedArialItalic ? Promise.resolve(cachedArialItalic) : fetchFontB64('ariali.ttf'),
          cachedArialBoldItalic ? Promise.resolve(cachedArialBoldItalic) : fetchFontB64('arialbi.ttf'),
        ]);
        if (reg) cachedArialRegular = reg;
        if (bold) cachedArialBold = bold;
        if (ital) cachedArialItalic = ital;
        if (bi) cachedArialBoldItalic = bi;
      }
    } else {
      // Browser Environment: fetch fonts concurrently if not already cached
      const fetchBrowserFont = async (url: string): Promise<string | null> => {
        try {
          const res = await fetch(url, { cache: 'force-cache' });
          if (res.ok) {
            const buf = await res.arrayBuffer();
            return arrayBufferToBase64(buf);
          }
        } catch {}
        return null;
      };

      const [reg, bold, ital, bi] = await Promise.all([
        cachedArialRegular ? Promise.resolve(cachedArialRegular) : fetchBrowserFont('/fonts/arial.ttf'),
        cachedArialBold ? Promise.resolve(cachedArialBold) : fetchBrowserFont('/fonts/arialbd.ttf'),
        cachedArialItalic ? Promise.resolve(cachedArialItalic) : fetchBrowserFont('/fonts/ariali.ttf'),
        cachedArialBoldItalic ? Promise.resolve(cachedArialBoldItalic) : fetchBrowserFont('/fonts/arialbi.ttf'),
      ]);

      if (reg) cachedArialRegular = reg;
      if (bold) cachedArialBold = bold;
      if (ital) cachedArialItalic = ital;
      if (bi) cachedArialBoldItalic = bi;
    }

    if (cachedArialRegular) {
      doc.addFileToVFS('arial.ttf', cachedArialRegular);
      doc.addFont('arial.ttf', 'Arial', 'normal');
    }
    if (cachedArialBold) {
      doc.addFileToVFS('arialbd.ttf', cachedArialBold);
      doc.addFont('arialbd.ttf', 'Arial', 'bold');
    } else if (cachedArialRegular) {
      doc.addFont('arial.ttf', 'Arial', 'bold');
    }
    if (cachedArialItalic) {
      doc.addFileToVFS('ariali.ttf', cachedArialItalic);
      doc.addFont('ariali.ttf', 'Arial', 'italic');
    } else if (cachedArialRegular) {
      doc.addFont('arial.ttf', 'Arial', 'italic');
    }
    if (cachedArialBoldItalic) {
      doc.addFileToVFS('arialbi.ttf', cachedArialBoldItalic);
      doc.addFont('arialbi.ttf', 'Arial', 'bolditalic');
    } else if (cachedArialItalic) {
      doc.addFont('ariali.ttf', 'Arial', 'bolditalic');
    } else if (cachedArialBold) {
      doc.addFont('arialbd.ttf', 'Arial', 'bolditalic');
    }

    if (cachedArialRegular) {
      doc.setFont('Arial', 'normal');
      return 'Arial';
    }
  } catch (err) {
    console.warn('Font loading encountered an issue:', err);
  }

  doc.setFont('helvetica', 'normal');
  return 'helvetica';
}

/**
 * Loads default brand assets (Original AT Logo, Signature & Official Payment QR) from disk or public web URL.
 */
async function loadBrandAssets(options: InvoicePdfOptions = {}) {
  let logoBase64 = options.logoBase64 || cachedLogoBase64 || undefined;
  let signatureBase64 = options.signatureBase64 || cachedSignatureBase64 || undefined;
  let paymentQrBase64 = options.qrBase64 || cachedPaymentQrBase64 || undefined;

  if (typeof window === 'undefined') {
    try {
      const fs = eval('require')('fs');
      const path = eval('require')('path');

      if (!logoBase64) {
        const pngPath = path.join(process.cwd(), 'public', 'brand', 'logo.png');
        const jpegPath = path.join(process.cwd(), 'public', 'brand', 'logo.jpeg');
        const logoPath = fs.existsSync(pngPath) ? pngPath : jpegPath;
        if (fs.existsSync(logoPath)) {
          const buf = fs.readFileSync(logoPath);
          const isPng = logoPath.endsWith('.png');
          logoBase64 = `data:image/${isPng ? 'png' : 'jpeg'};base64,${buf.toString('base64')}`;
          cachedLogoBase64 = logoBase64;
        }
      }

      if (!signatureBase64) {
        const sigPath = path.join(process.cwd(), 'public', 'brand', 'signature.jpeg');
        if (fs.existsSync(sigPath)) {
          const buf = fs.readFileSync(sigPath);
          signatureBase64 = `data:image/jpeg;base64,${buf.toString('base64')}`;
          cachedSignatureBase64 = signatureBase64;
        }
      }

      if (!paymentQrBase64) {
        const qrPath = path.join(process.cwd(), 'public', 'brand', 'payment-qr.png');
        if (fs.existsSync(qrPath)) {
          const buf = fs.readFileSync(qrPath);
          paymentQrBase64 = `data:image/png;base64,${buf.toString('base64')}`;
          cachedPaymentQrBase64 = paymentQrBase64;
        }
      }
    } catch {}

    // Serverless CDN fallback if assets were not on local disk
    if ((!logoBase64 || !signatureBase64 || !paymentQrBase64) && options.baseUrl) {
      if (!logoBase64) {
        try {
          const res = await fetch(`${options.baseUrl}/brand/logo.png`, { cache: 'force-cache' });
          if (res.ok) {
            const ab = await res.arrayBuffer();
            logoBase64 = `data:image/png;base64,${Buffer.from(ab).toString('base64')}`;
            cachedLogoBase64 = logoBase64;
          }
        } catch {}
      }
      if (!signatureBase64) {
        try {
          const res = await fetch(`${options.baseUrl}/brand/signature.jpeg`, { cache: 'force-cache' });
          if (res.ok) {
            const ab = await res.arrayBuffer();
            signatureBase64 = `data:image/jpeg;base64,${Buffer.from(ab).toString('base64')}`;
            cachedSignatureBase64 = signatureBase64;
          }
        } catch {}
      }
      if (!paymentQrBase64) {
        try {
          const res = await fetch(`${options.baseUrl}/brand/payment-qr.png`, { cache: 'force-cache' });
          if (res.ok) {
            const ab = await res.arrayBuffer();
            paymentQrBase64 = `data:image/png;base64,${Buffer.from(ab).toString('base64')}`;
            cachedPaymentQrBase64 = paymentQrBase64;
          }
        } catch {}
      }
    }
  } else {
    if (!logoBase64) {
      try {
        const res = await fetch('/brand/logo.png').catch(() => fetch('/brand/logo.jpeg'));
        if (res && res.ok) {
          const buf = await res.arrayBuffer();
          logoBase64 = `data:image/png;base64,${arrayBufferToBase64(buf)}`;
          cachedLogoBase64 = logoBase64;
        }
      } catch {}
    }

    if (!signatureBase64) {
      try {
        const res = await fetch('/brand/signature.jpeg');
        if (res && res.ok) {
          const buf = await res.arrayBuffer();
          signatureBase64 = `data:image/jpeg;base64,${arrayBufferToBase64(buf)}`;
          cachedSignatureBase64 = signatureBase64;
        }
      } catch {}
    }

    if (!paymentQrBase64) {
      try {
        const res = await fetch('/brand/payment-qr.png');
        if (res && res.ok) {
          const buf = await res.arrayBuffer();
          paymentQrBase64 = `data:image/png;base64,${arrayBufferToBase64(buf)}`;
          cachedPaymentQrBase64 = paymentQrBase64;
        }
      } catch {}
    }
  }

  return { logoBase64, signatureBase64, paymentQrBase64 };
}

/**
 * MASTER INVOICE PDF GENERATOR
 * Generates a crisp, vector-rendered A4 portrait invoice PDF with embedded Unicode Arial fonts,
 * reliable Indian Rupee (₹) formatting, navy/silver/white theme, and category-aware terms.
 */
export async function generateInvoicePdf(
  invoice: any,
  settings: any = {},
  options: InvoicePdfOptions = {}
): Promise<{ doc: jsPDF; blob: Blob; file: File; filename: string; arrayBuffer: ArrayBuffer }> {
  // 1. Initialize A4 PDF in points (595.28 × 841.89 pt)
  const doc =
    options.doc ||
    new jsPDF({
      orientation: 'portrait',
      unit: 'pt',
      format: 'a4',
      compress: true,
    });

  const filename = getSanitizedInvoiceFilename(invoice?.invoiceNumber || 'INVOICE');

  // Load TrueType Unicode fonts and brand assets
  const [fontFamily, { logoBase64, signatureBase64, paymentQrBase64 }] = await Promise.all([
    loadAndSetupFonts(doc, options),
    loadBrandAssets(options),
  ]);

  // Currency symbol safeguard: if Arial is embedded, use native Unicode ₹; otherwise 'Rs. ' so it never corrupts
  const currencySymbol = fontFamily === 'Arial' ? '₹' : 'Rs. ';
  const fmtMoney = (val: number | null | undefined) => formatPdfCurrency(val, currencySymbol);

  let qrBase64 = options.qrBase64 || paymentQrBase64;

  // 2. Reconstruct Business Snapshot (prioritizing saved immutable snapshot over live settings)
  let bizSnapshot: any = {};
  if (invoice?.businessSnapshot) {
    try {
      bizSnapshot =
        typeof invoice.businessSnapshot === 'string'
          ? JSON.parse(invoice.businessSnapshot)
          : invoice.businessSnapshot;
    } catch {}
  }

  const design = getInvoiceDesign(
    options?.design ||
      bizSnapshot?.invoiceDesign ||
      invoice?.businessProfile?.invoiceDesign ||
      settings?.invoiceDesign
  );

  const showHsnColumn = resolveShowHsnInInvoice(
    invoice,
    design,
    typeof options?.showHsn === 'boolean'
      ? options.showHsn
      : typeof options?.design?.showHsnColumn === 'boolean'
      ? options.design.showHsnColumn
      : undefined
  );

  const rawTagline = (bizSnapshot.tagline || settings?.tagline || 'Beyond Tech Limits')
    .replace(/\.{2,}$/, '')
    .replace(/\s*\.\.\.\s*$/, '')
    .trim();

  const business = {
    companyName: bizSnapshot.companyName || settings?.companyName || 'ASHIRWAD TECHNOLOGIES',
    tagline: rawTagline,
    address:
      bizSnapshot.address ||
      settings?.address ||
      'A/1, 902, Ashraya 10, GST compound, New Ranip, Ahmedabad 382470.',
    phone: bizSnapshot.phone || settings?.phone || '9662278994',
    email: bizSnapshot.email || settings?.email || 'rajsoni2962@gmail.com',
    gstin:
      bizSnapshot.gstin && bizSnapshot.gstin !== 'null'
        ? bizSnapshot.gstin
        : settings?.gstin && settings?.gstin !== 'null'
        ? settings.gstin
        : '',
    state: bizSnapshot.state || settings?.state || 'Gujarat',
    stateCode: bizSnapshot.stateCode || settings?.stateCode || '24',
    bankName: bizSnapshot.bankName || settings?.bankName || 'Kotak Mahindra Bank',
    accountNumber: bizSnapshot.accountNumber || settings?.accountNumber || '5947557983',
    ifscCode: bizSnapshot.ifscCode || settings?.ifscCode || 'KKBK0000879',
    upiId: bizSnapshot.upiId || settings?.upiId || 'rajsoni2962-2@okaxis',
    terms: invoice?.terms || bizSnapshot.terms || settings?.terms || '',
    authorizedSignatory:
      bizSnapshot.authorizedSignatory ||
      settings?.authorizedSignatory ||
      'For: ASHIRWAD TECHNOLOGIES\nAuthorized Signatory',
    footer:
      bizSnapshot.footer ||
      settings?.footer ||
      "Thank you for choosing us—we're always here to help if you need support.",
  };

  // Resolve dynamic category-aware terms, condition description, and deduplicated footer
  const dynamicContent = resolveInvoiceDynamicContent(invoice, business);

  // 3. Reconstruct Customer Snapshot
  let custSnapshot: any = null;
  if (invoice?.customerSnapshot) {
    try {
      custSnapshot =
        typeof invoice.customerSnapshot === 'string'
          ? JSON.parse(invoice.customerSnapshot)
          : invoice.customerSnapshot;
    } catch {}
  }
  const customer = custSnapshot || invoice?.customer || {};

  const grandTotal = Number(invoice?.grandTotal) || 0;
  const paidAmount =
    Number(
      invoice?.paidAmount !== undefined
        ? invoice.paidAmount
        : invoice?.payments?.reduce((s: number, p: any) => s + (p.amount || 0), 0)
    ) || 0;
  const balanceDue =
    invoice?.balanceDue !== undefined
      ? Number(invoice.balanceDue)
      : Math.max(0, grandTotal - paidAmount);

  // Auto-resolve UPI QR Code if not provided
  if (!qrBase64 && business.upiId) {
    try {
      const upiLink = `upi://pay?pa=${encodeURIComponent(business.upiId)}&pn=${encodeURIComponent(
        business.companyName
      )}&am=${encodeURIComponent(grandTotal)}&cu=INR&tn=${encodeURIComponent(
        `Inv ${invoice?.invoiceNumber || ''}`
      )}`;
      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(
        upiLink
      )}`;
      const qrRes = await fetch(qrUrl, { cache: 'force-cache' });
      if (qrRes && qrRes.ok) {
        if (typeof window !== 'undefined') {
          const buf = await qrRes.arrayBuffer();
          qrBase64 = `data:image/png;base64,${arrayBufferToBase64(buf)}`;
        } else {
          const arrayBuf = await qrRes.arrayBuffer();
          qrBase64 = `data:image/png;base64,${Buffer.from(arrayBuf).toString('base64')}`;
        }
      }
    } catch {}
  }

  // --- Coordinate Layout (Exact Compact A4 Portrait: 595.28 × 841.89 pt / 210 × 297 mm) ---
  const PAGE_WIDTH = 595.28;
  const PAGE_HEIGHT = 841.89;
  const CONTENT_LEFT = 26.0;
  const CONTENT_WIDTH = 543.28;
  const CONTENT_RIGHT = CONTENT_LEFT + CONTENT_WIDTH; // 569.28
  const PAGE_BOTTOM_SAFE = 822.0;

  // 1. TOP BANNER: Compact Invoice Type Title
  const titleY = 20.0;
  const titleH = 22.0;
  doc.setFillColor(
    PDF_COLORS.tableHeaderBg[0],
    PDF_COLORS.tableHeaderBg[1],
    PDF_COLORS.tableHeaderBg[2]
  );
  doc.roundedRect(CONTENT_LEFT, titleY, CONTENT_WIDTH, titleH, 4, 4, 'F');

  const invoiceTitle = getInvoiceTypeTitle(invoice?.invoiceType);
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(PDF_COLORS.accent[0], PDF_COLORS.accent[1], PDF_COLORS.accent[2]);
  doc.text(invoiceTitle, PAGE_WIDTH / 2, titleY + 14.0, { align: 'center' });

  // 2. BUSINESS HEADER (Compact, balanced proportions matching reference design)
  // Original AT Logo Box (Left: x=26, y=49, 64x64 pt, preserving exact original logo aspect ratio)
  const logoBoxX = CONTENT_LEFT;
  const logoBoxY = 49.0;
  const logoBoxSize = 64.0;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(
    PDF_COLORS.tableBorder[0],
    PDF_COLORS.tableBorder[1],
    PDF_COLORS.tableBorder[2]
  );
  doc.setLineWidth(0.8);
  doc.roundedRect(logoBoxX, logoBoxY, logoBoxSize, logoBoxSize, 10, 10, 'FD');

  if (logoBase64) {
    try {
      const isPng = logoBase64.includes('image/png') || logoBase64.startsWith('iVBORw0KGgo');
      const format = isPng ? 'PNG' : 'JPEG';
      const imgData = logoBase64.startsWith('data:')
        ? logoBase64
        : `data:image/${isPng ? 'png' : 'jpeg'};base64,${logoBase64}`;
      let imgW = 54;
      let imgH = 54;
      try {
        const props = doc.getImageProperties(imgData);
        if (props.width && props.height) {
          const aspect = props.width / props.height;
          const maxDim = 54;
          if (aspect >= 1) {
            imgW = maxDim;
            imgH = maxDim / aspect;
          } else {
            imgH = maxDim;
            imgW = maxDim * aspect;
          }
        }
      } catch {}
      const imgX = logoBoxX + (logoBoxSize - imgW) / 2;
      const imgY = logoBoxY + (logoBoxSize - imgH) / 2;
      doc.addImage(imgData, format, imgX, imgY, imgW, imgH);
    } catch {}
  }

  // Business Identity Block (Right-Aligned at CONTENT_RIGHT)
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(15.5);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  doc.text(business.companyName, CONTENT_RIGHT, 65.0, { align: 'right' });

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(PDF_COLORS.accent[0], PDF_COLORS.accent[1], PDF_COLORS.accent[2]);
  doc.text(business.tagline.toUpperCase(), CONTENT_RIGHT, 76.5, { align: 'right' });

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
  doc.text(business.address, CONTENT_RIGHT, 88.0, { align: 'right' });

  // Contact line: "Phone no.: 9662278994  •  Email: rajsoni2962@gmail.com"
  const contactY = 99.0;
  const emailPart = business.email;
  const emailLabel = '  •  Email: ';
  const phonePart = business.phone;
  const phoneLabel = 'Phone no.: ';

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  const emailW = doc.getTextWidth(emailPart);
  doc.text(emailPart, CONTENT_RIGHT, contactY, { align: 'right' });

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
  const emailLabelW = doc.getTextWidth(emailLabel);
  doc.text(emailLabel, CONTENT_RIGHT - emailW, contactY, { align: 'right' });

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  const phoneW = doc.getTextWidth(phonePart);
  doc.text(phonePart, CONTENT_RIGHT - emailW - emailLabelW, contactY, { align: 'right' });

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
  doc.text(phoneLabel, CONTENT_RIGHT - emailW - emailLabelW - phoneW, contactY, { align: 'right' });

  // Business GSTIN line (never fabricated; only shown when genuinely registered)
  let headerBottomY = 119.5;
  if (isValidBusinessGstin(business.gstin)) {
    const gstinY = 110.0;
    const gstinPart = business.gstin.trim();
    const gstinLabel = 'GSTIN: ';
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
    const gstinW = doc.getTextWidth(gstinPart);
    doc.text(gstinPart, CONTENT_RIGHT, gstinY, { align: 'right' });

    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
    doc.text(gstinLabel, CONTENT_RIGHT - gstinW, gstinY, { align: 'right' });
    headerBottomY = 121.0;
  }

  // Header Divider
  doc.setDrawColor(
    PDF_COLORS.thinDivider[0],
    PDF_COLORS.thinDivider[1],
    PDF_COLORS.thinDivider[2]
  );
  doc.setLineWidth(0.7);
  doc.line(CONTENT_LEFT, headerBottomY, CONTENT_RIGHT, headerBottomY);

  // 3. CUSTOMER AND INVOICE INFORMATION SECTION (Compact & dynamically sized)
  const partyY = headerBottomY + 5.0;
  const splitX = 290.0;

  // Left Column: BILLED TO (hiding empty optional fields cleanly)
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.accent[0], PDF_COLORS.accent[1], PDF_COLORS.accent[2]);
  doc.text('BILLED TO', CONTENT_LEFT, partyY + 9.0);

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(10.0);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  doc.text(customer.name || 'Walk-in Customer', CONTENT_LEFT, partyY + 21.5);

  let custCursorY = partyY + 32.5;

  const custPhone = String(customer.phone || '').trim();
  if (custPhone && custPhone !== '-' && custPhone !== 'null') {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(PDF_COLORS.muted[0], PDF_COLORS.muted[1], PDF_COLORS.muted[2]);
    doc.text('Contact No.: ', CONTENT_LEFT, custCursorY);
    const contactLabelW = doc.getTextWidth('Contact No.: ');
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
    doc.text(custPhone, CONTENT_LEFT + contactLabelW, custCursorY);
    custCursorY += 10.5;
  }

  const custAddr = String(customer.address || '').trim();
  if (custAddr && custAddr !== '-' && custAddr !== 'null') {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
    const addrLines = doc.splitTextToSize(`Address: ${custAddr}`, 250);
    doc.text(addrLines[0], CONTENT_LEFT, custCursorY);
    custCursorY += 10.5;
    if (addrLines.length > 1) {
      doc.text(addrLines.slice(1).join(' '), CONTENT_LEFT, custCursorY);
      custCursorY += 10.5;
    }
  }

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
  const stateStr = customer.state
    ? `State: ${customer.state}${customer.stateCode ? ` (Code: ${customer.stateCode})` : ''}`
    : 'State: Gujarat (Code: 24)';
  doc.text(stateStr, CONTENT_LEFT, custCursorY);
  custCursorY += 10.5;

  // Customer GSTIN line (preserved for registered buyers; hidden when unset/blank)
  const rawCustGstin = String(customer.gstin || '').trim();
  if (rawCustGstin && rawCustGstin !== 'null' && rawCustGstin !== '-') {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(PDF_COLORS.muted[0], PDF_COLORS.muted[1], PDF_COLORS.muted[2]);
    doc.text('GSTIN: ', CONTENT_LEFT, custCursorY);
    const custGstinLabelW = doc.getTextWidth('GSTIN: ');
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
    doc.text(rawCustGstin, CONTENT_LEFT + custGstinLabelW, custCursorY);
    custCursorY += 10.5;
  }

  // Right Column: INVOICE DETAILS (Right-aligned at CONTENT_RIGHT)
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.accent[0], PDF_COLORS.accent[1], PDF_COLORS.accent[2]);
  doc.text('INVOICE DETAILS', CONTENT_RIGHT, partyY + 9.0, { align: 'right' });

  // Invoice No. / Doc No.
  const invTypeLabel = `${getInvoiceNumberLabel(invoice?.invoiceType).replace(/:+$/, '')}: `;
  const invNum = invoice?.invoiceNumber || '-';
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  const invNumW = doc.getTextWidth(invNum);
  doc.text(invNum, CONTENT_RIGHT, partyY + 21.5, { align: 'right' });
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.muted[0], PDF_COLORS.muted[1], PDF_COLORS.muted[2]);
  doc.text(invTypeLabel, CONTENT_RIGHT - invNumW, partyY + 21.5, { align: 'right' });

  // Date
  const dateStr = formatDate(invoice?.date);
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  const dateW = doc.getTextWidth(dateStr);
  doc.text(dateStr, CONTENT_RIGHT, partyY + 32.5, { align: 'right' });
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.muted[0], PDF_COLORS.muted[1], PDF_COLORS.muted[2]);
  doc.text('Date: ', CONTENT_RIGHT - dateW, partyY + 32.5, { align: 'right' });

  // Payment Mode
  const modeStr = invoice?.paymentMode || 'Cash';
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  const modeW = doc.getTextWidth(modeStr);
  doc.text(modeStr, CONTENT_RIGHT, partyY + 43.5, { align: 'right' });
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.muted[0], PDF_COLORS.muted[1], PDF_COLORS.muted[2]);
  doc.text('Payment Mode: ', CONTENT_RIGHT - modeW, partyY + 43.5, { align: 'right' });

  let metaCursorY = partyY + 54.0;
  // Due Date (optional)
  if (invoice?.dueDate) {
    const dueStr = formatDate(invoice.dueDate);
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
    const dueW = doc.getTextWidth(dueStr);
    doc.text(dueStr, CONTENT_RIGHT, partyY + 54.5, { align: 'right' });
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(PDF_COLORS.muted[0], PDF_COLORS.muted[1], PDF_COLORS.muted[2]);
    doc.text('Due Date: ', CONTENT_RIGHT - dueW, partyY + 54.5, { align: 'right' });
    metaCursorY = partyY + 65.0;
  }

  const partyBottomY = Math.max(custCursorY, metaCursorY) + 2.0;

  // Vertical Divider sized cleanly to Party section
  doc.setDrawColor(
    PDF_COLORS.thinDivider[0],
    PDF_COLORS.thinDivider[1],
    PDF_COLORS.thinDivider[2]
  );
  doc.setLineWidth(0.7);
  doc.line(splitX, partyY + 3.0, splitX, partyBottomY - 5.0);

  // Divider below Party Details
  doc.setDrawColor(
    PDF_COLORS.thinDivider[0],
    PDF_COLORS.thinDivider[1],
    PDF_COLORS.thinDivider[2]
  );
  doc.setLineWidth(0.7);
  doc.line(CONTENT_LEFT, partyBottomY, CONTENT_RIGHT, partyBottomY);

  // 4. ITEM TABLE (Adaptive compact density so 1–14+ items fit comfortably on ONE A4 portrait page)
  const items = sortInvoiceItems(invoice?.items || []);
  const itemCount = items.length;
  const isUltraDense = itemCount >= 13;
  const isDense = itemCount >= 9 && itemCount < 13;

  const headerH = isUltraDense ? 19.0 : isDense ? 20.5 : 23.0;
  const minRowH = isUltraDense ? 16.5 : isDense ? 18.5 : 22.0;
  const descFontSize = isUltraDense ? 7.2 : isDense ? 7.6 : 8.2;
  const extraFontSize = isUltraDense ? 6.1 : isDense ? 6.4 : 6.8;
  const cellFontSize = isUltraDense ? 7.0 : isDense ? 7.4 : 7.8;
  const amtFontSize = isUltraDense ? 7.2 : isDense ? 7.6 : 8.2;
  const lineStep = isUltraDense ? 9.0 : isDense ? 9.6 : 10.2;
  const extraLineStep = isUltraDense ? 7.8 : isDense ? 8.2 : 8.8;
  const firstLineBaseline = isUltraDense ? 11.2 : isDense ? 12.2 : 13.8;
  const totalRowH = isUltraDense ? 18.5 : isDense ? 20.0 : 21.5;

  let tableY = partyBottomY + 8.0;
  // Dynamically builds columns so hiding HSN removes the column completely and
  // redistributes its 49pt width cleanly across Description, Qty, and Unit (exact 543.28pt total).
  const colDef = showHsnColumn
    ? [
        { id: 'num', label: '#', w: 24.0, align: 'center' },
        { id: 'desc', label: 'ITEM NAME & SPECIFICATIONS', w: 226.78, align: 'left' },
        { id: 'hsn', label: 'HSN', w: 49.0, align: 'center' },
        { id: 'qty', label: 'QTY', w: 38.0, align: 'center' },
        { id: 'unit', label: 'UNIT', w: 48.0, align: 'center' },
        { id: 'rate', label: 'PRICE /\nUNIT', w: 76.0, align: 'right' },
        { id: 'amount', label: 'AMOUNT', w: 81.5, align: 'right' },
      ]
    : [
        { id: 'num', label: '#', w: 24.0, align: 'center' },
        { id: 'desc', label: 'ITEM NAME & SPECIFICATIONS', w: 265.78, align: 'left' },
        { id: 'qty', label: 'QTY', w: 42.0, align: 'center' },
        { id: 'unit', label: 'UNIT', w: 54.0, align: 'center' },
        { id: 'rate', label: 'PRICE /\nUNIT', w: 76.0, align: 'right' },
        { id: 'amount', label: 'AMOUNT', w: 81.5, align: 'right' },
      ];

  // Precompute exact X-offsets and widths per column id
  const colPos: Record<string, { x: number; w: number }> = {};
  {
    let cx = CONTENT_LEFT;
    for (const col of colDef) {
      colPos[col.id] = { x: cx, w: col.w };
      cx += col.w;
    }
  }

  // Draw Table Header
  const drawTableHeader = (y: number) => {
    let x = CONTENT_LEFT;
    doc.setDrawColor(
      PDF_COLORS.tableBorder[0],
      PDF_COLORS.tableBorder[1],
      PDF_COLORS.tableBorder[2]
    );
    doc.setLineWidth(0.7);

    colDef.forEach((col) => {
      doc.setFillColor(
        PDF_COLORS.tableHeaderBg[0],
        PDF_COLORS.tableHeaderBg[1],
        PDF_COLORS.tableHeaderBg[2]
      );
      doc.rect(x, y, col.w, headerH, 'FD');
      x += col.w;
    });

    x = CONTENT_LEFT;
    colDef.forEach((col) => {
      doc.setFont(fontFamily, 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);

      if (col.id === 'rate') {
        doc.text('PRICE /', x + col.w / 2, y + headerH * 0.42, { align: 'center' });
        doc.text('UNIT', x + col.w / 2, y + headerH * 0.78, { align: 'center' });
      } else if (col.align === 'center') {
        doc.text(col.label, x + col.w / 2, y + headerH * 0.62, { align: 'center' });
      } else if (col.align === 'right') {
        doc.text(col.label, x + col.w - 8, y + headerH * 0.62, { align: 'right' });
      } else {
        doc.text(col.label, x + 8, y + headerH * 0.62);
      }
      x += col.w;
    });
  };

  drawTableHeader(tableY);

  let curRowY = tableY + headerH;
  let totalQty = 0;

  items.forEach((item: any, idx: number) => {
    let itemSnapshot: any = {};
    if (item?.itemSnapshot) {
      try {
        itemSnapshot =
          typeof item.itemSnapshot === 'string'
            ? JSON.parse(item.itemSnapshot)
            : item.itemSnapshot;
      } catch {}
    }

    const qty = Number(item.quantity !== undefined ? item.quantity : itemSnapshot.quantity) || 1;
    totalQty += qty;

    const descText =
      item.description ||
      item.productName ||
      itemSnapshot.productName ||
      item.product?.name ||
      'Item';
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(descFontSize);
    const splitDesc = doc.splitTextToSize(descText, colPos.desc.w - 16);

    const rawSerial = String(item.serialNumber || itemSnapshot.serialNumber || '').trim();
    const serial = rawSerial && rawSerial !== 'null' && rawSerial !== '-' ? rawSerial : '';
    const warrantyInfo = resolveItemWarrantyDisplay(item);
    const extraParts: string[] = [];
    if (serial) extraParts.push(`S/N: ${serial}`);
    if (warrantyInfo.show && warrantyInfo.formatted) extraParts.push(warrantyInfo.formatted);
    const extraStr = extraParts.join('  •  ');
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(extraFontSize);
    const splitExtra = extraStr ? doc.splitTextToSize(extraStr, colPos.desc.w - 16) : [];
    const hasExtraNote = splitExtra.length > 0;

    const lastDescBaseline = firstLineBaseline + (splitDesc.length - 1) * lineStep;
    const extraBaseline = lastDescBaseline + (isUltraDense ? 8.5 : 9.8);
    const lastExtraBaseline = extraBaseline + (splitExtra.length - 1) * extraLineStep;
    const bottomPad = isUltraDense ? 5.0 : isDense ? 5.8 : 6.8;
    const rowH = Math.max(
      minRowH,
      (hasExtraNote ? lastExtraBaseline : lastDescBaseline) + bottomPad
    );

    // Multi-page overflow check (leaves clean printable bottom margin)
    if (curRowY + rowH > PAGE_BOTTOM_SAFE - 28) {
      doc.addPage();
      tableY = 24.0;
      drawTableHeader(tableY);
      curRowY = tableY + headerH;
    }

    // Draw row cells
    let x = CONTENT_LEFT;
    doc.setDrawColor(
      PDF_COLORS.tableBorder[0],
      PDF_COLORS.tableBorder[1],
      PDF_COLORS.tableBorder[2]
    );
    doc.setLineWidth(0.65);

    colDef.forEach((col) => {
      doc.setFillColor(255, 255, 255);
      doc.rect(x, curRowY, col.w, rowH, 'FD');
      x += col.w;
    });

    // # index
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(cellFontSize);
    doc.setTextColor(PDF_COLORS.muted[0], PDF_COLORS.muted[1], PDF_COLORS.muted[2]);
    doc.text(String(idx + 1), colPos.num.x + colPos.num.w / 2, curRowY + firstLineBaseline, {
      align: 'center',
    });

    // Item description (preserving full specifications)
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(descFontSize);
    doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
    doc.text(splitDesc, colPos.desc.x + 8, curRowY + firstLineBaseline, {
      lineHeightFactor: 1.22,
    });

    // Serial & Warranty Note underneath in deep navy (wrapped cleanly if long)
    if (hasExtraNote) {
      doc.setFont(fontFamily, 'bold');
      doc.setFontSize(extraFontSize);
      doc.setTextColor(PDF_COLORS.accent[0], PDF_COLORS.accent[1], PDF_COLORS.accent[2]);
      doc.text(splitExtra, colPos.desc.x + 8, curRowY + extraBaseline, {
        lineHeightFactor: 1.25,
      });
    }

    // HSN (only rendered when showHsnColumn is enabled; underlying HSN data is always preserved)
    if (showHsnColumn && colPos.hsn) {
      const hsnVal = item.hsn || item.hsnCode || itemSnapshot.hsn || '8471';
      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(cellFontSize);
      doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
      doc.text(
        String(hsnVal),
        colPos.hsn.x + colPos.hsn.w / 2,
        curRowY + firstLineBaseline,
        { align: 'center' }
      );
    }

    // Qty
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(cellFontSize);
    doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
    doc.text(
      String(qty),
      colPos.qty.x + colPos.qty.w / 2,
      curRowY + firstLineBaseline,
      { align: 'center' }
    );

    // Unit
    const unitVal = String(item.unit || itemSnapshot.unit || 'Pcs').trim() || 'Pcs';
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(unitVal.length > 8 ? 6.8 : cellFontSize);
    doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
    doc.text(
      unitVal,
      colPos.unit.x + colPos.unit.w / 2,
      curRowY + firstLineBaseline,
      { align: 'center', maxWidth: colPos.unit.w - 6 }
    );

    // Price / Unit
    const rateVal = Number(item.rate !== undefined ? item.rate : itemSnapshot.rate) || 0;
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(cellFontSize);
    doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
    const rateStr = fmtMoney(rateVal);
    const rateX = colPos.rate.x + colPos.rate.w - 8;
    doc.text(rateStr, rateX, curRowY + firstLineBaseline, { align: 'right' });

    // Amount (preserve explicit 0.00 manual/free item totals; never treat 0 as falsy)
    const rawTotalCandidate =
      item.total !== undefined && item.total !== null
        ? Number(item.total)
        : item.amount !== undefined && item.amount !== null
        ? Number(item.amount)
        : itemSnapshot.total !== undefined && itemSnapshot.total !== null
        ? Number(itemSnapshot.total)
        : qty * rateVal;
    const totalVal = Number.isFinite(rawTotalCandidate) ? rawTotalCandidate : qty * rateVal;
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(amtFontSize);
    const amtStr = fmtMoney(totalVal);
    const amtX = CONTENT_RIGHT - 8;
    doc.text(amtStr, amtX, curRowY + firstLineBaseline, { align: 'right' });

    curRowY += rowH;
  });

  // Total Row (Label + Final Monetary Amount only — total quantity and unit intentionally omitted)
  const amountColW = colDef[colDef.length - 1].w;
  const totalLabelSpanW = CONTENT_WIDTH - amountColW;

  doc.setDrawColor(
    PDF_COLORS.tableBorder[0],
    PDF_COLORS.tableBorder[1],
    PDF_COLORS.tableBorder[2]
  );
  doc.setLineWidth(0.7);

  // Left spanning cell for "Total" label
  doc.setFillColor(
    PDF_COLORS.totalRowBg[0],
    PDF_COLORS.totalRowBg[1],
    PDF_COLORS.totalRowBg[2]
  );
  doc.rect(CONTENT_LEFT, curRowY, totalLabelSpanW, totalRowH, 'FD');

  // Right cell for Total monetary amount
  doc.setFillColor(
    PDF_COLORS.totalRowBg[0],
    PDF_COLORS.totalRowBg[1],
    PDF_COLORS.totalRowBg[2]
  );
  doc.rect(CONTENT_LEFT + totalLabelSpanW, curRowY, amountColW, totalRowH, 'FD');

  // "Total" label neatly right-aligned adjacent to the Amount column
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  doc.text('Total', CONTENT_LEFT + totalLabelSpanW - 10, curRowY + totalRowH * 0.65, { align: 'right' });

  // Total Amount
  const subtotalVal = invoice?.subtotal !== undefined ? Number(invoice.subtotal) : grandTotal;
  doc.setFontSize(8.6);
  doc.text(fmtMoney(subtotalVal), CONTENT_RIGHT - 8, curRowY + totalRowH * 0.65, { align: 'right' });

  curRowY += totalRowH;

  // --- Pre-measure Lower Summary + Terms + Signatory + Footer so nothing ever clips or breaks awkwardly ---
  const boxLeftW = 290.0;
  doc.setFont(fontFamily, 'bolditalic');
  doc.setFontSize(8.0);
  const wordsStr = numberToWords(Math.round(grandTotal));
  const splitWords = doc.splitTextToSize(wordsStr, boxLeftW - 18);
  const box1H = Math.max(23.0, splitWords.length * 10.5 + 11.0);

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.0);
  const descLines = doc.splitTextToSize(dynamicContent.descriptionNote, boxLeftW - 16);
  const box2H = Math.max(38.0, 21.0 + descLines.length * 9.5 + 6.0);

  const box3H = 74.0;
  const lowerBoxesGap = 7.5;
  const leftBlockTotalH = 12.0 + box1H + lowerBoxesGap + box2H + lowerBoxesGap + box3H;

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(6.7);
  let measuredTermsH = 12.0;
  const wrappedTermsEntries = dynamicContent.termsList.map((t: string) => {
    const lines = doc.splitTextToSize(t, 348.0);
    measuredTermsH += lines.length * 9.2 + 1.5;
    return lines;
  });
  const sigBlockH = 66.0;
  const termsAndSigH = Math.max(measuredTermsH, sigBlockH);
  const footerAreaH = 22.0;
  const totalLowerTailH = 12.0 + leftBlockTotalH + 14.0 + 12.0 + termsAndSigH + 12.0 + footerAreaH;

  // Only start a new page if the compact lower block genuinely cannot fit within A4 printable bounds
  if (curRowY + totalLowerTailH > PAGE_BOTTOM_SAFE) {
    doc.addPage();
    curRowY = 24.0;
  }

  // 5. SECTION BELOW TABLE: AMOUNT IN WORDS, DETAILS & FINANCIAL BREAKDOWN
  const secY = curRowY + 13.0;

  // LEFT BLOCK (Width: 290 pt)
  // Box 1: INVOICE AMOUNT IN WORDS:
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(PDF_COLORS.muted[0], PDF_COLORS.muted[1], PDF_COLORS.muted[2]);
  doc.text('INVOICE AMOUNT IN WORDS:', CONTENT_LEFT, secY);

  const box1Y = secY + 4.5;
  doc.setFillColor(PDF_COLORS.sectionBg[0], PDF_COLORS.sectionBg[1], PDF_COLORS.sectionBg[2]);
  doc.setDrawColor(
    PDF_COLORS.thinDivider[0],
    PDF_COLORS.thinDivider[1],
    PDF_COLORS.thinDivider[2]
  );
  doc.setLineWidth(0.8);
  doc.roundedRect(CONTENT_LEFT, box1Y, boxLeftW, box1H, 5, 5, 'FD');

  doc.setFont(fontFamily, 'bolditalic');
  doc.setFontSize(8.0);
  doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
  doc.text(splitWords, CONTENT_LEFT + 9, box1Y + 14.5, { lineHeightFactor: 1.22 });

  // Box 2: Description & Condition Box
  const box2Y = box1Y + box1H + lowerBoxesGap;
  doc.setFillColor(PDF_COLORS.infoBoxBg[0], PDF_COLORS.infoBoxBg[1], PDF_COLORS.infoBoxBg[2]);
  doc.setDrawColor(
    PDF_COLORS.infoBoxBorder[0],
    PDF_COLORS.infoBoxBorder[1],
    PDF_COLORS.infoBoxBorder[2]
  );
  doc.roundedRect(CONTENT_LEFT, box2Y, boxLeftW, box2H, 5, 5, 'FD');

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.accent[0], PDF_COLORS.accent[1], PDF_COLORS.accent[2]);
  doc.text('Description & Condition:', CONTENT_LEFT + 8, box2Y + 12.5);

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.0);
  doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
  doc.text(descLines, CONTENT_LEFT + 8, box2Y + 23.0, { lineHeightFactor: 1.3 });

  // Box 3: Bank & Payment Details Box (with compact QR Code)
  const box3Y = box2Y + box2H + lowerBoxesGap;
  doc.setFillColor(PDF_COLORS.sectionBg[0], PDF_COLORS.sectionBg[1], PDF_COLORS.sectionBg[2]);
  doc.setDrawColor(
    PDF_COLORS.thinDivider[0],
    PDF_COLORS.thinDivider[1],
    PDF_COLORS.thinDivider[2]
  );
  doc.roundedRect(CONTENT_LEFT, box3Y, boxLeftW, box3H, 5, 5, 'FD');

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.accent[0], PDF_COLORS.accent[1], PDF_COLORS.accent[2]);
  doc.text('Bank & Payment Details:', CONTENT_LEFT + 8, box3Y + 12.5);

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.0);
  doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
  doc.text(`Bank Name: ${business.bankName}`, CONTENT_LEFT + 8, box3Y + 24.5);
  doc.text(`Account No.: ${business.accountNumber}`, CONTENT_LEFT + 8, box3Y + 35.5);
  doc.text(`IFSC Code: ${business.ifscCode}`, CONTENT_LEFT + 8, box3Y + 46.5);

  doc.text('UPI ID: ', CONTENT_LEFT + 8, box3Y + 57.5);
  const upiW = doc.getTextWidth('UPI ID: ');
  doc.setFont(fontFamily, 'bold');
  doc.setTextColor(PDF_COLORS.accent[0], PDF_COLORS.accent[1], PDF_COLORS.accent[2]);
  doc.text(business.upiId, CONTENT_LEFT + 8 + upiW, box3Y + 57.5);

  // QR Code on right inside Box 3
  const qrSize = 52.0;
  const qrX = CONTENT_LEFT + boxLeftW - 8.0 - qrSize;
  const qrY = box3Y + 7.0;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(
    PDF_COLORS.tableBorder[0],
    PDF_COLORS.tableBorder[1],
    PDF_COLORS.tableBorder[2]
  );
  doc.setLineWidth(0.7);
  doc.roundedRect(qrX, qrY, qrSize, qrSize, 4, 4, 'FD');

  if (qrBase64) {
    try {
      doc.addImage(qrBase64, 'PNG', qrX + 2, qrY + 2, qrSize - 4, qrSize - 4);
    } catch {}
  }

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(6.0);
  doc.setTextColor(PDF_COLORS.muted[0], PDF_COLORS.muted[1], PDF_COLORS.muted[2]);
  doc.text('Scan & Pay', qrX + qrSize / 2, qrY + qrSize + 8.0, { align: 'center' });

  // RIGHT BLOCK: REBALANCED FINANCIAL SUMMARY CARD (Sub Total, Discount/Tax, Grand Total)
  // Note: Received / Paid and Balance Due are intentionally omitted from the invoice PDF.
  const summaryCardX = 336.0;
  const summaryCardW = CONTENT_RIGHT - summaryCardX; // 233.28 pt
  const summaryLabelX = summaryCardX + 11.0;
  const summaryValX = CONTENT_RIGHT - 11.0;

  // Heading aligned cleanly with "INVOICE AMOUNT IN WORDS:" on the left
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(PDF_COLORS.muted[0], PDF_COLORS.muted[1], PDF_COLORS.muted[2]);
  doc.text('AMOUNT SUMMARY:', summaryCardX, secY);

  // Build breakdown rows dynamically so the card height fits cleanly with zero wasted space
  const summaryRows: Array<{
    label: string;
    value: string;
    boldValue?: boolean;
    color?: number[];
  }> = [
    {
      label: 'Sub Total:',
      value: fmtMoney(subtotalVal),
      boldValue: true,
      color: PDF_COLORS.bodyText,
    },
  ];

  const discountAmt = Number(invoice?.discountAmount) || 0;
  if (discountAmt > 0) {
    summaryRows.push({
      label: invoice?.discountPercent ? `Discount (${invoice.discountPercent}%):` : 'Discount:',
      value: `- ${fmtMoney(discountAmt)}`,
      boldValue: true,
      color: PDF_COLORS.received,
    });
  }

  const isNoTax =
    invoice?.invoiceType === 'BILL_OF_SUPPLY' ||
    invoice?.invoiceType === 'NON_GST' ||
    invoice?.invoiceType === 'PROFORMA' ||
    invoice?.invoiceType === 'QUOTATION' ||
    invoice?.invoiceType === 'CASH_MEMO' ||
    invoice?.taxConfiguration === 'NONE' ||
    (!invoice?.cgst && !invoice?.sgst && !invoice?.igst);
  const isExempt = invoice?.taxConfiguration === 'EXEMPT';
  const isIgst = invoice?.taxConfiguration === 'IGST';

  if (!isNoTax) {
    if (isExempt) {
      summaryRows.push({
        label: 'GST (Exempt / Nil-Rated):',
        value: `${fmtMoney(0)} (0%)`,
        color: PDF_COLORS.muted,
      });
    } else if (isIgst) {
      if (invoice?.taxableAmount > 0) {
        summaryRows.push({
          label: 'Taxable Value:',
          value: fmtMoney(invoice.taxableAmount),
          color: PDF_COLORS.bodyText,
        });
      }
      if (invoice?.igst > 0) {
        summaryRows.push({
          label: 'IGST (18%):',
          value: fmtMoney(invoice.igst),
          color: PDF_COLORS.bodyText,
        });
      }
    } else {
      if (invoice?.taxableAmount > 0) {
        summaryRows.push({
          label: 'Taxable Value:',
          value: fmtMoney(invoice.taxableAmount),
          color: PDF_COLORS.bodyText,
        });
      }
      if (invoice?.cgst > 0) {
        summaryRows.push({
          label: 'CGST (9%):',
          value: fmtMoney(invoice.cgst),
          color: PDF_COLORS.bodyText,
        });
      }
      if (invoice?.sgst > 0) {
        summaryRows.push({
          label: 'SGST (9%):',
          value: fmtMoney(invoice.sgst),
          color: PDF_COLORS.bodyText,
        });
      }
    }
  }

  if (invoice?.roundOff && invoice.roundOff !== 0) {
    summaryRows.push({
      label: 'Round-Off:',
      value: `${invoice.roundOff > 0 ? '+' : ''}${fmtMoney(invoice.roundOff)}`,
      color: PDF_COLORS.bodyText,
    });
  }

  const rowStepH = 19.5;
  const topPad = 8.0;
  const grandTotalBarH = 31.0;
  const summaryCardY = box1Y;
  const rowsAreaH = topPad + summaryRows.length * rowStepH + 3.0;
  const summaryCardH = rowsAreaH + grandTotalBarH;

  // Outer silver-bordered card
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(
    PDF_COLORS.tableBorder[0],
    PDF_COLORS.tableBorder[1],
    PDF_COLORS.tableBorder[2]
  );
  doc.setLineWidth(0.8);
  doc.roundedRect(summaryCardX, summaryCardY, summaryCardW, summaryCardH, 6, 6, 'FD');

  // Subtle navy-tinted Grand Total footer strip inside the card
  const grandBarY = summaryCardY + rowsAreaH;
  doc.setFillColor(
    PDF_COLORS.tableHeaderBg[0],
    PDF_COLORS.tableHeaderBg[1],
    PDF_COLORS.tableHeaderBg[2]
  );
  doc.roundedRect(summaryCardX + 0.5, grandBarY, summaryCardW - 1.0, grandTotalBarH - 0.5, 5, 5, 'F');
  doc.rect(summaryCardX + 0.5, grandBarY, summaryCardW - 1.0, 7, 'F');

  // Crisp top border separating breakdown rows from Grand Total
  doc.setDrawColor(
    PDF_COLORS.tableBorder[0],
    PDF_COLORS.tableBorder[1],
    PDF_COLORS.tableBorder[2]
  );
  doc.setLineWidth(0.7);
  doc.line(summaryCardX, grandBarY, CONTENT_RIGHT, grandBarY);

  // Render breakdown rows
  let calcY = summaryCardY + topPad + 9.5;
  summaryRows.forEach((row, idx) => {
    const col = row.color || PDF_COLORS.bodyText;
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(8.0);
    doc.setTextColor(col[0], col[1], col[2]);
    doc.text(row.label, summaryLabelX, calcY);

    doc.setFont(fontFamily, row.boldValue ? 'bold' : 'normal');
    doc.setFontSize(8.0);
    doc.setTextColor(
      row.boldValue ? PDF_COLORS.mainText[0] : col[0],
      row.boldValue ? PDF_COLORS.mainText[1] : col[1],
      row.boldValue ? PDF_COLORS.mainText[2] : col[2]
    );
    doc.text(row.value, summaryValX, calcY, { align: 'right' });

    if (idx < summaryRows.length - 1) {
      doc.setDrawColor(
        PDF_COLORS.thinDivider[0],
        PDF_COLORS.thinDivider[1],
        PDF_COLORS.thinDivider[2]
      );
      doc.setLineWidth(0.45);
      doc.line(summaryLabelX, calcY + 6.5, summaryValX, calcY + 6.5);
    }
    calcY += rowStepH;
  });

  // Render Grand Total inside the highlighted bar
  const grandBaselineY = grandBarY + 19.5;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  doc.text('Grand Total:', summaryLabelX, grandBaselineY);

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(PDF_COLORS.accent[0], PDF_COLORS.accent[1], PDF_COLORS.accent[2]);
  doc.text(fmtMoney(grandTotal), summaryValX, grandBaselineY, { align: 'right' });

  const summaryCardBottom = summaryCardY + summaryCardH;

  // 6. SECTION DIVIDER ABOVE TERMS & SIGNATORY
  const termsDividerY = Math.max(box3Y + box3H + 16.0, summaryCardBottom + 16.0);
  doc.setDrawColor(
    PDF_COLORS.thinDivider[0],
    PDF_COLORS.thinDivider[1],
    PDF_COLORS.thinDivider[2]
  );
  doc.setLineWidth(0.7);
  doc.line(CONTENT_LEFT, termsDividerY, CONTENT_RIGHT, termsDividerY);

  // Terms and Conditions (Left, compact readable text, never colliding with Signatory)
  const termsY = termsDividerY + 13.0;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(PDF_COLORS.accent[0], PDF_COLORS.accent[1], PDF_COLORS.accent[2]);
  doc.text('TERMS AND CONDITIONS:', CONTENT_LEFT, termsY);

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(6.7);
  doc.setTextColor(PDF_COLORS.bodyText[0], PDF_COLORS.bodyText[1], PDF_COLORS.bodyText[2]);
  let curTermY = termsY + 11.0;
  wrappedTermsEntries.forEach((wrappedTerm: string[]) => {
    doc.text(wrappedTerm, CONTENT_LEFT, curTermY, { lineHeightFactor: 1.24 });
    curTermY += wrappedTerm.length * 9.2 + 1.5;
  });

  // Authorized Signatory (Right)
  const sigX = 394.0;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  doc.text(`For: ${business.companyName}`, CONTENT_RIGHT, termsDividerY + 15.0, {
    align: 'right',
  });

  if (signatureBase64) {
    try {
      const sigW = 76.0;
      const sigH = 31.4;
      doc.addImage(
        signatureBase64,
        'JPEG',
        CONTENT_RIGHT - sigW,
        termsDividerY + 21.0,
        sigW,
        sigH
      );
    } catch {}
  }

  const sigLineY = termsDividerY + 57.0;
  doc.setDrawColor(
    PDF_COLORS.sigAccentLine[0],
    PDF_COLORS.sigAccentLine[1],
    PDF_COLORS.sigAccentLine[2]
  );
  doc.setLineWidth(0.7);
  doc.line(sigX, sigLineY, CONTENT_RIGHT, sigLineY);

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(PDF_COLORS.mainText[0], PDF_COLORS.mainText[1], PDF_COLORS.mainText[2]);
  doc.text('Authorized Signatory', CONTENT_RIGHT, sigLineY + 10.5, { align: 'right' });

  // 7. FOOTER DIVIDER AND SINGLE THANK-YOU MESSAGE (Always inside printable A4 boundary)
  const footerLineY = Math.min(
    PAGE_HEIGHT - 28.0,
    Math.max(curTermY + 10.0, sigLineY + 19.0)
  );
  doc.setDrawColor(
    PDF_COLORS.thinDivider[0],
    PDF_COLORS.thinDivider[1],
    PDF_COLORS.thinDivider[2]
  );
  doc.setLineWidth(0.65);
  doc.line(CONTENT_LEFT, footerLineY, CONTENT_RIGHT, footerLineY);

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(
    PDF_COLORS.footerText[0],
    PDF_COLORS.footerText[1],
    PDF_COLORS.footerText[2]
  );
  doc.text(dynamicContent.footerMessage, PAGE_WIDTH / 2, footerLineY + 11.5, {
    align: 'center',
  });

  const arrayBuffer = doc.output('arraybuffer');
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });

  return { doc, blob, file, filename, arrayBuffer };
}

/**
 * Triggers a browser download of the on-demand generated PDF blob.
 */
export function downloadPdfBlob(blob: Blob, filename: string) {
  if (typeof window === 'undefined') return;
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}

/**
 * Opens the on-demand generated PDF blob directly in a new browser tab for viewing/printing.
 */
export function viewPdfBlob(blob: Blob, filename?: string) {
  if (typeof window === 'undefined') return;
  const url = window.URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => {
    try {
      window.URL.revokeObjectURL(url);
    } catch {}
  }, 60000);
}

/**
 * Generates and triggers direct vector download of invoice PDF on-demand.
 */
export async function downloadInvoicePdf(invoice: any, settings: any = {}): Promise<void> {
  const { blob, filename } = await generateInvoicePdf(invoice, settings);
  downloadPdfBlob(blob, filename);
}

/**
 * Generates and views vector invoice PDF directly on-demand in a new tab.
 */
export async function viewInvoicePdf(invoice: any, settings: any = {}): Promise<void> {
  const { blob, filename } = await generateInvoicePdf(invoice, settings);
  viewPdfBlob(blob, filename);
}

/**
 * Backward-compatible helper that delegates to generateInvoicePdf, ensuring
 * identical crisp vector output across all callers.
 */
export async function generateInvoicePdfFromElement(
  _element: HTMLElement | null,
  _invoiceNumber: string,
  invoiceData?: any,
  settingsData?: any
): Promise<{ doc: jsPDF; blob: Blob; file: File; filename: string }> {
  const res = await generateInvoicePdf(
    invoiceData || { invoiceNumber: _invoiceNumber },
    settingsData
  );
  return { doc: res.doc, blob: res.blob, file: res.file, filename: res.filename };
}
