"use client";

// Manifest v2.5 - Unified Single Source Cluster Resolution [Vercel vtu-admin]
import { useEffect, useState, useCallback, useMemo, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Download,
  Loader2,
  X,
  CalendarDays,
  Plane,
  Search,
  Printer,
  Sparkles,
  ArrowLeft,
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  Trash2,
  ArrowRightLeft,
  Split,
  Layers,
  CreditCard,
  RefreshCw,
  MessageSquareText,
} from "lucide-react";
import { Card, CardContent } from "@/shared/components/ui/Card";
import { Button } from "@/shared/components/ui/Button";
import { Input } from "@/shared/components/ui/Input";
import { CurrencyInput } from "@/shared/components/ui/CurrencyInput";
import { Select } from "@/shared/components/ui/Select";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { StatusBadge } from "@/shared/components/ui/Badge";
import { Modal } from "@/shared/components/ui/Modal";
import { ErrorState } from "@/shared/components/ui/ErrorState";
import { formatDateShort, formatDate, cn, downloadFileFromUrl } from "@/shared/lib/utils";
import type { Manifest, Keberangkatan, Jamaah, RegistrationGroup, FlightSegment } from "@/shared/types";
import { mergeEntitiesById, useOperationalStore } from "@/stores/operational-store";
import { extractFilesFromEvent } from "@/shared/lib/file-drop-utils";
import { resolveHotelForKlaster } from "@/shared/lib/hotel-utils";
import { hasPackageTourLeader } from "@/shared/lib/file-standardization";
import { ManifestPembayaranTable } from "./components/ManifestPembayaranTable";
import { useRealtimeListener } from "@/shared/providers/RealtimeProvider";
import { broadcastMutation } from "@/shared/lib/realtime-bus";

type JamaahNoteRecord = {
  id: string;
  jamaahId: string;
  tipe: "INSTAN" | "CUSTOM";
  templateId: string | null;
  isi: string;
  petugas: string | null;
  createdAt: string;
  updatedAt: string;
  legacy?: boolean;
};

type InstantNoteTemplate = {
  id: string;
  label: string;
  teks: string;
  kategori: string | null;
  isActive: boolean;
  urutan: number;
};

// ── Helper Utilities ─────────────────────────────────────────

function isPromoVariant(k: any): boolean {
  if (!k) return false;
  if (k.splitReason === "promo") return true;
  if (k.splitReason === "starting_point" || k.splitReason === "starting") return false;
  if (k.promoLabel && String(k.promoLabel).trim() !== "") return true;
  if (k.kode && /_V\d+$/i.test(k.kode)) return true;
  return false;
}

function isSpekVariant(k: any): boolean {
  if (!k) return false;
  if (k.splitReason === "spek" || k.splitReason === "spesifikasi") return true;
  if (k.splitReason === "starting_point" || k.splitReason === "starting") return false;
  if (k.spekLabel && String(k.spekLabel).trim() !== "") return true;
  return false;
}

function isSameFlightVariant(k: any): boolean {
  if (!k) return false;
  if (isStartingPointSplit(k)) return false;
  return isPromoVariant(k) || isSpekVariant(k);
}

function isStartingPointSplit(k: any): boolean {
  if (!k) return false;
  if (k.splitReason === "starting_point" || k.splitReason === "starting") return true;
  return false;
}

function calculateDurationDays(startStr?: string, endStr?: string): number {
  if (!startStr || !endStr) return 12;
  try {
    const start = new Date(startStr);
    const end = new Date(endStr);
    const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return isNaN(diff) || diff <= 0 ? 12 : diff;
  } catch {
    return 12;
  }
}

function formatFlightDate(dateStr?: string): string {
  if (!dateStr) return "-";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const day = d.getDate().toString().padStart(2, "0");
    const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    return `${day} ${months[d.getMonth()]}`;
  } catch {
    return dateStr;
  }
}

function getPackageStartingCity(pkg: Keberangkatan): { code: string; name: string; label: string } {
  const text = `${pkg.namaPaket || ""} ${pkg.kode || ""} ${(pkg as any).splitLabel || ""} ${(pkg as any).startingPoint?.name || ""} ${(pkg as any).startingPoint?.code || ""}`.toUpperCase();
  
  if (text.includes("SUB") || text.includes("SBY") || text.includes("SURABAYA") || text.includes("JUANDA")) {
    return { code: "SUB", name: "Surabaya", label: "Starting Surabaya (SUB)" };
  }
  if (text.includes("SOC") || text.includes("SOLO") || text.includes("SURAKARTA")) {
    return { code: "SOC", name: "Solo", label: "Starting Solo (SOC)" };
  }
  if (text.includes("UPG") || text.includes("MAKASSAR") || text.includes("UJUNG PANDANG")) {
    return { code: "UPG", name: "Makassar", label: "Starting Makassar (UPG)" };
  }
  if (text.includes("KNO") || text.includes("MEDAN") || text.includes("KUALANAMU")) {
    return { code: "KNO", name: "Medan", label: "Starting Medan (KNO)" };
  }
  if (text.includes("KJT") || text.includes("KERTAJATI")) {
    return { code: "KJT", name: "Kertajati", label: "Starting Kertajati (KJT)" };
  }
  if (text.includes("SRG") || text.includes("SEMARANG")) {
    return { code: "SRG", name: "Semarang", label: "Starting Semarang (SRG)" };
  }
  if (text.includes("YIA") || text.includes("JOG") || text.includes("YOGYAKARTA") || text.includes("JOGJA")) {
    return { code: "YIA", name: "Yogyakarta", label: "Starting Yogyakarta (YIA)" };
  }
  if (text.includes("BPN") || text.includes("BALIKPAPAN")) {
    return { code: "BPN", name: "Balikpapan", label: "Starting Balikpapan (BPN)" };
  }
  if (text.includes("PLM") || text.includes("PALEMBANG")) {
    return { code: "PLM", name: "Palembang", label: "Starting Palembang (PLM)" };
  }
  if (text.includes("PDG") || text.includes("PADANG")) {
    return { code: "PDG", name: "Padang", label: "Starting Padang (PDG)" };
  }
  if (text.includes("BTJ") || text.includes("ACEH")) {
    return { code: "BTJ", name: "Banda Aceh", label: "Starting Banda Aceh (BTJ)" };
  }
  if (text.includes("LOP") || text.includes("LOMBOK")) {
    return { code: "LOP", name: "Lombok", label: "Starting Lombok (LOP)" };
  }
  return { code: "CGK", name: "Jakarta", label: "Starting Jakarta (CGK)" };
}

function getPackageProgramType(pkg: Keberangkatan): string {
  const typeName = (pkg as any).packageType?.name || "";
  const text = `${typeName} ${pkg.namaPaket || ""} ${pkg.kode || ""}`.toUpperCase();

  if (text.includes("TURKI") || text.includes("TURKEY") || text.includes("TURKIYE") || text.includes("ISTANBUL")) return "UMRAH PLUS TURKI";
  if (text.includes("DUBAI")) return "UMRAH PLUS DUBAI";
  if (text.includes("EROPA") || text.includes("EUROPE") || text.includes("EUROPA")) return "UMRAH PLUS EROPA";
  if (text.includes("MESIR") || text.includes("CAIRO") || text.includes("KAIRO")) return "UMRAH PLUS MESIR";
  if (text.includes("AQSHA") || text.includes("AQSO") || text.includes("PALESTINA")) return "UMRAH PLUS AQSHA";
  if (text.includes("QATAR") || text.includes("DOHA")) return "UMRAH PLUS QATAR";
  if (text.includes("THAIF") || text.includes("THOIF")) return "UMRAH PLUS THAIF";
  if (text.includes("JORDAN") || text.includes("YORDANIA") || text.includes("PETRA")) return "UMRAH PLUS JORDAN";
  if (text.includes("OMAN") || text.includes("MUSCAT")) return "UMRAH PLUS OMAN";
  if (text.includes("UZBEKISTAN") || text.includes("TASHKENT") || text.includes("SAMARKAND")) return "UMRAH PLUS UZBEKISTAN";
  if (text.includes("MALAYSIA") || text.includes("KUALA LUMPUR")) return "UMRAH PLUS MALAYSIA";
  if (text.includes("SINGAPUR")) return "UMRAH PLUS SINGAPURA";

  const plusMatch = text.match(/PLUS\s+([A-Z]+)/);
  if (plusMatch && plusMatch[1]) {
    return `UMRAH PLUS ${plusMatch[1]}`;
  }

  return "UMRAH REGULER";
}

function getPackageFlightSegments(pkg: Keberangkatan): FlightSegment[] {
  let segs: FlightSegment[] = [];
  try {
    const meta = typeof pkg.driveFolderIds === "string" ? JSON.parse(pkg.driveFolderIds) : pkg.driveFolderIds;
    if (meta?.flightDetails?.segments && Array.isArray(meta.flightDetails.segments) && meta.flightDetails.segments.length > 0) {
      segs = meta.flightDetails.segments;
    }
  } catch {}

  if (segs.length > 0) {
    return segs;
  }

  const meta = typeof pkg.driveFolderIds === "string" ? JSON.parse(pkg.driveFolderIds || "{}") : (pkg.driveFolderIds || {});
  const pnr = String(meta?.flightDetails?.pnr || (pkg as any).pnr || "-");
  const originCode = getPackageStartingCity(pkg).code || "CGK";
  const departDateStr = pkg.tanggalBerangkat ? new Date(pkg.tanggalBerangkat).toISOString().split("T")[0] : "";
  const returnDateStr = pkg.tanggalPulang ? new Date(pkg.tanggalPulang).toISOString().split("T")[0] : "";
  
  return [
    {
      tanggal: departDateStr || "",
      kodeFlight: (pkg.nomorPenerbangan && pkg.nomorPenerbangan !== "-") ? pkg.nomorPenerbangan : "SV-816",
      pnr: pnr,
      maskapai: pkg.maskapai || "Saudia",
      asal: originCode,
      tujuan: "JED",
      jamBerangkat: "11:30",
      jamTiba: "17:30"
    },
    {
      tanggal: returnDateStr || "",
      kodeFlight: (pkg.nomorPenerbangan && pkg.nomorPenerbangan !== "-") ? pkg.nomorPenerbangan : "SV-817",
      pnr: pnr,
      maskapai: pkg.maskapai || "Saudia",
      asal: "JED",
      tujuan: originCode,
      jamBerangkat: "19:30",
      jamTiba: "10:00"
    }
  ];
}

function getSingleSourceOfTruthName(j: any): string {
  // 1. Prioritas Utama: Nama Paspor (Dokumen OCR / Manual Verification)
  if (j.dokumen && Array.isArray(j.dokumen)) {
    const pasporDoc = j.dokumen.find((d: any) => d.jenis === "paspor");
    if (pasporDoc) {
      const pName = pasporDoc.manualData?.namaLengkap || pasporDoc.ocrData?.namaLengkap;
      if (pName && typeof pName === "string" && pName.trim()) return pName.trim();
    }
  }
  if (j.namaPaspor && typeof j.namaPaspor === "string" && j.namaPaspor.trim()) {
    return j.namaPaspor.trim();
  }

  // 2. Prioritas Kedua: Nama KTP (Dokumen OCR / Manual Verification)
  if (j.dokumen && Array.isArray(j.dokumen)) {
    const ktpDoc = j.dokumen.find((d: any) => d.jenis === "ktp");
    if (ktpDoc) {
      const kName = ktpDoc.manualData?.namaLengkap || ktpDoc.ocrData?.namaLengkap;
      if (kName && typeof kName === "string" && kName.trim()) return kName.trim();
    }
  }
  if (j.namaKtp && typeof j.namaKtp === "string" && j.namaKtp.trim()) {
    return j.namaKtp.trim();
  }

  // 3. Prioritas Ketiga: Nama Registrasi Awal di Formulir Pendaftaran
  return j.namaLengkap || "-";
}

function deriveProvinsi(provinsi?: string, kota?: string): string {
  if (provinsi && provinsi.trim() && provinsi !== "-") return provinsi.trim();
  const text = `${kota || ""}`.toLowerCase();
  if (/jakarta|tebet/i.test(text)) return "DKI JAKARTA";
  if (/depok|bogor|bekasi|bandung/i.test(text)) return "JAWA BARAT";
  if (/tangerang|banten/i.test(text)) return "BANTEN";
  if (/semarang|solo|surakarta/i.test(text)) return "JAWA TENGAH";
  if (/surabaya|malang|kediri/i.test(text)) return "JAWA TIMUR";
  if (/yogyakarta|jogja/i.test(text)) return "DI YOGYAKARTA";
  if (/medan|padang|palembang/i.test(text)) return "SUMATERA UTARA";
  return "DKI JAKARTA";
}

function formatVariantLabel(
  klasterName: string,
  groupPkg: any,
  isVarian2Row: boolean,
  groupObj?: any,
  jamaah?: any
): { text: string; isVariant: boolean } {
  let hOpts: any[] = [];
  if (groupPkg?.hotelOptions) {
    try {
      hOpts = typeof groupPkg.hotelOptions === "string" ? JSON.parse(groupPkg.hotelOptions) : (groupPkg.hotelOptions || []);
    } catch {}
  }
  if (!Array.isArray(hOpts)) hOpts = [];

  const rawSearch = (klasterName || (groupObj as any)?.hotelUpgrade || (jamaah as any)?.hotelUpgrade || "").trim().toLowerCase();

  // 1. Match against hotelOptions by clusterName or variantName
  let matchedOpt = hOpts.find((o: any) =>
    (rawSearch && o.clusterName && o.clusterName.toLowerCase() === rawSearch) ||
    (rawSearch && o.variantName && o.variantName.toLowerCase() === rawSearch)
  );

  // 2. If not matched, match against hotelOptions by hotels assigned to jamaah
  if (!matchedOpt && (jamaah?.hotelMekkah || jamaah?.hotelMadinah)) {
    matchedOpt = hOpts.find((o: any) =>
      (jamaah?.hotelMekkah && o.hotelMekkah && o.hotelMekkah.trim().toLowerCase() === jamaah.hotelMekkah.trim().toLowerCase()) &&
      (jamaah?.hotelMadinah && o.hotelMadinah && o.hotelMadinah.trim().toLowerCase() === jamaah.hotelMadinah.trim().toLowerCase())
    );
    if (!matchedOpt) {
      matchedOpt = hOpts.find((o: any) =>
        (jamaah?.hotelMekkah && o.hotelMekkah && o.hotelMekkah.trim().toLowerCase() === jamaah.hotelMekkah.trim().toLowerCase()) ||
        (jamaah?.hotelMadinah && o.hotelMadinah && o.hotelMadinah.trim().toLowerCase() === jamaah.hotelMadinah.trim().toLowerCase())
      );
    }
  }

  const isOptV2 = Boolean(
    matchedOpt?.isVarian2 ||
    (matchedOpt?.variantName && matchedOpt.variantName.toUpperCase().includes("VARIAN 2")) ||
    (matchedOpt?.clusterName && matchedOpt.clusterName.toUpperCase().includes("VARIAN 2"))
  );

  const combined = `${klasterName || ""} ${(groupPkg as any)?.variantName || ""} ${(groupPkg as any)?.clusterName || ""} ${(groupPkg as any)?.splitLabel || ""} ${(groupObj as any)?.hotelUpgrade || ""} ${(jamaah as any)?.catatan || ""}`.toUpperCase();

  // If Varian 2 detected
  if (isOptV2 || combined.includes("VARIAN 2") || combined.includes("V2") || (groupPkg as any)?.isVarian2 || isVarian2Row) {
    const clusterLabel = matchedOpt?.clusterName || (klasterName && !klasterName.toUpperCase().includes("VARIAN") ? klasterName : "");
    const vName = matchedOpt?.variantName || "Varian 2";
    if (clusterLabel && clusterLabel.toUpperCase() !== vName.toUpperCase()) {
      return { text: `${vName} • ${clusterLabel}`, isVariant: true };
    }
    return { text: vName, isVariant: true };
  }

  if (combined.includes("VARIAN 3") || combined.includes("V3") || (groupPkg as any)?.isVarian3) {
    const clusterLabel = matchedOpt?.clusterName || (klasterName && !klasterName.toUpperCase().includes("VARIAN") ? klasterName : "");
    return { text: clusterLabel ? `Varian 3 • ${clusterLabel}` : "Varian 3", isVariant: true };
  }
  if (combined.includes("VARIAN 4") || combined.includes("V4")) {
    const clusterLabel = matchedOpt?.clusterName || (klasterName && !klasterName.toUpperCase().includes("VARIAN") ? klasterName : "");
    return { text: clusterLabel ? `Varian 4 • ${clusterLabel}` : "Varian 4", isVariant: true };
  }
  const matchNum = combined.match(/VARIAN\s*(\d+)/i);
  if (matchNum && matchNum[1]) {
    const num = parseInt(matchNum[1]);
    if (num === 1) return { text: "VU (Utama)", isVariant: false };
    const clusterLabel = matchedOpt?.clusterName || (klasterName && !klasterName.toUpperCase().includes("VARIAN") ? klasterName : "");
    return { text: clusterLabel ? `Varian ${num} • ${clusterLabel}` : `Varian ${num}`, isVariant: true };
  }
  if (combined.includes("PROMO")) {
    const promoName = (groupPkg as any)?.promoLabel || "Varian Promo";
    return { text: promoName.length > 20 ? "Varian Promo" : promoName, isVariant: true };
  }

  // If matched a non-V2 option (e.g. Klaster under Varian Utama)
  if (matchedOpt && matchedOpt.clusterName && matchedOpt.clusterName.toUpperCase() !== "REGULER") {
    return { text: `VU • ${matchedOpt.clusterName}`, isVariant: false };
  }

  return { text: "VU (Utama)", isVariant: false };
}

function getAirlineCode(maskapaiStr?: string | null): string {
  if (!maskapaiStr) return "SV";
  const str = maskapaiStr.trim().toUpperCase();

  if (str.length <= 3 && /^[A-Z0-9]+$/.test(str)) return str;

  if (str.includes("SAUDI")) return "SV";
  if (str.includes("GARUDA")) return "GA";
  if (str.includes("LION")) return "JT";
  if (str.includes("BATIK")) return "ID";
  if (str.includes("OMAN")) return "WY";
  if (str.includes("EMIRATES")) return "EK";
  if (str.includes("QATAR")) return "QR";
  if (str.includes("ETIHAD")) return "EY";
  if (str.includes("FLYNAS") || str.includes("NAS")) return "XY";
  if (str.includes("INDIGO")) return "6E";
  if (str.includes("MALAYSIA")) return "MH";
  if (str.includes("SINGAPORE")) return "SQ";

  return str.slice(0, 3);
}

function formatPackageTitleShort(namaPaket?: string | null): string {
  if (!namaPaket) return "PAKET UMROH";
  let title = namaPaket;

  title = title.replace(/\(\s*SAUDIA\s+AIRLINES\s*\)/gi, "(SV)");
  title = title.replace(/\(\s*SAUDIAN?\s+AIRLINES?\s*\)/gi, "(SV)");
  title = title.replace(/\(\s*SAUDIA\s*\)/gi, "(SV)");
  title = title.replace(/\(\s*GARUDA\s+INDONESIA\s*\)/gi, "(GA)");
  title = title.replace(/\(\s*GARUDA\s*\)/gi, "(GA)");
  title = title.replace(/\(\s*LION\s+AIR\s*\)/gi, "(JT)");
  title = title.replace(/\(\s*BATIK\s+AIR\s*\)/gi, "(ID)");
  title = title.replace(/\(\s*OMAN\s+AIR\s*\)/gi, "(WY)");
  title = title.replace(/\(\s*EMIRATES\s*\)/gi, "(EK)");
  title = title.replace(/\(\s*QATAR\s+AIRWAYS\s*\)/gi, "(QR)");
  title = title.replace(/\(\s*ETIHAD\s+AIRWAYS\s*\)/gi, "(EY)");
  title = title.replace(/\(\s*FLYNAS\s*\)/gi, "(XY)");

  return title;
}

function getPasporDetails(j: any) {
  let pasporDoc: any = null;
  if (j.dokumen && Array.isArray(j.dokumen)) {
    pasporDoc = j.dokumen.find((d: any) => d.jenis === "paspor");
  }

  const manual = pasporDoc?.manualData;
  const ocr = pasporDoc?.ocrData;

  const noPaspor =
    (j.nomorPaspor && j.nomorPaspor !== "-")
      ? j.nomorPaspor
      : manual?.nomorPaspor || manual?.noPaspor || ocr?.nomorPaspor || ocr?.noPaspor || "-";

  const tglDikeluarkan =
    (j.tglDikeluarkanPaspor && j.tglDikeluarkanPaspor !== "-")
      ? j.tglDikeluarkanPaspor
      : (j.tanggalTerbitPaspor && j.tanggalTerbitPaspor !== "-")
      ? j.tanggalTerbitPaspor
      : manual?.tanggalTerbitPaspor
      || manual?.tanggalTerbit
      || manual?.tanggalDikeluarkan
      || manual?.tglDikeluarkan
      || manual?.tglTerbit
      || ocr?.tanggalTerbitPaspor
      || ocr?.tanggalTerbit
      || ocr?.tanggalDikeluarkan
      || ocr?.tglDikeluarkan
      || ocr?.tglTerbit
      || "-";

  const tglHabis =
    (j.masaBerlakuPaspor && j.masaBerlakuPaspor !== "-")
      ? j.masaBerlakuPaspor
      : (j.tanggalKadaluarsa && j.tanggalKadaluarsa !== "-")
      ? j.tanggalKadaluarsa
      : manual?.tanggalKadaluarsa
      || manual?.tanggalHabis
      || manual?.masaBerlaku
      || manual?.tglKadaluarsa
      || manual?.tglHabis
      || ocr?.tanggalKadaluarsa
      || ocr?.tanggalHabis
      || ocr?.masaBerlaku
      || ocr?.tglKadaluarsa
      || ocr?.tglHabis
      || "-";

  let kotaPaspor =
    (j.kotaPaspor && j.kotaPaspor !== "-")
      ? j.kotaPaspor
      : (j.tempatTerbitPaspor && j.tempatTerbitPaspor !== "-")
      ? j.tempatTerbitPaspor
      : (j.tempatTerbit && j.tempatTerbit !== "-")
      ? j.tempatTerbit
      : (j.tempatPenerbit && j.tempatPenerbit !== "-")
      ? j.tempatPenerbit
      : manual?.tempatTerbitPaspor
      || manual?.tempatTerbit
      || manual?.kotaPaspor
      || manual?.tempatPenerbit
      || manual?.kantorPenerbit
      || manual?.kotaTerbit
      || manual?.kantorPaspor
      || ocr?.tempatTerbitPaspor
      || ocr?.tempatTerbit
      || ocr?.kotaPaspor
      || ocr?.tempatPenerbit
      || ocr?.kantorPenerbit
      || ocr?.kotaTerbit
      || ocr?.kantorPaspor
      || "-";

  if (kotaPaspor === "-" && (manual?.rawText || ocr?.rawText || pasporDoc?.rawText)) {
    const text = manual?.rawText || ocr?.rawText || pasporDoc?.rawText || "";
    const match = text.match(/(?:KANTOR\s+(?:YANG\s+MENGELUARKAN|IMIGRASI)|ISSUING\s+OFFICE|ISSUING\s+AUTHORITY)[^\n\r]*[\r\n]+([A-Z\s]{3,30})/i);
    if (match && match[1]) {
      kotaPaspor = match[1].trim().toUpperCase();
    }
  }

  return { noPaspor, tglDikeluarkan, tglHabis, kotaPaspor };
}

function getNikDetails(j: any): string {
  if (j.nik && j.nik !== "-") return j.nik;
  if (j.dokumen && Array.isArray(j.dokumen)) {
    const pasporDoc = j.dokumen.find((d: any) => d.jenis === "paspor");
    if (pasporDoc?.manualData?.nik) return pasporDoc.manualData.nik;
    if (pasporDoc?.ocrData?.nik) return pasporDoc.ocrData.nik;
    const ktpDoc = j.dokumen.find((d: any) => d.jenis === "ktp");
    if (ktpDoc?.manualData?.nik) return ktpDoc.manualData.nik;
    if (ktpDoc?.ocrData?.nik) return ktpDoc.ocrData.nik;
    const kkDoc = j.dokumen.find((d: any) => d.jenis === "kk");
    if (kkDoc?.manualData?.nik) return kkDoc.manualData.nik;
    if (kkDoc?.ocrData?.nik) return kkDoc.ocrData.nik;
  }
  return "-";
}

