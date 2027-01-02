'use client';

import React, { useRef, useState, useEffect } from 'react';
import Image from 'next/image';
import {
  Printer,
  Download,
  Share2,
  ArrowLeft,
  CheckCircle2,
  QrCode,
  MessageCircle,
  Eye,
  Edit,
  History,
  GitCompare,
  RotateCcw,
  AlertTriangle,
  Trash2,
  FileImage,
  Copy,
  ChevronDown,
  Check,
  Receipt,
  ArrowRightLeft,
  ArrowRight,
  FileText,
  Sparkles,
} from 'lucide-react';
import { formatCurrency, formatDate, numberToWords, getInvoiceTypeTitle, getInvoiceTypeLabel, getInvoiceNumberLabel, getTaxConfigLabel } from '@/lib/utils';
import Link from 'next/link';
import WhatsAppShareModal from '@/components/invoice/WhatsAppShareModal';
import InvoiceAuditHistoryModal from '@/components/invoice/InvoiceAuditHistoryModal';
import InvoiceVersionCompareModal from '@/components/invoice/InvoiceVersionCompareModal';
import InvoiceImageModal from '@/components/invoice/InvoiceImageModal';
import ThermalPrintModal from '@/components/invoice/ThermalPrintModal';
import {
  downloadInvoiceImage,
  copyInvoiceImageToClipboard,
  generateInvoicePdfFromPreviewElement,
} from '@/lib/invoiceImageExporter';

import {
  generateInvoicePdf,
  downloadInvoicePdf,
  viewInvoicePdf,
  generateInvoicePdfFromElement,
  downloadPdfBlob,
  viewPdfBlob,
  resolveInvoiceDynamicContent,
  resolveItemWarrantyDisplay,
  requiresGstAccountingReview,
  isValidBusinessGstin,
} from '@/lib/invoicePdfGenerator';
import {
  getInvoiceDesign,
  resolveShowHsnInInvoice,
  InvoiceDesignConfig,
  DEFAULT_INVOICE_DESIGN,
} from '@/lib/invoice-design';
import { getInvoiceTotalUnitLabel } from '@/lib/units';
import { sortInvoiceItems } from '@/lib/invoice-items';

interface InvoicePrintViewProps {
  invoice: any;
  settings?: any;
  customDesign?: InvoiceDesignConfig;
  isDesignerPreview?: boolean;
}

