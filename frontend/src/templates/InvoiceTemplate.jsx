import React, { forwardRef } from 'react';
import Logo from "../assets/logo.png";
import { buildFeeLines, buildTaxLines, formatPesoAmount } from "../utils/feeLines";

const Colors = {
  green: "#2bb673",
  ink: "#111827",
  mute: "#6b7280",
};

const InvoiceTemplate = forwardRef(({ invoice }, ref) => {
  const refunded = invoice.refund_status === "refunded";
  const refundInProgress = ["not_started", "processing", "awaiting_claim", "failed"].includes(invoice.refund_status);
  return (
    <div ref={ref} className="bg-white text-sm" style={{ color: Colors.ink }}>
      {invoice.is_test && (
        <div className="mb-4 rounded-md border border-amber-400 bg-amber-100 px-3 py-2 text-center text-xs font-bold text-amber-900">
          TEST MODE — no real money was charged. This is not an official receipt.
        </div>
      )}
      {/* PAID / REFUNDED WATERMARK */}
      <div
        className={`absolute top-16 right-12 opacity-10 pointer-events-none transform rotate-[-15deg] select-none text-[5rem] font-black tracking-widest border-[6px] rounded-lg px-8 py-2 ${
          refunded ? "border-slate-500 text-slate-500" : "border-green-500 text-green-500"
        }`}
      >
        {refunded ? "REFUNDED" : "PAID"}
      </div>
      
      {/* HEADER */}
      <div className="flex flex-col md:flex-row justify-between items-start border-b pb-6 mb-6" style={{ borderColor: "#e5e7eb" }}>
        <div className="flex items-center gap-3">
          <img src={Logo} alt="Talk2Doc" className="w-10 h-10 object-contain rounded-lg" />
          <div>
            <h1 className="text-xl font-bold tracking-tight" style={{ color: Colors.ink }}>Talk2Doc</h1>
            <p className="text-xs font-semibold tracking-wider" style={{ color: Colors.mute }}>TELEHEALTH PLATFORM</p>
          </div>
        </div>
        
        <div className="mt-4 md:mt-0 text-right">
          <div className="inline-block bg-slate-900 text-white text-xs font-bold px-3 py-1 rounded">PROOF OF PAYMENT</div>
          
          <div className="mt-4 space-y-1">
            <p><span className="text-xs" style={{ color: Colors.mute }}>Reference No:</span> <strong className="font-mono">{invoice.invoice_no}</strong></p>
            <p><span className="text-xs" style={{ color: Colors.mute }}>Date Issued:</span> <strong>{invoice.date_issued}</strong></p>
            <p><span className="text-xs" style={{ color: Colors.mute }}>Time:</span> <strong>{invoice.time_issued}</strong></p>
          </div>
        </div>
      </div>

      {/* PAID BY & PAYMENT FOR */}
      <div className="flex flex-col md:flex-row justify-between gap-8 mb-8 pb-8 border-b" style={{ borderColor: "#e5e7eb" }}>
        <div className="flex-1">
          <p className="text-xs font-bold tracking-wider mb-2" style={{ color: Colors.mute }}>PAID BY</p>
          <h2 className="text-base font-bold">{invoice.patient_name}</h2>
        </div>

        <div className="flex-1 md:text-right">
          <p className="text-xs font-bold tracking-wider mb-2" style={{ color: Colors.mute }}>PAYMENT FOR</p>
          <p className="font-bold">Online consultation with {invoice.doctor_name}</p>
          <p className="text-xs mb-1" style={{ color: Colors.mute }}>{invoice.doctor_specialization}</p>
          <p className="text-xs mb-1"><span style={{ color: Colors.mute }}>Appointment:</span> <strong style={{ color: Colors.green }}>{invoice.appointment_ref}</strong></p>
          <p className="text-xs"><span style={{ color: Colors.mute }}>Schedule:</span> <strong>{invoice.consultation_date}, {invoice.time_slot}</strong></p>
        </div>
      </div>

      {/* TOTALS ROW */}
      <div className="flex flex-col md:flex-row justify-between gap-8 mb-12">
        <div className="flex-1 bg-slate-50 p-4 rounded-lg border" style={{ borderColor: "#e5e7eb" }}>
          <div className="flex justify-between items-start mb-4">
            <p className="text-xs font-bold tracking-wider" style={{ color: Colors.mute }}>PAYMENT<br/>BREAKDOWN</p>
            <div className="text-[0.625rem] font-bold px-2 py-1 rounded" style={{ backgroundColor: "#dcfce7", color: Colors.green }}>PAID VIA<br/>{invoice.payment_provider.split(" ")[0].toUpperCase()}</div>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between"><span style={{ color: Colors.mute }}>Payment Method:</span> <strong className="text-right">{invoice.payment_method}</strong></div>
            <div className="flex justify-between"><span style={{ color: Colors.mute }}>Payment Provider:</span> <strong className="text-right">{invoice.payment_provider}</strong></div>
            <div className="flex justify-between"><span style={{ color: Colors.mute }}>Transaction Ref:</span> <strong className="text-right font-mono">{invoice.transaction_ref}</strong></div>
            <div className="flex justify-between"><span style={{ color: Colors.mute }}>Paid Timestamp:</span> <strong className="text-right">{new Date(invoice.paid_timestamp).toLocaleString()}</strong></div>
          </div>
        </div>
        
        <div className="flex-1">
          <div className="space-y-3 text-xs mb-4">
            {buildFeeLines(invoice).map((line) => (
              <div key={line.key} className="flex justify-between gap-3">
                <span style={{ color: Colors.mute }}>{line.label}:</span>
                <span className="font-mono shrink-0">{formatPesoAmount(line.amount)}</span>
              </div>
            ))}
            <div className="flex justify-between"><span style={{ color: Colors.mute }}>Discount:</span> <span className="font-mono">{formatPesoAmount(invoice.discount)}</span></div>
          </div>
          <div className="flex justify-between items-center border-t border-b-2 py-3" style={{ borderColor: Colors.ink }}>
            <span className="font-bold tracking-wide">TOTAL AMOUNT PAID:</span>
            <span className="font-mono font-bold text-lg" style={{ color: Colors.green }}>{formatPesoAmount(invoice.gross_amount)}</span>
          </div>
          <div className="space-y-1.5 text-xs mt-4">
            <p className="text-[0.625rem] font-bold tracking-wider" style={{ color: Colors.mute }}>TAX BREAKDOWN</p>
            {buildTaxLines(invoice).map((line) => (
              <div key={line.key} className="flex justify-between gap-3">
                <span style={{ color: Colors.mute }}>{line.label}:</span>
                <span className="font-mono shrink-0">{formatPesoAmount(line.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* REFUND linked to this receipt — the original charge stays on record */}
      {refunded && (
        <div className="mb-8 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <strong>Refunded</strong> — Refund No. {invoice.refund_number || "N/A"}: {formatPesoAmount(invoice.refund_amount)} returned
          {invoice.refund_processed_at ? ` on ${new Date(invoice.refund_processed_at).toLocaleString()}` : ""}
          {invoice.refund_method ? ` via ${invoice.refund_method}` : ""}
          {invoice.refund_reference ? ` (ref ${invoice.refund_reference})` : ""}.
        </div>
      )}
      {refundInProgress && (
        <div className="mb-8 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <strong>Refund in progress</strong> for this payment.
        </div>
      )}

      {/* FOOTER */}
      <div className="mt-12 pt-6 border-t" style={{ borderColor: "#e5e7eb" }}>
        <div className="max-w-md">
          <p className="text-xs font-bold mb-1">Notice to Patient:</p>
          <p className="text-[0.625rem]" style={{ color: Colors.mute }}>This is a system-generated proof of payment from Talk2Doc Telehealth Platform. It is not a BIR-registered official receipt or invoice.</p>
          <p className="text-[0.625rem] mt-1" style={{ color: Colors.mute }}>Thank you for trusting Talk2Doc for your telehealth care.</p>
        </div>
      </div>
      
    </div>
  );
});

InvoiceTemplate.displayName = "InvoiceTemplate";
export default InvoiceTemplate;