function getAlamatLengkapDetails(j: any): string {
  let ktpDoc: any = null;
  if (j.dokumen && Array.isArray(j.dokumen)) {
    ktpDoc = j.dokumen.find((d: any) => d.jenis === "ktp");
  }

  const manual = ktpDoc?.manualData;
  const ocr = ktpDoc?.ocrData;

  const docAlamat =
    manual?.alamatLengkap ||
    ocr?.alamatLengkap ||
    manual?.alamat ||
    ocr?.alamat;

  if (docAlamat && docAlamat !== "-") return docAlamat;

  if (j.alamat && j.alamat !== "-") {
    if (/RT|RW|Kel|Kec/i.test(j.alamat)) return j.alamat;
    const parts: string[] = [j.alamat];
    if (j.kelurahan) parts.push(`Kel. ${j.kelurahan.replace(/^Kel(?:urahan|\.)?\s*/i, "")}`);
    if (j.kecamatan) parts.push(`Kec. ${j.kecamatan.replace(/^Kec(?:amatan|\.)?\s*/i, "")}`);
    if (j.kota) parts.push(j.kota);
    return parts.join(", ");
  }

  return "-";
}

function calculateAge(birthDateInput?: string | Date): string {
  if (!birthDateInput) return "-";
  const birthDate = new Date(birthDateInput);
  if (isNaN(birthDate.getTime())) return "-";
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age >= 0 ? `${age} Thn` : "-";
}

