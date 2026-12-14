"use client";

export default function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="px-5 py-2 rounded-md bg-brand-yellow font-semibold text-sm">
      Print
    </button>
  );
}