export default function InvoicePrintView({
  invoice,
  settings,
  customDesign,
  isDesignerPreview = false,
}: InvoicePrintViewProps) {
  const printRef = useRef<HTMLDivElement>(null);
  const previewViewportRef = useRef<HTMLDivElement>(null);
  const [previewScale, setPreviewScale] = useState<number>(1);
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);
  const [isWhatsAppOpen, setIsWhatsAppOpen] = useState(false);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);
  const [currentInvoice, setCurrentInvoice] = useState(invoice);
  const [downloading, setDownloading] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletionReason, setDeletionReason] = useState('Customer requested return / correction');
  const [deleting, setDeleting] = useState(false);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [isImageMenuOpen, setIsImageMenuOpen] = useState(false);
  const [imageDownloading, setImageDownloading] = useState(false);
  const [imageCopied, setImageCopied] = useState(false);
  const [isThermalModalOpen, setIsThermalModalOpen] = useState(false);
  const [converting, setConverting] = useState(false);

  // 1. Reconstruct business from saved historical snapshot (prioritized over mutable live settings)
  let bizSnapshot: any = {};
  if (currentInvoice?.businessSnapshot) {
    try {
      bizSnapshot = typeof currentInvoice.businessSnapshot === 'string'
        ? JSON.parse(currentInvoice.businessSnapshot)
        : currentInvoice.businessSnapshot;
    } catch {}
  }

  const business = {
    companyName: bizSnapshot.companyName || settings?.companyName || 'ASHIRWAD TECHNOLOGIES',
    tagline: (bizSnapshot.tagline || settings?.tagline || 'Beyond Tech Limits').replace(/\.{2,}$/, '').replace(/\s*\.\.\.\s*$/, '').trim(),
    address: bizSnapshot.address || settings?.address || 'A/1, 902, Ashraya 10, GST compound, New Ranip, Ahmedabad 382470.',
    phone: bizSnapshot.phone || settings?.phone || '9662278994',
    email: bizSnapshot.email || settings?.email || 'rajsoni2962@gmail.com',
    gstin: (bizSnapshot.gstin && bizSnapshot.gstin !== 'null')
      ? bizSnapshot.gstin
      : (settings?.gstin && settings?.gstin !== 'null' ? settings.gstin : ''),
    state: bizSnapshot.state || settings?.state || 'Gujarat',
    stateCode: bizSnapshot.stateCode || settings?.stateCode || '24',
    bankName: bizSnapshot.bankName || settings?.bankName || 'Kotak Mahindra Bank',
    accountNumber: bizSnapshot.accountNumber || settings?.accountNumber || '5947557983',
    ifscCode: bizSnapshot.ifscCode || settings?.ifscCode || 'KKBK0000879',
    upiId: bizSnapshot.upiId || settings?.upiId || 'rajsoni2962-2@okaxis',
    logoUrl: '/brand/logo.png',
    signatureUrl: '/brand/signature.jpeg',
    terms: currentInvoice?.terms || bizSnapshot.terms || settings?.terms || `* Tested and working perfectly at the time of sale.
* Please inspect the laptop before purchase.
* 6 Months of warranty covers technical issues only and excludes physical or liquid damage.
* Battery backup may vary depending on usage.
* No return or refund after sale unless covered under warranty.
* Thank you for choosing us—we're always here to help if you need support.`,
    footer: bizSnapshot.footer || settings?.footer || "Thank you for choosing us—we're always here to help if you need support.",
    authorizedSignatory: bizSnapshot.authorizedSignatory || settings?.authorizedSignatory || 'For: ASHIRWAD TECHNOLOGIES\nAuthorized Signatory',
  };

  // 2. Reconstruct customer from saved historical snapshot
  let custSnapshot: any = null;
  if (currentInvoice?.customerSnapshot) {
    try {
      custSnapshot = typeof currentInvoice.customerSnapshot === 'string'
        ? JSON.parse(currentInvoice.customerSnapshot)
        : currentInvoice.customerSnapshot;
    } catch {}
  }
  const customer = custSnapshot || currentInvoice?.customer || {};
  const dynamicContent = resolveInvoiceDynamicContent(currentInvoice, business);
  const needsGstReview = requiresGstAccountingReview(currentInvoice, settings);

  // 3. Resolve 100% customizable invoice design + live HSN/SAC visibility toggle
  const baseDesign: InvoiceDesignConfig = customDesign || getInvoiceDesign(
    bizSnapshot?.invoiceDesign || currentInvoice?.businessProfile?.invoiceDesign || settings?.invoiceDesign
  );

  const [showHsnInInvoice, setShowHsnInInvoice] = useState<boolean>(() =>
    resolveShowHsnInInvoice(currentInvoice, baseDesign)
  );
  const [savingHsnToggle, setSavingHsnToggle] = useState(false);

  const effectiveShowHsn = isDesignerPreview ? baseDesign.showHsnColumn : showHsnInInvoice;
  const design: InvoiceDesignConfig = {
    ...baseDesign,
    showHsnColumn: effectiveShowHsn,
  };

  const handleToggleShowHsn = async (checked: boolean) => {
    setShowHsnInInvoice(checked);

    // Update local businessSnapshot immediately so every preview, print, PDF, and WhatsApp share stays in sync
    const nextBizSnap = JSON.stringify({
      ...bizSnapshot,
      showHsn: checked,
    });
    setCurrentInvoice((prev: any) => ({
      ...prev,
      showHsn: checked,
      businessSnapshot: nextBizSnap,
    }));

    if (!isDesignerPreview && currentInvoice?.id) {
      setSavingHsnToggle(true);
      try {
        await fetch(`/api/invoices/${currentInvoice.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ showHsn: checked }),
        });
      } catch (err) {
        console.error('Failed to persist HSN visibility toggle:', err);
      } finally {
        setSavingHsnToggle(false);
      }
    }
  };

  // Print directly uses the exact rendered Preview DOM (`#printable-invoice-document`) via @media print
  const handlePrint = () => {
    window.print();
  };

  // View PDF exports the exact rendered Preview DOM (`#printable-invoice-document`) to A4 portrait PDF
  const handleViewPdf = async () => {
    if (!printRef.current) return;
    setViewing(true);
    try {
      const { blob, filename } = await generateInvoicePdfFromPreviewElement(
        printRef.current,
        currentInvoice.invoiceNumber
      );
      viewPdfBlob(blob, filename);
    } catch (err: any) {
      console.error('Preview-to-PDF view error:', err);
      alert('Failed to generate PDF from invoice preview. Please try again.');
    } finally {
      setViewing(false);
    }
  };

  // Download PDF exports the exact rendered Preview DOM (`#printable-invoice-document`) to A4 portrait PDF
  const handleDownload = async () => {
    if (!printRef.current) return;
    setDownloading(true);
    try {
      const { blob, filename } = await generateInvoicePdfFromPreviewElement(
        printRef.current,
        currentInvoice.invoiceNumber
      );
      downloadPdfBlob(blob, filename);
    } catch (err: any) {
      console.error('Preview-to-PDF download error:', err);
      alert('Failed to download PDF from invoice preview. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadImage = async (format: 'png' | 'jpeg') => {
    if (!printRef.current) return;
    setImageDownloading(true);
    setIsImageMenuOpen(false);
    try {
      await downloadInvoiceImage(printRef.current, currentInvoice.invoiceNumber, format);
    } catch (err) {
      console.error('Download image error:', err);
      alert('Failed to generate image. Please try again or use PDF download.');
    } finally {
      setImageDownloading(false);
    }
  };

  const handleCopyImage = async () => {
    if (!printRef.current) return;
    setIsImageMenuOpen(false);
    const success = await copyInvoiceImageToClipboard(printRef.current);
    if (success) {
      setImageCopied(true);
      setTimeout(() => setImageCopied(false), 2500);
    } else {
      alert('Could not copy image to clipboard. Please use Download PNG / JPEG.');
    }
  };

  const handleShare = () => {
    const text = `Tax Invoice ${invoice.invoiceNumber} from Ashirwad Tech for ${invoice.customer?.name}. Amount: ${formatCurrency(invoice.grandTotal)}`;
    if (navigator.share) {
      navigator.share({
        title: `Invoice ${invoice.invoiceNumber}`,
        text: text,
        url: window.location.href,
      }).catch(() => {});
    } else {
      navigator.clipboard.writeText(window.location.href);
      alert('Invoice URL copied to clipboard! You can share it on WhatsApp or Email.');
    }
  };


  const grandTotal = invoice.grandTotal || 0;
  const paidAmount = invoice.paidAmount || 0;
  const balanceDue = invoice.balanceDue !== undefined ? invoice.balanceDue : grandTotal - paidAmount;

  const totalQuantity = invoice.items?.reduce((sum: number, it: any) => sum + (it.quantity || 1), 0) || 0;

  // Responsive A4 portrait preview scaling (preserves exact 210mm × 297mm sheet geometry on desktop & mobile)
  useEffect(() => {
    if (isDesignerPreview) {
      setPreviewScale(1);
      return;
    }
    const A4_PX_WIDTH = 794; // 210mm at 96dpi
    const updateScale = () => {
      const vp = previewViewportRef.current;
      const sheet = printRef.current;
      if (!vp) return;
      const availW = vp.clientWidth;
      if (availW > 0) {
        setPreviewScale(availW < A4_PX_WIDTH ? Math.max(0.35, availW / A4_PX_WIDTH) : 1);
      }
      if (sheet) {
        setSheetHeight(sheet.offsetHeight);
      }
    };
    updateScale();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScale) : null;
    if (ro && previewViewportRef.current) ro.observe(previewViewportRef.current);
    if (ro && printRef.current) ro.observe(printRef.current);
    window.addEventListener('resize', updateScale);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateScale);
    };
  }, [isDesignerPreview, effectiveShowHsn, currentInvoice?.items?.length]);

  // Use official uploaded Ashirwad Technologies payment QR code
  const qrCodeUrl = '/brand/payment-qr.png';

  const handleRestore = async () => {
    if (!confirm('Restore this invoice back to active invoices?')) return;
    setRestoring(true);
    try {
      const res = await fetch(`/api/invoices/recently-deleted/${currentInvoice.id}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ restoredBy: 'admin' }),
      });
      const json = await res.json();
      if (json.success) {
        alert('Invoice restored successfully!');
        window.location.reload();
      } else {
        alert(json.error || 'Failed to restore invoice');
      }
    } catch (err: any) {
      alert(err.message || 'Error restoring invoice');
    } finally {
      setRestoring(false);
    }
  };

  const handleSoftDelete = async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/invoices/${currentInvoice.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: deletionReason, deletedBy: 'admin' }),
      });
      const json = await res.json();
      if (json.success) {
        setShowDeleteModal(false);
        setCurrentInvoice({
          ...currentInvoice,
          isDeleted: true,
          deletedAt: new Date().toISOString(),
          deletedBy: 'admin',
          deletionReason,
        });
      } else {
        alert(json.error || 'Failed to move invoice to Recently Deleted');
      }
    } catch (err: any) {
      alert(err.message || 'Error moving invoice to Recently Deleted');
    } finally {
      setDeleting(false);
    }
  };

  const handleConvertQuotation = async () => {
    if (
      !confirm(
        `Convert Quotation ${currentInvoice.invoiceNumber} to an official Tax Invoice?\n\nThis will generate the next official invoice number, deduct stock for inventory items, update customer balance, and log the transaction.`
      )
    ) {
      return;
    }
    setConverting(true);
    try {
      const res = await fetch(`/api/invoices/${currentInvoice.id}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const json = await res.json();
      if (json.success && json.data) {
        alert(`Quotation successfully converted to Tax Invoice ${json.data.invoiceNumber}!`);
        window.location.href = `/sales/invoices/${json.data.id}`;
      } else {
        alert(json.error || 'Failed to convert quotation');
      }
    } catch (err: any) {
      alert(err.message || 'Error converting quotation');
    } finally {
      setConverting(false);
    }
  };

  // Dynamic style calculations
  const fontStyle = {
    fontFamily:
      design.fontFamily === 'Outfit' ? '"Outfit", -apple-system, BlinkMacSystemFont, sans-serif' :
      design.fontFamily === 'Inter' ? '"Inter", -apple-system, BlinkMacSystemFont, sans-serif' :
      design.fontFamily === 'Roboto' ? '"Roboto", -apple-system, BlinkMacSystemFont, sans-serif' :
      design.fontFamily === 'JetBrains Mono' ? '"JetBrains Mono", monospace' :
      design.fontFamily === 'Georgia' ? 'Georgia, serif' :
      'inherit',
  };

  const radiusClass =
    design.borderRadius === 'none' ? 'rounded-none' :
    design.borderRadius === 'small' ? 'rounded-lg' :
    design.borderRadius === 'rounded' ? 'rounded-3xl' :
    'rounded-2xl';

  const fontScaleClass =
    design.fontSizeScale === 'compact' ? 'text-[10.5px] leading-snug' :
    design.fontSizeScale === 'large' ? 'text-[12px] leading-snug' :
    'text-[11px] leading-snug';

  const orderedItems = sortInvoiceItems(invoice.items);
  const isCompactTable = orderedItems.length >= 9;
  const effectiveLogoPx = design.logoSize ? Math.min(Math.max(design.logoSize, 64), 104) : 92;
  const effectiveQrPx = design.qrCodeSize ? Math.min(Math.max(design.qrCodeSize, 56), 80) : 70;
  const effectiveSigPx = design.signatureHeight ? Math.min(Math.max(design.signatureHeight, 28), 44) : 36;

  const tableHeaderStyle =
    design.tableHeaderStyle === 'filled'
      ? { backgroundColor: design.primaryColor, color: '#ffffff' }
      : design.tableHeaderStyle === 'tinted'
      ? { backgroundColor: `${design.primaryColor}18`, color: '#0f172a' }
      : design.tableHeaderStyle === 'bordered'
      ? { backgroundColor: '#ffffff', color: '#0f172a', borderTop: `2px solid ${design.primaryColor}`, borderBottom: `2px solid ${design.primaryColor}` }
      : { backgroundColor: '#0f172a', color: '#ffffff' };

  return (
    <div className="space-y-6">
      {/* Soft-Deleted Recovery Notice Banner */}
      {!isDesignerPreview && currentInvoice.isDeleted && (
        <div className="print:hidden bg-amber-50 border border-amber-300 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3 text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <p className="font-bold text-xs sm:text-sm">This invoice is in Recently Deleted (7-day recovery period)</p>
              <p className="text-xs text-amber-700 mt-0.5">
                Deleted on {currentInvoice.deletedAt ? new Date(currentInvoice.deletedAt).toLocaleString('en-IN') : 'N/A'} by {currentInvoice.deletedBy || 'admin'}.
                {currentInvoice.deletionReason && ` Reason: "${currentInvoice.deletionReason}".`}
              </p>
            </div>
          </div>
          <button
            onClick={handleRestore}
            disabled={restoring}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition"
          >
            <RotateCcw className="w-4 h-4" />
            <span>{restoring ? 'Restoring...' : 'Restore Invoice'}</span>
          </button>
        </div>
      )}

      {/* Quotation / Estimate Status Banners */}
      {!isDesignerPreview && needsGstReview && (
        <div className="print:hidden bg-amber-50 border border-amber-300 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3 text-amber-950">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <p className="font-bold text-xs sm:text-sm">Accounting Review Required (Historical GST Record)</p>
              <p className="text-xs text-amber-800 mt-0.5">
                This historical invoice was recorded as a GST Tax Invoice / with GST amounts while Business GSTIN was unregistered. Historical figures are preserved without silent recalculation.
              </p>
            </div>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-200/80 text-amber-900">
            Flagged for Review
          </span>
        </div>
      )}

      {!isDesignerPreview && currentInvoice.invoiceType === 'QUOTATION' && (
        <>
          {currentInvoice.convertedToInvoiceId ? (
            <div className="print:hidden bg-emerald-50 border border-emerald-200 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4 shadow-xs">
              <div className="flex items-center gap-3 text-emerald-950">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                  <p className="font-bold text-xs sm:text-sm">Converted to Tax Invoice</p>
                  <p className="text-xs text-emerald-700 mt-0.5">
                    This quotation was successfully converted into official Tax Invoice{' '}
                    <strong className="font-mono">{currentInvoice.convertedToInvoice?.invoiceNumber || ''}</strong>.
                  </p>
                </div>
              </div>
              <Link
                href={`/sales/invoices/${currentInvoice.convertedToInvoiceId}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition"
              >
                <span>View Tax Invoice</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ) : (
            <div className="print:hidden bg-indigo-50 border border-indigo-200 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4 shadow-xs">
              <div className="flex items-center gap-3 text-indigo-950">
                <FileText className="w-5 h-5 text-indigo-600 shrink-0" />
                <div>
                  <p className="font-bold text-xs sm:text-sm">Estimate / Price Quotation</p>
                  <p className="text-xs text-indigo-700 mt-0.5">
                    Inventory stock and customer balance have not been deducted. Convert to an official Tax Invoice when the customer approves.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleConvertQuotation}
                disabled={converting}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition disabled:opacity-50"
              >
                <ArrowRightLeft className="w-4 h-4" />
                <span>{converting ? 'Converting...' : 'Convert to Tax Invoice'}</span>
              </button>
            </div>
          )}
        </>
      )}

      {/* Action Header (Hidden in Print or Designer Preview) */}
      {!isDesignerPreview && (
        <div className="print:hidden flex flex-wrap items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center gap-3">
            <Link
              href="/sales/invoices"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-slate-900">{invoice.invoiceNumber}</h2>
                <span
                  className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                    invoice.status === 'Cancelled'
                      ? 'bg-rose-100 text-rose-700'
                      : invoice.paymentStatus === 'Paid'
                      ? 'bg-emerald-100 text-emerald-700'
                      : invoice.paymentStatus === 'Partial'
                      ? 'bg-amber-100 text-amber-700'
                      : 'bg-red-100 text-red-700'
                  }`}
                >
                  {invoice.status === 'Cancelled' ? 'Cancelled' : invoice.paymentStatus}
                </span>
                <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                  v{invoice.revisionNumber || 1}
                </span>
                {currentInvoice.invoiceType && currentInvoice.invoiceType !== 'TAX_INVOICE' && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700">
                    {getInvoiceTypeLabel(currentInvoice.invoiceType)}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Customer: <span className="font-medium text-slate-700">{customer.name || invoice.customer?.name}</span> • Date: {formatDate(invoice.date)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Live HSN/SAC Visibility Toggle before Download/Print */}
            <label
              className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl cursor-pointer select-none transition"
              title="Toggle HSN/SAC Code column visibility in preview, print, and PDF without deleting item HSN codes"
            >
              <input
                type="checkbox"
                checked={effectiveShowHsn}
                disabled={savingHsnToggle}
                onChange={(e) => handleToggleShowHsn(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
              />
              <span>Show HSN/SAC Code in Invoice</span>
            </label>

            <Link
              href={`/sales/invoices/${currentInvoice.id}/edit`}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl shadow-xs transition"
              title="Edit permitted invoice details"
            >
              <Edit className="w-3.5 h-3.5 text-slate-600" />
              <span>Edit</span>
            </Link>

            {!currentInvoice.isDeleted && (
              <button
                onClick={() => setShowDeleteModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl shadow-xs transition"
                title="Move to Recently Deleted (7-day recovery)"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>Delete</span>
              </button>
            )}

            <button
              onClick={() => setIsAuditModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl shadow-xs transition"
              title="View complete invoice change history and audit trail"
            >
              <History className="w-3.5 h-3.5" />
              <span>Audit Trail</span>
            </button>

            <button
              onClick={() => setIsCompareModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl shadow-xs transition"
              title="Compare any two invoice versions"
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>Compare Versions</span>
            </button>

            {invoice.whatsappSharedAt && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold rounded-xl">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Shared
              </span>
            )}
            <button
              onClick={handleViewPdf}
              disabled={viewing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl shadow-xs transition disabled:opacity-50"
              title="View Tax Invoice PDF on demand in new tab"
            >
              <Eye className="w-3.5 h-3.5 text-indigo-600" />
              <span>{viewing ? 'Opening...' : 'View PDF'}</span>
            </button>
            <button
              onClick={handleDownload}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-950 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 hover:from-amber-300 hover:to-amber-400 rounded-xl shadow-xs shadow-amber-500/20 transition disabled:opacity-50"
              title="Download Tax Invoice PDF directly"
            >
              <Download className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>{downloading ? 'Downloading...' : 'PDF'}</span>
            </button>

            {/* Image (PNG / JPEG) Dropdown & Modal Button */}
            <div className="relative">
              <div className="inline-flex rounded-xl shadow-xs">
                <button
                  type="button"
                  onClick={() => handleDownloadImage('png')}
                  disabled={imageDownloading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-l-xl transition disabled:opacity-50"
                  title="Download Invoice as PNG image"
                >
                  <FileImage className="w-3.5 h-3.5 text-purple-600" />
                  <span>{imageDownloading ? 'Saving...' : 'PNG'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsImageMenuOpen(!isImageMenuOpen)}
                  disabled={imageDownloading}
                  className="px-2 py-2 text-xs font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 border-t border-b border-r border-purple-200 rounded-r-xl transition disabled:opacity-50"
                  title="More image export options (JPEG, Copy Image, Preview)"
                >
                  <ChevronDown className="w-3 h-3" />
                </button>
              </div>

              {isImageMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-slate-200 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100">
                    Invoice Image Options
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadImage('png')}
                    className="w-full text-left px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <FileImage className="w-4 h-4 text-purple-600" />
                      <span>Download PNG</span>
                    </span>
                    <span className="text-[10px] font-bold text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded">Lossless</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadImage('jpeg')}
                    className="w-full text-left px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <FileImage className="w-4 h-4 text-indigo-600" />
                      <span>Download JPEG / JPG</span>
                    </span>
                    <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyImage}
                    className="w-full text-left px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center justify-between border-t border-slate-100"
                  >
                    <span className="flex items-center gap-2">
                      <Copy className="w-4 h-4 text-slate-500" />
                      <span>Copy Image</span>
                    </span>
                    <span className="text-[10px] text-slate-400">Ctrl+V</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsImageMenuOpen(false);
                      setIsImageModalOpen(true);
                    }}
                    className="w-full text-left px-3 py-2 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 border-t border-slate-100"
                  >
                    Preview & Advanced Options...
                  </button>
                </div>
              )}
            </div>

            {currentInvoice.invoiceType === 'QUOTATION' && !currentInvoice.convertedToInvoiceId && (
              <button
                type="button"
                onClick={handleConvertQuotation}
                disabled={converting}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs transition disabled:opacity-50"
                title="Convert this quotation to an official tax invoice"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>{converting ? 'Converting...' : 'Convert to Invoice'}</span>
              </button>
            )}

            <button
              onClick={() => setIsWhatsAppOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </button>
            <button
              type="button"
              onClick={() => setIsThermalModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition"
              title="Print 80mm or 58mm Thermal POS Receipt"
            >
              <Receipt className="w-3.5 h-3.5 text-slate-600" />
              <span>Thermal POS</span>
            </button>
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition"
            >
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              <span>Print</span>
            </button>
          </div>
        </div>
      )}

      {/* A4 Printable Document Container (Exact 210 × 297 mm with proportional responsive preview scaling) */}
      <div ref={previewViewportRef} className="invoice-preview-viewport">
        <div
          className="invoice-preview-stage"
          style={
            !isDesignerPreview && previewScale < 1
              ? {
                  width: `${Math.round(794 * previewScale)}px`,
                  height: sheetHeight ? `${Math.ceil(sheetHeight * previewScale)}px` : 'auto',
                }
              : undefined
          }
        >
          <div
            className="invoice-preview-scaler"
            style={
              !isDesignerPreview && previewScale < 1
                ? {
                    transform: `scale(${previewScale})`,
                    transformOrigin: 'top left',
                    width: '210mm',
                  }
                : undefined
            }
          >
            <div
              id="printable-invoice-document"
              ref={printRef}
              style={fontStyle}
              className={`print-container invoice-a4-sheet bg-white shadow-lg border border-slate-200 print:border-none print:shadow-none print:rounded-none print:m-0 text-slate-900 ${radiusClass} ${fontScaleClass}`}
            >
              <div className="invoice-a4-inner">
              {/* Top Title Banner */}
              <div className="w-full min-h-[28px] py-1.5 px-3 mb-3 bg-[#EEF2F9] text-[#1E3A8A] font-bold text-[11.5px] tracking-wide uppercase flex items-center justify-center text-center leading-none rounded-[3px]">
                {getInvoiceTypeTitle(currentInvoice.invoiceType)}
              </div>

              {/* Header Row: Original AT Logo & Business Details */}
              <div
                className={`pb-3 border-b border-[#E2E8F0] invoice-avoid-break ${
                  design.logoPosition === 'center'
                    ? 'flex flex-col items-center text-center gap-2'
                    : 'flex items-start justify-between gap-4'
                }`}
              >
                {/* Logo */}
                {design.logoPosition !== 'hidden' && (
                  <div
                    className={
                      design.logoPosition === 'center'
                        ? 'flex justify-center shrink-0'
                        : design.logoPosition === 'right'
                        ? 'order-2 flex items-start justify-end shrink-0'
                        : 'order-1 flex items-start justify-start shrink-0'
                    }
                  >
                    <div
                      className="relative flex items-center justify-center rounded-2xl overflow-hidden border border-[#CBD5E1] shrink-0 bg-white p-1.5"
                      style={{
                        width: `${effectiveLogoPx}px`,
                        height: `${effectiveLogoPx}px`,
                      }}
                    >
                      <img
                        src={business.logoUrl || '/brand/logo.png'}
                        crossOrigin="anonymous"
                        alt={business.companyName}
                        className="w-full h-full object-contain"
                      />
                    </div>
                  </div>
                )}

                {/* Business Contact */}
                <div
                  className={`flex-1 min-w-0 flex flex-col justify-start pt-0.5 ${
                    design.logoPosition === 'center'
                      ? 'w-full text-center items-center'
                      : design.logoPosition === 'hidden'
                      ? 'w-full text-left items-start'
                      : design.logoPosition === 'right'
                      ? 'order-1 text-left items-start'
                      : 'order-2 text-right items-end'
                  }`}
                >
                  <h1 className="text-[22px] font-bold tracking-tight text-[#0F172A] leading-tight whitespace-nowrap">
                    {business.companyName}
                  </h1>
                  {design.showTagline && business.tagline && (
                    <p className="text-[11px] font-bold tracking-normal text-[#1E3A8A] mt-0.5 whitespace-nowrap">
                      {business.tagline}
                    </p>
                  )}
                  <p className="text-[10.5px] text-[#475569] mt-1 font-normal leading-snug">
                    {business.address}
                  </p>
                  {design.showContactInfo && (
                    <p className="text-[10.5px] text-[#475569] mt-1 leading-snug whitespace-nowrap">
                      <span>
                        Phone no.: <strong className="font-bold text-[#0F172A]">{business.phone}</strong>
                      </span>
                      <span className="mx-1.5">•</span>
                      <span>
                        Email: <strong className="font-bold text-[#0F172A]">{business.email}</strong>
                      </span>
                    </p>
                  )}
                  {isValidBusinessGstin(business.gstin) && (
                    <p className="text-[10.5px] text-[#475569] mt-0.5 whitespace-nowrap">
                      GSTIN: <strong className="font-bold text-[#0F172A]">{business.gstin}</strong>
                    </p>
                  )}
                </div>
              </div>

              {/* Party and Invoice Details Row (Symmetric 50/50 split, top-aligned with centered divider) */}
              <div className="grid grid-cols-2 gap-0 pt-3 pb-3.5 border-b border-[#E2E8F0] items-stretch invoice-avoid-break">
                {design.swapCustomerMetaPosition ? (
                  <>
                    {/* Swapped: Invoice Details on Left */}
                    <div className="min-w-0 border-r border-[#E2E8F0] pr-5 flex flex-col justify-start text-left leading-snug">
                      <div className="text-[10px] font-bold uppercase tracking-wide mb-1 text-[#1E3A8A]">
                        {design.invoiceMetaTitle || 'INVOICE DETAILS'}
                      </div>
                      <div className="inline-grid grid-cols-[auto_auto] gap-x-2 gap-y-1 items-baseline w-fit text-[10.5px] text-[#475569]">
                        <span className="whitespace-nowrap">{getInvoiceNumberLabel(currentInvoice.invoiceType)}</span>
                        <strong className="text-[12px] font-bold text-[#0F172A] whitespace-nowrap">{invoice.invoiceNumber}</strong>
                        <span className="whitespace-nowrap">Date:</span>
                        <strong className="font-bold text-[#0F172A] whitespace-nowrap">{formatDate(invoice.date)}</strong>
                        <span className="whitespace-nowrap">Payment Mode:</span>
                        <strong className="font-bold text-[#0F172A] whitespace-nowrap">{invoice.paymentMode || 'Cash'}</strong>
                        {invoice.dueDate && (
                          <>
                            <span className="whitespace-nowrap">Due Date:</span>
                            <span className="font-semibold text-[#0F172A] whitespace-nowrap">{formatDate(invoice.dueDate)}</span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Bill To on Right */}
                    <div className="min-w-0 pl-5 flex flex-col justify-start text-right leading-snug">
                      <div className="text-[10px] font-bold uppercase tracking-wide mb-1 text-[#1E3A8A]">
                        {design.customerCardTitle || 'BILLED TO'}
                      </div>
                      <div className="text-[13.5px] font-bold text-[#0F172A] leading-snug">
                        {customer.name || invoice.customer?.name || 'Walk-in Customer'}
                      </div>
                      {(customer.phone || invoice.customer?.phone) && (
                        <div className="text-[10.5px] text-[#475569] mt-0.5 whitespace-nowrap">
                          Contact No.: <strong className="font-bold text-[#0F172A]">{customer.phone || invoice.customer?.phone}</strong>
                        </div>
                      )}
                      {(customer.email || invoice.customer?.email) && (
                        <div className="text-[10.5px] text-[#475569] mt-0.5">
                          Email: {customer.email || invoice.customer.email}
                        </div>
                      )}
                      {(customer.address || invoice.customer?.address) && (
                        <div className="text-[10.5px] text-[#475569] mt-0.5 leading-snug">
                          Address: {customer.address || invoice.customer.address}
                        </div>
                      )}
                      <div className="text-[10.5px] text-[#475569] mt-0.5">
                        State: {customer.state || invoice.customer?.state || 'Gujarat'} (Code: {customer.stateCode || invoice.customer?.stateCode || '24'})
                      </div>
                      {(customer.gstin || invoice.customer?.gstin) && (customer.gstin || invoice.customer?.gstin).trim() && (customer.gstin || invoice.customer?.gstin) !== 'null' && (
                        <div className="text-[10.5px] text-[#475569] mt-0.5 whitespace-nowrap">
                          GSTIN: <strong className="font-bold text-[#0F172A]">{customer.gstin || invoice.customer?.gstin}</strong>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {/* Normal: Bill To on Left */}
                    <div className="min-w-0 border-r border-[#E2E8F0] pr-5 flex flex-col justify-start leading-snug">
                      <div className="text-[10px] font-bold uppercase tracking-wide mb-1 text-[#1E3A8A]">
                        {design.customerCardTitle || 'BILLED TO'}
                      </div>
                      <div className="text-[13.5px] font-bold text-[#0F172A] leading-snug">
                        {customer.name || invoice.customer?.name || 'Walk-in Customer'}
                      </div>
                      {(customer.phone || invoice.customer?.phone) && (
                        <div className="text-[10.5px] text-[#475569] mt-0.5 whitespace-nowrap">
                          Contact No.: <strong className="font-bold text-[#0F172A]">{customer.phone || invoice.customer?.phone}</strong>
                        </div>
                      )}
                      {(customer.email || invoice.customer?.email) && (
                        <div className="text-[10.5px] text-[#475569] mt-0.5">
                          Email: {customer.email || invoice.customer.email}
                        </div>
                      )}
                      {(customer.address || invoice.customer?.address) && (
                        <div className="text-[10.5px] text-[#475569] mt-0.5 leading-snug">
                          Address: {customer.address || invoice.customer.address}
                        </div>
                      )}
                      <div className="text-[10.5px] text-[#475569] mt-0.5">
                        State: {customer.state || invoice.customer?.state || 'Gujarat'} (Code: {customer.stateCode || invoice.customer?.stateCode || '24'})
                      </div>
                      {(customer.gstin || invoice.customer?.gstin) && (customer.gstin || invoice.customer?.gstin).trim() && (customer.gstin || invoice.customer?.gstin) !== 'null' && (
                        <div className="text-[10.5px] text-[#475569] mt-0.5 whitespace-nowrap">
                          GSTIN: <strong className="font-bold text-[#0F172A]">{customer.gstin || invoice.customer?.gstin}</strong>
                        </div>
                      )}
                    </div>

                    {/* Invoice Details on Right (Two-column aligned label/value grid, single-line rows) */}
                    <div className="min-w-0 pl-5 flex flex-col justify-start items-end text-right leading-snug">
                      <div className="text-[10px] font-bold uppercase tracking-wide mb-1 text-[#1E3A8A]">
                        {design.invoiceMetaTitle || 'INVOICE DETAILS'}
                      </div>
                      <div className="inline-grid grid-cols-[auto_auto] gap-x-2 gap-y-1 items-baseline text-[10.5px] text-[#475569]">
                        <span className="text-right whitespace-nowrap">{getInvoiceNumberLabel(currentInvoice.invoiceType)}</span>
                        <strong className="text-right text-[12px] font-bold text-[#0F172A] whitespace-nowrap">{invoice.invoiceNumber}</strong>
                        <span className="text-right whitespace-nowrap">Date:</span>
                        <strong className="text-right font-bold text-[#0F172A] whitespace-nowrap">{formatDate(invoice.date)}</strong>
                        <span className="text-right whitespace-nowrap">Payment Mode:</span>
                        <strong className="text-right font-bold text-[#0F172A] whitespace-nowrap">{invoice.paymentMode || 'Cash'}</strong>
                        {invoice.dueDate && (
                          <>
                            <span className="text-right whitespace-nowrap">Due Date:</span>
                            <span className="text-right font-semibold text-[#0F172A] whitespace-nowrap">{formatDate(invoice.dueDate)}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Line Items Table (Full 100% container width, calibrated non-overflowing columns) */}
              <div className="mt-3 mb-3">
                <table className="w-full table-fixed text-left border-collapse border border-[#CBD5E1]">
                  <thead>
                    <tr className="text-[10px] uppercase font-bold tracking-[0.02em] bg-[#EEF2F9] text-[#0F172A] border-b border-[#CBD5E1]">
                      {design.showSerialColumn && (
                        <th className="py-2 px-1.5 w-[34px] text-center align-middle border-r border-[#CBD5E1] whitespace-nowrap">#</th>
                      )}
                      <th className="py-2 px-2.5 text-left align-middle border-r border-[#CBD5E1]">ITEM NAME &amp; SPECIFICATIONS</th>
                      {design.showHsnColumn && (
                        <th className="py-2 px-1.5 text-center align-middle w-[78px] border-r border-[#CBD5E1] whitespace-nowrap">HSN</th>
                      )}
                      <th className="py-2 px-1.5 text-center align-middle w-[44px] border-r border-[#CBD5E1] whitespace-nowrap">QTY</th>
                      {design.showUnitColumn && (
                        <th className="py-2 px-1.5 text-center align-middle w-[54px] border-r border-[#CBD5E1] whitespace-nowrap">UNIT</th>
                      )}
                      {design.showDiscountColumn && (
                        <th className="py-2 px-1.5 text-right align-middle w-[68px] border-r border-[#CBD5E1] whitespace-nowrap">DISC</th>
                      )}
                      <th className="py-2 px-2 text-center align-middle w-[96px] leading-tight border-r border-[#CBD5E1]">
                        PRICE /<br />UNIT
                      </th>
                      <th className="py-2 px-2.5 text-right align-middle w-[104px] whitespace-nowrap">AMOUNT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#CBD5E1] text-[11px]">
                    {orderedItems.map((item: any, idx: number) => (
                      <tr
                        key={item.id || idx}
                        className="bg-white hover:bg-slate-50/50"
                      >
                        {design.showSerialColumn && (
                          <td className={`${isCompactTable ? 'py-1.5' : 'py-2'} px-1.5 text-center align-middle font-normal text-[#64748B] border-r border-[#CBD5E1] whitespace-nowrap`}>
                            {idx + 1}
                          </td>
                        )}
                        <td className={`${isCompactTable ? 'py-1.5' : 'py-2'} px-2.5 text-left align-middle border-r border-[#CBD5E1] break-words`}>
                          <div className={`font-bold ${isCompactTable ? 'text-[10.5px]' : 'text-[11.5px]'} text-[#0F172A] leading-snug`}>
                            {item.description || item.product?.name}
                          </div>
                          {(() => {
                            const warrantyInfo = resolveItemWarrantyDisplay(item);
                            const hasSerial = Boolean(item.serialNumber);
                            const hasWarranty = design.showWarrantyColumn && warrantyInfo.show;
                            if (!hasSerial && !hasWarranty) return null;
                            return (
                              <div className="text-[9.5px] text-[#1E3A8A] font-semibold mt-0.5 flex flex-wrap items-center gap-1 leading-snug">
                                {hasSerial && <span>S/N: {item.serialNumber}</span>}
                                {hasSerial && hasWarranty && <span>•</span>}
                                {hasWarranty && <span>{warrantyInfo.formatted}</span>}
                              </div>
                            );
                          })()}
                        </td>
                        {design.showHsnColumn && (
                          <td className={`${isCompactTable ? 'py-1.5' : 'py-2'} px-1.5 text-center align-middle text-[#475569] border-r border-[#CBD5E1] tabular-nums whitespace-nowrap text-[10.5px]`}>
                            {item.hsn || '8471'}
                          </td>
                        )}
                        <td className={`${isCompactTable ? 'py-1.5' : 'py-2'} px-1.5 text-center align-middle font-bold text-[#0F172A] border-r border-[#CBD5E1] tabular-nums whitespace-nowrap`}>
                          {item.quantity}
                        </td>
                        {design.showUnitColumn && (
                          <td className={`${isCompactTable ? 'py-1.5' : 'py-2'} px-1.5 text-center align-middle text-[#475569] border-r border-[#CBD5E1] whitespace-nowrap`}>
                            {item.unit || 'Pcs'}
                          </td>
                        )}
                        {design.showDiscountColumn && (
                          <td className={`${isCompactTable ? 'py-1.5' : 'py-2'} px-1.5 text-right align-middle text-emerald-700 font-semibold border-r border-[#CBD5E1] tabular-nums whitespace-nowrap`}>
                            {item.discountAmount ? formatCurrency(item.discountAmount) : '-'}
                          </td>
                        )}
                        <td className={`${isCompactTable ? 'py-1.5' : 'py-2'} px-2 text-right align-middle text-[#334155] font-medium border-r border-[#CBD5E1] tabular-nums whitespace-nowrap`}>
                          {formatCurrency(item.rate)}
                        </td>
                        <td className={`${isCompactTable ? 'py-1.5' : 'py-2'} px-2.5 text-right align-middle font-bold text-[#0F172A] ${isCompactTable ? 'text-[10.5px]' : 'text-[11.5px]'} tabular-nums whitespace-nowrap`}>
                          {formatCurrency(item.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#F1F5F9] font-bold text-[11.5px] border-t border-[#CBD5E1]">
                      <td
                        colSpan={
                          (design.showSerialColumn ? 1 : 0) +
                          1 +
                          (design.showHsnColumn ? 1 : 0) +
                          1 +
                          (design.showUnitColumn ? 1 : 0) +
                          (design.showDiscountColumn ? 1 : 0) +
                          1
                        }
                        className="py-2 px-2.5 text-right align-middle text-[#0F172A] border-r border-[#CBD5E1] whitespace-nowrap"
                      >
                        Total
                      </td>
                      <td className="py-2 px-2.5 text-right align-middle font-bold text-[#0F172A] text-[11.5px] tabular-nums whitespace-nowrap">
                        {formatCurrency(invoice.subtotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Amount in words and Financial summary (Unified 12-col grid, no divider above) */}
              <div className="grid grid-cols-12 gap-4 pt-0.5 pb-0.5 invoice-avoid-break">
                {/* Amount In Words & Optional Bank Info */}
                <div className="col-span-7 min-w-0 space-y-2">
                  <div>
                    <div className="text-[9.5px] font-bold text-[#64748B] uppercase tracking-wide mb-1 leading-none">
                      INVOICE AMOUNT IN WORDS:
                    </div>
                    <div className="min-h-[30px] flex items-center font-bold text-[#1E293B] text-[11px] italic bg-[#F8FAFC] px-3 py-1.5 rounded-lg border border-[#CBD5E1] leading-snug">
                      {numberToWords(grandTotal)}
                    </div>
                  </div>

                  {/* Quality Guarantee Box */}
                  <div className="flex flex-col justify-center px-3 py-2 bg-[#F8FAFC] rounded-lg border border-[#CBD5E1] text-[10px] text-[#334155] leading-relaxed">
                    <span className="font-bold text-[#1E3A8A] block mb-0.5">Description &amp; Condition:</span>
                    <span>{dynamicContent.descriptionNote}</span>
                  </div>

                  {/* Bank & UPI Details (Side Position) */}
                  {design.bankDetailsPosition === 'left' && (
                    <div className="flex items-center justify-between gap-3 px-3 py-2 bg-[#F8FAFC] rounded-lg border border-[#CBD5E1] text-[10px] text-[#334155] leading-[1.45]">
                      <div className="flex-1 min-w-0 flex flex-col justify-center space-y-0.5">
                        <span className="font-bold block mb-0.5 text-[#1E3A8A]">
                          Bank &amp; Payment Details:
                        </span>
                        <div>Bank Name: <span className="font-medium text-[#1E293B]">{business.bankName}</span></div>
                        <div>Account No.: <span className="font-medium text-[#1E293B]">{business.accountNumber}</span></div>
                        <div>IFSC Code: <span className="font-medium text-[#1E293B]">{business.ifscCode}</span></div>
                        <div>UPI ID: <span className="font-bold text-[#1E3A8A]">{business.upiId}</span></div>
                      </div>
                      {design.showUpiQrCode && (
                        <div className="flex flex-col items-center justify-center text-center shrink-0">
                          <div className="rounded-lg border border-[#CBD5E1] bg-white p-1">
                            <img
                              src={qrCodeUrl}
                              crossOrigin="anonymous"
                              alt="UPI QR Code"
                              style={{ width: `${effectiveQrPx}px`, height: `${effectiveQrPx}px` }}
                              className="object-contain block"
                            />
                          </div>
                          <span className="text-[8.5px] text-[#64748B] leading-none mt-1 whitespace-nowrap">Scan &amp; Pay</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Calculations Breakdown (Rebalanced card — Received / Paid and Balance Due omitted) */}
                <div className="col-span-5 min-w-0 text-[11px]">
                  <div className="text-[9.5px] font-bold text-[#64748B] uppercase tracking-wide mb-1 leading-none">
                    AMOUNT SUMMARY:
                  </div>
                  <div className="bg-white rounded-xl border border-[#CBD5E1] overflow-hidden">
                    <div className="px-3.5 py-1.5 divide-y divide-slate-100">
                      <div className="flex items-center justify-between gap-3 py-1.5 leading-snug">
                        <span className="text-[#475569] font-medium whitespace-nowrap">Sub Total:</span>
                        <span className="font-bold text-[#0F172A] tabular-nums whitespace-nowrap">{formatCurrency(invoice.subtotal)}</span>
                      </div>
                      {invoice.discountAmount > 0 && (
                        <div className="flex items-center justify-between gap-3 py-1.5 leading-snug text-emerald-700">
                          <span className="font-medium whitespace-nowrap">Discount {invoice.discountPercent ? `(${invoice.discountPercent}%)` : ''}:</span>
                          <span className="font-semibold tabular-nums whitespace-nowrap">- {formatCurrency(invoice.discountAmount)}</span>
                        </div>
                      )}
                      {(() => {
                        const isNoTax = currentInvoice.invoiceType === 'BILL_OF_SUPPLY' ||
                                        currentInvoice.invoiceType === 'NON_GST' ||
                                        currentInvoice.invoiceType === 'PROFORMA' ||
                                        currentInvoice.invoiceType === 'QUOTATION' ||
                                        currentInvoice.invoiceType === 'CASH_MEMO' ||
                                        currentInvoice.taxConfiguration === 'NONE' ||
                                        (!invoice.cgst && !invoice.sgst && !invoice.igst);
                        const isExempt = currentInvoice.taxConfiguration === 'EXEMPT';
                        const isIgst = currentInvoice.taxConfiguration === 'IGST';

                        if (isNoTax) return null;

                        if (isExempt) {
                          return (
                            <div className="flex items-center justify-between gap-3 py-1.5 leading-snug text-slate-500">
                              <span className="whitespace-nowrap">GST (Exempt / Nil-Rated):</span>
                              <span className="font-medium tabular-nums whitespace-nowrap">₹0.00 (0%)</span>
                            </div>
                          );
                        }

                        if (isIgst) {
                          return (
                            <>
                              {invoice.taxableAmount > 0 && (
                                <div className="flex items-center justify-between gap-3 py-1.5 leading-snug">
                                  <span className="text-[#475569] font-medium whitespace-nowrap">Taxable Value:</span>
                                  <span className="font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">{formatCurrency(invoice.taxableAmount)}</span>
                                </div>
                              )}
                              {invoice.igst > 0 && (
                                <div className="flex items-center justify-between gap-3 py-1.5 leading-snug text-[#475569]">
                                  <span className="font-medium whitespace-nowrap">IGST (18%):</span>
                                  <span className="tabular-nums whitespace-nowrap">{formatCurrency(invoice.igst)}</span>
                                </div>
                              )}
                            </>
                          );
                        }

                        return (
                          <>
                            {invoice.taxableAmount > 0 && (
                              <div className="flex items-center justify-between gap-3 py-1.5 leading-snug">
                                <span className="text-[#475569] font-medium whitespace-nowrap">Taxable Value:</span>
                                <span className="font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">{formatCurrency(invoice.taxableAmount)}</span>
                              </div>
                            )}
                            {invoice.cgst > 0 && (
                              <div className="flex items-center justify-between gap-3 py-1.5 leading-snug text-[#475569]">
                                <span className="font-medium whitespace-nowrap">CGST (9%):</span>
                                <span className="tabular-nums whitespace-nowrap">{formatCurrency(invoice.cgst)}</span>
                              </div>
                            )}
                            {invoice.sgst > 0 && (
                              <div className="flex items-center justify-between gap-3 py-1.5 leading-snug text-[#475569]">
                                <span className="font-medium whitespace-nowrap">SGST (9%):</span>
                                <span className="tabular-nums whitespace-nowrap">{formatCurrency(invoice.sgst)}</span>
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[#EEF2F9] border-t border-[#CBD5E1] text-[13.5px] font-bold text-[#0F172A] leading-none">
                      <span className="whitespace-nowrap shrink-0">Grand Total:</span>
                      <span className="text-[14.5px] font-extrabold text-[#1E3A8A] tabular-nums whitespace-nowrap shrink-0">
                        {formatCurrency(grandTotal)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Full Width Bank Details Option */}
              {design.bankDetailsPosition === 'full' && (
                <div className="my-2 flex items-center justify-between gap-3 px-3 py-2 bg-[#F8FAFC] rounded-lg border border-[#CBD5E1] text-[10px] text-[#334155] leading-[1.45] invoice-avoid-break">
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <span className="font-bold block mb-0.5 text-[#1E3A8A]">
                      Bank &amp; Payment Details:
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <div>Bank Name: <span className="font-medium text-[#1E293B]">{business.bankName}</span></div>
                      <div>Account No.: <span className="font-medium text-[#1E293B]">{business.accountNumber}</span></div>
                      <div>IFSC Code: <span className="font-medium text-[#1E293B]">{business.ifscCode}</span></div>
                      <div>UPI ID: <span className="font-bold text-[#1E3A8A]">{business.upiId}</span></div>
                    </div>
                  </div>
                  {design.showUpiQrCode && (
                    <div className="flex flex-col items-center justify-center text-center shrink-0">
                      <div className="rounded-lg border border-[#CBD5E1] bg-white p-1">
                        <img
                          src={qrCodeUrl}
                          crossOrigin="anonymous"
                          alt="UPI QR Code"
                          style={{ width: `${effectiveQrPx}px`, height: `${effectiveQrPx}px` }}
                          className="object-contain block"
                        />
                      </div>
                      <span className="text-[8.5px] text-[#64748B] leading-none mt-1 whitespace-nowrap">Scan &amp; Pay</span>
                    </div>
                  )}
                </div>
              )}

              {/* Terms and Signature Footer (Aligned flush to left & right invoice edges) */}
              <div className="grid grid-cols-12 gap-4 pt-2.5 items-end border-t border-[#E2E8F0] mt-3 invoice-avoid-break">
                {/* Terms and Conditions */}
                {design.termsPosition !== 'hidden' ? (
                  <div className="col-span-8 min-w-0 text-[9.5px] text-[#475569] leading-[1.4]">
                    <div className="font-bold uppercase tracking-wide mb-1 text-[#1E3A8A]">
                      TERMS AND CONDITIONS:
                    </div>
                    <div className="whitespace-pre-line text-[#475569]">
                      {dynamicContent.termsList.join('\n')}
                    </div>
                  </div>
                ) : (
                  <div className="col-span-8"></div>
                )}

                {/* Authorized Signatory (Right-edge aligned flush with invoice margin) */}
                <div
                  className={`col-span-4 min-w-0 flex flex-col ${
                    design.signatoryPosition === 'left'
                      ? 'items-start text-left'
                      : design.signatoryPosition === 'center'
                      ? 'items-center text-center'
                      : 'items-end text-right'
                  }`}
                >
                  <div className="text-[10px] font-bold text-[#0F172A] leading-snug mb-1 whitespace-nowrap">
                    For: {business.companyName}
                  </div>
                  {design.showSignatureImage && (
                    <div
                      className="relative flex items-center"
                      style={{ height: `${effectiveSigPx}px`, maxWidth: '140px' }}
                    >
                      <img
                        src={business.signatureUrl || '/brand/signature.jpeg'}
                        crossOrigin="anonymous"
                        alt="Authorized Signatory"
                        className={`h-full w-auto max-w-full object-contain ${
                          design.signatoryPosition === 'left'
                            ? 'object-left'
                            : design.signatoryPosition === 'center'
                            ? 'object-center'
                            : 'object-right'
                        }`}
                      />
                    </div>
                  )}
                  <div
                    className={`w-full text-[10px] font-bold text-[#0F172A] border-t border-[#CBD5E1] pt-1.5 mt-1 leading-none whitespace-nowrap ${
                      design.signatoryPosition === 'left'
                        ? 'text-left'
                        : design.signatoryPosition === 'center'
                        ? 'text-center'
                        : 'text-right'
                    }`}
                  >
                    {design.signatoryTitle || 'Authorized Signatory'}
                  </div>
                </div>
              </div>

              {/* Footer Note */}
              <div className="mt-2.5 pt-2 border-t border-[#E2E8F0] flex items-center justify-center text-center text-[9.5px] text-[#94A3B8] leading-snug invoice-avoid-break">
                {design.footerText || business.footer}
              </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* WhatsApp Share Modal */}
      {isWhatsAppOpen && (
        <WhatsAppShareModal
          isOpen={isWhatsAppOpen}
          onClose={() => setIsWhatsAppOpen(false)}
          invoice={currentInvoice}
          settings={business}
          design={design}
          showHsn={effectiveShowHsn}
          invoiceElementId="printable-invoice-document"
          onShared={() => {
            setCurrentInvoice({ ...currentInvoice, whatsappSharedAt: new Date().toISOString() });
          }}
        />
      )}

      {/* Invoice Change History / Audit Trail Modal */}
      <InvoiceAuditHistoryModal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
        invoice={currentInvoice}
      />

      {/* Invoice Version Comparison Modal */}
      <InvoiceVersionCompareModal
        isOpen={isCompareModalOpen}
        onClose={() => setIsCompareModalOpen(false)}
        invoice={currentInvoice}
      />

      {/* Soft Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="p-6 border-b border-slate-100 bg-rose-50/50 flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-600 shadow-xs">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 tracking-tight">
                  Move to Recently Deleted?
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Invoice: <span className="font-mono font-bold text-slate-800">{currentInvoice.invoiceNumber}</span>
                </p>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed font-medium">
                Move this invoice to Recently Deleted? It can be recovered for 7 days.
              </p>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Deletion Reason (Optional)
                </label>
                <input
                  type="text"
                  value={deletionReason}
                  onChange={(e) => setDeletionReason(e.target.value)}
                  placeholder="e.g. Returned by customer, entered in error..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-rose-600"
                />
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                disabled={deleting}
                className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSoftDelete}
                disabled={deleting}
                className="px-5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition disabled:opacity-50"
              >
                {deleting ? 'Moving...' : 'Move to Recently Deleted'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Image Export Modal */}
      <InvoiceImageModal
        isOpen={isImageModalOpen}
        onClose={() => setIsImageModalOpen(false)}
        invoice={currentInvoice}
        settings={business}
        customDesign={design}
        onShareWhatsApp={() => {
          setIsImageModalOpen(false);
          setIsWhatsAppOpen(true);
        }}
      />

      {/* Thermal POS Receipt Print Modal */}
      <ThermalPrintModal
        isOpen={isThermalModalOpen}
        onClose={() => setIsThermalModalOpen(false)}
        invoice={currentInvoice}
        business={business}
      />

      {/* Image Copied Toast Notification */}
      {imageCopied && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900/95 backdrop-blur-md text-white text-xs font-bold px-4 py-3 rounded-2xl shadow-2xl border border-slate-700/60 flex items-center gap-2.5 animate-in slide-in-from-bottom-2 duration-150">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Invoice image copied to clipboard! Ready to paste into WhatsApp Web or Email.</span>
        </div>
      )}
    </div>
  );
}