function formatDisplayDate(dateInput?: string | Date): string {
  if (!dateInput || dateInput === "-") return "-";
  if (typeof dateInput === "string" && /^\d{2}\/\d{2}\/\d{4}$/.test(dateInput)) {
    return dateInput;
  }
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return "-";
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

function formatIdRegister(baseCode: string, memberIndex: number, totalInGroup: number): string {
  if (!baseCode) return "-";
  
  // If baseCode is already a full unique registrationId like GRP-2026-0004-1 or GRP-2026-00004-1, return directly!
  if (/^GRP-\d{4}-\d+-\d+$/i.test(baseCode)) {
    return baseCode;
  }

  // If baseCode is a group code like GRP-2026-0004 or GRP-2026-00004, append member index
  if (/^GRP-\d{4}-\d+$/i.test(baseCode)) {
    return `${baseCode}-${memberIndex + 1}`;
  }

  // Legacy fallback
  let cleanCode = baseCode.replace(/-\d+$/, "");
  const grpMatch = cleanCode.match(/^GRP-(\d{4})-(\d+)$/i);
  if (grpMatch && grpMatch[1] && grpMatch[2]) {
    cleanCode = `GRP-${grpMatch[1]}-${grpMatch[2]}`;
    return `${cleanCode}-${memberIndex + 1}`;
  }

  if (totalInGroup > 1) {
    return `${cleanCode}-${memberIndex + 1}`;
  }
  return cleanCode;
}

function getJamaahCluster(groupObj: any, j: any): string {
  const c =
    (groupObj as any)?.hotelUpgrade ||
    (groupObj as any)?.cluster ||
    (groupObj as any)?.namaCluster ||
    j?.hotelUpgrade ||
    j?.cluster ||
    j?.klaster ||
    "";
  if (!c || c === "null" || c === "undefined") return "";
  return c;
}

function formatGroupMergeLabel(groupObj: any, groupMembers: any[], groupPkg?: any): string {
  const paxCount = groupMembers.length;
  const firstMember = groupMembers[0] || {};
  const defaultRoom =
    paxCount === 1
      ? "SINGLE"
      : paxCount === 2
      ? "DOUBLE"
      : paxCount === 3
      ? "TRIPLE"
      : "QUAD";

  const rawRoom = groupObj?.roomUpgrade || groupObj?.tipeKamar || firstMember?.tipeKamar || defaultRoom;
  const clusterName = getJamaahCluster(groupObj, firstMember);

  const dateStr = formatDisplayDate(groupObj?.createdAt || firstMember?.createdAt || new Date());
  
  const roomStr = String(rawRoom).toUpperCase().replace(/^UPGRADE\s+/i, "UPGRADE ");
  const clusterStr = clusterName ? ` + ${clusterName.toUpperCase()}` : "";
  const promoStr = groupPkg && isPromoVariant(groupPkg) ? ` [PROMO: ${groupPkg.promoLabel || groupPkg.splitLabel || groupPkg.kode}]` : "";

  return `${paxCount} PAX ${roomStr}${clusterStr}${promoStr} ${dateStr}`;
}

function hasEquipmentAddonInInvoice(groupObj: any, j: any): boolean {
  if (!groupObj) return false;
  if (j?.hasPerlengkapanAddon || j?.addonPerlengkapan || j?.isBeliPerlengkapan) return true;
  if (groupObj?.hasPerlengkapanAddon || groupObj?.isBeliPerlengkapan || groupObj?.beliPerlengkapan) return true;

  const invoices = groupObj.invoices || [];
  for (const inv of invoices) {
    if (inv.status === "cancelled") continue;

    const items = inv.items || [];
    for (const item of items) {
      if (item.status === "cancelled") continue;
      const text = `${item.kategori || ""} ${item.deskripsi || ""}`.toLowerCase();
      if (
        text.includes("perlengkapan") ||
        text.includes("equipment") ||
        text.includes("koper") ||
        text.includes("seragam") ||
        text.includes("ihram")
      ) {
        return true;
      }
    }
  }

  return false;
}

function resolveSystemStatusPerlengkapan(activePackage: any, groupObj: any, j: any): {
  status: "INCLUDE" | "EXCLUDE" | "PAID";
  physicalStatus?: "SUDAH_AMBIL" | "SEBAGIAN" | "BELUM_AMBIL";
  isAddon: boolean;
  keterangan: string;
} {
  const physicalStatus = j?.statusPerlengkapan;

  const clusterName = (getJamaahCluster(groupObj, j) || "").toLowerCase();
  const isClusterTanpa =
    clusterName.includes("la only") ||
    clusterName.includes("tanpa perlengkapan") ||
    clusterName.includes("exclude perlengkapan");

  const isGroupTanpa =
    (groupObj as any)?.tanpaPerlengkapan === true ||
    (groupObj as any)?.perlengkapan === "EXCLUDE" ||
    (groupObj as any)?.isTanpaPerlengkapan === true ||
    j?.tanpaPerlengkapan === true ||
    isClusterTanpa;

  let isPackageExclude = false;
  if (activePackage?.exclude && Array.isArray(activePackage.exclude)) {
    isPackageExclude = activePackage.exclude.some((ex: string) => /perlengkapan/i.test(ex));
  }

  const isBaseWithoutEquipment = isGroupTanpa || isPackageExclude;
  const hasAddon = hasEquipmentAddonInInvoice(groupObj, j);

  // Jika paket / klaster dasar adalah tanpa perlengkapan:
  if (isBaseWithoutEquipment) {
    if (hasAddon) {
      // Awalnya exclude tetapi membayar tambahan perlengkapan => statusnya PAID
      return {
        status: "PAID",
        physicalStatus:
          physicalStatus === "SUDAH_AMBIL"
            ? "SUDAH_AMBIL"
            : physicalStatus === "SEBAGIAN"
            ? "SEBAGIAN"
            : "BELUM_AMBIL",
        isAddon: true,
        keterangan: "Status: PAID (Awalnya exclude, namun membayar tambahan perlengkapan)",
      };
    }

    // Tanpa perlengkapan dan tidak membayar add-on: EXCLUDE
    return {
      status: "EXCLUDE",
      isAddon: false,
      keterangan: "Status: EXCLUDE (Paket tanpa perlengkapan)",
    };
  }

  // Jika paket reguler/induk sudah termasuk perlengkapan:
  if (physicalStatus === "TANPA" || j?.tanpaPerlengkapan === true) {
    return {
      status: "EXCLUDE",
      isAddon: false,
      keterangan: "Status: EXCLUDE (Opt-out tanpa perlengkapan)",
    };
  }

  return {
    status: "INCLUDE",
    physicalStatus:
      physicalStatus === "SUDAH_AMBIL"
        ? "SUDAH_AMBIL"
        : physicalStatus === "SEBAGIAN"
        ? "SEBAGIAN"
        : "BELUM_AMBIL",
    isAddon: false,
    keterangan: "Status: INCLUDE (Termasuk fasilitas paket)",
  };
}

function resolveJamaahKeretaCepat(activePackage: any, groupObj: any, j: any): boolean {
  // 1. Direct Jamaah override if manually set
  if (j?.isKeretaCepat !== undefined && j?.isKeretaCepat !== null) {
    return Boolean(j.isKeretaCepat);
  }

  // 2. Direct Group snapshot (set at registration time)
  if (groupObj?.isKeretaCepat !== undefined && groupObj?.isKeretaCepat !== null) {
    return Boolean(groupObj.isKeretaCepat);
  }
  if (groupObj?.snapshotInclude && Array.isArray(groupObj.snapshotInclude)) {
    return groupObj.snapshotInclude.some((inc: string) => /kereta|fast train|haramain/i.test(inc));
  }

  // 3. Invoice items / Addons (ignore cancelled invoices & cancelled items)
  if (groupObj?.invoices && Array.isArray(groupObj.invoices)) {
    for (const inv of groupObj.invoices) {
      if (inv.status === "cancelled") continue;
      if (inv.items && Array.isArray(inv.items)) {
        const hasItem = inv.items.some((item: any) =>
          item.status !== "cancelled" &&
          /kereta|fast train|haramain/i.test(`${item.deskripsi || ""} ${item.kategori || ""}`)
        );
        if (hasItem) return true;
      }
    }
  }

  // 3.5 Check variant in hotelOptions if group/jamaah selected a variant
  const clusterName = getJamaahCluster(groupObj, j);
  if (clusterName && Array.isArray(activePackage?.hotelOptions)) {
    const matchedOpt = activePackage.hotelOptions.find((o: any) =>
      o.clusterName === clusterName ||
      o.variantName === clusterName ||
      (o.variantName && clusterName.includes(o.variantName))
    );
    if (matchedOpt) {
      if (matchedOpt.isAdaKeretaCepat !== undefined || matchedOpt.keretaCepat !== undefined) {
        return Boolean(matchedOpt.isAdaKeretaCepat === "ya" || matchedOpt.isAdaKeretaCepat === true || matchedOpt.keretaCepat === "INCLUDE");
      }
    }
  }

  // 4. Registration Request / Package Inclusions Snapshot Comparison
  const packageHasKC =
    (activePackage?.include && Array.isArray(activePackage.include) &&
      activePackage.include.some((inc: string) => /kereta|fast train|haramain/i.test(inc))) ||
    activePackage?.isAdaKeretaCepat === "ya" ||
    /kereta|fast train|haramain/i.test(activePackage?.namaPaket || "") ||
    /kereta|fast train|haramain/i.test(activePackage?.kode || "");

  return Boolean(packageHasKC);
}

function resolveJamaahCityTourThoif(activePackage: any, groupObj: any, j: any): boolean {
  // 1. Direct Jamaah override if manually set (check both isCityTourThoif and isThoif)
  if (j?.isCityTourThoif !== undefined && j?.isCityTourThoif !== null) {
    return Boolean(j.isCityTourThoif);
  }
  if (j?.isThoif !== undefined && j?.isThoif !== null) {
    return Boolean(j.isThoif);
  }

  // 2. Direct Group snapshot (set at registration time)
  if (groupObj?.isCityTourThoif !== undefined && groupObj?.isCityTourThoif !== null) {
    return Boolean(groupObj.isCityTourThoif);
  }
  if (groupObj?.isThoif !== undefined && groupObj?.isThoif !== null) {
    return Boolean(groupObj.isThoif);
  }
  if (groupObj?.snapshotInclude && Array.isArray(groupObj.snapshotInclude)) {
    return groupObj.snapshotInclude.some((inc: string) => /th[ao]'?if|ta'?if|toif/i.test(inc));
  }

  // 3. Invoice items / Addons (ignore cancelled invoices & cancelled items)
  if (groupObj?.invoices && Array.isArray(groupObj.invoices)) {
    for (const inv of groupObj.invoices) {
      if (inv.status === "cancelled") continue;
      if (inv.items && Array.isArray(inv.items)) {
        const hasItem = inv.items.some((item: any) =>
          item.status !== "cancelled" &&
          /th[ao]'?if|ta'?if|toif/i.test(`${item.deskripsi || ""} ${item.kategori || ""}`)
        );
        if (hasItem) return true;
      }
    }
  }

  // 3.5 Check variant in hotelOptions if group/jamaah selected a variant
  const clusterNameThoif = getJamaahCluster(groupObj, j);
  if (clusterNameThoif && Array.isArray(activePackage?.hotelOptions)) {
    const matchedOpt = activePackage.hotelOptions.find((o: any) =>
      o.clusterName === clusterNameThoif ||
      o.variantName === clusterNameThoif ||
      (o.variantName && clusterNameThoif.includes(o.variantName))
    );
    if (matchedOpt) {
      if (matchedOpt.isAdaThoif !== undefined || matchedOpt.thoif !== undefined) {
        return Boolean(matchedOpt.isAdaThoif === "ya" || matchedOpt.isAdaThoif === true || matchedOpt.thoif === "INCLUDE");
      }
    }
  }

  // 4. Package Inclusions Snapshot Comparison
  const packageHasThoif =
    (activePackage?.include && Array.isArray(activePackage.include) &&
      activePackage.include.some((inc: string) => /th[ao]'?if|ta'?if|toif/i.test(inc))) ||
    activePackage?.isAdaThoif === "ya" ||
    /th[ao]'?if|ta'?if|toif/i.test(activePackage?.namaPaket || "") ||
    /th[ao]'?if|ta'?if|toif/i.test(activePackage?.kode || "") ||
    /JED\.TH/i.test(activePackage?.kode || "");

  return Boolean(packageHasThoif);
}

/**
 * Resolves whether a package is Full Board (FB) or Breakfast Only (BF).
 * Checks explicit boardType / tipeMakan, include array, and fallbacks safely to "FB".
 */
function resolvePackageBoardType(groupPkg: any, activePackage: any): "FB" | "BF" {
  const pkgToCheck = groupPkg || activePackage;
  if (!pkgToCheck) return "FB";

  if (pkgToCheck.tipeMakan === "BF" || pkgToCheck.boardType === "BF") return "BF";
  if (pkgToCheck.tipeMakan === "FB" || pkgToCheck.boardType === "FB") return "FB";

  const includes = Array.isArray(pkgToCheck.include) ? pkgToCheck.include : [];
  const hasBF = includes.some((inc: string) => /breakfast only|\bbf\b|sarapan saja/i.test(inc));
  if (hasBF) return "BF";

  const hasFB = includes.some((inc: string) => /makan 3x|full board|\bfb\b/i.test(inc));
  if (hasFB) return "FB";

  if (activePackage && activePackage !== pkgToCheck) {
    if (activePackage.tipeMakan === "BF" || activePackage.boardType === "BF") return "BF";
    const actIncludes = Array.isArray(activePackage.include) ? activePackage.include : [];
    if (actIncludes.some((inc: string) => /breakfast only|\bbf\b|sarapan saja/i.test(inc))) return "BF";
  }

  return "FB";
}

// ── Main Page Component Content ──────────────────────────────

function ManifestPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlPaketId = searchParams.get("paketId") || searchParams.get("paketid") || searchParams.get("paket_id") || searchParams.get("id") || "";
  const fromSource = searchParams.get("from") || "";

  const storeKeberangkatan = useOperationalStore((s) => s.keberangkatanList);
  const storeJamaah = useOperationalStore((s) => s.jamaahList);
  const storeGroups = useOperationalStore((s) => s.groupList);
  const storeStaleFlags = useOperationalStore((s) => s.staleFlags);
  const setStoreKeberangkatan = useOperationalStore((s) => s.setKeberangkatanList);
  const setStoreJamaah = useOperationalStore((s) => s.setJamaahList);
  const setStoreGroups = useOperationalStore((s) => s.setGroupList);
  const upsertStoreGroups = useOperationalStore((s) => s.upsertGroupsInStore);
  const upsertStoreJamaah = useOperationalStore((s) => s.upsertJamaahInStore);

  const [, setManifests] = useState<Manifest[]>([]);
  const [keberangkatanList, setKeberangkatanList] = useState<Keberangkatan[]>(storeKeberangkatan);
  const [groups, setGroups] = useState<RegistrationGroup[]>(storeGroups);
  const [allJamaah, setAllJamaah] = useState<Jamaah[]>(storeJamaah);
  const [jamaahForNote, setJamaahForNote] = useState<Jamaah | null>(null);
  const [jamaahNoteDraft, setJamaahNoteDraft] = useState("");
  const [savingJamaahNote, setSavingJamaahNote] = useState(false);
  const [jamaahNoteError, setJamaahNoteError] = useState<string | null>(null);
  const [jamaahNotes, setJamaahNotes] = useState<JamaahNoteRecord[]>([]);
  const [loadingJamaahNotes, setLoadingJamaahNotes] = useState(false);
  const [editingJamaahNoteId, setEditingJamaahNoteId] = useState<string | null>(null);
  const [jamaahNoteMode, setJamaahNoteMode] = useState<"INSTAN" | "CUSTOM">("INSTAN");
  const [instantNoteTemplates, setInstantNoteTemplates] = useState<InstantNoteTemplate[]>([]);
  const [selectedInstantTemplateId, setSelectedInstantTemplateId] = useState("");
  const [managingInstantTemplates, setManagingInstantTemplates] = useState(false);
  const [instantTemplateDraft, setInstantTemplateDraft] = useState({ label: "", teks: "", kategori: "" });
  const [editingInstantTemplateId, setEditingInstantTemplateId] = useState<string | null>(null);
  const [savingInstantTemplate, setSavingInstantTemplate] = useState(false);
  const jamaahNotesRequestRef = useRef(0);
  const [selectedKeberangkatan, setSelectedKeberangkatan] = useState<string>(urlPaketId);
  const [selectedMonthTab, setSelectedMonthTab] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(storeKeberangkatan.length === 0);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [error, setError] = useState<Error | null>(null);

  const requestSeqRef = useRef<number>(0);
  const keberangkatanListRef = useRef<Keberangkatan[]>(keberangkatanList);
  keberangkatanListRef.current = keberangkatanList;
  const selectedKeberangkatanRef = useRef<string>(selectedKeberangkatan);
  selectedKeberangkatanRef.current = selectedKeberangkatan;
  const groupedPackageTreeRef = useRef<{ parent: Keberangkatan; children: Keberangkatan[] }[]>([]);

  // Excel Import Modal state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [exportingManifest, setExportingManifest] = useState(false);
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [excelPreviewRows, setExcelPreviewRows] = useState<any[]>([]);
  const [parsingExcel, setParsingExcel] = useState(false);
  const [submittingImport, setSubmittingImport] = useState(false);
  const [excelDragging, setExcelDragging] = useState(false);

  // Actions Modal State
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [jamaahToDelete, setJamaahToDelete] = useState<Jamaah | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteMode, setDeleteMode] = useState<"soft" | "hard">("soft");
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [groupToMove, setGroupToMove] = useState<any | null>(null);
  const [targetPaketId, setTargetPaketId] = useState<string>("");
  const [isMoving, setIsMoving] = useState(false);
  const [movePricingOption, setMovePricingOption] = useState<"HARGA_LAMA" | "HARGA_BARU">("HARGA_LAMA");
  const [moveHotelUpgradeEnabled, setMoveHotelUpgradeEnabled] = useState(false);
  const [moveHotelUpgradeName, setMoveHotelUpgradeName] = useState("");
  const [moveHotelUpgradeNominal, setMoveHotelUpgradeNominal] = useState<number>(0);

  // Multi-Select & Bulk Delete State
  const [isSelectMode, setIsSelectMode] = useState<boolean>(false);
  const [selectedJamaahIds, setSelectedJamaahIds] = useState<string[]>([]);
  const [bulkDeleteModalOpen, setBulkDeleteModalOpen] = useState(false);
  const [bulkDeleteMode, setBulkDeleteMode] = useState<"soft" | "hard">("soft");
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [bulkDeleteConfirmText, setBulkDeleteConfirmText] = useState("");
  const [syncingDrive, setSyncingDrive] = useState(false);

  const urlType = searchParams.get("type") || "";
  const [activeManifestView, setActiveManifestView] = useState<"operasional" | "pembayaran">(
    urlType === "pembayaran" ? "pembayaran" : "operasional"
  );

  // Sync state if URL search param changes
  useEffect(() => {
    if (urlPaketId) {
      setSelectedKeberangkatan(urlPaketId);
    }
  }, [urlPaketId]);

  useEffect(() => {
    if (urlType === "pembayaran") {
      setActiveManifestView("pembayaran");
    } else if (urlType === "operasional" || urlType === "all" || !urlType) {
      setActiveManifestView(urlType === "pembayaran" ? "pembayaran" : "operasional");
    }
  }, [urlType]);

  const [hasAutoSelected, setHasAutoSelected] = useState(false);

  const fetchJamaahNotes = async (jamaahId: string): Promise<JamaahNoteRecord[]> => {
    const response = await fetch(`/api/manifests/catatan-jamaah?jamaahId=${encodeURIComponent(jamaahId)}`, { cache: "no-store" });
    const json = await response.json();
    if (!response.ok || !json.success) throw new Error(json.message || "Gagal memuat catatan jamaah");
    return json.data || [];
  };

  const fetchInstantTemplates = async (includeInactive = false): Promise<InstantNoteTemplate[]> => {
    const query = includeInactive ? "?includeInactive=1" : "";
    const response = await fetch(`/api/manifests/master-catatan-instan${query}`, { cache: "no-store" });
    const json = await response.json();
    if (!response.ok || !json.success) throw new Error(json.message || "Gagal memuat preset catatan");
    return json.data || [];
  };

  const openJamaahNoteModal = async (jamaah: Jamaah) => {
    const requestId = ++jamaahNotesRequestRef.current;
    setJamaahForNote(jamaah);
    setJamaahNotes([]);
    setJamaahNoteDraft("");
    setEditingJamaahNoteId(null);
    setJamaahNoteMode("INSTAN");
    setJamaahNoteError(null);
    setLoadingJamaahNotes(true);
    try {
      const [notes, templates] = await Promise.all([fetchJamaahNotes(jamaah.id), fetchInstantTemplates()]);
      if (requestId !== jamaahNotesRequestRef.current) return;
      setJamaahNotes(notes);
      setInstantNoteTemplates(templates);
      setSelectedInstantTemplateId(templates[0]?.id || "");
    } catch (error) {
      if (requestId === jamaahNotesRequestRef.current) setJamaahNoteError(error instanceof Error ? error.message : "Gagal memuat catatan jamaah");
    } finally {
      if (requestId === jamaahNotesRequestRef.current) setLoadingJamaahNotes(false);
    }
  };

  const refreshJamaahNotes = async (jamaah: Jamaah) => {
    const notes = await fetchJamaahNotes(jamaah.id);
    setJamaahNotes(notes);
    const updatedJamaah = { ...jamaah, catatanOperasional: notes[0]?.isi || null };
    setJamaahForNote(updatedJamaah);
    setAllJamaah((current) => current.map((row) => row.id === updatedJamaah.id ? updatedJamaah : row));
    upsertStoreJamaah([updatedJamaah]);
    broadcastMutation("jamaah", "UPDATE");
  };

  const handleSaveJamaahNote = async () => {
    if (!jamaahForNote) return;
    setSavingJamaahNote(true);
    setJamaahNoteError(null);
    try {
      const editingNote = !!editingJamaahNoteId;
      const response = await fetch("/api/manifests/catatan-jamaah", {
        method: editingNote ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingNote
          ? { catatanId: editingJamaahNoteId, isi: jamaahNoteDraft }
          : { jamaahId: jamaahForNote.id, tipe: jamaahNoteMode, templateId: jamaahNoteMode === "INSTAN" ? selectedInstantTemplateId : null, isi: jamaahNoteDraft }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "Gagal menyimpan catatan jamaah");
      await refreshJamaahNotes(jamaahForNote);
      setJamaahNoteDraft("");
      setEditingJamaahNoteId(null);
    } catch (error) {
      setJamaahNoteError(error instanceof Error ? error.message : "Gagal menyimpan catatan jamaah");
    } finally {
      setSavingJamaahNote(false);
    }
  };

  const handleDeleteJamaahNote = async (note: JamaahNoteRecord) => {
    if (!jamaahForNote) return;
    setSavingJamaahNote(true);
    setJamaahNoteError(null);
    try {
      const response = await fetch(`/api/manifests/catatan-jamaah?catatanId=${encodeURIComponent(note.id)}`, { method: "DELETE" });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "Gagal menghapus catatan jamaah");
      await refreshJamaahNotes(jamaahForNote);
      if (editingJamaahNoteId === note.id) {
        setEditingJamaahNoteId(null);
        setJamaahNoteDraft("");
      }
    } catch (error) {
      setJamaahNoteError(error instanceof Error ? error.message : "Gagal menghapus catatan jamaah");
    } finally {
      setSavingJamaahNote(false);
    }
  };

  const openInstantTemplateManager = async () => {
    setManagingInstantTemplates(true);
    setJamaahNoteError(null);
    try {
      setInstantNoteTemplates(await fetchInstantTemplates(true));
    } catch (error) {
      setJamaahNoteError(error instanceof Error ? error.message : "Gagal memuat konfigurasi preset");
    }
  };

  const saveInstantTemplate = async () => {
    setSavingInstantTemplate(true);
    setJamaahNoteError(null);
    try {
      const response = await fetch("/api/manifests/master-catatan-instan", {
        method: editingInstantTemplateId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingInstantTemplateId
          ? { id: editingInstantTemplateId, ...instantTemplateDraft }
          : instantTemplateDraft),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "Gagal menyimpan preset");
      const templates = await fetchInstantTemplates(true);
      setInstantNoteTemplates(templates);
      setSelectedInstantTemplateId(json.data.id);
      setInstantTemplateDraft({ label: "", teks: "", kategori: "" });
      setEditingInstantTemplateId(null);
    } catch (error) {
      setJamaahNoteError(error instanceof Error ? error.message : "Gagal menyimpan preset");
    } finally {
      setSavingInstantTemplate(false);
    }
  };

  const updateInstantTemplate = async (template: InstantNoteTemplate, changes: Partial<InstantNoteTemplate>) => {
    try {
      const response = await fetch("/api/manifests/master-catatan-instan", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: template.id, ...changes }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "Gagal memperbarui preset");
      setInstantNoteTemplates(await fetchInstantTemplates(true));
    } catch (error) {
      setJamaahNoteError(error instanceof Error ? error.message : "Gagal memperbarui preset");
    }
  };

  const deleteInstantTemplate = async (template: InstantNoteTemplate) => {
    if (!window.confirm(`Hapus preset “${template.label}”? Catatan yang sudah tersimpan tetap dipertahankan.`)) return;
    try {
      const response = await fetch(`/api/manifests/master-catatan-instan?id=${encodeURIComponent(template.id)}`, { method: "DELETE" });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || "Gagal menghapus preset");
      setInstantNoteTemplates(await fetchInstantTemplates(true));
      if (selectedInstantTemplateId === template.id) setSelectedInstantTemplateId("");
    } catch (error) {
      setJamaahNoteError(error instanceof Error ? error.message : "Gagal menghapus preset");
    }
  };

  // Auto-select active package when opening Manifest Pembayaran without specific paketId
  useEffect(() => {
    if (urlType === "pembayaran" && !urlPaketId && !selectedKeberangkatan && keberangkatanList.length > 0 && !hasAutoSelected) {
      const activePkg =
        keberangkatanList.find(
          (k) =>
            (k.jamaahIds && k.jamaahIds.length > 0) ||
            k.status === "scheduled" ||
            k.status === "preparing" ||
            k.status === "ready" ||
            k.status === "AVAILABLE" ||
            k.status === "FULL_SEAT"
        ) || keberangkatanList[0];
      if (activePkg) {
        setSelectedKeberangkatan(activePkg.id);
        setHasAutoSelected(true);
      }
    }
  }, [urlType, urlPaketId, selectedKeberangkatan, keberangkatanList, hasAutoSelected]);

  // Hydrate local state from store if store populates after mount
  useEffect(() => {
    if (storeKeberangkatan.length > 0 && keberangkatanList.length === 0) {
      setKeberangkatanList(storeKeberangkatan);
      setAllJamaah(storeJamaah);
      setGroups(storeGroups);
      setLoading(false);
    }
  }, [storeKeberangkatan, storeJamaah, storeGroups, keberangkatanList.length]);

  const loadAllData = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    const hasWarmCache =
      useOperationalStore.getState().keberangkatanList.length > 0 ||
      keberangkatanListRef.current.length > 0;

    if (!hasWarmCache) {
      setLoading(true);
    }
    setSyncing(true);
    setError(null);

    try {
      const timestamp = Date.now();
      const noCacheOpts = {
        cache: "no-store" as RequestCache,
        headers: { "Cache-Control": "no-cache, no-store, must-revalidate" },
      };

      const targetPkgId = selectedKeberangkatanRef.current;
      let fullGroupsResolved = false;
      let fullJamaahResolved = false;

      // Phase 1: Fast package-priority sync for active package
      const priorityTasks: Promise<void>[] = [];
      if (targetPkgId) {
        const pkgNode = groupedPackageTreeRef.current.find(
          (node) => node.parent.id === targetPkgId || node.children.some((c) => c.id === targetPkgId)
        );
        const relatedPkgIds = pkgNode
          ? Array.from(new Set([pkgNode.parent.id, ...pkgNode.children.map((c) => c.id)]))
          : [targetPkgId];
        const qsIds = encodeURIComponent(relatedPkgIds.join(","));

        priorityTasks.push(
          fetch(`/api/groups?keberangkatanIds=${qsIds}&_t=${timestamp}`, noCacheOpts)
            .then(async (res) => {
              if (!res.ok) return;
              const json = await res.json();
              if (seq !== requestSeqRef.current || fullGroupsResolved) return;
              const incoming: RegistrationGroup[] = json.data ?? [];
              if (incoming.length > 0) {
                setGroups((prev) => mergeEntitiesById(prev, incoming));
                upsertStoreGroups(incoming);
              }
            })
            .catch(() => {})
        );

        priorityTasks.push(
          fetch(`/api/jamaah?keberangkatanIds=${qsIds}&_t=${timestamp}`, noCacheOpts)
            .then(async (res) => {
              if (!res.ok) return;
              const json = await res.json();
              if (seq !== requestSeqRef.current || fullJamaahResolved) return;
              const incoming: Jamaah[] = json.data ?? [];
              if (incoming.length > 0) {
                setAllJamaah((prev) => mergeEntitiesById(prev, incoming));
                upsertStoreJamaah(incoming);
              }
            })
            .catch(() => {})
        );
      }

      // Phase 2: Full progressive sync (apply each endpoint immediately on resolution)
      const fullManPromise = fetch(`/api/manifests?_t=${timestamp}`, noCacheOpts).then(async (res) => {
        if (!res.ok) throw new Error("Gagal mengambil data dari server");
        const json = await res.json();
        if (seq !== requestSeqRef.current) return;
        setManifests(json.data ?? []);
      });

      const fullKbrPromise = fetch(`/api/keberangkatan?_t=${timestamp}`, noCacheOpts).then(async (res) => {
        if (!res.ok) throw new Error("Gagal mengambil data dari server");
        const json = await res.json();
        if (seq !== requestSeqRef.current) return;
        const kbrData: Keberangkatan[] = json.data ?? [];
        setKeberangkatanList(kbrData);
        setStoreKeberangkatan(kbrData);
      });

      const fullJamPromise = fetch(`/api/jamaah?_t=${timestamp}`, noCacheOpts).then(async (res) => {
        if (!res.ok) throw new Error("Gagal mengambil data dari server");
        const json = await res.json();
        if (seq !== requestSeqRef.current) return;
        fullJamaahResolved = true;
        const jamData: Jamaah[] = json.data ?? [];
        setAllJamaah(jamData);
        setStoreJamaah(jamData);
      });

      const fullGrpPromise = fetch(`/api/groups?_t=${timestamp}`, noCacheOpts)
        .then(async (res) => {
          if (!res.ok) return;
          const json = await res.json();
          if (seq !== requestSeqRef.current) return;
          fullGroupsResolved = true;
          const grpData: RegistrationGroup[] = json.data ?? [];
          setGroups(grpData);
          setStoreGroups(grpData);
        })
        .catch(() => {});

      await Promise.all([fullManPromise, fullKbrPromise, fullJamPromise, fullGrpPromise, ...priorityTasks]);
    } catch (err: any) {
      if (seq === requestSeqRef.current) {
        setError(err instanceof Error ? err : new Error("Database Connection Error"));
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
        setSyncing(false);
      }
    }
  }, [setStoreGroups, setStoreJamaah, setStoreKeberangkatan, upsertStoreGroups, upsertStoreJamaah]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Realtime live subscription: auto-reload manifest master table on any change
  useRealtimeListener(["manifest", "manifest_rows", "jamaah", "registration_groups", "keberangkatan", "invoices", "audit_entries"], () => {
    loadAllData();
  });

  // Background sync fallback: periodic auto-reload to ensure external public registrations reflect within 20s
  useEffect(() => {
    const timer = setInterval(() => {
      loadAllData();
    }, 20000);
    return () => clearInterval(timer);
  }, [loadAllData]);

  // Selected package details
  const activePackage = useMemo(() => {
    if (!selectedKeberangkatan) return null;
    return keberangkatanList.find((k) => k.id === selectedKeberangkatan) ?? null;
  }, [keberangkatanList, selectedKeberangkatan]);

  // Group keberangkatan packages into hierarchy (Parent & Split Packages)
  const groupedPackageTree = useMemo(() => {
    if (!keberangkatanList || keberangkatanList.length === 0) return [];

    const parentMap = new Map<string, Keberangkatan>();
    const childrenMap = new Map<string, Keberangkatan[]>();

    const getDateStr = (d: any) => {
      if (!d) return "";
      try { return new Date(d).toISOString().split("T")[0] || ""; } catch { return ""; }
    };

    const getBaseCode = (code: string) => (code || "").replace(/_V\d+$/i, "").replace(/[-_](SUB|CGK|SOC|KNO|UPG|KJT|SRG|YIA|BPN|PLM|PDG|BTJ|LOP)$/i, "").trim().toLowerCase();

    // 1. Identify true child split packages:
    // - PROMO / SPEK variants (sama itinerary) -> child of parent
    // - STARTING POINT splits yang memiliki induk -> child of parent pada list kartu manifest
    const isChildPackage = (k: Keberangkatan) => {
      if (isSameFlightVariant(k)) return true;
      if (k.parentKeberangkatanId) return true;
      return false;
    };

    const roots: Keberangkatan[] = [];
    const children: Keberangkatan[] = [];

    keberangkatanList.forEach((k) => {
      if (isChildPackage(k)) {
        children.push(k);
      } else {
        roots.push(k);
        parentMap.set(k.id, k);
      }
    });

    // 2. Associate each child with its parent
    children.forEach((child) => {
      let matchedParent: Keberangkatan | undefined;

      // Match by explicit parentKeberangkatanId
      if (child.parentKeberangkatanId) {
        matchedParent = parentMap.get(child.parentKeberangkatanId) || keberangkatanList.find((p) => p.id === child.parentKeberangkatanId);
      }

      // Match by paketGrupId if both belong to the same group
      if (!matchedParent && (child as any).paketGrupId) {
        matchedParent = roots.find((r) => (r as any).paketGrupId === (child as any).paketGrupId);
      }

      // Match by base code AND same departure date (or within 2 days for dual starting connecting flight)
      if (!matchedParent) {
        const childBaseCode = getBaseCode(child.kode);
        const childDate = getDateStr(child.tanggalBerangkat);

        matchedParent = roots.find((r) => {
          const rootBaseCode = getBaseCode(r.kode);
          const rootDate = getDateStr(r.tanggalBerangkat);
          const dateClose = Math.abs(new Date(rootDate).getTime() - new Date(childDate).getTime()) <= 86400000 * 2;
          return rootBaseCode === childBaseCode && dateClose;
        });
      }

      // Match by same departure month and airline
      if (!matchedParent) {
        const childDate = getDateStr(child.tanggalBerangkat);
        matchedParent = roots.find((r) => {
          const rootDate = getDateStr(r.tanggalBerangkat);
          const dateClose = Math.abs(new Date(rootDate).getTime() - new Date(childDate).getTime()) <= 86400000 * 2;
          return dateClose && r.maskapai === child.maskapai;
        });
      }

      if (matchedParent) {
        if (!childrenMap.has(matchedParent.id)) {
          childrenMap.set(matchedParent.id, []);
        }
        childrenMap.get(matchedParent.id)!.push(child);
      } else {
        // Fallback: if no parent matched, treat as independent root
        roots.push(child);
        parentMap.set(child.id, child);
      }
    });

    const result: { parent: Keberangkatan; children: Keberangkatan[] }[] = [];

    parentMap.forEach((parent) => {
      const pChildren = childrenMap.get(parent.id) || [];
      result.push({ parent, children: pChildren });
    });

    return result;
  }, [keberangkatanList]);

  groupedPackageTreeRef.current = groupedPackageTree;

  // Group package hierarchy by Departure Month & Year
  const groupedByMonth = useMemo(() => {
    if (!groupedPackageTree || groupedPackageTree.length === 0) return [];

    const monthNames = [
      "JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI",
      "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"
    ];

    const parseMonthYear = (dateInput?: string | Date | null) => {
      if (!dateInput) return { key: "LAINNYA", label: "KEBERANGKATAN MENDATANG", yearMonthSortKey: 999999 };

      let d = dateInput instanceof Date ? dateInput : new Date(dateInput);
      if (!isNaN(d.getTime())) {
        const m = monthNames[d.getMonth()];
        const y = d.getFullYear();
        return { key: `${m}_${y}`, label: `${m} ${y}`, yearMonthSortKey: y * 100 + d.getMonth() };
      }

      if (typeof dateInput === "string") {
        const str = dateInput.trim().toUpperCase();
        const yearMatch = str.match(/\b(20\d\d)\b/);
        const y = yearMatch && yearMatch[1] ? parseInt(yearMatch[1], 10) : new Date().getFullYear();

        let monthIdx = -1;
        if (str.includes("JAN")) monthIdx = 0;
        else if (str.includes("FEB")) monthIdx = 1;
        else if (str.includes("MAR")) monthIdx = 2;
        else if (str.includes("APR")) monthIdx = 3;
        else if (str.includes("MEI") || str.includes("MAY")) monthIdx = 4;
        else if (str.includes("JUN")) monthIdx = 5;
        else if (str.includes("JUL")) monthIdx = 6;
        else if (str.includes("AGT") || str.includes("AGU") || str.includes("AUG")) monthIdx = 7;
        else if (str.includes("SEP")) monthIdx = 8;
        else if (str.includes("OKT") || str.includes("OCT")) monthIdx = 9;
        else if (str.includes("NOV")) monthIdx = 10;
        else if (str.includes("DES") || str.includes("DEC")) monthIdx = 11;

        if (monthIdx !== -1) {
          const m = monthNames[monthIdx];
          return { key: `${m}_${y}`, label: `${m} ${y}`, yearMonthSortKey: y * 100 + monthIdx };
        }
      }

      return { key: "LAINNYA", label: "KEBERANGKATAN MENDATANG", yearMonthSortKey: 999999 };
    };

    const map = new Map<
      string,
      { label: string; yearMonthSortKey: number; items: typeof groupedPackageTree }
    >();

    groupedPackageTree.forEach((group) => {
      const { key, label, yearMonthSortKey } = parseMonthYear(group.parent.tanggalBerangkat);
      if (!map.has(key)) {
        map.set(key, { label, yearMonthSortKey, items: [] });
      }
      map.get(key)!.items.push(group);
    });

    return Array.from(map.values()).sort((a, b) => a.yearMonthSortKey - b.yearMonthSortKey);
  }, [groupedPackageTree]);

  // Filtered groupedByMonth based on selectedMonthTab
  const displayedMonthGroups = useMemo(() => {
    if (!groupedByMonth || groupedByMonth.length === 0) return [];
    if (selectedMonthTab === "ALL") return groupedByMonth;
    return groupedByMonth.filter((g) => g.label === selectedMonthTab);
  }, [groupedByMonth, selectedMonthTab]);

  const totalAllPackagesCount = useMemo(() => {
    if (!groupedByMonth) return 0;
    return groupedByMonth.reduce((acc, g) => acc + g.items.length, 0);
  }, [groupedByMonth]);

  // Jamaah belonging to the active package
  const activePackageJamaah = useMemo(() => {
    if (!activePackage) return [];

    const isCurrentStartingPoint = isStartingPointSplit(activePackage);
    const isCurrentSameFlight = isSameFlightVariant(activePackage);

    const relatedPkgIds = new Set<string>();
    relatedPkgIds.add(activePackage.id);

    if (isCurrentStartingPoint) {
      // BEDA ITINERARY: Manifest Starting Point terpisah secara mandiri.
      // Hanya menyertakan same flight variants (promo / spek) di bawah starting point ini (jika ada).
      keberangkatanList.forEach((k) => {
        if (k.parentKeberangkatanId === activePackage.id && isSameFlightVariant(k)) {
          relatedPkgIds.add(k.id);
        }
      });
    } else {
      // SATU ITINERARY: Manifest Induk menyatukan seluruh varian Promo & Spek Split.
      // Eksklusikan paket pecahan split starting point (karena beda itinerary).
      let parentId = activePackage.id;
      if (isCurrentSameFlight && activePackage.parentKeberangkatanId) {
        parentId = activePackage.parentKeberangkatanId;
        relatedPkgIds.add(parentId);
      }

      keberangkatanList.forEach((k) => {
        if (isStartingPointSplit(k)) return; // EXCLUDE starting point splits
        if (k.parentKeberangkatanId === parentId && isSameFlightVariant(k)) {
          relatedPkgIds.add(k.id);
        }
        if (k.id === parentId) {
          relatedPkgIds.add(k.id);
        }
      });
    }

    const packageGroupIds = new Set(
      groups.filter((g) => relatedPkgIds.has(g.paketKeberangkatanId)).map((g) => g.id)
    );

    const jamaahIds = new Set(activePackage.jamaahIds || []);

    return allJamaah
      .filter((j) => (jamaahIds.has(j.id) || packageGroupIds.has(j.groupId)) && j.status !== "batal")
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [activePackage, allJamaah, groups, keberangkatanList]);

  // Sibling starting points (for quick toggle between dual/multi-starting manifests)
  const siblingStartingPkgs = useMemo(() => {
    if (!activePackage) return [];
    const currentId = activePackage.id;
    const parentId = activePackage.parentKeberangkatanId || currentId;
    const list = keberangkatanList.filter(k => 
      k.id === parentId || 
      k.parentKeberangkatanId === parentId || 
      (activePackage.parentKeberangkatanId && k.id === activePackage.parentKeberangkatanId) ||
      ((k as any).paketGrupId && (k as any).paketGrupId === (activePackage as any).paketGrupId && isStartingPointSplit(k))
    );
    // De-duplicate by id
    const unique = list.filter((k, idx, arr) => arr.findIndex(item => item.id === k.id) === idx);
    return unique.sort((a, b) => {
      const codeA = getPackageStartingCity(a).code;
      const codeB = getPackageStartingCity(b).code;
      if (codeA === "SUB") return -1;
      if (codeB === "SUB") return 1;
      return 0;
    });
  }, [activePackage, keberangkatanList]);

  // Filtered Jamaah by search query
  const filteredActiveJamaah = useMemo(() => {
    if (!searchQuery.trim()) return activePackageJamaah;
    const q = searchQuery.toLowerCase().trim();
    return activePackageJamaah.filter((j) => {
      const sotName = getSingleSourceOfTruthName(j).toLowerCase();
      const regId = (j.registrationId || j.groupId || "").toLowerCase();
      const noId = (j.nomorPaspor || j.nik || "").toLowerCase();
      const kotaStr = (j.kota || "").toLowerCase();
      return sotName.includes(q) || regId.includes(q) || noId.includes(q) || kotaStr.includes(q);
    });
  }, [activePackageJamaah, searchQuery]);

  // Group Jamaah for Row Merging (rowSpan) & Sequential Numbering by Package Entry Time
  const groupedJamaahList = useMemo(() => {
    const map = new Map<string, Jamaah[]>();
    filteredActiveJamaah.forEach((j) => {
      const key = j.groupId || j.registrationId || "ungrouped";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(j);
    });

    const groupsArray = Array.from(map.entries()).map(([groupId, members]) => {
      const groupObj = groups.find((g) => g.id === groupId) || null;

      // Sort members within this group by nomorPeserta ASC, registrationId ASC, or createdAt ASC
      const sortedMembers = [...members].sort((a, b) => {
        const numA = parseInt((a.nomorPeserta || "0").replace(/\D/g, ""), 10) || 0;
        const numB = parseInt((b.nomorPeserta || "0").replace(/\D/g, ""), 10) || 0;
        if (numA !== numB) return numA - numB;
        const regA = a.registrationId || "";
        const regB = b.registrationId || "";
        if (regA !== regB) return regA.localeCompare(regB);
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });

      // ADR-0030: Calculate the immutable timestamp when this rombongan joined this package.
      // Uses explicit packageEntryTime (or createdAt fallback). NEVER use mutable updatedAt,
      // so adding a new jamaah or updating payments does NOT push this group to the bottom.
      let packageEntryTime = 0;
      if (groupObj) {
        const entry = groupObj.packageEntryTime ? new Date(groupObj.packageEntryTime).getTime() : 0;
        const created = new Date(groupObj.createdAt).getTime();
        packageEntryTime = entry || created;
      } else if (sortedMembers.length > 0) {
        packageEntryTime = Math.min(...sortedMembers.map((m) => new Date(m.createdAt).getTime()));
      }

      return {
        groupId,
        members: sortedMembers,
        groupObj,
        packageEntryTime,
      };
    });

    // Chronological Sort (First-In, First-Numbered):
    // Oldest package entries come FIRST (No 1, 2, ...), newest entries / transferred groups come LAST
    return groupsArray.sort((a, b) => a.packageEntryTime - b.packageEntryTime);
  }, [filteredActiveJamaah, groups]);

  // Reset selection when package or search query changes
  useEffect(() => {
    setSelectedJamaahIds([]);
  }, [selectedKeberangkatan, searchQuery]);

  const isAllSelected = useMemo(() => {
    if (filteredActiveJamaah.length === 0) return false;
    return filteredActiveJamaah.every((j: any) => selectedJamaahIds.includes(j.id));
  }, [filteredActiveJamaah, selectedJamaahIds]);

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedJamaahIds([]);
    } else {
      setSelectedJamaahIds(filteredActiveJamaah.map((j: any) => j.id));
    }
  };

  const toggleSelectRow = useCallback((id: string) => {
    // Find the rombongan group containing this jamaahId
    const targetGroup = groupedJamaahList.find((group) =>
      group.members.some((m: any) => m.id === id)
    );

    const groupMemberIds = targetGroup
      ? targetGroup.members.map((m: any) => m.id)
      : [id];

    setSelectedJamaahIds((prev) => {
      const isGroupSelected = groupMemberIds.every((memberId) => prev.includes(memberId));
      if (isGroupSelected) {
        // Deselect all members of this rombongan group
        return prev.filter((memberId) => !groupMemberIds.includes(memberId));
      } else {
        // Select all members of this rombongan group
        const newSet = new Set([...prev, ...groupMemberIds]);
        return Array.from(newSet);
      }
    });
  }, [groupedJamaahList]);

  async function handleBulkDeleteJamaah() {
    if (selectedJamaahIds.length === 0) return;
    setIsBulkDeleting(true);
    const idsToDelete = [...selectedJamaahIds];
    try {
      const res = await fetch("/api/jamaah/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: idsToDelete, mode: bulkDeleteMode }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setBulkDeleteModalOpen(false);
        setSelectedJamaahIds([]);

        // 1. Optimistic UI update: instantly remove deleted jamaah from local state & store
        setAllJamaah((prev) => prev.filter((j) => !idsToDelete.includes(j.id)));
        const currentStoreJamaah = useOperationalStore.getState().jamaahList;
        useOperationalStore.getState().setJamaahList(currentStoreJamaah.filter((j) => !idsToDelete.includes(j.id)));
        useOperationalStore.getState().setIsLoaded(false);

        // 2. Fresh background sync & broadcast
        broadcastMutation("jamaah", "DELETE", { ids: idsToDelete });
        broadcastMutation("registration_groups", "UPDATE");
        broadcastMutation("keberangkatan", "UPDATE");
        await loadAllData();
        router.refresh();
      } else {
        alert(json.message || "Gagal menghapus jamaah terpilih");
      }
    } catch (err) {
      console.error("[handleBulkDeleteJamaah] Error:", err);
      alert("Terjadi kesalahan sistem saat menghapus jamaah sekaligus");
    } finally {
      setIsBulkDeleting(false);
    }
  }



  // ── Excel Import Parsing & Execution ────────────────────────

  const handleExportManifestExcel = async () => {
    if (!activePackage) return;
    setExportingManifest(true);
    try {
      const cleanKode = (activePackage.kode || "PAKET").replace(/[^a-zA-Z0-9_-]/g, "_");
      const filename = `Manifest_${cleanKode}.xlsx`;
      await downloadFileFromUrl(`/api/manifests/template-excel?paketId=${activePackage.id}`, filename);
    } catch (err: any) {
      alert("Gagal mengekspor data manifest: " + (err?.message || "Kesalahan jaringan"));
    } finally {
      setExportingManifest(false);
    }
  };

  async function handleExcelFileChange(file: File) {
    setExcelFile(file);
    setParsingExcel(true);
    setExcelPreviewRows([]);

    try {
      const ExcelJS = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      const arrayBuffer = await file.arrayBuffer();
      await workbook.xlsx.load(arrayBuffer);
      const worksheet = workbook.worksheets[0];

      if (!worksheet) {
        setParsingExcel(false);
        return;
      }

      const colMap: Record<string, number> = {};

      // 1. Detect headers dynamically on row 1
      const headerRow = worksheet.getRow(1);
      if (headerRow && headerRow.values) {
        (headerRow.values as any[]).forEach((cellVal, colIdx) => {
          if (!cellVal) return;
          const str = String(typeof cellVal === "object" && cellVal.text ? cellVal.text : cellVal)
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");

          if (/nama/i.test(str) && !colMap.nama) colMap.nama = colIdx;
          else if (/nopaspor|paspor|passport/i.test(str) && !colMap.noPaspor) colMap.noPaspor = colIdx;
          else if (/dikeluarkan|tglkeluar|issue/i.test(str) && !colMap.tglDikeluarkan) colMap.tglDikeluarkan = colIdx;
          else if (/tglhabis|masaberlaku|expir/i.test(str) && !colMap.tglHabis) colMap.tglHabis = colIdx;
          else if (/kotapaspor|placeissue/i.test(str) && !colMap.kotaPaspor) colMap.kotaPaspor = colIdx;
          else if (/hotelmakkah|mekkah|makkah/i.test(str) && !colMap.hotelMekkah) colMap.hotelMekkah = colIdx;
          else if (/hotelmadinah|madinah|medina/i.test(str) && !colMap.hotelMadinah) colMap.hotelMadinah = colIdx;
          else if (/kamar|room/i.test(str) && !colMap.kamar) colMap.kamar = colIdx;
          else if (/jk|kelamin|sex|gender/i.test(str) && !colMap.jenisKelamin) colMap.jenisKelamin = colIdx;
          else if (/tempatlahir|pob/i.test(str) && !colMap.tempatLahir) colMap.tempatLahir = colIdx;
          else if (/tgllahir|tanggallahir|dob/i.test(str) && !colMap.tanggalLahir) colMap.tanggalLahir = colIdx;
          else if (/umur|age/i.test(str) && !colMap.umur) colMap.umur = colIdx;
          else if (/menikah|marital/i.test(str) && !colMap.statusMenikah) colMap.statusMenikah = colIdx;
          else if (/telp|hp|phone|wa/i.test(str) && !colMap.noTelp) colMap.noTelp = colIdx;
          else if (/kotakab|kota/i.test(str) && !colMap.kota) colMap.kota = colIdx;
          else if (/provinsi|pulau|prov/i.test(str) && !colMap.provinsi) colMap.provinsi = colIdx;
          else if (/alamat|address/i.test(str) && !colMap.alamat) colMap.alamat = colIdx;
          else if (/rombongan|keluarga|group/i.test(str) && !colMap.rombongan) colMap.rombongan = colIdx;
          else if (/nojamaah|urut/i.test(str) && !colMap.noJamaah) colMap.noJamaah = colIdx;
          else if (/idregister|register/i.test(str) && !colMap.idRegister) colMap.idRegister = colIdx;
          else if (/noid|nik/i.test(str) && !colMap.noId) colMap.noId = colIdx;
          else if (/jenisid|identitas/i.test(str) && !colMap.jenisIdentitas) colMap.jenisIdentitas = colIdx;
          // Manifest Pembayaran Headers
          else if (/noinvoice|invoice/i.test(str) && !colMap.noInvoice) colMap.noInvoice = colIdx;
          else if (/biayapaket|tarifpaket|hargapaket/i.test(str) && !colMap.biayaPaket) colMap.biayaPaket = colIdx;
          else if (/upgradekamar|kamarupg/i.test(str) && !colMap.upgradeKamar) colMap.upgradeKamar = colIdx;
          else if (/upgradehotel|hotelupg/i.test(str) && !colMap.upgradeHotel) colMap.upgradeHotel = colIdx;
          else if (/ongkosjahit|jahitseragam|jahit/i.test(str) && !colMap.ongkosJahit) colMap.ongkosJahit = colIdx;
          else if (/tambahanperlengkapan|tambahan|perlengkapan|addons|biayalain/i.test(str) && !colMap.addOns) colMap.addOns = colIdx;
          else if (/diskon|potongan/i.test(str) && !colMap.diskon) colMap.diskon = colIdx;
          else if (/totaltagihan|tagihan/i.test(str) && !colMap.totalTagihan) colMap.totalTagihan = colIdx;
          else if (/sudahbayar|totalpembayaran|bayar|danamasuk/i.test(str) && !colMap.totalPembayaran) colMap.totalPembayaran = colIdx;
          else if (/sisatagihan|kurangbayar|sisa/i.test(str) && !colMap.kurangBayar) colMap.kurangBayar = colIdx;
          else if (/statuspembayaran|statusbayar/i.test(str) && !colMap.statusPembayaran) colMap.statusPembayaran = colIdx;
          else if (/metodepembayaran|metodebayar/i.test(str) && !colMap.metodePembayaran) colMap.metodePembayaran = colIdx;
          else if (/keteranganpembayaran|ketbayar/i.test(str) && !colMap.keteranganPembayaran) colMap.keteranganPembayaran = colIdx;

          // Riwayat Pembayaran Cicilan 1 s/d 20
          for (let i = 1; i <= 20; i++) {
            if (new RegExp(`tglbayar${i}|tgl${i}|tanggalbayar${i}`, "i").test(str) && !colMap[`tglBayar${i}`]) {
              colMap[`tglBayar${i}`] = colIdx;
            } else if (new RegExp(`nominal${i}|nominalbayar${i}|bayar${i}`, "i").test(str) && !colMap[`nominal${i}`]) {
              colMap[`nominal${i}`] = colIdx;
            }
          }
        });
      }

      const parsedRows: any[] = [];
      worksheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return; // Skip header row
        const values = row.values as any[];
        if (!values || values.length < 2) return;

        const getValByKey = (key: string, defaultIdx: number) => {
          const idx = colMap[key] ?? defaultIdx;
          const cell = values[idx];
          if (cell === null || cell === undefined) return "";
          if (typeof cell === "object" && cell.text) return String(cell.text).trim();
          if (typeof cell === "object" && cell.result) return String(cell.result).trim();
          return String(cell).trim();
        };

        let rawNama = getValByKey("nama", 6);
        // Fallback search across common columns if header wasn't mapped
        if (!rawNama) {
          rawNama = getValByKey("", 6) || getValByKey("", 4) || getValByKey("", 5) || getValByKey("", 3);
        }

        const rombongan = getValByKey("rombongan", 1);
        const noId = getValByKey("noId", 4);
        const noPaspor = getValByKey("noPaspor", 7);

        // Skip completely empty lines
        if (!rawNama && !noId && !noPaspor && !rombongan) return;

        const finalNama = rawNama || `Jamaah ${parsedRows.length + 1}`;
        const tglDikeluarkan = getValByKey("tglDikeluarkan", 8);
        const tglHabis = getValByKey("tglHabis", 9);
        const kotaPaspor = getValByKey("kotaPaspor", 10);
        const hotelMekkah = getValByKey("hotelMekkah", 11);
        const hotelMadinah = getValByKey("hotelMadinah", 12);
        const kamar = getValByKey("kamar", 13);
        const jenisKelamin = getValByKey("jenisKelamin", 14);
        const tempatLahir = getValByKey("tempatLahir", 15);
        const tanggalLahir = getValByKey("tanggalLahir", 16);
        const umur = getValByKey("umur", 17) || calculateAge(tanggalLahir);
        const statusMenikah = getValByKey("statusMenikah", 18);
        const noTelp = getValByKey("noTelp", 19);
        const kota = getValByKey("kota", 20);
        const provinsiInput = getValByKey("provinsi", 21);
        const provinsi = provinsiInput || deriveProvinsi(provinsiInput, kota);
        const alamat = getValByKey("alamat", 22);

        // Payment fields (Columns 23..35)
        const noInvoice = getValByKey("noInvoice", 23);
        const biayaPaket = getValByKey("biayaPaket", 24);
        const upgradeKamar = getValByKey("upgradeKamar", 25);
        const upgradeHotel = getValByKey("upgradeHotel", 26);
        const ongkosJahit = getValByKey("ongkosJahit", 27);
        const addOns = getValByKey("addOns", 28);
        const diskon = getValByKey("diskon", 29);
        const totalTagihan = getValByKey("totalTagihan", 30);
        const totalPembayaran = getValByKey("totalPembayaran", 31);
        const kurangBayar = getValByKey("kurangBayar", 32);
        const statusPembayaran = getValByKey("statusPembayaran", 33);
        const metodePembayaran = getValByKey("metodePembayaran", 34);
        const keteranganPembayaran = getValByKey("keteranganPembayaran", 35);

        // Riwayat Pembayaran Cicilan 1 s/d 20 (Columns 36..75)
        const pembayaranList: { ke: number; tanggal?: string; nominal: number }[] = [];
        const installmentsObj: Record<string, any> = {};

        for (let i = 1; i <= 20; i++) {
          const tgl = getValByKey(`tglBayar${i}`, 35 + 2 * i - 1);
          const nomStr = getValByKey(`nominal${i}`, 35 + 2 * i);
          const nom = parseInt(String(nomStr).replace(/[^0-9]/g, "") || "0", 10);
          installmentsObj[`tglBayar${i}`] = tgl;
          installmentsObj[`nominal${i}`] = nom;
          if (nom > 0 || (tgl && tgl !== "-")) {
            pembayaranList.push({ ke: i, tanggal: tgl, nominal: nom });
          }
        }

        parsedRows.push({
          rombongan,
          noJamaah: getValByKey("noJamaah", 2),
          idRegister: getValByKey("idRegister", 3),
          noId,
          jenisIdentitas: getValByKey("jenisIdentitas", 5),
          nama: finalNama,
          noPaspor,
          tglDikeluarkan,
          tglHabis,
          kotaPaspor,
          hotelMekkah,
          hotelMadinah,
          kamar,
          jenisKelamin,
          tempatLahir,
          tanggalLahir,
          umur,
          statusMenikah,
          noTelp,
          kota,
          provinsi,
          alamat,
          // Financial fields
          noInvoice,
          biayaPaket,
          upgradeKamar,
          upgradeHotel,
          ongkosJahit,
          addOns,
          diskon,
          totalTagihan,
          totalPembayaran,
          kurangBayar,
          statusPembayaran,
          metodePembayaran,
          keteranganPembayaran,
          // Riwayat Cicilan
          pembayaranList,
          ...installmentsObj,
        });
      });

      setExcelPreviewRows(parsedRows);
    } catch (err) {
      console.error("Failed to parse Excel file:", err);
    } finally {
      setParsingExcel(false);
    }
  }

  async function doExecuteExcelImport() {
    if (!activePackage || excelPreviewRows.length === 0) return;
    setSubmittingImport(true);

    try {
      const res = await fetch("/api/manifests/import-excel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          keberangkatanId: activePackage.id,
          rows: excelPreviewRows,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        setImportModalOpen(false);
        setExcelFile(null);
        setExcelPreviewRows([]);
        await loadAllData();
        router.refresh();
      } else {
        alert(json.message || "Gagal mengimpor data Excel");
      }
    } catch (err) {
      console.error("Failed to execute excel import:", err);
      alert("Terjadi kesalahan server saat mengimpor Excel");
    } finally {
      setSubmittingImport(false);
    }
  }

  async function handleDeleteJamaah() {
    if (!jamaahToDelete) return;
    setIsDeleting(true);
    const targetId = jamaahToDelete.id;
    try {
      const res = await fetch(`/api/jamaah/${targetId}?mode=${deleteMode}`, { method: "DELETE" });
      const json = await res.json();
      if (res.ok && json.success) {
        setDeleteModalOpen(false);
        setJamaahToDelete(null);

        // 1. Optimistic UI update: instantly remove deleted jamaah from local state & store
        setAllJamaah((prev) => prev.filter((j) => j.id !== targetId));
        setSelectedJamaahIds((prev) => prev.filter((id) => id !== targetId));
        const currentStoreJamaah = useOperationalStore.getState().jamaahList;
        useOperationalStore.getState().setJamaahList(currentStoreJamaah.filter((j) => j.id !== targetId));
        useOperationalStore.getState().setIsLoaded(false);

        // 2. Fresh background sync & broadcast
        broadcastMutation("jamaah", "DELETE", { id: targetId });
        broadcastMutation("registration_groups", "UPDATE");
        broadcastMutation("keberangkatan", "UPDATE");
        await loadAllData();
        router.refresh();
      } else {
        alert(json.message || "Gagal menghapus jamaah");
      }
    } catch (err) {
      console.error(err);
      alert("Terjadi kesalahan sistem");
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleMoveGroup() {
    if (!groupToMove || !targetPaketId) return;
    setIsMoving(true);
    const movedGroupId = groupToMove.groupId;
    try {
      const paxCount = groupToMove.members?.length || 1;
      const oldPrice = activePackage?.hargaPaket || (groupToMove.groupObj?.totalTagihan ? Math.round(groupToMove.groupObj.totalTagihan / paxCount) : 0);
      const targetPkg = keberangkatanList.find((k) => k.id === targetPaketId);
      const newPrice = targetPkg?.hargaPaket || 0;
      const diffPerPax = newPrice - oldPrice;
      const totalDiff = diffPerPax * paxCount;

      if (movePricingOption === "HARGA_BARU" && totalDiff < 0) {
        alert("Penyesuaian tagihan untuk perpindahan ke paket dengan harga lebih murah saat ini ditahan sementara menunggu ketetapan SOP akuntansi Product Owner.");
        setIsMoving(false);
        return;
      }

      const res = await fetch(`/api/groups/${movedGroupId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paketKeberangkatanId: targetPaketId,
          pricingOption: movePricingOption,
          totalDiff: movePricingOption === "HARGA_BARU" ? totalDiff : 0,
          hotelUpgradeName: moveHotelUpgradeEnabled && moveHotelUpgradeName ? moveHotelUpgradeName : undefined,
          hotelUpgradeNominal: moveHotelUpgradeEnabled && moveHotelUpgradeNominal > 0 ? moveHotelUpgradeNominal : undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setMoveModalOpen(false);
        setGroupToMove(null);
        setTargetPaketId("");
        setMovePricingOption("HARGA_LAMA");
        setMoveHotelUpgradeEnabled(false);
        setMoveHotelUpgradeName("");
        setMoveHotelUpgradeNominal(0);

        // 1. Optimistic UI update: instantly remove moved group members from current active manifest
        setAllJamaah((prev) => prev.filter((j) => j.groupId !== movedGroupId));
        useOperationalStore.getState().setIsLoaded(false);

        // 2. Fresh background sync & broadcast
        broadcastMutation("registration_groups", "UPDATE", { id: movedGroupId });
        broadcastMutation("keberangkatan", "UPDATE");
        broadcastMutation("manifest", "UPDATE");
        broadcastMutation("invoices", "INSERT");
        broadcastMutation("pembayaran", "INSERT", { groupId: movedGroupId });
        await loadAllData();
        router.refresh();

        if (json.data?.invoice) {
          alert(`Rombongan berhasil dipindahkan ke paket tujuan! Terbit Invoice ${json.data.invoice.nomorInvoice} sebesar Rp ${json.data.invoice.jumlah.toLocaleString("id-ID")}.`);
        } else {
          alert("Rombongan berhasil dipindahkan ke paket tujuan dengan mode HARGA_LAMA (tanpa penambahan tagihan).");
        }
      } else {
        alert(json.message || "Gagal memindahkan grup jamaah");
      }
    } catch (err: any) {
      console.error(err);
      alert(err?.message || "Terjadi kesalahan sistem");
    } finally {
      setIsMoving(false);
    }
  }

  async function handleSyncDriveDocuments() {
    if (!activePackage) return;
    const confirmed = confirm(
      `Apakah Anda ingin menyinkronkan seluruh nama file dokumen di Google Drive untuk paket "${activePackage.namaPaket}" agar sesuai nomor urut (001, 002, ...) dan nama manifest terbaru?`
    );
    if (!confirmed) return;

    setSyncingDrive(true);
    try {
      const res = await fetch(`/api/manifests/${activePackage.id}/sync-drive-files`, {
        method: "POST",
      });
      const json = await res.json();
      if (res.ok && json.success) {
        alert(json.message || "Nama dokumen di Google Drive berhasil disinkronkan.");
        await loadAllData();
      } else {
        alert(`Gagal: ${json.message || "Terjadi kesalahan sinkronisasi"}`);
      }
    } catch (err: any) {
      console.error("Failed to sync drive documents:", err);
      alert(`Error: ${err?.message || "Kesalahan jaringan"}`);
    } finally {
      setSyncingDrive(false);
    }
  }

  // ADR-0014: Counter variable for global sequential NO JAMAAH
  // Starts from 2 if package has a Tour Leader (No. 1 reserved for TL), or 1 if without TL
  const packageHasTL = hasPackageTourLeader(activePackage);
  let globalNoJamaahCounter = packageHasTL ? 2 : 1;

  // Toggle individual jamaah facility (Kereta Cepat / City Tour Thoif)
  const [togglingFacility, setTogglingFacility] = useState<string | null>(null);

  const handleToggleJamaahFacility = async (
    jamaahId: string,
    facility: "isKeretaCepat" | "isCityTourThoif",
    currentValue: boolean
  ) => {
    const newValue = !currentValue;
    setTogglingFacility(`${jamaahId}-${facility}`);
    // Optimistic UI update
    setAllJamaah((prev) =>
      prev.map((jam) => (jam.id === jamaahId ? { ...jam, [facility]: newValue } : jam))
    );

    try {
      const res = await fetch(`/api/jamaah/${jamaahId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [facility]: newValue }),
      });
      const data = await res.json();
      if (!data.success) {
        throw new Error(data.message || "Gagal mengubah status fasilitas");
      }
    } catch (err: any) {
      // Revert on error
      setAllJamaah((prev) =>
        prev.map((jam) => (jam.id === jamaahId ? { ...jam, [facility]: currentValue } : jam))
      );
      alert(`Gagal memperbarui status fasilitas jamaah: ${err.message}`);
    } finally {
      setTogglingFacility(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {selectedKeberangkatan && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedKeberangkatan("");
                if (fromSource === "paket-aktif") {
                  router.push("/admin/keberangkatan");
                } else {
                  router.push("/admin/manifest");
                }
              }}
            >
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              {fromSource === "paket-aktif" ? "Paket Aktif" : "Semua Manifest"}
            </Button>
          )}
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Master Manifest Utama</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Single Source of Truth pendataan jamaah & manifest keberangkatan umroh
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {activePackage && (
            <>
              <Button
                variant="outline"
                disabled={syncingDrive}
                className="bg-white dark:bg-stone-900 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 shadow-xs cursor-pointer font-medium text-xs"
                onClick={handleSyncDriveDocuments}
                title="Sinkronkan nomor urut (001, 002...) dan nama file dokumen di Google Drive dengan manifest terbaru"
              >
                {syncingDrive ? (
                  <>
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin text-amber-600" />
                    Menyinkronkan Drive...
                  </>
                ) : (
                  <>
                    <RefreshCw className="mr-2 h-3.5 w-3.5 text-amber-600" />
                    Sinkronkan Nama Dokumen Drive
                  </>
                )}
              </Button>
              <Button
                variant="secondary"
                className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer text-xs"
                onClick={() => {
                  setExcelFile(null);
                  setExcelPreviewRows([]);
                  setImportModalOpen(true);
                }}
              >
                <FileSpreadsheet className="mr-2 h-4 w-4" />
                Import Excel Manifest
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Package Selector (Searchable Picker Model) */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3 w-full sm:w-auto flex-1 max-w-2xl">
              <SearchableSelect
                options={keberangkatanList.map((k) => {
                  const isStarting = isStartingPointSplit(k);
                  const isPromo = isPromoVariant(k);
                  let labelPrefix = "";
                  let sublabelSuffix = "";

                  if (isStarting) {
                    labelPrefix = `📍 [STARTING: ${(k as any).splitLabel || k.namaPaket}] `;
                    sublabelSuffix = " • ✈️ Manifest Terpisah";
                  } else if (isPromo && k.parentKeberangkatanId) {
                    labelPrefix = `🏷️ [PROMO: ${(k as any).promoLabel || (k as any).splitLabel || "PROMO"}] `;
                    sublabelSuffix = " • 👥 Bersatu dg Manifest Induk";
                  } else {
                    sublabelSuffix = " • 👥 Termasuk Varian Promo";
                  }

                  return {
                    value: k.id,
                    label: `${labelPrefix}${k.kode} — ${formatPackageTitleShort(k.namaPaket || k.paketUmroh?.namaPaket || "-")}`,
                    sublabel: `📅 Berangkat: ${formatDateShort(k.tanggalBerangkat)} • ✈️ Maskapai: ${getAirlineCode(k.maskapai)}${sublabelSuffix}`,
                  };
                })}
                placeholder="🔍 Ketik atau cari paket keberangkatan aktif..."
                value={selectedKeberangkatan}
                onChange={(newId) => {
                  setSelectedKeberangkatan(newId);
                  const typeQuery = activeManifestView === "pembayaran" ? "&type=pembayaran" : "";
                  router.push(
                    newId
                      ? `/admin/manifest?paketId=${newId}${typeQuery}`
                      : activeManifestView === "pembayaran"
                      ? "/admin/manifest?type=pembayaran"
                      : "/admin/manifest"
                  );
                }}
                className="w-full"
              />
              {selectedKeberangkatan && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelectedKeberangkatan("");
                    router.push(activeManifestView === "pembayaran" ? "/admin/manifest?type=pembayaran" : "/admin/manifest");
                  }}
                  className="h-11 px-3 text-xs shrink-0 font-medium text-stone-600 dark:text-stone-300"
                  title="Tampilkan Semua Manifest"
                >
                  <X className="h-4 w-4 mr-1 text-muted-foreground" />
                  Semua
                </Button>
              )}
            </div>

            {activePackage && (
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Cari jamaah, NIK, paspor, kota..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 h-11 text-xs"
                  />
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExportManifestExcel}
                  disabled={exportingManifest}
                  className="h-11 text-xs border-emerald-600/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 font-bold cursor-pointer shrink-0"
                  title="Ekspor Data Manifest Paket Ini ke Excel (.xlsx)"
                >
                  {exportingManifest ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin text-emerald-600" />
                      Mengekspor...
                    </>
                  ) : (
                    <>
                      <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
                      Ekspor Excel
                    </>
                  )}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => window.print()}
                  className="h-11 text-xs"
                  title="Cetak Manifest"
                >
                  <Printer className="h-3.5 w-3.5 mr-1" />
                  Cetak
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ACTIVE PACKAGE HEADER & NOTION MASTER TABLE VIEW */}
      {selectedKeberangkatan ? (
        activePackage ? (
          <div className="space-y-4">
            {/* Active Package Banner Card */}
            <Card variant="operational" className="bg-gradient-to-r from-stone-900 via-stone-850 to-stone-900 text-white border-stone-800 shadow-md">
              <CardContent className="p-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="bg-primary/20 text-primary border border-primary/30 text-[10px] font-bold px-2 py-0.5 rounded uppercase font-mono">
                        {activePackage.kode}
                      </span>
                      <StatusBadge status={activePackage.status} />
                    </div>
                    <h2 className="text-xl font-bold tracking-tight text-amber-400">
                      {formatPackageTitleShort(activePackage.namaPaket || activePackage.paketUmroh?.namaPaket || "PAKET UMROH")}
                    </h2>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-stone-300 pt-1">
                      <span className="flex items-center gap-1.5">
                        <CalendarDays className="h-3.5 w-3.5 text-amber-400" />
                        Berangkat: <strong className="text-white">{formatDate(activePackage.tanggalBerangkat)}</strong>
                      </span>
                      <span className="text-stone-600">•</span>
                      <span className="flex items-center gap-1.5">
                        <CalendarDays className="h-3.5 w-3.5 text-amber-400" />
                        Pulang: <strong className="text-white">{formatDate(activePackage.tanggalPulang)}</strong>
                      </span>
                      <span className="text-stone-600">•</span>
                      <span className="flex items-center gap-1.5">
                        <Plane className="h-3.5 w-3.5 text-amber-400" />
                        Maskapai: <strong className="text-white">{getAirlineCode(activePackage.maskapai)}</strong>
                      </span>
                      {packageHasTL && (
                        <>
                          <span className="text-stone-600">•</span>
                          <span className="inline-flex items-center gap-1 bg-amber-500/20 border border-amber-500/30 px-2 py-0.5 rounded text-amber-300 font-medium text-[11px]">
                            ⭐ Tour Leader (No. 1): <strong>{(activePackage as any).tourLeader?.nama || (activePackage.driveFolderIds as any)?.tourLeader?.nama || (activePackage.driveFolderIds as any)?.tourLeader || (activePackage as any)?.namaTourLeader || "Tersedia"}</strong>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 bg-stone-800/80 border border-stone-700/60 rounded-xl p-3 shrink-0">
                    <div className="text-center px-3 border-r border-stone-700">
                      <p className="text-[10px] text-stone-400 font-semibold uppercase">Total Pax</p>
                      <p className="text-xl font-bold text-white">{error ? "—" : activePackageJamaah.length}</p>
                    </div>
                    <div className="text-center px-3 border-r border-stone-700">
                      <p className="text-[10px] text-stone-400 font-semibold uppercase">Rombongan</p>
                      <p className="text-xl font-bold text-amber-400">{error ? "—" : groupedJamaahList.length}</p>
                    </div>
                    <div className="text-center px-3">
                      <p className="text-[10px] text-stone-400 font-semibold uppercase">Kuota Seat</p>
                      <p className="text-xl font-bold text-emerald-400">
                        {activePackage.terisi}/{activePackage.maxSeat || activePackage.kuota || 45}
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Starting Point Switcher for Dual / Multi-Starting Packages */}
            {siblingStartingPkgs.length > 1 && (
              <div className="flex items-center gap-2 p-2 bg-gradient-to-r from-teal-950 via-slate-900 to-teal-950 rounded-xl border border-teal-500/40 text-xs">
                <span className="text-teal-300 font-extrabold flex items-center gap-1.5 px-2">
                  <Split className="w-3.5 h-3.5 text-amber-400" /> Manifest Starting Point:
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {siblingStartingPkgs.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => {
                        setSelectedKeberangkatan(sp.id);
                        const typeQuery = activeManifestView === "pembayaran" ? "&type=pembayaran" : "";
                        router.push(`/admin/manifest?paketId=${sp.id}${typeQuery}`);
                      }}
                      className={cn(
                        "px-3 py-1.5 rounded-lg font-bold transition-all text-xs flex items-center gap-1.5 cursor-pointer",
                        sp.id === activePackage.id
                          ? "bg-teal-600 text-white shadow-xs border border-teal-400"
                          : "bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white border border-slate-700"
                      )}
                    >
                      <span>{getPackageStartingCity(sp).label}</span>
                      <span className="text-[10px] font-mono opacity-80">({sp.kode})</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* VIEW MODE TABS: OPERASIONAL VS PEMBAYARAN & RINCIAN TAGIHAN */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 dark:border-stone-800 pb-2">
              <div className="flex items-center gap-1.5 p-1 bg-stone-100 dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800">
                <button
                  onClick={() => {
                    setActiveManifestView("operasional");
                    router.push(`/admin/manifest?paketId=${activePackage.id}&type=operasional`);
                  }}
                  className={cn(
                    "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                    activeManifestView === "operasional"
                      ? "bg-white dark:bg-stone-800 text-stone-900 dark:text-white shadow-sm border border-stone-200 dark:border-stone-700"
                      : "text-stone-500 hover:text-stone-900 dark:hover:text-stone-200"
                  )}
                >
                  <Plane className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Manifest Operasional (SOT)</span>
                  <span className="text-[10px] px-1.5 py-0.2 bg-stone-200 dark:bg-stone-700 rounded-full font-mono">
                    {filteredActiveJamaah.length} Pax
                  </span>
                </button>
                <button
                  onClick={() => {
                    setActiveManifestView("pembayaran");
                    router.push(`/admin/manifest?paketId=${activePackage.id}&type=pembayaran`);
                  }}
                  className={cn(
                    "px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer",
                    activeManifestView === "pembayaran"
                      ? "bg-white dark:bg-stone-800 text-emerald-700 dark:text-emerald-300 shadow-sm border border-emerald-300 dark:border-emerald-700"
                      : "text-stone-500 hover:text-stone-900 dark:hover:text-stone-200"
                  )}
                >
                  <CreditCard className="w-3.5 h-3.5 text-amber-500" />
                  <span>Manifest Pembayaran &amp; Rincian Tagihan</span>
                  <span className="text-[10px] px-1.5 py-0.2 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 rounded-full font-bold">
                    Keuangan
                  </span>
                </button>
              </div>

              {((syncing && !loading) || storeStaleFlags.groups || storeStaleFlags.jamaah) && (
                <div className="flex items-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    Menyinkronkan data terbaru...
                  </span>
                </div>
              )}
            </div>

            {/* CONDITIONAL RENDER: FINANCIAL BREAKDOWN VS OPERATIONAL TABLE */}
            {activeManifestView === "pembayaran" ? (
              <ManifestPembayaranTable
                activePackage={activePackage}
                jamaahList={filteredActiveJamaah}
                groups={groups}
                searchQuery={searchQuery}
              />
            ) : (
              /* NOTION-STYLE MASTER TABLE */
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    Data Jamaah Manifest Paket ({filteredActiveJamaah.length} Pax)
                  </p>
                <div className="flex items-center gap-3">
                  {/* Select Mode / Multi Delete Button */}
                  {isSelectMode ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200"
                      onClick={() => {
                        setIsSelectMode(false);
                        setSelectedJamaahIds([]);
                      }}
                    >
                      <X className="mr-1 h-3.5 w-3.5" />
                      Selesai Pilih
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                      onClick={() => setIsSelectMode(true)}
                    >
                      <Trash2 className="mr-1 h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                      Pilih / Hapus Banyak
                    </Button>
                  )}

                  <Button
                    variant="link"
                    size="sm"
                    className="text-xs text-emerald-600 dark:text-emerald-400 h-auto p-0 hover:underline"
                    onClick={() => {
                      setExcelFile(null);
                      setExcelPreviewRows([]);
                      setImportModalOpen(true);
                    }}
                  >
                    <FileSpreadsheet className="mr-1 h-3.5 w-3.5" />
                    + Import Excel ke Paket Ini
                  </Button>
                  <span className="text-[11px] text-muted-foreground italic">
                    * Single Source of Truth: Nama Paspor &gt; KTP &gt; Registrasi Awal
                  </span>
                </div>
              </div>

              {/* Floating Bulk Action Bar */}
              {isSelectMode && selectedJamaahIds.length > 0 && (
                <div className="flex items-center justify-between p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 rounded-xl shadow-sm animate-in fade-in-0 duration-200">
                  <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200 text-xs font-bold">
                    <span className="bg-amber-600 text-white rounded-full min-w-[22px] h-5 px-1.5 flex items-center justify-center text-[11px] font-extrabold shadow-xs">
                      {selectedJamaahIds.length}
                    </span>
                    <span>Jamaah Terpilih (Termasuk Seluruh Anggota Rombongan)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 text-xs text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white"
                      onClick={() => setSelectedJamaahIds([])}
                    >
                      Batal Pilih
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      className="h-8 text-xs font-bold bg-red-600 hover:bg-red-700 text-white flex items-center gap-1.5 shadow-sm"
                      onClick={() => {
                        setBulkDeleteMode("soft");
                        setBulkDeleteConfirmText("");
                        setBulkDeleteModalOpen(true);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus {selectedJamaahIds.length} Jamaah Terpilih
                    </Button>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-card shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs font-medium whitespace-nowrap">
                    <thead className="bg-gradient-to-b from-stone-100 via-stone-200 to-stone-300 dark:from-stone-800 dark:via-stone-850 dark:to-stone-900 border-t border-t-white/90 dark:border-t-stone-700/60 border-b-2 border-b-stone-400/80 dark:border-b-stone-950 sticky top-0 z-10 shadow-md">
                      <tr>
                        {isSelectMode && (
                          <th className="px-2 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 w-10 text-center sticky left-0 bg-gradient-to-b from-stone-100 via-stone-200 to-stone-300 dark:from-stone-800 dark:via-stone-850 dark:to-stone-900 z-20 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 rounded border-stone-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                              checked={isAllSelected}
                              onChange={toggleSelectAll}
                              title={isAllSelected ? "Batal Pilih Semua" : "Pilih Semua Jamaah"}
                            />
                          </th>
                        )}
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[170px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          KELUARGA / ROMBONGAN
                        </th>
                        <th className="px-2 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 w-14 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          NO JAMAAH
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[90px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          ID REGISTER
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[150px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          NAMA
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[120px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          NIK
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[110px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          NO PASPOR
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[110px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          TGL DIKELUARKAN
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[110px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          TGL HABIS
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[110px] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          KOTA PASPOR
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[125px] text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          KLASTER DAN VARIAN
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[110px] text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          PERLENGKAPAN
                        </th>
                        <th className="px-2 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 w-24 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          KERETA CEPAT
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[130px] text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          CITY TOUR THOIF / THAIF
                        </th>
                        <th className="px-2 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 w-24 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          TIPE MAKAN
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[120px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          HOTEL MAKKAH
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[120px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          HOTEL MADINAH
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[100px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          KAMAR
                        </th>
                        <th className="px-2 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 w-10 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          JK (*)
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          TEMPAT LAHIR (*)
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 w-24 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          TGL LAHIR (*)
                        </th>
                        <th className="px-2 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 w-12 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          UMUR
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          STATUS MENIKAH
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[100px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          NO TELP/HP
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 min-w-[120px] shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          KOTA/KAB (*)
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 border-r border-stone-300/80 dark:border-stone-700/80 w-24 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          PROVINSI (*)
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 min-w-[180px] border-r border-stone-300/80 dark:border-stone-700/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] whitespace-nowrap">
                          ALAMAT
                        </th>
                        <th className="px-2.5 py-1.5 font-extrabold uppercase tracking-wider text-[10px] text-stone-800 dark:text-stone-100 w-20 text-center sticky right-0 bg-gradient-to-b from-stone-100 via-stone-200 to-stone-300 dark:from-stone-800 dark:via-stone-850 dark:to-stone-900 shadow-[-4px_0_6px_-4px_rgba(0,0,0,0.2),inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[-4px_0_6px_-4px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.05)] z-20 whitespace-nowrap">
                          AKSI
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white dark:bg-stone-900">
                      {filteredActiveJamaah.length === 0 ? (
                        <tr>
                          <td colSpan={isSelectMode ? 25 : 24} className="px-4 py-12 text-center text-stone-500">
                            <div className="space-y-3">
                              <p>Belum ada data jamaah terdaftar pada paket ini.</p>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setExcelFile(null);
                                  setExcelPreviewRows([]);
                                  setImportModalOpen(true);
                                }}
                              >
                                <FileSpreadsheet className="mr-2 h-4 w-4 text-emerald-600" />
                                Import Data Jamaah dari File Excel
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        groupedJamaahList.map((group) => {
                          const groupPkg = keberangkatanList.find((k) => k.id === group.groupObj?.paketKeberangkatanId) || activePackage;
                          const groupMergeText = formatGroupMergeLabel(group.groupObj, group.members, groupPkg);
                          const totalInGroup = group.members.length;

                          return group.members.map((j: any, memberIdx) => {
                            const currentNoJamaah = globalNoJamaahCounter++;
                            const isFirstInGroup = memberIdx === 0;
                            const isLastInGroup = memberIdx === totalInGroup - 1;

                            // ADR-0021: Detect Varian 2 / Split Variant universally
                            const rawKlaster = getJamaahCluster(group.groupObj, j);
                            let hOptsList: any[] = [];
                            if (groupPkg?.hotelOptions) {
                              try {
                                hOptsList = typeof groupPkg.hotelOptions === "string" ? JSON.parse(groupPkg.hotelOptions) : (groupPkg.hotelOptions || []);
                              } catch {}
                            }
                            if (!Array.isArray(hOptsList)) hOptsList = [];

                            const searchCl = (rawKlaster || "").trim().toLowerCase();
                            const matchedOpt = hOptsList.find((o: any) =>
                              (searchCl && o.clusterName && o.clusterName.toLowerCase() === searchCl) ||
                              (searchCl && o.variantName && o.variantName.toLowerCase() === searchCl) ||
                              (j?.hotelMekkah && o.hotelMekkah && o.hotelMekkah.trim().toLowerCase() === j.hotelMekkah.trim().toLowerCase())
                            );

                            const isV2FromOpt = Boolean(
                              matchedOpt?.isVarian2 ||
                              (matchedOpt?.variantName && matchedOpt.variantName.toUpperCase().includes("VARIAN 2")) ||
                              (matchedOpt?.clusterName && matchedOpt.clusterName.toUpperCase().includes("VARIAN 2"))
                            );
                            const klasterName = rawKlaster || matchedOpt?.clusterName || "";

                            const isVarian2Row = Boolean(
                              isV2FromOpt ||
                              klasterName.toUpperCase().includes("VARIAN") ||
                              klasterName.toUpperCase().includes("PROMO") ||
                              klasterName.toUpperCase().includes("SPEK") ||
                              klasterName.toUpperCase().includes("TANPA PERLENGKAPAN") ||
                              groupMergeText.toUpperCase().includes("VARIAN") ||
                              groupMergeText.toUpperCase().includes("PROMO") ||
                              groupMergeText.toUpperCase().includes("SPEK") ||
                              groupMergeText.toUpperCase().includes("TANPA PERLENGKAPAN") ||
                              (group.groupObj as any)?.hotelUpgrade?.toUpperCase().includes("VARIAN") ||
                              (group.groupObj as any)?.hotelUpgrade?.toUpperCase().includes("PROMO") ||
                              (group.groupObj as any)?.hotelUpgrade?.toUpperCase().includes("SPEK") ||
                              (group.groupObj as any)?.hotelUpgrade?.toUpperCase().includes("TANPA PERLENGKAPAN") ||
                              (j as any)?.statusPerlengkapan === "TANPA" ||
                              (j as any)?.catatan?.toUpperCase().includes("VARIAN") ||
                              (j as any)?.catatan?.toUpperCase().includes("V2") ||
                              (j as any)?.catatan?.toUpperCase().includes("SPEK") ||
                              (j as any)?.catatan?.toUpperCase().includes("PROMO") ||
                              isSameFlightVariant(groupPkg)
                            );

                            // Distinct separator for the last member of each rombongan/group (purple for variant, amber for regular)
                            const rowBorderClass = isLastInGroup
                              ? (isVarian2Row
                                  ? "border-b-[2.5px] border-b-purple-500 dark:border-b-purple-600 shadow-[0_1px_0_rgba(168,85,247,0.3)]"
                                  : "border-b-[2.5px] border-b-amber-400 dark:border-b-amber-500 shadow-[0_1px_0_rgba(245,158,11,0.2)]")
                              : (isVarian2Row
                                  ? "border-b border-purple-200/70 dark:border-purple-900/50"
                                  : "border-b border-stone-200/60 dark:border-stone-800/60");

                            const cellBorder = isVarian2Row
                              ? `border-r border-purple-200/60 dark:border-purple-900/50 ${rowBorderClass}`
                              : `border-r border-stone-200/50 dark:border-stone-800/50 ${rowBorderClass}`;

                            // Single Source of Truth Name, Paspor, NIK & Alamat Resolution
                            const namaSot = getSingleSourceOfTruthName(j);
                            const pasporInfo = getPasporDetails(j);
                            const nikVal = getNikDetails(j);
                            const alamatLengkapVal = getAlamatLengkapDetails(j);

                            let ktpDoc: any = null;
                            if (j.dokumen && Array.isArray(j.dokumen)) {
                              ktpDoc = j.dokumen.find((d: any) => d.jenis === "ktp");
                            }

                            // ADR-0014: ID Register Format (SSOT: Prioritize authentic registrationId)
                            const baseCode = group.groupObj?.kodeRegistrasi || j.registrationId || j.groupId || "-";
                            const idRegister = j.registrationId || formatIdRegister(baseCode, memberIdx, totalInGroup);

                            const tipeKamarDisplay = j.tipeKamar || (group.groupObj as any)?.roomUpgrade || "Upgrade Double";
                            const statusMenikahDisplay =
                              (j.statusMenikah && j.statusMenikah !== "-")
                                ? j.statusMenikah
                                : ktpDoc?.manualData?.statusPerkawinan || ktpDoc?.ocrData?.statusPerkawinan || "Belum Menikah";
                            const kotaDisplay =
                              (j.kota && j.kota !== "-")
                                ? j.kota
                                : ktpDoc?.manualData?.kota || ktpDoc?.ocrData?.kota || ktpDoc?.manualData?.kotaKabupaten || ktpDoc?.ocrData?.kotaKabupaten || "-";
                            const provRaw =
                              (j.provinsi && j.provinsi !== "-")
                                ? j.provinsi
                                : ktpDoc?.manualData?.provinsi || ktpDoc?.ocrData?.provinsi || "";
                            const provinsiDisplay = provRaw ? provRaw : deriveProvinsi(provRaw, kotaDisplay);

                            return (
                              <tr
                                key={j.id}
                                className={cn(
                                  "transition-colors",
                                  isVarian2Row
                                    ? "bg-purple-100/75 hover:bg-purple-200/80 dark:bg-purple-950/45 dark:hover:bg-purple-900/50 text-purple-950 dark:text-purple-100"
                                    : "hover:bg-amber-50/40 dark:hover:bg-amber-950/20",
                                  selectedJamaahIds.includes(j.id) && (
                                    isVarian2Row
                                      ? "bg-purple-200/90 dark:bg-purple-900/90 font-semibold"
                                      : "bg-amber-50/60 dark:bg-amber-950/30 font-semibold"
                                  )
                                )}
                              >
                                {/* CHECKBOX COL */}
                                {isSelectMode && (
                                  <td className={`px-2 py-1 text-center sticky left-0 ${isVarian2Row ? "bg-purple-100/95 dark:bg-purple-950/80" : "bg-white dark:bg-stone-900"} z-10 whitespace-nowrap ${cellBorder}`}>
                                    <input
                                      type="checkbox"
                                      className="h-3.5 w-3.5 rounded border-stone-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                                      checked={selectedJamaahIds.includes(j.id)}
                                      onChange={() => toggleSelectRow(j.id)}
                                      title="Mencentang jamaah ini akan memilih seluruh anggota rombongan"
                                    />
                                  </td>
                                )}

                                {/* MERGED CELL: KELUARGA/ROMBONGAN */}
                                {isFirstInGroup && (
                                  <td
                                    rowSpan={totalInGroup}
                                    className={cn(
                                      "px-2.5 py-1 text-center align-middle font-bold text-[10.5px] shadow-xs border-r-2 border-b-[2.5px] whitespace-nowrap",
                                      isVarian2Row
                                        ? "bg-purple-200/90 dark:bg-purple-900/70 text-purple-950 dark:text-purple-100 border-r-purple-500 dark:border-r-purple-600 border-b-purple-500 dark:border-b-purple-600"
                                        : "bg-amber-50/80 dark:bg-amber-950/30 text-amber-950 dark:text-amber-200 border-r-amber-400 dark:border-r-amber-700 border-b-amber-400 dark:border-b-amber-500"
                                    )}
                                  >
                                    <span>{groupMergeText}</span>
                                  </td>
                                )}

                                {/* NO JAMAAH */}
                                <td className={`px-2 py-1 text-center font-bold font-mono whitespace-nowrap ${cellBorder} ${isVarian2Row ? "text-purple-900 dark:text-purple-200 font-extrabold" : "text-stone-700 dark:text-stone-300"}`}>
                                  {currentNoJamaah}
                                </td>

                                {/* ID REGISTER */}
                                <td className={`px-2.5 py-1 font-mono font-semibold whitespace-nowrap ${cellBorder} ${isVarian2Row ? "text-purple-950 dark:text-purple-100 font-bold" : "text-stone-800 dark:text-stone-200"}`}>
                                  {idRegister}
                                </td>

                                {/* NAMA */}
                                <td className={`px-2.5 py-1 font-bold whitespace-nowrap ${cellBorder} ${isVarian2Row ? "text-purple-950 dark:text-purple-100" : "text-stone-900 dark:text-white"}`}>
                                  <span>{namaSot}</span>
                                </td>

                                {/* NIK */}
                                <td className={`px-2.5 py-1 font-mono whitespace-nowrap text-stone-800 dark:text-stone-200 ${cellBorder}`}>
                                  {nikVal && nikVal !== "-" ? (
                                    <span className="font-semibold">{nikVal}</span>
                                  ) : (
                                    <span className="text-stone-400 dark:text-stone-600">-</span>
                                  )}
                                </td>

                                {/* NO PASPOR */}
                                <td className={`px-2.5 py-1 font-mono font-semibold whitespace-nowrap text-stone-800 dark:text-stone-200 ${cellBorder}`}>
                                  {pasporInfo.noPaspor && pasporInfo.noPaspor !== "-" ? pasporInfo.noPaspor : "-"}
                                </td>

                                {/* TGL DIKELUARKAN */}
                                <td className={`px-2.5 py-1 font-mono whitespace-nowrap text-stone-700 dark:text-stone-300 ${cellBorder}`}>
                                  {formatDisplayDate(pasporInfo.tglDikeluarkan)}
                                </td>

                                {/* TGL HABIS */}
                                <td className={`px-2.5 py-1 font-mono whitespace-nowrap text-stone-700 dark:text-stone-300 ${cellBorder}`}>
                                  {formatDisplayDate(pasporInfo.tglHabis)}
                                </td>

                                {/* KOTA PASPOR */}
                                <td className={`px-2.5 py-1 font-semibold whitespace-nowrap text-stone-800 dark:text-stone-200 ${cellBorder}`}>
                                  {pasporInfo.kotaPaspor}
                                </td>

                                {/* KLASTER DAN VARIAN */}
                                <td className={`px-2 py-1 text-center whitespace-nowrap ${cellBorder}`}>
                                  {(() => {
                                    const vInfo = formatVariantLabel(klasterName, groupPkg, isVarian2Row, group.groupObj, j);
                                    if (vInfo.isVariant) {
                                      return (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-black bg-purple-600 text-white shadow-2xs whitespace-nowrap select-none">
                                          💜 {vInfo.text}
                                        </span>
                                      );
                                    }
                                    return (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-500/15 text-amber-900 dark:text-amber-300 border border-amber-500/30 shadow-2xs whitespace-nowrap select-none">
                                        {vInfo.text}
                                      </span>
                                    );
                                  })()}
                                </td>

                                {/* PERLENGKAPAN */}
                                <td className={`px-2 py-1 text-center whitespace-nowrap ${cellBorder}`}>
                                  {(() => {
                                    const resolved = resolveSystemStatusPerlengkapan(groupPkg, group.groupObj, j);
                                    if (resolved.status === "INCLUDE") {
                                      return (
                                        <span
                                          className="inline-flex items-center px-2 py-0.5 rounded text-[9.5px] font-black bg-emerald-600 text-white shadow-2xs tracking-wider select-none whitespace-nowrap"
                                          title={resolved.keterangan || (resolved.physicalStatus === "SUDAH_AMBIL" ? "Sudah Diambil" : "Belum Diambil")}
                                        >
                                          INCLUDE{resolved.physicalStatus === "SUDAH_AMBIL" ? " ✓" : ""}
                                        </span>
                                      );
                                    }
                                    if (resolved.status === "PAID") {
                                      return (
                                        <span
                                          className="inline-flex items-center px-2 py-0.5 rounded text-[9.5px] font-black bg-blue-600 text-white shadow-2xs tracking-wider select-none whitespace-nowrap"
                                          title={resolved.keterangan || "+ Tambahan"}
                                        >
                                          PAID
                                        </span>
                                      );
                                    }
                                    return (
                                      <span
                                        className="inline-flex items-center px-2 py-0.5 rounded text-[9.5px] font-black bg-stone-800 text-stone-200 dark:bg-stone-900 dark:text-stone-300 border border-stone-700 shadow-2xs tracking-wider select-none whitespace-nowrap"
                                        title={resolved.keterangan || "Tanpa perlengkapan"}
                                      >
                                        EXCLUDE
                                      </span>
                                    );
                                  })()}
                                </td>

                                {/* KERETA CEPAT */}
                                <td className={`px-2 py-1 text-center whitespace-nowrap ${cellBorder}`}>
                                  {(() => {
                                    const isKC = resolveJamaahKeretaCepat(groupPkg, group.groupObj, j);
                                    const isToggling = togglingFacility === `${j.id}-isKeretaCepat`;
                                    return (
                                      <button
                                        type="button"
                                        disabled={isToggling}
                                        onClick={() => handleToggleJamaahFacility(j.id, "isKeretaCepat", isKC)}
                                        className="inline-flex items-center justify-center cursor-pointer transition-transform hover:scale-110 active:scale-95 disabled:opacity-50"
                                        title={`Kereta Cepat Haramain: ${isKC ? "INCLUDE (Klik untuk ubah jadi Exclude)" : "EXCLUDE (Klik untuk ubah jadi Include)"}`}
                                      >
                                        {isKC ? (
                                          <span
                                            className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-extrabold text-[11px] shadow-2xs mx-auto border border-emerald-300 dark:border-emerald-700 select-none hover:bg-emerald-200"
                                          >
                                            ✓
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center justify-center h-5 px-1.5 rounded-md bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400 font-mono text-[11px] border border-stone-200 dark:border-stone-700 select-none hover:bg-stone-200">
                                            —
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })()}
                                </td>

                                {/* CITY TOUR THOIF */}
                                <td className={`px-2 py-1 text-center whitespace-nowrap ${cellBorder}`}>
                                  {(() => {
                                    const isThoif = resolveJamaahCityTourThoif(groupPkg, group.groupObj, j);
                                    const isToggling = togglingFacility === `${j.id}-isCityTourThoif`;
                                    return (
                                      <button
                                        type="button"
                                        disabled={isToggling}
                                        onClick={() => handleToggleJamaahFacility(j.id, "isCityTourThoif", isThoif)}
                                        className="inline-flex items-center justify-center cursor-pointer transition-transform hover:scale-110 active:scale-95 disabled:opacity-50"
                                        title={`City Tour Thoif/Thaif: ${isThoif ? "INCLUDE (Klik untuk ubah jadi Exclude)" : "EXCLUDE (Klik untuk ubah jadi Include)"}`}
                                      >
                                        {isThoif ? (
                                          <span
                                            className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-extrabold text-[11px] shadow-2xs mx-auto border border-emerald-300 dark:border-emerald-700 select-none hover:bg-emerald-200"
                                          >
                                            ✓
                                          </span>
                                        ) : (
                                          <span className="inline-flex items-center justify-center h-5 px-1.5 rounded-md bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400 font-mono text-[11px] border border-stone-200 dark:border-stone-700 select-none hover:bg-stone-200">
                                            —
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })()}
                                </td>

                                {/* TIPE MAKAN (FB / BF) */}
                                <td className={`px-2 py-1 text-center whitespace-nowrap ${cellBorder}`}>
                                  {resolvePackageBoardType(groupPkg, activePackage) === "FB" ? (
                                    <span
                                      className="inline-flex items-center justify-center px-1.5 py-0.2 rounded text-[10px] font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 shadow-2xs select-none whitespace-nowrap"
                                      title="Paket Full Board (Makan 3x Sehari)"
                                    >
                                      FB
                                    </span>
                                  ) : (
                                    <span
                                      className="inline-flex items-center justify-center px-1.5 py-0.2 rounded text-[10px] font-extrabold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-700 shadow-2xs select-none whitespace-nowrap"
                                      title="Paket Breakfast Only (Sarapan Saja)"
                                    >
                                      BF
                                    </span>
                                  )}
                                </td>

                                {/* HOTEL MAKKAH */}
                                <td className={`px-2.5 py-1 whitespace-nowrap ${cellBorder}`}>
                                  {resolveHotelForKlaster(
                                    j.hotelMekkah || groupPkg.hotelMekkah || activePackage.hotelMekkah,
                                    getJamaahCluster(group.groupObj, j) || "SILVER"
                                  )}
                                </td>

                                {/* HOTEL MADINAH */}
                                <td className={`px-2.5 py-1 whitespace-nowrap ${cellBorder}`}>
                                  {resolveHotelForKlaster(
                                    j.hotelMadinah || groupPkg.hotelMadinah || activePackage.hotelMadinah,
                                    getJamaahCluster(group.groupObj, j) || "SILVER"
                                  )}
                                </td>

                                {/* KAMAR */}
                                <td className={`px-2.5 py-1 uppercase font-semibold text-stone-700 dark:text-stone-300 whitespace-nowrap ${cellBorder}`}>
                                  {tipeKamarDisplay}
                                </td>

                                {/* JENIS KELAMIN */}
                                <td className={`px-2 py-1 text-center font-bold whitespace-nowrap ${cellBorder}`}>
                                  {j.jenisKelamin || "L"}
                                </td>

                                {/* TEMPAT LAHIR */}
                                <td className={`px-2.5 py-1 whitespace-nowrap ${cellBorder}`}>
                                  {j.tempatLahir || "-"}
                                </td>

                                {/* TGL LAHIR */}
                                <td className={`px-2.5 py-1 font-mono whitespace-nowrap ${cellBorder}`}>
                                  {formatDisplayDate(j.tanggalLahir)}
                                </td>

                                {/* UMUR */}
                                <td className={`px-2 py-1 text-center font-semibold whitespace-nowrap ${cellBorder}`}>
                                  {calculateAge(j.tanggalLahir)}
                                </td>

                                {/* STATUS MENIKAH */}
                                <td className={`px-2.5 py-1 whitespace-nowrap ${cellBorder}`}>
                                  {statusMenikahDisplay}
                                </td>

                                {/* NO TELP/HP */}
                                <td className={`px-2.5 py-1 font-mono whitespace-nowrap ${cellBorder}`}>
                                  {j.nomorTelepon || "-"}
                                </td>

                                {/* KOTA/KAB */}
                                <td className={`px-2.5 py-1 font-semibold whitespace-nowrap text-stone-800 dark:text-stone-200 ${cellBorder}`}>
                                  {kotaDisplay}
                                </td>

                                {/* PROVINSI */}
                                <td className={`px-2.5 py-1 font-bold uppercase text-[10px] whitespace-nowrap text-amber-800 dark:text-amber-300 ${cellBorder}`}>
                                  {provinsiDisplay}
                                </td>

                                {/* ALAMAT LENGKAP */}
                                <td
                                  className={`px-2.5 py-1 text-stone-600 dark:text-stone-400 max-w-[200px] truncate whitespace-nowrap ${cellBorder}`}
                                  title={alamatLengkapVal}
                                >
                                  {alamatLengkapVal}
                                </td>

                                {/* AKSI */}
                                <td className={`px-1.5 py-1 text-center sticky right-0 ${isVarian2Row ? "bg-purple-100/95 dark:bg-purple-950/85" : "bg-white dark:bg-stone-900"} shadow-[-4px_0_6px_-4px_rgba(0,0,0,0.15)] border-l ${isVarian2Row ? "border-purple-300/60 dark:border-purple-800/60" : "border-stone-200/50 dark:border-stone-800/50"} z-10 whitespace-nowrap ${rowBorderClass}`}>
                                  <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
                                    {isFirstInGroup && (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-6 w-6 p-0 border-stone-200/60 dark:border-stone-800/60 hover:bg-sky-50 hover:text-sky-600"
                                        title="Pindah Paket"
                                        onClick={() => {
                                          setGroupToMove(group);
                                          setTargetPaketId("");
                                          setMoveModalOpen(true);
                                        }}
                                      >
                                        <ArrowRightLeft className="h-3 w-3" />
                                      </Button>
                                    )}
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className={`relative h-6 w-6 p-0 border-stone-200/60 dark:border-stone-800/60 ${j.catatanOperasional?.trim() ? "text-amber-700 dark:text-amber-300" : "text-stone-500"}`}
                                      title={j.catatanOperasional?.trim() ? "Lihat / edit catatan jamaah" : "Tambah catatan jamaah"}
                                      onClick={() => void openJamaahNoteModal(j)}
                                    >
                                      <MessageSquareText className="h-3 w-3" />
                                      {j.catatanOperasional?.trim() && <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-amber-500 ring-1 ring-white dark:ring-stone-900" />}
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="h-6 w-6 p-0 border-stone-200/60 dark:border-stone-800/60 hover:bg-red-50 hover:text-red-600"
                                      title="Hapus Jamaah"
                                      onClick={() => {
                                        setJamaahToDelete(j);
                                        setDeleteMode("soft");
                                        setDeleteConfirmText("");
                                        setDeleteModalOpen(true);
                                      }}
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            );
                          });
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
            )}
          </div>
        ) : (
          /* SKELETON LOADER FOR ACTIVE PACKAGE MANIFEST VIEW */
          <div className="space-y-4 animate-pulse">
            <div className="bg-stone-900 border border-stone-800 rounded-xl p-5 shadow-md">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-2">
                  <div className="h-4 w-28 bg-stone-800 rounded"></div>
                  <div className="h-6 w-72 bg-amber-500/20 rounded"></div>
                  <div className="h-4 w-96 bg-stone-800 rounded"></div>
                </div>
                <div className="flex items-center gap-3 bg-stone-800/80 rounded-xl p-3 h-16 w-64"></div>
              </div>
            </div>

            <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-card p-4 space-y-3 shadow-xs">
              <div className="h-4 w-48 bg-stone-200 dark:bg-stone-800 rounded"></div>
              <div className="space-y-2.5 pt-2">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                  <div key={i} className="h-10 w-full bg-stone-100 dark:bg-stone-900/60 rounded-lg"></div>
                ))}
              </div>
            </div>
          </div>
        )
      ) : (
        /* MANIFEST CARDS VIEW (All Manifests Summary List) */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 md:p-4.5 rounded-2xl border-2 border-emerald-600/70 dark:border-emerald-500/50 bg-gradient-to-r from-emerald-200/95 via-teal-100 to-amber-100/70 dark:from-slate-900 dark:via-emerald-950/40 dark:to-slate-900 shadow-[inset_0_2.5px_4px_rgba(255,255,255,0.95),inset_0_-2.5px_4px_rgba(4,120,87,0.3),0_8px_24px_-4px_rgba(4,120,87,0.3)]">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-600 via-emerald-700 to-teal-900 text-white flex items-center justify-center font-bold text-lg shadow-[inset_0_2px_3px_rgba(255,255,255,0.5),0_4px_12px_rgba(4,120,87,0.45)] border border-amber-300 shrink-0">
                <Layers className="w-6 h-6 text-amber-300 drop-shadow-[0_2px_3px_rgba(0,0,0,0.3)]" />
              </div>
              <div>
                <h2 className="text-base font-black text-emerald-950 dark:text-white flex items-center gap-2.5 tracking-tight drop-shadow-[0_1px_0_rgba(255,255,255,0.8)] dark:drop-shadow-none">
                  {activeManifestView === "pembayaran"
                    ? "Pilih Paket untuk Melihat Manifest Pembayaran & Rincian Tagihan"
                    : "Daftar Paket Keberangkatan & Manifest"}
                  <span className="text-[10px] bg-gradient-to-b from-amber-400 to-amber-600 text-slate-950 font-black px-2.5 py-0.5 rounded-full shadow-[inset_0_1px_2px_rgba(255,255,255,0.6),0_2px_4px_rgba(180,83,9,0.35)] border border-amber-300">AKTIF</span>
                </h2>
                <p className="text-xs text-emerald-900 dark:text-emerald-300 font-extrabold mt-0.5 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-700 animate-pulse"></span>
                  {activeManifestView === "pembayaran"
                    ? "Pilih salah satu paket di bawah ini untuk membuka detail rincian tagihan & rekapan kas jamaah"
                    : `Total ${keberangkatanList.length} Paket Keberangkatan Terdaftar • Musim 1447H / 2026M`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 p-1.5 bg-gradient-to-b from-white to-emerald-50 dark:bg-slate-950 rounded-xl border-2 border-emerald-500/40 dark:border-emerald-700/60 shadow-[inset_0_2px_4px_rgba(0,0,0,0.06),0_2px_6px_rgba(0,0,0,0.04)] shrink-0">
              <button
                onClick={() => {
                  setActiveManifestView("operasional");
                  router.push("/admin/manifest");
                }}
                className={cn(
                  "px-4 py-2 rounded-lg text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer active:scale-95",
                  activeManifestView === "operasional"
                    ? "bg-gradient-to-b from-emerald-600 via-emerald-700 to-teal-800 text-white shadow-[inset_0_1.5px_1px_rgba(255,255,255,0.6),0_3px_8px_rgba(4,120,87,0.45)] border border-emerald-400/50"
                    : "text-emerald-950 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/40"
                )}
              >
                <Plane className={cn("w-3.5 h-3.5", activeManifestView === "operasional" ? "text-amber-300 drop-shadow-[0_1px_2px_rgba(0,0,0,0.3)]" : "text-emerald-700 dark:text-emerald-400")} />
                <span>Manifest Operasional</span>
              </button>
              <button
                onClick={() => {
                  setActiveManifestView("pembayaran");
                  router.push("/admin/manifest?type=pembayaran");
                }}
                className={cn(
                  "px-4 py-2 rounded-lg text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer active:scale-95",
                  activeManifestView === "pembayaran"
                    ? "bg-gradient-to-b from-amber-500 via-amber-600 to-amber-700 text-slate-950 font-black shadow-[inset_0_1.5px_1px_rgba(255,255,255,0.6),0_3px_8px_rgba(180,83,9,0.45)] border border-amber-300"
                    : "text-emerald-950 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/40"
                )}
              >
                <CreditCard className={cn("w-3.5 h-3.5", activeManifestView === "pembayaran" ? "text-slate-950" : "text-emerald-700 dark:text-emerald-400")} />
                <span>Manifest Pembayaran</span>
              </button>
            </div>
          </div>

          {/* Month Filter Tabs (Only shown when no specific package is selected in the top filter) */}
          {groupedByMonth.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-1 no-scrollbar scroll-smooth">
              <div className="flex items-center gap-2 p-1.5 bg-gradient-to-r from-teal-100/80 via-white to-emerald-100/70 dark:from-slate-900 dark:via-slate-850 dark:to-slate-900 rounded-2xl border-2 border-teal-500/50 dark:border-teal-600/50 shadow-[inset_0_2.5px_4px_rgba(255,255,255,0.95),inset_0_-2.5px_4px_rgba(13,148,136,0.3),0_4px_14px_-2px_rgba(13,148,136,0.25)] dark:shadow-[inset_0_2px_3px_rgba(255,255,255,0.1),inset_0_-2px_4px_rgba(0,0,0,0.7),0_4px_12px_rgba(0,0,0,0.5)]">
                <button
                  type="button"
                  onClick={() => setSelectedMonthTab("ALL")}
                  className={cn(
                    "px-4 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 active:scale-95",
                    selectedMonthTab === "ALL"
                      ? "bg-gradient-to-b from-teal-600 via-teal-700 to-emerald-800 text-white shadow-[inset_0_1.5px_1px_rgba(255,255,255,0.5),0_3px_8px_rgba(13,148,136,0.35)] border border-teal-400/50"
                      : "text-teal-950 dark:text-teal-200 hover:text-teal-900 bg-gradient-to-b from-white via-white/95 to-teal-50/40 dark:from-slate-800 dark:to-slate-850 hover:bg-white dark:hover:bg-slate-800 border border-teal-200/90 dark:border-teal-800/60 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_1.5px_3px_rgba(0,0,0,0.05)]"
                  )}
                >
                  <CalendarDays className={cn("w-3.5 h-3.5", selectedMonthTab === "ALL" ? "text-amber-300" : "text-teal-600 dark:text-teal-400")} />
                  <span>Semua Bulan</span>
                  <span
                    className={cn(
                      "text-[10px] px-2 py-0.5 rounded-full font-mono font-black shadow-2xs",
                      selectedMonthTab === "ALL"
                        ? "bg-amber-400 text-teal-950"
                        : "bg-teal-50 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60"
                    )}
                  >
                    {totalAllPackagesCount} Paket
                  </span>
                </button>

                {groupedByMonth.map(({ label, items }) => {
                  const isActive = selectedMonthTab === label;
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setSelectedMonthTab(label)}
                      className={cn(
                        "px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 active:scale-95",
                        isActive
                          ? "bg-gradient-to-b from-teal-600 via-teal-700 to-emerald-800 text-white shadow-[inset_0_1.5px_1px_rgba(255,255,255,0.5),0_3px_8px_rgba(13,148,136,0.35)] border border-teal-400/50"
                          : "text-teal-950 dark:text-teal-200 hover:text-teal-900 bg-gradient-to-b from-white via-white/95 to-teal-50/40 dark:from-slate-800 dark:to-slate-850 hover:bg-white dark:hover:bg-slate-800 border border-teal-200/90 dark:border-teal-800/60 shadow-[inset_0_1px_1px_rgba(255,255,255,0.9),0_1.5px_3px_rgba(0,0,0,0.05)]"
                      )}
                    >
                      <CalendarDays className={cn("w-3.5 h-3.5", isActive ? "text-amber-300" : "text-teal-600 dark:text-teal-400")} />
                      <span>{label}</span>
                      <span
                        className={cn(
                          "text-[10px] px-2 py-0.5 rounded-full font-mono font-bold",
                          isActive
                            ? "bg-amber-400 text-teal-950 font-black shadow-2xs"
                            : "bg-teal-50 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60"
                        )}
                      >
                        {items.length} Paket
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {loading ? (
            <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
              Memuat data manifest...
            </div>
          ) : error ? (
            <div className="flex h-40 items-center justify-center">
              <ErrorState onRetry={loadAllData} message={error.message} />
            </div>
          ) : displayedMonthGroups.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-sm text-muted-foreground border rounded-xl bg-card">
              Tidak ada data paket keberangkatan untuk pilihan bulan ini.
            </div>
          ) : (
            <div className="space-y-8">
              {displayedMonthGroups.map(({ label, items }) => (
                <div key={label} className="space-y-4">
                  {/* Aesthetic Month Divider Line with Center Badge */}
                  <div className="relative flex items-center justify-center my-6 py-2">
                    <div className="flex-grow border-t border-teal-400 dark:border-teal-500/40 bg-gradient-to-r from-transparent via-teal-500 via-amber-400 to-transparent h-[2px] drop-shadow-[0_0_4px_rgba(20,184,166,0.6)]"></div>
                    <div className="flex items-center gap-2 px-5 py-2 rounded-full bg-gradient-to-r from-teal-700 via-emerald-600 to-teal-800 dark:from-teal-800 dark:via-emerald-700 dark:to-teal-900 text-white font-black text-xs tracking-wider uppercase shadow-md shadow-teal-700/30 border-2 border-amber-400 shrink-0">
                      <CalendarDays className="h-3.5 w-3.5 text-amber-300" />
                      <span>KEBERANGKATAN {label}</span>
                      <span className="ml-1 bg-amber-400 text-teal-950 text-[10px] px-2.5 py-0.5 rounded-full font-mono font-black shadow-2xs">
                        {items.length} Paket
                      </span>
                    </div>
                    <div className="flex-grow border-t border-teal-400 dark:border-teal-500/40 bg-gradient-to-l from-transparent via-teal-500 via-amber-400 to-transparent h-[2px] drop-shadow-[0_0_4px_rgba(20,184,166,0.6)]"></div>
                  </div>

                  {/* Month's Package Cards - UNIFIED MASTER CONTAINER (MENEMPEL SEPERTI TABEL) */}
                  <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-teal-500/30 rounded-2xl shadow-[0_12px_36px_rgba(20,184,166,0.08)] overflow-hidden">
                    {items.map(({ parent, children }, idx) => {
                      const relatedChildIds = children.map((c) => c.id);
                      const allCardPkgIds = new Set([parent.id, ...relatedChildIds]);
                      const parentGroupIds = new Set(
                        groups.filter((g) => allCardPkgIds.has(g.paketKeberangkatanId)).map((g) => g.id)
                      );
                      const parentJamaah = allJamaah.filter(
                        (j) =>
                          (allCardPkgIds.has(j.id) || parentGroupIds.has(j.groupId)) &&
                          j.status !== "batal"
                      );
                      const parentQuota = parent.maxSeat || parent.kuota || 45;
                      const parentFilled = parentJamaah.length;
                      const sisaSeat = Math.max(0, parentQuota - parentFilled);
                      const fillPercentage = Math.min(100, Math.round((parentFilled / (parentQuota || 1)) * 100));

                      // Determine Surabaya & Jakarta packages
                      const allPkgs = [parent, ...children];
                      const sbyPkg = allPkgs.find((p) => {
                        const name = (p.namaPaket || "").toUpperCase();
                        const code = (p.kode || "").toUpperCase();
                        const split = (p as any).splitLabel ? String((p as any).splitLabel).toUpperCase() : "";
                        const startCity = (p as any).startingPoint?.name ? String((p as any).startingPoint.name).toUpperCase() : "";
                        return (
                          name.includes("SUB") ||
                          name.includes("SBY") ||
                          name.includes("SURABAYA") ||
                          code.includes("SUB") ||
                          code.includes("SBY") ||
                          split.includes("SUB") ||
                          split.includes("SBY") ||
                          startCity.includes("SURABAYA") ||
                          startCity.includes("SUB")
                        );
                      });

                      const jktPkg = allPkgs.find((p) => {
                        if (sbyPkg && p.id === sbyPkg.id) return false;
                        const name = (p.namaPaket || "").toUpperCase();
                        const code = (p.kode || "").toUpperCase();
                        const split = (p as any).splitLabel ? String((p as any).splitLabel).toUpperCase() : "";
                        const startCity = (p as any).startingPoint?.name ? String((p as any).startingPoint.name).toUpperCase() : "";
                        return (
                          name.includes("CGK") ||
                          name.includes("JKT") ||
                          name.includes("JAKARTA") ||
                          code.includes("CGK") ||
                          code.includes("JKT") ||
                          split.includes("CGK") ||
                          split.includes("JKT") ||
                          startCity.includes("JAKARTA") ||
                          startCity.includes("CGK") ||
                          (!sbyPkg && p.id === parent.id)
                        );
                      });

                      const isDualStarting = !!(sbyPkg && jktPkg);

                      // Seat per starting point
                      const sbyGroupIds = sbyPkg ? new Set(groups.filter((g) => g.paketKeberangkatanId === sbyPkg.id).map((g) => g.id)) : new Set();
                      const sbyJamaahCount = sbyPkg
                        ? allJamaah.filter((j) => (sbyPkg.jamaahIds?.includes(j.id) || sbyGroupIds.has(j.groupId)) && j.status !== "batal").length
                        : 0;
                      const sbyQuota = sbyPkg ? (sbyPkg.maxSeat || sbyPkg.kuota || 10) : 10;

                      const jktGroupIds = jktPkg ? new Set(groups.filter((g) => g.paketKeberangkatanId === jktPkg.id).map((g) => g.id)) : new Set();
                      const jktJamaahCount = jktPkg
                        ? allJamaah.filter((j) => (jktPkg.jamaahIds?.includes(j.id) || jktGroupIds.has(j.groupId)) && j.status !== "batal").length
                        : parentFilled;
                      const jktQuota = jktPkg ? (jktPkg.maxSeat || jktPkg.kuota || 35) : parentQuota;

                      const totalDualQuota = isDualStarting ? (sbyQuota + jktQuota) : parentQuota;
                      const totalDualFilled = isDualStarting ? (sbyJamaahCount + jktJamaahCount) : parentFilled;
                      const totalDualSisa = Math.max(0, totalDualQuota - totalDualFilled);
                      const totalDualPercentage = Math.min(100, Math.round((totalDualFilled / (totalDualQuota || 1)) * 100));
                      const parentTargetMat = parent.targetMaterialisasi || (isDualStarting ? 40 : 35);

                      const flightSegments = (() => {
                        if (isDualStarting && sbyPkg && jktPkg && sbyPkg.id !== jktPkg.id) {
                          const sbySegs = getPackageFlightSegments(sbyPkg);
                          const jktSegs = getPackageFlightSegments(jktPkg);
                          const combined = [...sbySegs, ...jktSegs];
                          const unique = combined.filter((seg, i, arr) => 
                            arr.findIndex(s => s.tanggal === seg.tanggal && s.kodeFlight === seg.kodeFlight && s.asal === seg.asal) === i
                          );
                          unique.sort((a, b) => new Date(a.tanggal).getTime() - new Date(b.tanggal).getTime());
                          return unique.length > 0 ? unique : sbySegs;
                        }
                        return getPackageFlightSegments(parent);
                      })();

                      return (
                        <div key={parent.id}>
                          {/* Garis Pembatas Gradasi Kontras (Tebal Tengah & Memudar ke Sisi) */}
                          {idx > 0 && (
                            <div className="relative flex items-center justify-center my-0 py-1.5">
                              <div className="w-full h-[2px] bg-gradient-to-r from-transparent via-teal-500/80 via-emerald-400 to-transparent drop-shadow-[0_0_4px_rgba(20,184,166,0.6)]"></div>
                              <div className="absolute w-6 h-1.5 bg-gradient-to-r from-teal-400 to-emerald-300 rounded-full shadow-[0_0_10px_rgba(20,184,166,0.9)]"></div>
                            </div>
                          )}

                          <div className="p-4 md:p-5">
                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                            
                            {/* SISI KIRI: INFO PAKET & STARTING (SBY DI ATAS) */}
                            <div className="lg:col-span-3 space-y-2.5 pr-2 border-b lg:border-b-0 lg:border-r border-slate-100 dark:border-slate-800/80 pb-4 lg:pb-0">
                              <div className="flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-teal-500 shadow-2xs"></span>
                                <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight uppercase">
                                  {getPackageProgramType(parent)}
                                </h3>
                              </div>
                              
                                <div className="space-y-1.5 text-xs">
                                  {/* SBY (FIRST) */}
                                  {sbyPkg ? (
                                    <div 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedKeberangkatan(sbyPkg.id);
                                        const typeQuery = activeManifestView === "pembayaran" ? "&type=pembayaran" : "";
                                        router.push(`/admin/manifest?paketId=${sbyPkg.id}${typeQuery}`);
                                      }}
                                      role="button"
                                      tabIndex={0}
                                      className="bg-gradient-to-b from-white via-teal-50/70 to-teal-100/50 dark:from-teal-950/60 dark:to-teal-900/40 border border-teal-500/35 dark:border-teal-600/40 rounded-lg p-2.5 space-y-1.5 shadow-[0_2px_4px_rgba(13,148,136,0.12)] cursor-pointer hover:ring-2 hover:ring-teal-500/60 hover:shadow-md transition-all active:scale-[0.99]"
                                      title="Klik untuk buka manifest keberangkatan Surabaya"
                                    >
                                      <div className="flex items-center justify-between font-bold text-teal-950 dark:text-teal-200">
                                        <span className="flex items-center gap-1.5">
                                          <span className="w-2 h-2 rounded-full bg-teal-500 shadow-2xs"></span>
                                          Starting Surabaya (SUB)
                                        </span>
                                        <span className="text-[10px] text-teal-800 dark:text-teal-200 font-bold bg-teal-200/80 dark:bg-teal-800/80 px-1.5 py-0.5 rounded shadow-2xs">
                                          {calculateDurationDays(sbyPkg.tanggalBerangkat, sbyPkg.tanggalPulang)} H
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between text-[11px] text-teal-800 dark:text-teal-300/90 pl-3.5">
                                        <span className="font-mono font-semibold">{sbyPkg.kode}</span>
                                        <span className="text-[10px] text-teal-600 dark:text-teal-400 font-medium">
                                          {formatFlightDate(sbyPkg.tanggalBerangkat)} - {formatFlightDate(sbyPkg.tanggalPulang)}
                                        </span>
                                      </div>
                                    </div>
                                  ) : null}

                                  {/* JKT (SECOND) */}
                                  {jktPkg ? (
                                    <div 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedKeberangkatan(jktPkg.id);
                                        const typeQuery = activeManifestView === "pembayaran" ? "&type=pembayaran" : "";
                                        router.push(`/admin/manifest?paketId=${jktPkg.id}${typeQuery}`);
                                      }}
                                      role="button"
                                      tabIndex={0}
                                      className="bg-gradient-to-b from-white via-slate-50/90 to-slate-100/80 dark:from-slate-800/90 dark:to-slate-900/90 border border-slate-300/90 dark:border-slate-700 rounded-lg p-2.5 space-y-1.5 shadow-[0_2px_4px_rgba(0,0,0,0.08)] cursor-pointer hover:ring-2 hover:ring-slate-500/60 hover:shadow-md transition-all active:scale-[0.99]"
                                      title="Klik untuk buka manifest keberangkatan Jakarta"
                                    >
                                      <div className="flex items-center justify-between font-bold text-slate-800 dark:text-slate-200">
                                        <span className="flex items-center gap-1.5">
                                          <span className="w-2 h-2 rounded-full bg-slate-400 shadow-2xs"></span>
                                          Starting Jakarta (CGK)
                                        </span>
                                        <span className="text-[10px] text-slate-700 dark:text-slate-200 font-bold bg-slate-200/90 dark:bg-slate-700 px-1.5 py-0.5 rounded shadow-2xs">
                                          {calculateDurationDays(jktPkg.tanggalBerangkat, jktPkg.tanggalPulang)} H
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between text-[11px] text-slate-700 dark:text-slate-300/90 pl-3.5">
                                        <span className="font-mono font-semibold">{jktPkg.kode}</span>
                                        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                                          {formatFlightDate(jktPkg.tanggalBerangkat)} - {formatFlightDate(jktPkg.tanggalPulang)}
                                        </span>
                                      </div>
                                    </div>
                                  ) : !sbyPkg ? (
                                    <div 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedKeberangkatan(parent.id);
                                        const typeQuery = activeManifestView === "pembayaran" ? "&type=pembayaran" : "";
                                        router.push(`/admin/manifest?paketId=${parent.id}${typeQuery}`);
                                      }}
                                      role="button"
                                      tabIndex={0}
                                      className="bg-gradient-to-b from-white via-teal-50/70 to-teal-100/50 dark:from-teal-950/60 dark:to-teal-900/40 border border-teal-500/35 dark:border-teal-600/40 rounded-lg p-2.5 space-y-1.5 shadow-[0_2px_4px_rgba(13,148,136,0.12)] cursor-pointer hover:ring-2 hover:ring-teal-500/60 hover:shadow-md transition-all active:scale-[0.99]"
                                      title="Klik untuk buka manifest keberangkatan ini"
                                    >
                                      <div className="flex items-center justify-between font-bold text-teal-950 dark:text-teal-200">
                                        <span className="flex items-center gap-1.5">
                                          <span className="w-2 h-2 rounded-full bg-teal-500 shadow-2xs"></span>
                                          {getPackageStartingCity(parent).label}
                                        </span>
                                        <span className="text-[10px] text-teal-800 dark:text-teal-200 font-bold bg-teal-200/80 dark:bg-teal-800/80 px-1.5 py-0.5 rounded shadow-2xs">
                                          {calculateDurationDays(parent.tanggalBerangkat, parent.tanggalPulang)} H
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between text-[11px] text-teal-800 dark:text-teal-300/90 pl-3.5">
                                        <span className="font-mono font-semibold">{parent.kode}</span>
                                        <span className="text-[10px] text-teal-600 dark:text-teal-400 font-medium">
                                          {formatFlightDate(parent.tanggalBerangkat)} - {formatFlightDate(parent.tanggalPulang)}
                                        </span>
                                      </div>
                                    </div>
                                  ) : null}
                                </div>

                              <div className="flex items-center flex-wrap gap-2 pt-1">
                                {isDualStarting ? (
                                  <span className="inline-flex items-center gap-1.5 bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 border border-teal-300/70 dark:border-teal-700 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider shadow-2xs">
                                    ⇄ DUAL STARTING
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 border border-sky-300/70 dark:border-sky-700 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider shadow-2xs">
                                    {`STARTING ${getPackageStartingCity(parent).name.toUpperCase()}`}
                                  </span>
                                )}
                                <StatusBadge status={parent.status} />
                              </div>
                            </div>

                            {/* BAGIAN TENGAH: TABEL PENERBANGAN LENGKAP PNR */}
                            <div className="lg:col-span-6 overflow-x-auto">
                              <div className="border border-teal-500/30 rounded-xl overflow-hidden shadow-2xs bg-white dark:bg-slate-950/60">
                                <table className="w-full text-left text-xs border-collapse min-w-[480px]">
                                  <thead>
                                    <tr className="bg-gradient-to-r from-teal-500/15 via-teal-500/10 to-emerald-500/15 text-teal-950 dark:text-teal-200 font-bold uppercase text-[10px] tracking-wider border-b border-teal-500/30">
                                      <th className="py-1.5 px-2 border-r border-teal-500/20 w-16">TGL</th>
                                      <th className="py-1.5 px-2 border-r border-teal-500/20 w-16">FLIGHT</th>
                                      <th className="py-1.5 px-2 border-r border-teal-500/20 w-18">PNR</th>
                                      <th className="py-1.5 px-2 border-r border-teal-500/20">MASKAPAI</th>
                                      <th className="py-1.5 px-2 border-r border-teal-500/20 text-center w-24">RUTE</th>
                                      <th className="py-1.5 px-2 text-center w-26">JAM</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-teal-500/15 text-[11px]">
                                    {flightSegments.slice(0, 4).map((seg, sIdx) => (
                                      <tr key={sIdx} className="hover:bg-teal-50/40 dark:hover:bg-teal-950/40 transition-colors">
                                        <td className="py-1.5 px-2 border-r border-teal-500/15 font-semibold text-slate-700 dark:text-slate-300">
                                          {formatFlightDate(seg.tanggal)}
                                        </td>
                                        <td className="py-1.5 px-2 border-r border-teal-500/15 font-mono font-bold text-teal-700 dark:text-teal-300">
                                          {seg.kodeFlight || "-"}
                                        </td>
                                        <td className="py-1.5 px-2 border-r border-teal-500/15 font-mono font-bold text-amber-700 dark:text-amber-300 bg-amber-500/10 text-center rounded text-[10px]">
                                          {seg.pnr || "-"}
                                        </td>
                                        <td className="py-1.5 px-2 border-r border-teal-500/15 font-medium text-slate-800 dark:text-slate-200 truncate max-w-[110px]" title={seg.maskapai}>
                                          {seg.maskapai || parent.maskapai || "Saudia"}
                                        </td>
                                        <td className="py-1.5 px-2 border-r border-teal-500/15 text-center font-bold text-teal-800 dark:text-teal-300">
                                          {seg.asal || "SUB"} ➔ {seg.tujuan || "JED"}
                                        </td>
                                        <td className="py-1.5 px-2 text-center font-mono text-slate-600 dark:text-slate-400">
                                          {seg.jamBerangkat && seg.jamTiba ? `${seg.jamBerangkat} - ${seg.jamTiba}` : "-"}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>

                            {/* SISI KANAN: STATISTIK SEAT (NEON GLOW) */}
                            <div className="lg:col-span-3">
                              <div className="bg-gradient-to-br from-teal-950 via-slate-900 to-emerald-950 text-white rounded-xl p-3 border-2 border-teal-400 shadow-[0_0_20px_rgba(6,182,212,0.35),inset_0_0_10px_rgba(6,182,212,0.15)] space-y-2">
                                
                                {isDualStarting ? (
                                  <>
                                    <div className="grid grid-cols-2 gap-2 text-xs border-b border-teal-800/60 pb-1.5">
                                      <div>
                                        <span className="text-[9px] text-teal-300 font-semibold uppercase block">SEAT SBY</span>
                                        <span className="text-xs font-extrabold text-white font-mono">
                                          {sbyJamaahCount}<span className="text-teal-400 font-normal"> / {sbyQuota}</span>
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-[9px] text-teal-300 font-semibold uppercase block">SEAT JKT</span>
                                        <span className="text-xs font-extrabold text-white font-mono">
                                          {jktJamaahCount}<span className="text-teal-400 font-normal"> / {jktQuota}</span>
                                        </span>
                                      </div>
                                    </div>

                                    <div className="space-y-1">
                                      <div className="flex items-center justify-between text-xs">
                                        <span className="text-teal-200 font-semibold text-[11px]">Total Seat</span>
                                        <span className="font-bold text-teal-300 font-mono text-xs">{totalDualFilled} / {totalDualQuota}</span>
                                      </div>
                                      <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden p-0.5 border border-teal-500/40">
                                        <div
                                          style={{ width: `${totalDualPercentage}%` }}
                                          className="bg-gradient-to-r from-teal-400 to-emerald-400 h-full rounded-full shadow-[0_0_8px_rgba(45,212,191,0.8)] transition-all"
                                        />
                                      </div>
                                    </div>
                                  </>
                                ) : (
                                  <div className="space-y-1">
                                    <div className="flex items-center justify-between text-xs">
                                      <span className="text-teal-200 font-semibold text-[11px]">
                                        Seat {getPackageStartingCity(parent).code === "SUB" ? "SBY" : getPackageStartingCity(parent).code === "CGK" ? "JKT" : getPackageStartingCity(parent).name}
                                      </span>
                                      <span className="font-bold text-teal-300 font-mono text-xs">{parentFilled} / {parentQuota}</span>
                                    </div>
                                    <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden p-0.5 border border-teal-500/40">
                                      <div
                                        style={{ width: `${fillPercentage}%` }}
                                        className="bg-gradient-to-r from-teal-400 to-emerald-400 h-full rounded-full shadow-[0_0_8px_rgba(45,212,191,0.8)] transition-all"
                                      />
                                    </div>
                                  </div>
                                )}

                                <div className="flex items-center justify-between text-xs pt-1 border-t border-teal-800/60">
                                  <div>
                                    <span className="text-[9px] text-teal-400 block font-semibold uppercase">MATERIALISASI</span>
                                    <span className="font-bold text-white text-[11px]">({parentTargetMat}) Target</span>
                                  </div>
                                  <div className="text-right">
                                    <span className="text-[9px] text-amber-400 block font-semibold uppercase">SISA SEAT</span>
                                    <span className="font-extrabold text-amber-300 font-mono text-xs">{isDualStarting ? totalDualSisa : sisaSeat} Seat</span>
                                  </div>
                                </div>

                              </div>
                            </div>

                          </div>
                        </div>
                      </div>
                    );
                  })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL IMPORT EXCEL MANIFEST */}
      <Modal
        open={importModalOpen}
        onClose={() => {
          if (!submittingImport) setImportModalOpen(false);
        }}
        title={`Import Excel Manifest — ${activePackage?.namaPaket || activePackage?.kode || "Paket Aktif"}`}
        description="Unggah file Excel terformat untuk memasukkan data jamaah, KOTA/KAB, PULAU & rombongan sekaligus"
        size="xl"
      >
        <div className="space-y-5">
          {/* Download & Export Bar */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-3.5 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <FileSpreadsheet className="h-4 w-4 text-amber-600" />
                Download Data Manifest Paket / Format Excel
              </p>
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                Format lengkap 73 kolom: Identitas &amp; Dokumen Jamaah, Tagihan &amp; Finansial, serta Riwayat Pembayaran Cicilan 1 s/d 20.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white border-none shrink-0 cursor-pointer shadow-xs font-semibold text-xs"
                disabled={exportingManifest}
                onClick={handleExportManifestExcel}
              >
                {exportingManifest ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Mengekspor...
                  </>
                ) : (
                  <>
                    <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
                    Download Data Manifest Paket Ini ({activePackageJamaah.length} Pax)
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="bg-white dark:bg-stone-900 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 shrink-0 cursor-pointer text-xs"
                disabled={downloadingTemplate}
                onClick={async () => {
                  setDownloadingTemplate(true);
                  try {
                    await downloadFileFromUrl("/api/manifests/template-excel", "Template_Manifest_Jamaah_VTU.xlsx");
                  } catch (err: any) {
                    alert("Gagal mengunduh template: " + (err?.message || "Kesalahan jaringan"));
                  } finally {
                    setDownloadingTemplate(false);
                  }
                }}
              >
                {downloadingTemplate ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin text-amber-600" />
                    Mengunduh...
                  </>
                ) : (
                  <>
                    <Download className="mr-1.5 h-3.5 w-3.5 text-amber-600" />
                    Unduh Template Polos (Kosong)
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Upload Area */}
          <div
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setExcelDragging(true); }}
            onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setExcelDragging(true); }}
            onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setExcelDragging(false); }}
            onDrop={async (e) => {
              e.preventDefault();
              e.stopPropagation();
              setExcelDragging(false);
              const files = await extractFilesFromEvent(e);
              const file = files[0];
              if (file) handleExcelFileChange(file);
            }}
            onPaste={async (e) => {
              const files = await extractFilesFromEvent(e);
              const file = files[0];
              if (file) {
                e.preventDefault();
                handleExcelFileChange(file);
              }
            }}
            tabIndex={0}
            className={cn(
              "border-2 border-dashed rounded-xl p-6 text-center transition-all cursor-pointer",
              excelDragging
                ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 ring-2 ring-emerald-500/40 scale-[1.01]"
                : "border-stone-300 dark:border-stone-700 bg-stone-50/50 dark:bg-stone-900/50 hover:bg-stone-100/50"
            )}
          >
            <input
              type="file"
              accept=".xlsx, .xls, .csv"
              id="excel-file-input"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleExcelFileChange(f);
              }}
            />
            <label htmlFor="excel-file-input" className="cursor-pointer space-y-2 block">
              <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <Upload className="h-6 w-6" />
              </div>
              <div>
                <p className="text-sm font-bold text-stone-800 dark:text-stone-200">
                  {excelFile ? excelFile.name : "Klik, seret (drag & drop), atau paste file Excel di sini"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Mendukung file dari Komputer atau seret dari WhatsApp (.XLSX, .XLS, .CSV)
                </p>
              </div>
            </label>
          </div>

          {/* Live Preview Table */}
          {parsingExcel ? (
            <div className="flex h-32 items-center justify-center text-xs text-muted-foreground">
              Membaca dan memproses file Excel...
            </div>
          ) : excelPreviewRows.length > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs px-1">
                <span className="font-bold text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  Pratinjau Data Excel ({excelPreviewRows.length} Baris Jamaah)
                </span>
                <span className="text-stone-500 font-mono text-[11px]">
                  Siap Diimpor ke Paket
                </span>
              </div>

              <div className="max-h-64 overflow-y-auto border border-stone-200 dark:border-stone-800 rounded-lg text-xs">
                <table className="w-full border-collapse text-left">
                  <thead className="bg-stone-100 dark:bg-stone-900 sticky top-0 font-bold border-b text-[11px] text-stone-700 dark:text-stone-300">
                    <tr>
                      <th className="p-2 border-r text-center w-10">NO</th>
                      <th className="p-2 border-r min-w-[120px]">ROMBONGAN</th>
                      <th className="p-2 border-r min-w-[150px]">NAMA JAMAAH</th>
                      <th className="p-2 border-r min-w-[130px]">HOTEL & KAMAR</th>
                      <th className="p-2 border-r min-w-[140px]">TAGIHAN & PEMBAYARAN</th>
                      <th className="p-2 border-r min-w-[110px]">NO PASPOR / ID</th>
                      <th className="p-2 min-w-[130px]">KOTA / PROVINSI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-stone-700 dark:text-stone-300">
                    {excelPreviewRows.map((r, i) => (
                      <tr key={i} className="hover:bg-stone-50 dark:hover:bg-stone-850">
                        <td className="p-2 text-center font-mono text-[11px]">{i + 1}</td>
                        <td className="p-2 font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400">{r.rombongan || "-"}</td>
                        <td className="p-2 font-bold text-stone-900 dark:text-white">
                          <div>{r.nama}</div>
                          {r.noTelp && <div className="text-[10px] font-mono text-stone-500 font-normal">{r.noTelp}</div>}
                        </td>
                        <td className="p-2 text-[11px]">
                          <span className="inline-block px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-semibold text-[10px]">
                            {r.kamar || "QUAD"}
                          </span>
                          <div className="text-[10px] text-muted-foreground truncate max-w-[140px] mt-0.5" title={`${r.hotelMekkah || '-'} / ${r.hotelMadinah || '-'}`}>
                            {r.hotelMekkah || r.hotelMadinah ? `${r.hotelMekkah || '-'} | ${r.hotelMadinah || '-'}` : "-"}
                          </div>
                        </td>
                        <td className="p-2 text-[11px]">
                          {r.totalTagihan || r.biayaPaket ? (
                            <div>
                              <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                Rp {Number(String(r.totalTagihan || r.biayaPaket).replace(/[^0-9]/g, "") || 0).toLocaleString("id-ID")}
                              </div>
                              {r.statusPembayaran && (
                                <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                  /lunas/i.test(r.statusPembayaran) 
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                    : /sebagian|cicil/i.test(r.statusPembayaran)
                                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                    : "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300"
                                }`}>
                                  {r.statusPembayaran}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-stone-400 text-[10px] italic">Standar Paket</span>
                          )}
                        </td>
                        <td className="p-2 font-mono text-[11px]">
                          <div className="font-semibold text-stone-800 dark:text-stone-200">{r.noPaspor || "-"}</div>
                          <div className="text-[10px] text-stone-500">{r.noId || "-"}</div>
                        </td>
                        <td className="p-2 text-[11px]">
                          <div className="font-semibold text-stone-800 dark:text-stone-200">{r.kota || "JAKARTA SELATAN"}</div>
                          <div className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">{r.provinsi || "DKI JAKARTA"}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : excelFile && !parsingExcel && excelPreviewRows.length === 0 ? (
            <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300 text-xs text-center font-medium">
              ⚠️ Tidak ada data jamaah terdeteksi pada file ini. Pastikan file Excel berisi baris nama yang valid atau gunakan tombol <strong>Download Template</strong> di atas.
            </div>
          ) : null}

          {/* Modal Footer */}
          <div className="flex items-center justify-between pt-3 border-t">
            <Button
              variant="outline"
              disabled={submittingImport}
              onClick={() => setImportModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              disabled={excelPreviewRows.length === 0 || submittingImport}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={doExecuteExcelImport}
            >
              {submittingImport ? "Mengimpor Data..." : `Import ${excelPreviewRows.length} Jamaah Sekarang`}
            </Button>
          </div>
        </div>
      </Modal>



      {/* Delete Jamaah Modal */}
      <Modal
        open={deleteModalOpen}
        onClose={() => !isDeleting && setDeleteModalOpen(false)}
        title="Hapus Jamaah"
        description="Pilih jenis penghapusan dan konfirmasikan tindakan Anda."
      >
        <div className="space-y-4">
          <div className="bg-stone-50 dark:bg-stone-900/30 text-foreground p-4 rounded-md text-sm border border-stone-200 dark:border-stone-800/30">
            <p><strong>Nama:</strong> {jamaahToDelete ? getSingleSourceOfTruthName(jamaahToDelete) : "-"}</p>
            <p><strong>ID Register:</strong> {jamaahToDelete?.registrationId || "-"}</p>
          </div>

          {/* Delete Mode Options */}
          <div className="space-y-3 pt-2">
            <label className="text-xs font-bold text-foreground">Pilihan Penghapusan</label>
            <div className="grid grid-cols-1 gap-2.5">
              <label className="flex items-start gap-3 p-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 cursor-pointer hover:bg-stone-50 transition">
                <input
                  type="radio"
                  name="deleteMode"
                  className="mt-1 h-4 w-4 text-emerald-600 focus:ring-emerald-500"
                  checked={deleteMode === "soft"}
                  onChange={() => setDeleteMode("soft")}
                />
                <div className="text-xs">
                  <span className="font-bold text-foreground block">Soft Delete (Batal Berangkat)</span>
                  <span className="text-muted-foreground">Membatalkan keberangkatan jamaah (status: batal), data record tetap tersimpan di database.</span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 cursor-pointer hover:bg-stone-50 transition">
                <input
                  type="radio"
                  name="deleteMode"
                  className="mt-1 h-4 w-4 text-red-600 focus:ring-red-500"
                  checked={deleteMode === "hard"}
                  onChange={() => setDeleteMode("hard")}
                />
                <div className="text-xs">
                  <span className="font-bold text-red-600 dark:text-red-400 block">Hard Delete (Hapus Permanen)</span>
                  <span className="text-muted-foreground">Menghapus data jamaah, file dokumen, kamar, dan invoice terkait secara permanen dari database.</span>
                </div>
              </label>
            </div>
          </div>

          {/* Hard Delete Warnings & Input */}
          {deleteMode === "hard" && (
            <div className="bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-200 p-4 rounded-xl border border-red-200 dark:border-red-800/30 text-xs space-y-3 animate-in fade-in duration-200">
              <p className="font-bold">
                ⚠️ PERINGATAN: Tindakan ini permanen dan tidak dapat dibatalkan!
              </p>
              <div className="space-y-1.5">
                <label className="font-semibold block">Ketik &quot;HAPUS&quot; untuk mengonfirmasi:</label>
                <input
                  type="text"
                  placeholder="Ketik HAPUS"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  className="h-9 w-full bg-white dark:bg-stone-950 border border-red-200 dark:border-red-800/50 rounded-lg px-3 text-xs text-foreground placeholder:text-muted-foreground/45 focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800/50">
            <Button variant="outline" disabled={isDeleting} onClick={() => setDeleteModalOpen(false)}>
              Batal
            </Button>
            <Button
              variant={deleteMode === "hard" ? "destructive" : "default"}
              disabled={isDeleting || (deleteMode === "hard" && deleteConfirmText !== "HAPUS")}
              className={deleteMode === "hard" ? "bg-red-600 hover:bg-red-700 text-white" : "bg-emerald-700 hover:bg-emerald-800 text-white"}
              onClick={handleDeleteJamaah}
            >
              {isDeleting ? "Memproses..." : deleteMode === "hard" ? "Hapus Permanen" : "Batalkan Keberangkatan"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Bulk Delete Jamaah Modal */}
      <Modal
        open={bulkDeleteModalOpen}
        onClose={() => !isBulkDeleting && setBulkDeleteModalOpen(false)}
        title={`Hapus ${selectedJamaahIds.length} Jamaah Terpilih`}
        description="Pilih jenis penghapusan masal dan konfirmasikan tindakan Anda."
      >
        <div className="space-y-4">
          <div className="bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 p-4 rounded-xl text-xs border border-amber-200 dark:border-amber-800/30 space-y-1">
            <p className="font-bold text-sm">
              ⚠️ Anda akan menghapus/membatalkan {selectedJamaahIds.length} data jamaah sekaligus.
            </p>
            <p className="text-muted-foreground text-[11px]">
              Setiap rombongan yang dicentang akan dihapus seluruh anggotanya secara bersamaan. Kuota terisi paket akan otomatis diperbarui.
            </p>
          </div>

          {/* Delete Mode Options */}
          <div className="space-y-3 pt-2">
            <label className="text-xs font-bold text-foreground">Pilihan Jenis Penghapusan</label>
            <div className="grid grid-cols-1 gap-2.5">
              <label className="flex items-start gap-3 p-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 cursor-pointer hover:bg-stone-50 transition">
                <input
                  type="radio"
                  name="bulkDeleteMode"
                  className="mt-1 h-4 w-4 text-emerald-600 focus:ring-emerald-500"
                  checked={bulkDeleteMode === "soft"}
                  onChange={() => setBulkDeleteMode("soft")}
                />
                <div className="text-xs">
                  <span className="font-bold text-foreground block">Soft Delete (Batal Berangkat)</span>
                  <span className="text-muted-foreground">Membatalkan keberangkatan {selectedJamaahIds.length} jamaah (status: batal). Data tetap tersimpan di database.</span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 cursor-pointer hover:bg-stone-50 transition">
                <input
                  type="radio"
                  name="bulkDeleteMode"
                  className="mt-1 h-4 w-4 text-red-600 focus:ring-red-500"
                  checked={bulkDeleteMode === "hard"}
                  onChange={() => setBulkDeleteMode("hard")}
                />
                <div className="text-xs">
                  <span className="font-bold text-red-600 dark:text-red-400 block">Hard Delete (Hapus Permanen)</span>
                  <span className="text-muted-foreground">Menghapus data {selectedJamaahIds.length} jamaah, file dokumen, kamar, dan tagihan invoice terkait secara permanen dari database.</span>
                </div>
              </label>
            </div>
          </div>

          {/* Hard Delete Warnings & Input */}
          {bulkDeleteMode === "hard" && (
            <div className="bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-200 p-4 rounded-xl border border-red-200 dark:border-red-800/30 text-xs space-y-3 animate-in fade-in duration-200">
              <p className="font-bold">
                ⚠️ PERINGATAN: Penghapusan permanen {selectedJamaahIds.length} jamaah tidak dapat dibatalkan!
              </p>
              <div className="space-y-1.5">
                <label className="font-semibold block">Ketik &quot;HAPUS&quot; untuk mengonfirmasi:</label>
                <input
                  type="text"
                  placeholder="Ketik HAPUS"
                  value={bulkDeleteConfirmText}
                  onChange={(e) => setBulkDeleteConfirmText(e.target.value)}
                  className="h-9 w-full bg-white dark:bg-stone-950 border border-red-200 dark:border-red-800/50 rounded-lg px-3 text-xs text-foreground placeholder:text-muted-foreground/45 focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800/50">
            <Button variant="outline" disabled={isBulkDeleting} onClick={() => setBulkDeleteModalOpen(false)}>
              Batal
            </Button>
            <Button
              variant={bulkDeleteMode === "hard" ? "destructive" : "default"}
              disabled={isBulkDeleting || (bulkDeleteMode === "hard" && bulkDeleteConfirmText !== "HAPUS")}
              className={bulkDeleteMode === "hard" ? "bg-red-600 hover:bg-red-700 text-white" : "bg-emerald-700 hover:bg-emerald-800 text-white"}
              onClick={handleBulkDeleteJamaah}
            >
              {isBulkDeleting ? "Memproses..." : bulkDeleteMode === "hard" ? `Hapus Permanen (${selectedJamaahIds.length})` : `Batalkan Keberangkatan (${selectedJamaahIds.length})`}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Move Group Modal */}
      <Modal
        open={moveModalOpen}
        onClose={() => !isMoving && setMoveModalOpen(false)}
        title="Pindah Paket (Rombongan)"
        description="Pindahkan seluruh anggota rombongan/keluarga ke paket keberangkatan lain."
      >
        <div className="space-y-4">
          <div className="bg-sky-50 dark:bg-sky-950/30 text-sky-800 dark:text-sky-200 p-3 rounded-xl text-xs border border-sky-200 dark:border-sky-800/30 space-y-1">
            <p><strong>Rombongan:</strong> {groupToMove ? formatGroupMergeLabel(groupToMove.groupObj, groupToMove.members) : "-"}</p>
            <p><strong>Jumlah Anggota:</strong> {groupToMove?.members?.length || 0} Pax</p>
          </div>

          <Select
            label="Pilih Paket Tujuan"
            options={keberangkatanList
              .filter(k => k.id !== activePackage?.id && k.status === "scheduled")
              .map((k) => ({
                value: k.id,
                label: `${k.kode} — ${k.namaPaket || "-"} (${formatDateShort(k.tanggalBerangkat)}) - Rp ${(k.hargaPaket || 0).toLocaleString("id-ID")}/pax`,
              }))}
            placeholder="-- Pilih Paket Tujuan --"
            value={targetPaketId}
            onChange={(e) => setTargetPaketId(e.target.value)}
          />

          {targetPaketId && (() => {
            const selectedTargetPkg = keberangkatanList.find(k => k.id === targetPaketId);
            const paxCountMove = groupToMove?.members?.length || 1;
            const oldPriceMove = activePackage?.hargaPaket || (groupToMove?.groupObj?.totalTagihan ? Math.round(groupToMove.groupObj.totalTagihan / paxCountMove) : 0);
            const newPriceMove = selectedTargetPkg?.hargaPaket || 0;
            const diffPerPaxMove = newPriceMove - oldPriceMove;
            const totalDiffMove = diffPerPaxMove * paxCountMove;
            const isCheaperMove = movePricingOption === "HARGA_BARU" && totalDiffMove < 0;

            return (
              <div className="space-y-3 pt-1">
                {/* Mode Harga Toggle */}
                <div className="p-3 bg-slate-50 dark:bg-slate-900/50 border rounded-xl space-y-2 text-xs">
                  <label className="font-bold uppercase text-[11px] text-slate-700 dark:text-slate-300">
                    Pilihan Penyesuaian Tarif Biaya
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className={cn(
                      "p-2.5 rounded-lg border cursor-pointer transition flex items-start gap-2",
                      movePricingOption === "HARGA_LAMA" ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/40" : "bg-background"
                    )}>
                      <input
                        type="radio"
                        name="movePricingOption"
                        checked={movePricingOption === "HARGA_LAMA"}
                        onChange={() => setMovePricingOption("HARGA_LAMA")}
                        className="mt-0.5"
                      />
                      <div>
                        <span className="font-bold block">HARGA_LAMA</span>
                        <span className="text-[10.5px] text-muted-foreground">Pertahankan tarif kesepakatan lama (Rp 0).</span>
                      </div>
                    </label>

                    <label className={cn(
                      "p-2.5 rounded-lg border cursor-pointer transition flex items-start gap-2",
                      movePricingOption === "HARGA_BARU" ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/40" : "bg-background"
                    )}>
                      <input
                        type="radio"
                        name="movePricingOption"
                        checked={movePricingOption === "HARGA_BARU"}
                        onChange={() => setMovePricingOption("HARGA_BARU")}
                        className="mt-0.5"
                      />
                      <div>
                        <span className="font-bold block">HARGA_BARU</span>
                        <span className="text-[10.5px] text-muted-foreground">
                          {totalDiffMove > 0
                            ? `+Rp ${totalDiffMove.toLocaleString("id-ID")}`
                            : totalDiffMove < 0
                            ? `-Rp ${Math.abs(totalDiffMove).toLocaleString("id-ID")}`
                            : "Tarif sama (Rp 0)"}
                        </span>
                      </div>
                    </label>
                  </div>

                  {isCheaperMove && (
                    <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg text-amber-900 dark:text-amber-200 text-[11px] space-y-1 mt-1">
                      <p className="font-bold">⚠️ Skenario Paket Lebih Murah Ditahan Sementara</p>
                      <p className="text-[10.5px] leading-relaxed">
                        Sesuai ketetapan Product Owner, penyesuaian kewajiban untuk paket tujuan lebih murah ditahan sementara menunggu penetapan SOP akuntansi. Silakan gunakan <strong>HARGA_LAMA</strong>.
                      </p>
                    </div>
                  )}

                  {movePricingOption === "HARGA_BARU" && totalDiffMove > 0 && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium pt-1">
                      ℹ️ Invoice selisih pindah paket sebesar <strong>Rp {totalDiffMove.toLocaleString("id-ID")}</strong> akan otomatis diterbitkan.
                    </p>
                  )}
                </div>

                {/* Optional Hotel Upgrade */}
                <div className="p-3 bg-slate-100/80 dark:bg-slate-900/60 border rounded-xl space-y-2 text-xs">
                  <label className="flex items-center gap-2 font-bold cursor-pointer text-[11px]">
                    <input
                      type="checkbox"
                      checked={moveHotelUpgradeEnabled}
                      onChange={(e) => {
                        setMoveHotelUpgradeEnabled(e.target.checked);
                        if (!e.target.checked) {
                          setMoveHotelUpgradeName("");
                          setMoveHotelUpgradeNominal(0);
                        } else if (!moveHotelUpgradeName && selectedTargetPkg?.hotelMekkah) {
                          setMoveHotelUpgradeName(`Makkah: ${selectedTargetPkg.hotelMekkah}`);
                        }
                      }}
                    />
                    <span>Tambahkan Upgrade Hotel Berbayar</span>
                  </label>

                  {moveHotelUpgradeEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t">
                      <div>
                        <label className="text-[10px] text-muted-foreground block mb-0.5">Hotel Tujuan</label>
                        <input
                          type="text"
                          placeholder="Nama Hotel Tujuan"
                          value={moveHotelUpgradeName}
                          onChange={(e) => setMoveHotelUpgradeName(e.target.value)}
                          className="w-full px-2 py-1 text-xs border rounded bg-background"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-muted-foreground block mb-0.5">Nominal Upgrade Total (Rp)</label>
                        <CurrencyInput
                          placeholder="0"
                          value={moveHotelUpgradeNominal}
                          onChange={(val) => setMoveHotelUpgradeNominal(val)}
                          className="h-7 text-xs font-bold"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" disabled={isMoving} onClick={() => setMoveModalOpen(false)}>
              Batal
            </Button>
            <Button
              disabled={
                !targetPaketId ||
                isMoving ||
                (movePricingOption === "HARGA_BARU" && (() => {
                  const selectedTargetPkg = keberangkatanList.find(k => k.id === targetPaketId);
                  const paxCountMove = groupToMove?.members?.length || 1;
                  const oldPriceMove = activePackage?.hargaPaket || (groupToMove?.groupObj?.totalTagihan ? Math.round(groupToMove.groupObj.totalTagihan / paxCountMove) : 0);
                  const newPriceMove = selectedTargetPkg?.hargaPaket || 0;
                  return (newPriceMove - oldPriceMove) * paxCountMove < 0;
                })())
              }
              onClick={handleMoveGroup}
            >
              {isMoving ? "Memindahkan..." : "Pindahkan Rombongan"}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal
        open={!!jamaahForNote}
        onClose={() => {
          if (!savingJamaahNote) {
            jamaahNotesRequestRef.current += 1;
            setJamaahForNote(null);
            setManagingInstantTemplates(false);
            setEditingJamaahNoteId(null);
          }
        }}
        title={jamaahForNote ? `Catatan Jamaah — ${jamaahForNote.namaLengkap}` : "Catatan Jamaah"}
        description="Simpan beberapa catatan operasional. Catatan ini tampil pada rekap paket keberangkatan."
        size="lg"
      >
        <div className="max-h-[72vh] space-y-4 overflow-y-auto pr-1">
          {loadingJamaahNotes ? (
            <div className="py-6 text-center text-sm text-muted-foreground">Memuat daftar catatan...</div>
          ) : jamaahNotes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">Belum ada catatan tersimpan untuk jamaah ini.</div>
          ) : (
            <div className="space-y-2">
              {jamaahNotes.map((note) => (
                <article key={note.id} className="rounded-lg border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${note.tipe === "INSTAN" ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200" : "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200"}`}>
                        {note.tipe === "INSTAN" ? "INSTAN" : "CUSTOM"}
                      </span>
                      <span className="text-[10px] text-muted-foreground">{new Date(note.createdAt).toLocaleString("id-ID")}</span>
                    </div>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" className="h-7 px-2 text-[10px]" disabled={savingJamaahNote} onClick={() => {
                        setEditingJamaahNoteId(note.id);
                        setJamaahNoteMode(note.tipe);
                        setJamaahNoteDraft(note.isi);
                        setJamaahNoteError(null);
                      }}>Edit</Button>
                      <Button size="sm" variant="outline" className="h-7 px-2 text-[10px] text-red-600" disabled={savingJamaahNote} onClick={() => void handleDeleteJamaahNote(note)}>Hapus</Button>
                    </div>
                  </div>
                  {note.petugas && <p className="mt-1 text-[10px] text-muted-foreground">Oleh: {note.petugas}</p>}
                  <p className="mt-2 whitespace-pre-wrap text-sm text-foreground">{note.isi}</p>
                </article>
              ))}
            </div>
          )}

          <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold">{editingJamaahNoteId ? "Edit Catatan" : "Tambah Catatan"}</h3>
              <Button size="sm" variant="outline" className="h-7 px-2 text-[10px]" disabled={savingJamaahNote} onClick={() => void openInstantTemplateManager()}>
                Kelola / Tambah Preset
              </Button>
            </div>
            {!editingJamaahNoteId && (
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" size="sm" variant={jamaahNoteMode === "INSTAN" ? "default" : "outline"} onClick={() => { setJamaahNoteMode("INSTAN"); setJamaahNoteDraft(""); }}>Instan</Button>
                <Button type="button" size="sm" variant={jamaahNoteMode === "CUSTOM" ? "default" : "outline"} onClick={() => { setJamaahNoteMode("CUSTOM"); setJamaahNoteDraft(""); }}>Custom</Button>
              </div>
            )}
            {editingJamaahNoteId ? (
              <textarea value={jamaahNoteDraft} onChange={(event) => setJamaahNoteDraft(event.target.value)} maxLength={5000} rows={4} className="w-full resize-y rounded-lg border border-stone-300 bg-background p-3 text-sm text-foreground dark:border-stone-700" />
            ) : jamaahNoteMode === "INSTAN" ? (
              <div className="space-y-2">
                <label className="block text-[10px] font-semibold text-muted-foreground">Pilih preset catatan</label>
                <select value={selectedInstantTemplateId} onChange={(event) => setSelectedInstantTemplateId(event.target.value)} className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs">
                  <option value="">Pilih preset...</option>
                  {instantNoteTemplates.filter((template) => template.isActive).map((template) => <option key={template.id} value={template.id}>{template.kategori ? `${template.kategori} — ` : ""}{template.label}</option>)}
                </select>
                {instantNoteTemplates.find((template) => template.id === selectedInstantTemplateId)?.teks && (
                  <p className="whitespace-pre-wrap rounded-md bg-background p-2 text-xs text-muted-foreground">{instantNoteTemplates.find((template) => template.id === selectedInstantTemplateId)?.teks}</p>
                )}
                {instantNoteTemplates.filter((template) => template.isActive).length === 0 && <p className="text-[10px] text-muted-foreground">Belum ada preset aktif. Tambahkan preset melalui tombol kelola.</p>}
              </div>
            ) : (
              <textarea value={jamaahNoteDraft} onChange={(event) => setJamaahNoteDraft(event.target.value)} maxLength={5000} rows={4} placeholder="Tulis catatan custom..." className="w-full resize-y rounded-lg border border-stone-300 bg-background p-3 text-sm text-foreground dark:border-stone-700" />
            )}
            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
              <span>{editingJamaahNoteId ? "Perubahan akan memperbarui catatan yang dipilih." : jamaahNoteMode === "INSTAN" ? "Isi catatan mengikuti teks preset yang dipilih." : "Catatan custom ditulis manual."}</span>
              <span>{jamaahNoteDraft.length}/5000</span>
            </div>
            {editingJamaahNoteId && <Button size="sm" variant="outline" disabled={savingJamaahNote} onClick={() => { setEditingJamaahNoteId(null); setJamaahNoteDraft(""); }}>Batal Edit</Button>}
            <div className="flex justify-end border-t border-border pt-2">
              <Button size="sm" disabled={savingJamaahNote || loadingJamaahNotes || (!editingJamaahNoteId && jamaahNoteMode === "INSTAN" && !selectedInstantTemplateId) || (!editingJamaahNoteId && jamaahNoteMode === "CUSTOM" && !jamaahNoteDraft.trim()) || (!!editingJamaahNoteId && !jamaahNoteDraft.trim())} onClick={() => void handleSaveJamaahNote()}>
                {savingJamaahNote ? "Menyimpan..." : editingJamaahNoteId ? "Simpan Perubahan" : "Tambah Catatan"}
              </Button>
            </div>
          </section>

          {managingInstantTemplates && (
            <section className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/50 p-3 dark:border-amber-900 dark:bg-amber-950/20">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold">Konfigurasi Preset Instan</h3>
                <Button variant="outline" size="sm" className="h-7 px-2 text-[10px]" onClick={() => { setManagingInstantTemplates(false); setEditingInstantTemplateId(null); setInstantTemplateDraft({ label: "", teks: "", kategori: "" }); }}>Tutup</Button>
              </div>
              <div className="space-y-2">
                {instantNoteTemplates.map((template) => (
                  <div key={template.id} className="rounded-md border border-border bg-background p-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div><p className="text-xs font-semibold">{template.label}</p><p className="text-[10px] text-muted-foreground">{template.kategori || "Tanpa kategori"} · {template.isActive ? "Aktif" : "Nonaktif"}</p></div>
                      <div className="flex gap-1">
                        <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => { setEditingInstantTemplateId(template.id); setInstantTemplateDraft({ label: template.label, teks: template.teks, kategori: template.kategori || "" }); }}>Edit</Button>
                        <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => void updateInstantTemplate(template, { isActive: !template.isActive })}>{template.isActive ? "Nonaktifkan" : "Aktifkan"}</Button>
                        <Button size="sm" variant="outline" className="h-6 px-2 text-[10px] text-red-600" onClick={() => void deleteInstantTemplate(template)}>Hapus</Button>
                      </div>
                    </div>
                  </div>
                ))}
                {instantNoteTemplates.length === 0 && <p className="text-[10px] text-muted-foreground">Belum ada preset.</p>}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input value={instantTemplateDraft.label} onChange={(event) => setInstantTemplateDraft((current) => ({ ...current, label: event.target.value }))} placeholder="Label preset" />
                <Input value={instantTemplateDraft.kategori} onChange={(event) => setInstantTemplateDraft((current) => ({ ...current, kategori: event.target.value }))} placeholder="Kategori (opsional)" />
                <textarea value={instantTemplateDraft.teks} onChange={(event) => setInstantTemplateDraft((current) => ({ ...current, teks: event.target.value }))} rows={3} placeholder="Teks preset" className="w-full rounded-md border border-border bg-background p-2 text-xs sm:col-span-2" />
              </div>
              <div className="flex justify-end gap-2">
                {editingInstantTemplateId && <Button size="sm" variant="outline" onClick={() => { setEditingInstantTemplateId(null); setInstantTemplateDraft({ label: "", teks: "", kategori: "" }); }}>Batal Edit</Button>}
                <Button size="sm" disabled={savingInstantTemplate || !instantTemplateDraft.label.trim() || !instantTemplateDraft.teks.trim()} onClick={() => void saveInstantTemplate()}>{savingInstantTemplate ? "Menyimpan..." : editingInstantTemplateId ? "Simpan Preset" : "Tambah Preset"}</Button>
              </div>
            </section>
          )}

          {jamaahNoteError && <p className="text-xs font-medium text-red-600">{jamaahNoteError}</p>}
        </div>
      </Modal>
    </div>
  );
}

// ── Default Export with Suspense ──────────────────────────────

export default function ManifestPage() {
  return (
    <Suspense fallback={
      <div className="flex h-64 items-center justify-center">
        <p className="text-sm text-muted-foreground">Memuat Laman Manifest Utama...</p>
      </div>
    }>
      <ManifestPageContent />
    </Suspense>
  );
}
