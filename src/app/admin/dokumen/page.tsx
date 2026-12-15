"use client";

import { useEffect, useState, useMemo, useCallback, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import {
  FileText,
  Search,
  Eye,
  CheckCircle,
  XCircle,
  RefreshCw,
  FileImage,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  Save,
  Download,
  Send,
  Users,
  Edit3,
  Loader2,
  Sparkles,
  UploadCloud,
  ExternalLink,
  Trash2,
  Archive,
} from "lucide-react";
import { Card, CardContent } from "@/shared/components/ui/Card";
import { StatusBadge, Badge } from "@/shared/components/ui/Badge";
import { Button } from "@/shared/components/ui/Button";
import { Input } from "@/shared/components/ui/Input";
import { Select } from "@/shared/components/ui/Select";
import { SearchableSelect } from "@/shared/components/ui/SearchableSelect";
import { Modal } from "@/shared/components/ui/Modal";
import { Tabs } from "@/shared/components/ui/Tabs";
import {
  getValidationPriority,
  canEditManualData,
  getDocumentStatusBadge,
  getOcrStatusLabel,
  getOcrConfidenceVariant,
  computeDynamicDocumentRequirements,
  type DynamicDocRequirement,
} from "@/shared/lib/document-utils";
import type { DokumenItem, DokumenJenis, Keberangkatan } from "@/shared/types";
import { formatDate, formatDateShort, cn, getWhatsAppUrl } from "@/shared/lib/utils";
import { extractFilesFromEvent } from "@/shared/lib/file-drop-utils";
import PasFotoStudio from "./_components/PasFotoStudio";
import { autoProcessPasFoto } from "@/shared/lib/pas-foto-utils";
import { compressOcrDocument } from "@/shared/lib/ocr-image-compressor";
import { useSession } from "@/shared/hooks/use-session";
import { hasModulePermission } from "@/shared/lib/rbac-utils";
import {
  partitionDocumentPackages,
  filterArchivePackages,
  getArchivePackageStatus,
  mergeJamaahById,
  type ArchivePackageFilter,
} from "@/shared/lib/document-archive-utils";

function formatPackageSelectOption(k: any, includeArchiveLifecycle = false) {
  const nama = k.namaPaket || k.paketUmroh?.namaPaket || "Paket Keberangkatan";
  const tgl = k.tanggalBerangkat ? formatDate(k.tanggalBerangkat) : "";
  const maskapai = k.maskapai ? `(${k.maskapai})` : "";
  const sPointLabel = typeof k.startingPoint === "string"
    ? k.startingPoint
    : (k.startingPoint?.name || k.startingPoint?.namaKota || k.startingPoint?.code || "");
  const sPoint = sPointLabel ? `• ${sPointLabel}` : "";
  const lifecycleTag = includeArchiveLifecycle ? `[${getArchivePackageStatus(k).label}]` : "";
  return {
    value: k.id,
    label: nama,
    sublabel: [lifecycleTag, tgl, maskapai, sPoint].filter(Boolean).join(" "),
  };
}

// ============================================================
// CONSTANTS
// ============================================================

const LABEL_DOKUMEN: Record<string, string> = {
  paspor: "Paspor",
  pas_foto: "Pas Foto",
  vaksin: "Sertifikat Vaksin",
  ktp: "KTP",
  kk: "Kartu Keluarga (KK)",
  buku_nikah: "Buku Nikah",
  akta: "Akta Lahir",
  surat_lansia: "Surat Lansia",
};

const ALL_DOC_JENIS: DokumenJenis[] = ["paspor", "pas_foto", "vaksin", "ktp", "kk", "buku_nikah", "akta", "surat_lansia"];

// ============================================================
// HELPERS
// ============================================================

function resolveDocumentImageUrl(url?: string | null): string {
  if (!url) return "";
  if (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("/") ||
    url.startsWith("data:") ||
    url.startsWith("blob:")
  ) {
    return url;
  }
  return `/api/storage/download?id=${encodeURIComponent(url)}`;
}

function buildPicWaReminderUrl(row: any, matrix: any[]): { waUrl: string | null; formattedPhone: string; tooltipText: string } {
  if (!row) return { waUrl: null, formattedPhone: "", tooltipText: "Data jamaah tidak valid" };

  const groupMembers = row.groupId
    ? matrix.filter((r) => r.groupId === row.groupId)
    : [row];

  const picJamaah =
    groupMembers.find(
      (m) =>
        (row.ketuaGroupId && m.jamaahId === row.ketuaGroupId) ||
        m.nomorPeserta?.endsWith("-1") ||
        m.registrationId?.endsWith("-1")
    ) ||
    groupMembers[0] ||
    row;

  const rawPhone = picJamaah.nomorTelepon || row.nomorTelepon || "";
  const picName = picJamaah.namaLengkap || row.namaLengkap || "Bpk/Ibu Jamaah";

  let digits = rawPhone.replace(/\D/g, "");
  if (digits.startsWith("0")) {
    digits = "62" + digits.slice(1);
  } else if (digits.startsWith("8")) {
    digits = "62" + digits;
  }

  if (!digits || digits.length < 8) {
    return { waUrl: null, formattedPhone: "", tooltipText: `No HP PIC (${picName}) tidak tersedia` };
  }

  const groupLabel = row.groupName && row.groupName !== "-" ? row.groupName : (row.kodeRegistrasi || row.registrationId || "VTU");

  const membersWithMissing = groupMembers.filter(
    (m) => m.dynamicReq?.missingRequirements && m.dynamicReq.missingRequirements.length > 0
  );

  let text = `Assalamu'alaikum Wr. Wb. Bpk/Ibu *${picName}*,\n\n`;
  text += `Kami dari VTU Abadi menginfokan pengingat kelengkapan dokumen pendaftaran Umroh untuk rombongan *${groupLabel}*:\n\n`;

  if (membersWithMissing.length === 0) {
    text += `Alhamdulillah seluruh dokumen pendaftaran jamaah dalam rombongan telah *LENGKAP*. Terima kasih! 🙏`;
  } else {
    text += `📋 *Daftar Jamaah & Dokumen Belum Lengkap:*\n\n`;
    membersWithMissing.forEach((m, idx) => {
      const missing = m.dynamicReq.missingRequirements.join(", ");
      const idReg = m.nomorPeserta || m.registrationId || "";
      text += `${idx + 1}. *${m.namaLengkap}*${idReg ? ` (${idReg})` : ""}\n`;
      text += `   • Belum Lengkap: _${missing}_\n\n`;
    });
    text += `Mohon untuk dapat melengkapi dokumen tersebut melalui sistem VTU Abadi. Terima kasih! 🙏`;
  }

  const waUrl = getWhatsAppUrl(digits, text);
  const tooltipText = `Kirim WhatsApp Reminder ke PIC (${picName}: ${digits})`;

  return { waUrl, formattedPhone: digits, tooltipText };
}

interface OcrFieldEdit {
  key: string;
  label: string;
  ocrValue: string;
  editedValue: string;
  confidence: number;
}

function generateOcrFields(dokumen: DokumenItem): OcrFieldEdit[] {
  const base = dokumen.ocrData;
  if (!base) return [];

  const fields: { key: string; label: string; ocrValue: string }[] = [];
  if (base.namaLengkap) fields.push({ key: "namaLengkap", label: "Nama Lengkap", ocrValue: base.namaLengkap });
  if (base.nomorPaspor) fields.push({ key: "nomorPaspor", label: "Nomor Paspor", ocrValue: base.nomorPaspor });
  if (base.nik) fields.push({ key: "nik", label: "NIK", ocrValue: base.nik });
  if (base.tanggalLahir) fields.push({ key: "tanggalLahir", label: "Tanggal Lahir", ocrValue: base.tanggalLahir });
  if (base.tempatLahir) fields.push({ key: "tempatLahir", label: "Tempat Lahir", ocrValue: base.tempatLahir });
  if (base.tempatTerbitPaspor) fields.push({ key: "tempatTerbitPaspor", label: "Tempat Terbit", ocrValue: base.tempatTerbitPaspor });
  if (base.tanggalTerbitPaspor) fields.push({ key: "tanggalTerbitPaspor", label: "Tgl. Terbit", ocrValue: base.tanggalTerbitPaspor });
  if (base.tanggalKadaluarsa) fields.push({ key: "tanggalKadaluarsa", label: "Tanggal Kadaluarsa", ocrValue: base.tanggalKadaluarsa });
  else if (base.masaBerlaku) fields.push({ key: "masaBerlaku", label: "Masa Berlaku", ocrValue: base.masaBerlaku });

  return fields.map((f) => ({
    ...f,
    editedValue: f.ocrValue,
    confidence: Math.min(1, Math.max(0.5, base.confidence + (Math.random() * 0.3 - 0.15))),
  }));
}

function confidenceIcon(c: number) {
  if (c >= 0.85) return ShieldCheck;
  if (c >= 0.7) return AlertTriangle;
  return ShieldAlert;
}

function getDocCellBadge(
  docInfo: { status?: string; fileUrl?: string; dataStatus?: string; ocrData?: any; manualData?: any } | undefined,
  jenis: string,
  dynamicReq?: DynamicDocRequirement
) {
  // If doc is verified / lengkap or dataStatus is valid or manualData exists
  if (
    docInfo &&
    (docInfo.status === "verified" ||
      docInfo.status === "lengkap" ||
      docInfo.dataStatus === "valid" ||
      Boolean(docInfo.manualData) ||
      (docInfo.ocrData && (docInfo.ocrData.confidence === undefined || docInfo.ocrData.confidence >= 0.6)) ||
      (docInfo.fileUrl && docInfo.status !== "processing" && docInfo.status !== "revisi" && docInfo.status !== "rejected"))
  ) {
    return { variant: "success" as const, label: "Lengkap", dotClass: "bg-success" };
  }
  if (docInfo && docInfo.status === "revisi") {
    return { variant: "warning" as const, label: "Revisi", dotClass: "bg-warning" };
  }
  if (docInfo && docInfo.status === "rejected") {
    return { variant: "destructive" as const, label: "Ditolak", dotClass: "bg-destructive" };
  }
  if (docInfo && docInfo.status === "processing") {
    if (docInfo.ocrData || docInfo.manualData) {
      return { variant: "success" as const, label: "Lengkap", dotClass: "bg-success" };
    }
    return { variant: "info" as const, label: "OCR Proses", dotClass: "bg-info" };
  }
  if (docInfo && docInfo.fileUrl) {
    return { variant: "success" as const, label: "Lengkap", dotClass: "bg-success" };
  }

  // If not uploaded yet, determine contextual requirement
  if (jenis === "ktp") {
    if (dynamicReq && !dynamicReq.isKtpRequired) {
      return { variant: "muted" as const, label: "N/A (<17 Thn)", dotClass: "bg-muted-foreground/30" };
    }
    return { variant: "muted" as const, label: "Belum", dotClass: "bg-muted-foreground/30" };
  }

  if (jenis === "surat_lansia") {
    if (dynamicReq && !dynamicReq.isLansiaRequired) {
      return { variant: "muted" as const, label: "—", dotClass: "bg-transparent", isDash: true };
    }
    return { variant: "warning" as const, label: "Wajib (>60)", dotClass: "bg-warning", isDash: false };
  }

  if (jenis === "kk") {
    if (dynamicReq?.isDoubleUpgradeRequired) {
      return { variant: "warning" as const, label: "Wajib (Double)", dotClass: "bg-warning" };
    }
    if (dynamicReq?.isSingleWordRequired) {
      return { variant: "warning" as const, label: "Wajib (1 Kata)", dotClass: "bg-warning" };
    }
    return { variant: "muted" as const, label: "Opsional", dotClass: "bg-muted-foreground/30" };
  }

  if (jenis === "akta") {
    if (dynamicReq?.isSingleWordRequired && !dynamicReq?.singleWordDocValid) {
      return { variant: "warning" as const, label: "Pilihan 1 Kata", dotClass: "bg-warning" };
    }
    return { variant: "muted" as const, label: "Opsional", dotClass: "bg-muted-foreground/30" };
  }

  return { variant: "muted" as const, label: "Belum", dotClass: "bg-muted-foreground/30" };
}

import { useOperationalStore } from "@/stores/operational-store";

// ============================================================
// MAIN PAGE
// ============================================================

function DokumenPageContent() {
  const { role } = useSession();
  const canRemoveUpload = Boolean(role && hasModulePermission(role, "dokumen", "create"));
  const searchParams = useSearchParams();
  const storeKbrList = useOperationalStore((s) => s.keberangkatanList);
  const storeGroupList = useOperationalStore((s) => s.groupList);
  const storeIsLoaded = useOperationalStore((s) => s.isLoaded);

  const [activeTab, setActiveTab] = useState("rekap");
  const [lastMatrixTab, setLastMatrixTab] = useState<"rekap" | "arsip">("rekap");
  const [loading, setLoading] = useState(!storeIsLoaded && storeKbrList.length === 0);

  // Shared data - initialized from store if available for 0ms instant display
  const [keberangkatanList, setKeberangkatanList] = useState<Keberangkatan[]>(storeKbrList);
  const [groups, setGroups] = useState<Record<string, { namaGroup: string; kodeRegistrasi: string; paketId: string; ketuaGroupId?: string; createdAt?: string; updatedAt?: string }>>(() => {
    const groupMap: Record<string, { namaGroup: string; kodeRegistrasi: string; paketId: string; ketuaGroupId?: string; createdAt?: string; updatedAt?: string }> = {};
    (storeGroupList ?? []).forEach((g: any) => {
      groupMap[g.id] = {
        namaGroup: g.namaGroup,
        kodeRegistrasi: g.kodeRegistrasi,
        paketId: g.paketKeberangkatanId,
        ketuaGroupId: g.ketuaGroupId,
        createdAt: g.createdAt,
        updatedAt: g.updatedAt,
      };
    });
    return groupMap;
  });

  // Partition packages: Upcoming -> Rekap Dokumen, Sedang Berangkat & Sudah Pulang -> Arsip Dokumen
  const packagePartition = useMemo(
    () => partitionDocumentPackages(keberangkatanList),
    [keberangkatanList]
  );

  // --- Rekap & Arsip Tab State ---
  const [selectedPackage, setSelectedPackage] = useState(
    () => partitionDocumentPackages(storeKbrList).upcoming[0]?.id ?? ""
  );
  const [statusFilter, setStatusFilter] = useState("");
  const [archiveLifecycleFilter, setArchiveLifecycleFilter] = useState<ArchivePackageFilter>("all");
  const filteredArchivePackages = useMemo(
    () => filterArchivePackages(packagePartition, archiveLifecycleFilter),
    [packagePartition, archiveLifecycleFilter]
  );
  const [selectedArchivePackage, setSelectedArchivePackage] = useState(
    () => partitionDocumentPackages(storeKbrList).archive[0]?.id ?? ""
  );
  const [archiveStatusFilter, setArchiveStatusFilter] = useState("");
  const [completionMatrix, setCompletionMatrix] = useState<any[]>([]);
  const [matrixLoading, setMatrixLoading] = useState(false);
  const [zipLoading, setZipLoading] = useState<string | null>(null);
  const [showReminderModal, setShowReminderModal] = useState(false);

  const isArchiveMatrix = activeTab === "arsip" || (activeTab !== "rekap" && lastMatrixTab === "arsip");
  const activeMatrixPackageId = isArchiveMatrix ? selectedArchivePackage : selectedPackage;
  const activeMatrixPackage = useMemo(
    () => keberangkatanList.find((k) => k.id === activeMatrixPackageId),
    [keberangkatanList, activeMatrixPackageId]
  );

  // --- Review Tab State ---
  const [reviewFilter, setReviewFilter] = useState("");
  const [reviewQueue, setReviewQueue] = useState<any[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewSearch, setReviewSearch] = useState("");
  const [selectedReview, setSelectedReview] = useState<any>(null);

  // --- OCR / Action Modal State ---
  const [ocrFields, setOcrFields] = useState<OcrFieldEdit[]>([]);
  const [editMode, setEditMode] = useState(false);
  const [ocrProcessing, setOcrProcessing] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [showRevisiInput, setShowRevisiInput] = useState(false);
  const [revisiNote, setRevisiNote] = useState("");
  const [changesSaved, setChangesSaved] = useState(false);
  const [manualEditMode, setManualEditMode] = useState(false);
  const [manualEditData, setManualEditData] = useState({ namaLengkap: "", nik: "", nomorPaspor: "", tanggalLahir: "" });

  // --- Upload Dokumen Tab State ---
  const [uploadSearchId, setUploadSearchId] = useState("");
  const [searchYear, setSearchYear] = useState("2026");
  const [searchSeq, setSearchSeq] = useState("");
  const [uploadSearching, setUploadSearching] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [selectedJamaah, setSelectedJamaah] = useState<any>(null);

  const currentFullCode = useMemo(() => {
    if (!searchSeq.trim()) return "";
    const clean = searchSeq.trim();
    const padded = clean.length <= 4 ? clean.padStart(4, "0") : clean.padStart(5, "0");
    return `GRP-${searchYear}-${padded}`;
  }, [searchYear, searchSeq]);
  const [foundMembers, setFoundMembers] = useState<any[]>([]);
  const [uploadDocuments, setUploadDocuments] = useState<any[]>([]);
  const [deletingDocument, setDeletingDocument] = useState(false);
  const selectedUploadJamaahId = useRef<string>();
  const [uploadPreviews, setUploadPreviews] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [extractingOcr, setExtractingOcr] = useState<string | null>(null);
  const [ocrResults, setOcrResults] = useState<Record<string, any>>({});
  const [submitting, setSubmitting] = useState(false);
  const [activeDocType, setActiveDocType] = useState<DokumenJenis>("paspor");
  const [savedOcrDocs, setSavedOcrDocs] = useState<Record<string, boolean>>({});
  const [editingOcrDocs, setEditingOcrDocs] = useState<Record<string, boolean>>({});
  const [dragOverDocType, setDragOverDocType] = useState<string | null>(null);

  // --- Passport Endorsement State ---
  const [pasporHasEndorsement, setPasporHasEndorsement] = useState<boolean | null>(null);
  const [endorsementPreview, setEndorsementPreview] = useState<string>("");
  const [endorsementDoc, setEndorsementDoc] = useState<{ id: string; fileUrl: string } | null>(null);
  const [uploadingEndorsement, setUploadingEndorsement] = useState(false);
  const [extractingEndorsement, setExtractingEndorsement] = useState(false);
  const [endorsementOcrResult, setEndorsementOcrResult] = useState<any>(null);
  const [pasporPageTab, setPasporPageTab] = useState<"hal1" | "hal2">("hal1");

  const storeJamaah = useOperationalStore((s) => s.jamaahList);
  const setStoreJamaah = useOperationalStore((s) => s.setJamaahList);
  const setStoreKbrList = useOperationalStore((s) => s.setKeberangkatanList);
  const setStoreGroupList = useOperationalStore((s) => s.setGroupList);

  // Sync with store if store updates
  useEffect(() => {
    if (storeKbrList && storeKbrList.length > 0 && keberangkatanList.length === 0) {
      setKeberangkatanList(storeKbrList);
    }
  }, [storeKbrList, keberangkatanList.length]);

  useEffect(() => {
    if (!storeGroupList || storeGroupList.length === 0) return;
    const groupMap: Record<string, { namaGroup: string; kodeRegistrasi: string; paketId: string; ketuaGroupId?: string; createdAt?: string; updatedAt?: string }> = {};
    storeGroupList.forEach((g: any) => {
      groupMap[g.id] = {
        namaGroup: g.namaGroup,
        kodeRegistrasi: g.kodeRegistrasi,
        paketId: g.paketKeberangkatanId,
        ketuaGroupId: g.ketuaGroupId,
        createdAt: g.createdAt,
        updatedAt: g.updatedAt,
      };
    });
    setGroups(groupMap);
  }, [storeGroupList]);

  useEffect(() => {
    if (packagePartition.upcoming.length === 0) {
      if (selectedPackage) setSelectedPackage("");
      return;
    }
    if (!selectedPackage || !packagePartition.upcoming.some((k) => k.id === selectedPackage)) {
      setSelectedPackage(packagePartition.upcoming[0]?.id ?? "");
    }
  }, [packagePartition.upcoming, selectedPackage]);

  useEffect(() => {
    if (filteredArchivePackages.length === 0) {
      if (selectedArchivePackage) setSelectedArchivePackage("");
      return;
    }
    if (!selectedArchivePackage || !filteredArchivePackages.some((k) => k.id === selectedArchivePackage)) {
      setSelectedArchivePackage(filteredArchivePackages[0]?.id ?? "");
    }
  }, [filteredArchivePackages, selectedArchivePackage]);

  // Load initial data ONLY IF store is not loaded yet
  useEffect(() => {
    if (storeIsLoaded && storeKbrList.length > 0) {
      setLoading(false);
      return; // Sudah ada di memori, tidak perlu unduh ulang ke database!
    }

    async function load() {
      try {
        const [kbrRes, groupsRes] = await Promise.all([
          fetch("/api/keberangkatan"),
          fetch("/api/groups"),
        ]);
        if (kbrRes.ok) {
          const json = await kbrRes.json();
          const kbrList = json.data ?? [];
          setKeberangkatanList(kbrList);
          setStoreKbrList(kbrList);
        }
        if (groupsRes.ok) {
          const json = await groupsRes.json();
          const groupList = json.data ?? [];
          setStoreGroupList(groupList);
        }
      } catch { /* graceful */ }
      setLoading(false);
    }
    load();
  }, [storeIsLoaded, storeKbrList.length, setStoreGroupList, setStoreKbrList]);

  // Build matrix: use memory store when available, only fetch if store is empty
  const buildMatrixFromJamaah = useCallback((allJamaah: any[], pkgId: string, currentGroups: Record<string, any>) => {
    const pkgJamaah = allJamaah.filter((j: any) => {
      const g = currentGroups[j.groupId];
      return g?.paketId === pkgId;
    });

    const groupPaxCounts: Record<string, number> = {};
    pkgJamaah.forEach((j: any) => {
      groupPaxCounts[j.groupId] = (groupPaxCounts[j.groupId] || 0) + 1;
    });

    const sortedJamaah = [...pkgJamaah].sort((a: any, b: any) => {
      const groupA = currentGroups[a.groupId];
      const groupB = currentGroups[b.groupId];

      const timeA = groupA ? new Date(groupA.updatedAt || groupA.createdAt || 0).getTime() : new Date(a.createdAt).getTime();
      const timeB = groupB ? new Date(groupB.updatedAt || groupB.createdAt || 0).getTime() : new Date(b.createdAt).getTime();

      if (timeA !== timeB) return timeA - timeB;

      const numA = parseInt((a.nomorPeserta || a.registrationId || "0").replace(/\D/g, ""), 10) || 0;
      const numB = parseInt((b.nomorPeserta || b.registrationId || "0").replace(/\D/g, ""), 10) || 0;
      if (numA !== numB) return numA - numB;

      const regA = a.registrationId || "";
      const regB = b.registrationId || "";
      if (regA !== regB) return regA.localeCompare(regB);

      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });

    return sortedJamaah.map((j: any) => {
      const g = currentGroups[j.groupId];
      const mappedDocs: Record<string, any> = {};
      (j.dokumen ?? []).forEach((d: any) => {
        mappedDocs[d.jenis] = d;
      });

      const groupPaxCount = groupPaxCounts[j.groupId] || 1;
      const dynamicReq = computeDynamicDocumentRequirements(j, {
        groupPaxCount,
        roomType: j.roomType || j.tipeKamar,
      });

      return {
        jamaahId: j.id,
        namaLengkap: j.namaLengkap,
        nomorPeserta: j.nomorPeserta,
        registrationId: j.registrationId,
        groupId: j.groupId,
        groupName: g?.namaGroup || "-",
        kodeRegistrasi: g?.kodeRegistrasi || "-",
        ketuaGroupId: g?.ketuaGroupId || null,
        gender: j.gender,
        tanggalLahir: j.tanggalLahir,
        nomorTelepon: j.nomorTelepon || j.telepon || j.noHp || "",
        dokumen: mappedDocs,
        dynamicReq,
        completionPercentage: dynamicReq.percentage,
        progressPercent: dynamicReq.percentage,
        completeCount: dynamicReq.totalCompleted,
        totalCount: dynamicReq.totalRequired,
        allMandatoryComplete: dynamicReq.allMandatoryComplete,
        statusKeseluruhan: dynamicReq.allMandatoryComplete
          ? "lengkap"
          : dynamicReq.totalCompleted > 0
          ? "sebagian"
          : "kosong",
      };
    });
  }, []);

  // Re-sync matrix whenever storeJamaah, activeMatrixPackageId, or groups change
  useEffect(() => {
    if (!activeMatrixPackageId) {
      setCompletionMatrix([]);
      setMatrixLoading(false);
      return;
    }

    if (storeJamaah && storeJamaah.length > 0) {
      const matrix = buildMatrixFromJamaah(storeJamaah, activeMatrixPackageId, groups);
      setCompletionMatrix(matrix);
      setMatrixLoading(false);
    }
  }, [activeMatrixPackageId, storeJamaah, groups, buildMatrixFromJamaah]);

  // Load completion matrix for active Rekap or Arsip package
  useEffect(() => {
    if (activeTab !== "rekap" && activeTab !== "arsip") return;
    if (!activeMatrixPackageId) {
      setCompletionMatrix([]);
      setMatrixLoading(false);
      return;
    }

    let cancelled = false;
    async function load() {
      const hasPkgInStore = (storeJamaah ?? []).some((j: any) => groups[j.groupId]?.paketId === activeMatrixPackageId);
      if (!hasPkgInStore) {
        setMatrixLoading(true);
      }
      try {
        const res = await fetch(`/api/jamaah?keberangkatanId=${encodeURIComponent(activeMatrixPackageId)}`);
        if (res.ok && !cancelled) {
          const json = await res.json();
          const pkgJamaah = json.data ?? [];
          const currentStore = useOperationalStore.getState().jamaahList ?? storeJamaah ?? [];
          const merged = mergeJamaahById(currentStore, pkgJamaah);
          setStoreJamaah(merged);
          setCompletionMatrix(buildMatrixFromJamaah(merged, activeMatrixPackageId, groups));
        }
      } catch { /* graceful */ }
      if (!cancelled) setMatrixLoading(false);
    }
    load();
    return () => { cancelled = true; };
  }, [activeMatrixPackageId, activeTab, groups, buildMatrixFromJamaah, setStoreJamaah]);

  // Load review queue
  const loadReviewQueue = useCallback(async (_filter?: string) => {
    setReviewLoading(true);
    try {
      const res = await fetch("/api/dokumen/review");
      if (res.ok) {
        const json = await res.json();
        setReviewQueue(json.data ?? []);
      }
    } catch { /* graceful */ }
    setReviewLoading(false);
  }, []);

  useEffect(() => {
    if (activeTab === "review") {
      loadReviewQueue(reviewFilter);
    }
  }, [activeTab, reviewFilter, loadReviewQueue]);

  // Reset modal state
  useEffect(() => {
    if (selectedReview) {
      setOcrFields(generateOcrFields(selectedReview.dokumen));
      const md = selectedReview.dokumen.manualData;
      setManualEditData({
        namaLengkap: md?.namaLengkap ?? "",
        nik: md?.nik ?? "",
        nomorPaspor: md?.nomorPaspor ?? "",
        tanggalLahir: md?.tanggalLahir ?? "",
      });
    }
    setShowRevisiInput(false);
    setRevisiNote("");
    setEditMode(false);
    setManualEditMode(false);
    setChangesSaved(false);
  }, [selectedReview]);

  // --- Rekap & Arsip: Filtered matrix ---
  const activeStatusFilter = activeTab === "arsip" ? archiveStatusFilter : statusFilter;
  const filteredMatrix = useMemo(() => {
    if (!activeStatusFilter) return completionMatrix;
    if (activeStatusFilter === "lengkap") return completionMatrix.filter((r) => r.allMandatoryComplete);
    if (activeStatusFilter === "belum_lengkap") return completionMatrix.filter((r) => !r.allMandatoryComplete);
    return completionMatrix;
  }, [completionMatrix, activeStatusFilter]);

  // --- Rekap & Arsip: Package Searchable Options ---
  const packageOptions = useMemo(
    () => packagePartition.upcoming.map((k) => formatPackageSelectOption(k, false)),
    [packagePartition.upcoming]
  );

  const archivePackageOptions = useMemo(
    () => filteredArchivePackages.map((k) => formatPackageSelectOption(k, true)),
    [filteredArchivePackages]
  );

  // --- Rekap & Arsip: Stats ---
  const matrixStats = useMemo(() => {
    const total = completionMatrix.length;
    const lengkap = completionMatrix.filter((r) => r.allMandatoryComplete).length;
    const belum = total - lengkap;
    return { total, lengkap, belum };
  }, [completionMatrix]);

  // --- Rekap & Arsip: Reminder text ---
  const reminderCount = matrixStats.belum;

  // --- ZIP Download ---
  async function handleZipDownload(docJenis?: string) {
    if (!activeMatrixPackageId) return;
    const key = docJenis ?? "semua";
    setZipLoading(key);
    try {
      const res = await fetch("/api/exports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exportType: "dokumen", format: "csv", packageId: activeMatrixPackageId, filters: docJenis ? { jenis: docJenis } : undefined }),
      });
      if (res.ok) {
        const json = await res.json();
        window.alert(`Export berhasil diantrikan.\n\nJob ID: ${json.data.jobId}\n\nCek status di: /api/exports/${json.data.jobId}`);
      } else {
        window.alert("Gagal membuat export. Silakan coba lagi.");
      }
    } catch {
      window.alert("Gagal membuat export.");
    }
    setZipLoading(null);
  }

  // --- Review: Filtered queue ---
  const filteredQueue = useMemo(() => {
    if (!reviewSearch) return reviewQueue;
    const q = reviewSearch.toLowerCase();
    return reviewQueue.filter(
      (item) =>
        item.jamaah.namaLengkap.toLowerCase().includes(q) ||
        LABEL_DOKUMEN[item.dokumen.jenis]?.toLowerCase().includes(q)
    );
  }, [reviewQueue, reviewSearch]);

  // --- Review: Counts ---
  const reviewCounts = useMemo(() => {
    const semua = reviewQueue.length;
    const pending = reviewQueue.filter((d) => d.dokumen.status === "pending" || d.dokumen.status === "processing").length;
    const ocrFailed = reviewQueue.filter((d) => d.dokumen.dataStatus === "ocr_error").length;
    const lowConf = reviewQueue.filter((d) => d.dokumen.ocrData && d.dokumen.ocrData.confidence < 0.6).length;
    const revisi = reviewQueue.filter((d) => d.dokumen.status === "revisi" || d.dokumen.fileStatus === "revisi").length;
    return { semua, pending, ocrFailed, lowConf, revisi };
  }, [reviewQueue]);

  // --- OCR Field Edit ---
  function handleFieldEdit(key: string, value: string) {
    setOcrFields((prev) => prev.map((f) => (f.key === key ? { ...f, editedValue: value } : f)));
  }

  // --- Manual Data Edit ---
  function handleManualFieldEdit(key: string, value: string) {
    setManualEditData((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSaveManualData() {
    if (!selectedReview) return;
    setUpdating(true);
    try {
      await fetch("/api/dokumen/review", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dokumenId: selectedReview.dokumen.id, manualData: manualEditData, dataStatus: "manual_edit" }),
      });
    } catch { /* graceful */ }
    setManualEditMode(false);
    setUpdating(false);
    loadReviewQueue(reviewFilter);
  }

  // --- Modal Upload State in Review ---
  const [modalUploading, setModalUploading] = useState(false);
  const [modalDragOver, setModalDragOver] = useState(false);

  async function handleUploadInReviewModal(file: File) {
    if (!selectedReview) return;
    setModalUploading(true);
    try {
      // Kompres dokumen <= 200 KB jika file asli > 200 KB
      const fileToUpload = await compressOcrDocument(file, 200 * 1024);

      const formData = new FormData();
      formData.append("file", fileToUpload);
      formData.append("jamaahId", selectedReview.jamaah.id);
      formData.append("jenis", selectedReview.dokumen.jenis);
      formData.append("jenisDokumen", selectedReview.dokumen.jenis);

      const res = await fetch("/api/dokumen/upload", {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Gagal mengupload dokumen");

      const uploadedDoc = json.data?.dokumen || json.data;
      const fileUrl = json.data?.fileUrl || uploadedDoc?.fileUrl || URL.createObjectURL(file);

      // Update selectedReview state
      setSelectedReview((prev: any) => {
        if (!prev) return null;
        return {
          ...prev,
          dokumen: {
            ...prev.dokumen,
            id: uploadedDoc?.id || prev.dokumen.id,
            fileUrl,
            status: "processing",
          },
        };
      });

      // Run OCR automatically
      const docId = uploadedDoc?.id || selectedReview.dokumen.id;
      if (docId && fileUrl) {
        handleExtractOcr(selectedReview.dokumen.jenis, { id: docId, fileUrl });
      }

      loadReviewQueue(reviewFilter);
    } catch (err) {
      alert(`Gagal mengunggah foto: ${(err as Error).message}`);
    } finally {
      setModalUploading(false);
    }
  }

  // --- Upload Dokumen Tab Functions ---
  async function selectJamaahMember(member: any) {
    selectedUploadJamaahId.current = member.id;
    setSelectedJamaah(member);
    setUploadDocuments([]);
    setUploadPreviews({});
    setOcrResults({});
    setSavedOcrDocs({});
    setEditingOcrDocs({});
    setActiveDocType("paspor");
    setPasporHasEndorsement(null);
    setPasporPageTab("hal1");
    setEndorsementDoc(null);
    setEndorsementPreview("");
    setEndorsementOcrResult(null);

    try {
      const docRes = await fetch(`/api/jamaah/${member.id}/dokumen`);
      if (docRes.ok) {
        const docJson = await docRes.json();
        if (selectedUploadJamaahId.current !== member.id) return;
        const docs = docJson.data ?? [];
        setUploadDocuments(docs);
        const passport = docs.find((doc: DokumenItem) => doc.jenis === "paspor");
        if (passport?.endorsementFileUrl) {
          setPasporHasEndorsement(true);
          setEndorsementDoc({ id: passport.id, fileUrl: passport.endorsementFileUrl });
          if (passport.endorsementName) setEndorsementOcrResult({ namaLengkap: passport.endorsementName });
        }
        const initialOcr: Record<string, any> = {};
        const savedStatus: Record<string, boolean> = {};
        docs.forEach((d: any) => {
          let data = d.manualData || d.ocrData;
          if (data) {
            if (d.jenis === "paspor") {
              if (d.endorsementFileUrl) data = { ...data, namaLengkap: d.endorsementName ?? "" };
              if (!data.nik && member.nik) data = { ...data, nik: member.nik };
              if (!data.tempatLahir && member.tempatLahir) data = { ...data, tempatLahir: member.tempatLahir };
              if (!data.tanggalLahir && member.tanggalLahir) data = { ...data, tanggalLahir: member.tanggalLahir };
              if (!data.tempatTerbitPaspor && (data.kotaPaspor || data.tempatTerbit || data.tempatPenerbit)) {
                data = { ...data, tempatTerbitPaspor: data.tempatTerbitPaspor || data.kotaPaspor || data.tempatTerbit || data.tempatPenerbit };
              }
              if (!data.tanggalTerbitPaspor && (data.tanggalDikeluarkan || data.tglDikeluarkan || data.tanggalTerbit)) {
                data = { ...data, tanggalTerbitPaspor: data.tanggalTerbitPaspor || data.tanggalDikeluarkan || data.tglDikeluarkan || data.tanggalTerbit };
              }
              if (!data.tanggalKadaluarsa && (data.tanggalHabis || data.masaBerlaku)) {
                data = { ...data, tanggalKadaluarsa: data.tanggalKadaluarsa || data.tanggalHabis || data.masaBerlaku };
              }
            }
            initialOcr[d.jenis] = data;
          }
          if (d.manualData || d.dataStatus === "valid" || d.status === "verified") {
            savedStatus[d.jenis] = true;
          }
        });

        // Initialize baseline fields for paspor, ktp, kk, akta if not already populated from database
        if (!initialOcr["paspor"]) {
          initialOcr["paspor"] = {
            namaLengkap: passport?.endorsementFileUrl ? passport.endorsementName ?? "" : member.namaLengkap || "",
            nomorPaspor: member.nomorPaspor && member.nomorPaspor !== "-" ? member.nomorPaspor : "",
            tempatTerbitPaspor: member.tempatTerbitPaspor || member.tempatTerbit || member.kotaPaspor || "",
            tanggalTerbitPaspor: member.tanggalTerbitPaspor ? new Date(member.tanggalTerbitPaspor).toISOString().split("T")[0] : "",
            tanggalKadaluarsa: member.masaBerlakuPaspor ? new Date(member.masaBerlakuPaspor).toISOString().split("T")[0] : "",
            tempatLahir: member.tempatLahir || "",
            tanggalLahir: member.tanggalLahir ? new Date(member.tanggalLahir).toISOString().split("T")[0] : "",
            nik: member.nik && member.nik !== "-" ? member.nik : "",
          };
        }
        if (!initialOcr["ktp"]) {
          initialOcr["ktp"] = {
            namaLengkap: member.namaLengkap || "",
            nik: member.nik && member.nik !== "-" ? member.nik : "",
            statusPerkawinan: member.statusMenikah || "",
            tempatLahir: member.tempatLahir || "",
            tanggalLahir: member.tanggalLahir ? new Date(member.tanggalLahir).toISOString().split("T")[0] : "",
            provinsi: member.provinsi || "",
            kota: member.kota || "",
            kecamatan: member.kecamatan || "",
            kelurahan: member.kelurahan || "",
            alamatLengkap: member.alamat || "",
          };
        }
        if (!initialOcr["kk"]) {
          initialOcr["kk"] = {
            namaLengkap: member.namaLengkap || "",
            namaAyah: member.namaAyah && member.namaAyah !== "-" ? member.namaAyah : "",
            nik: member.nik && member.nik !== "-" ? member.nik : "",
          };
        }
        if (!initialOcr["buku_nikah"]) {
          initialOcr["buku_nikah"] = {
            namaAyah: member.namaAyah && member.namaAyah !== "-" ? member.namaAyah : "",
            namaSuami: member.jenisKelamin === "L" ? member.namaLengkap : "",
            namaIstri: member.jenisKelamin === "P" ? member.namaLengkap : "",
          };
        }
        if (!initialOcr["akta"]) {
          initialOcr["akta"] = {
            namaLengkap: member.namaLengkap || "",
            tempatLahir: member.tempatLahir || "",
            tanggalLahir: member.tanggalLahir ? new Date(member.tanggalLahir).toISOString().split("T")[0] : "",
            namaAyah: member.namaAyah && member.namaAyah !== "-" ? member.namaAyah : "",
          };
        }

        setOcrResults(initialOcr);
        setSavedOcrDocs(savedStatus);
      }
    } catch { /* graceful */ }
  }

  async function handleSearchJamaah(overrideQuery?: string) {
    let q = (overrideQuery || currentFullCode || searchSeq || uploadSearchId).trim();
    if (!q) return;

    // If only sequence digits were typed (e.g. "3" or "0003")
    if (/^\d+$/.test(q)) {
      const padded = q.length <= 4 ? q.padStart(4, "0") : q.padStart(5, "0");
      q = `GRP-${searchYear}-${padded}`;
    }

    setUploadSearching(true);
    setUploadError("");
    selectedUploadJamaahId.current = undefined;
    setSelectedJamaah(null);
    setFoundMembers([]);
    setUploadDocuments([]);
    setUploadPreviews({});
    setOcrResults({});
    setSavedOcrDocs({});
    setEditingOcrDocs({});
    setActiveDocType("paspor");

    try {
      let res = await fetch(`/api/jamaah?search=${encodeURIComponent(q)}&limit=50`);
      if (!res.ok) throw new Error("Gagal mencari data jamaah");
      
      let json = await res.json();
      let jamaahList = json.data ?? [];

      // Alternate padding if GRP code (e.g. 5-digit vs 4-digit)
      if (jamaahList.length === 0 && q.toUpperCase().startsWith("GRP-")) {
        const parts = q.split("-");
        if (parts.length >= 3 && parts[1] && parts[2]) {
          const yr = parts[1];
          const rawNum = parts[2].replace(/\D/g, "");
          const alt4 = `GRP-${yr}-${rawNum.padStart(4, "0")}`;
          const alt5 = `GRP-${yr}-${rawNum.padStart(5, "0")}`;
          const altQuery = q.toUpperCase() === alt4.toUpperCase() ? alt5 : alt4;
          const altRes = await fetch(`/api/jamaah?search=${encodeURIComponent(altQuery)}&limit=50`);
          if (altRes.ok) {
            const altJson = await altRes.json();
            if (altJson.data && altJson.data.length > 0) {
              jamaahList = altJson.data;
              setSearchYear(yr);
              const altSeq = altQuery.split("-")[2];
              if (altSeq) setSearchSeq(altSeq);
            }
          }
        }
      }

      // Fallback search without trailing member suffix
      if (jamaahList.length === 0) {
        const cleanQ = q.replace(/-\d+$/, "");
        if (cleanQ !== q) {
          const fallbackRes = await fetch(`/api/jamaah?search=${encodeURIComponent(cleanQ)}&limit=50`);
          if (fallbackRes.ok) {
            const fbJson = await fallbackRes.json();
            jamaahList = fbJson.data ?? [];
          }
        }
      }
      
      if (jamaahList.length === 0) {
        setUploadError(`Jamaah atau grup tidak ditemukan dengan kata kunci "${q}"`);
        return;
      }

      // Sort matched members chronologically by registrationId / nomorPeserta (1: Ketua, 2: Istri, 3: Anak)
      const sortedMatches = [...jamaahList].sort((a: any, b: any) => {
        const numA = parseInt((a.nomorPeserta || a.registrationId || "0").replace(/\D/g, ""), 10) || 0;
        const numB = parseInt((b.nomorPeserta || b.registrationId || "0").replace(/\D/g, ""), 10) || 0;
        if (numA !== numB) return numA - numB;
        return (a.registrationId || "").localeCompare(b.registrationId || "");
      });

      setFoundMembers(sortedMatches);

      // Sync year and sequence if found
      const firstMember = sortedMatches[0];
      const foundRegId = firstMember.group?.kodeRegistrasi || firstMember.registrationId || "";
      if (foundRegId.toUpperCase().startsWith("GRP-")) {
        const p = foundRegId.split("-");
        if (p[1]) setSearchYear(p[1]);
        if (p[2]) setSearchSeq(p[2].replace(/\D/g, ""));
      }

      // Automatically select the first member (Ketua)
      await selectJamaahMember(firstMember);
    } catch (err) {
      setUploadError((err as Error).message);
    } finally {
      setUploadSearching(false);
    }
  }

  // Handle deep-link navigation (e.g. from /admin/jamaah/histori-paket)
  useEffect(() => {
    const tabParam = searchParams.get("tab");
    const kodeParam = searchParams.get("kodeRegistrasi") || searchParams.get("search") || searchParams.get("grp");

    if (tabParam === "upload" || kodeParam) {
      setActiveTab("upload");
    } else if (tabParam === "arsip" || tabParam === "review" || tabParam === "rekap") {
      if (tabParam === "arsip" || tabParam === "rekap") setLastMatrixTab(tabParam);
      setActiveTab(tabParam);
    }

    if (kodeParam) {
      const cleanKode = kodeParam.trim();
      setUploadSearchId(cleanKode);
      if (cleanKode.toUpperCase().startsWith("GRP-")) {
        const p = cleanKode.split("-");
        if (p[1]) setSearchYear(p[1]);
        if (p[2]) setSearchSeq(p[2].replace(/\D/g, ""));
      }
      handleSearchJamaah(cleanKode);
    }
  }, [searchParams]);

  function handleClearJamaah() {
    selectedUploadJamaahId.current = undefined;
    setSelectedJamaah(null);
    setFoundMembers([]);
    setUploadDocuments([]);
    setUploadPreviews({});
    setOcrResults({});
    setSavedOcrDocs({});
    setEditingOcrDocs({});
    setSearchSeq("");
    setUploadSearchId("");
    setUploadError("");
    setActiveDocType("paspor");
    // Reset endorsement state
    setPasporHasEndorsement(null);
    setEndorsementPreview("");
    setEndorsementDoc(null);
    setEndorsementOcrResult(null);
  }

  function handleOcrFieldChange(jenis: string, fieldKey: string, val: string) {
    setOcrResults((prev) => ({
      ...prev,
      [jenis]: {
        ...(prev[jenis] ?? {}),
        [fieldKey]: val,
      },
    }));
  }

  async function handleSaveSingleOcr(jenis: string) {
    if (!selectedJamaah) return;
    const doc = uploadDocuments.find((d) => d.jenis === jenis);
    let ocrData = ocrResults[jenis];
    if (!ocrData) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/dokumen/review", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dokumenId: doc?.id,
          jamaahId: selectedJamaah.id,
          jenis,
          manualData: ocrData,
          dataStatus: "valid",
        }),
      });

      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.message || "Gagal menyimpan data ke manifest");
      }
      const saved = (await res.json()).data;
      if (saved?.manualData) {
        ocrData = saved.manualData;
        setOcrResults((prev) => ({ ...prev, [jenis]: saved.manualData }));
      }

      setSavedOcrDocs((prev) => ({ ...prev, [jenis]: true }));
      setEditingOcrDocs((prev) => ({ ...prev, [jenis]: false }));

      // Update store jamaah state & completion matrix
      if (storeJamaah) {
        const hasPassport = Boolean(
          (selectedJamaah.nomorPaspor && selectedJamaah.nomorPaspor !== "-") ||
          uploadDocuments.some((d: any) => d.jenis === "paspor" && (d.manualData?.namaLengkap || d.ocrData?.namaLengkap))
        );

        const updated = storeJamaah.map((j: any) => {
          if (j.id === selectedJamaah.id) {
            const existingDocs = j.dokumen ?? [];
            const docIndex = existingDocs.findIndex((d: any) => d.jenis === jenis);
            const newDocItem = {
              id: doc?.id || `${j.id}_${jenis}`,
              jamaahId: j.id,
              jenis,
              fileUrl: doc?.fileUrl || uploadPreviews[jenis],
              manualData: ocrData,
              status: "verified",
              dataStatus: "valid",
              uploadedAt: new Date().toISOString(),
            };
            const updatedDocs = docIndex >= 0
              ? existingDocs.map((d: any, idx: number) => (idx === docIndex ? { ...d, ...newDocItem } : d))
              : [...existingDocs, newDocItem];

            const hasExistingName = Boolean(j.namaLengkap && j.namaLengkap !== "-");
            const hasExistingTempatLahir = Boolean(j.tempatLahir && j.tempatLahir !== "-");
            const hasExistingTanggalLahir = Boolean(j.tanggalLahir && j.tanggalLahir !== "-" && new Date(j.tanggalLahir).getFullYear() > 1970);
            const hasExistingNamaAyah = Boolean(j.namaAyah && j.namaAyah !== "-");

            const updateName = jenis === "akta" ? (!hasExistingName && ocrData.namaLengkap) : (ocrData.namaLengkap && (jenis === "paspor" || !hasPassport));
            const updateTempatLahir = jenis === "akta" ? (!hasExistingTempatLahir && ocrData.tempatLahir) : Boolean(ocrData.tempatLahir);
            const updateTanggalLahir = jenis === "akta" ? (!hasExistingTanggalLahir && ocrData.tanggalLahir) : Boolean(ocrData.tanggalLahir);
            const updateNamaAyah = jenis === "akta" ? (!hasExistingNamaAyah && ocrData.namaAyah) : Boolean(ocrData.namaAyah);

            return {
              ...j,
              dokumen: updatedDocs,
              ...(updateName ? { namaLengkap: ocrData.namaLengkap } : {}),
              ...(updateNamaAyah ? { namaAyah: ocrData.namaAyah } : {}),
              ...(ocrData.nik && jenis !== "akta" ? { nik: ocrData.nik } : {}),
              ...(ocrData.nomorPaspor ? { nomorPaspor: ocrData.nomorPaspor } : {}),
              ...(updateTanggalLahir ? { tanggalLahir: ocrData.tanggalLahir } : {}),
              ...(updateTempatLahir ? { tempatLahir: ocrData.tempatLahir } : {}),
              ...(ocrData.statusPerkawinan ? { statusMenikah: ocrData.statusPerkawinan.includes("BELUM") ? "Belum Menikah" : "Menikah" } : {}),
              ...(ocrData.provinsi ? { provinsi: ocrData.provinsi } : {}),
              ...(ocrData.kota || ocrData.kotaKabupaten ? { kota: ocrData.kota || ocrData.kotaKabupaten } : {}),
              ...(ocrData.kecamatan ? { kecamatan: ocrData.kecamatan } : {}),
              ...(ocrData.kelurahan ? { kelurahan: ocrData.kelurahan } : {}),
              ...(ocrData.alamatLengkap || ocrData.alamat ? { alamat: ocrData.alamatLengkap || ocrData.alamat } : {}),
            };
          }
          return j;
        });
        setStoreJamaah(updated);
        if (activeMatrixPackageId) {
          setCompletionMatrix(buildMatrixFromJamaah(updated, activeMatrixPackageId, groups));
        }
      }

      alert(`Data ${LABEL_DOKUMEN[jenis as DokumenJenis] ?? jenis} berhasil disimpan dan disinkronkan ke Manifest Jamaah!`);
    } catch (err) {
      console.error("Save single OCR error:", err);
      alert((err as Error).message || "Gagal menyimpan data");
    } finally {
      setSubmitting(false);
    }
  }

  function handleCancelEditOcr(jenis: string) {
    setEditingOcrDocs((prev) => ({ ...prev, [jenis]: false }));
    const doc = uploadDocuments.find((d) => d.jenis === jenis);
    if (doc?.manualData || doc?.ocrData) {
      setOcrResults((prev) => ({
        ...prev,
        [jenis]: doc.manualData || doc.ocrData,
      }));
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>, jenis: string) {
    const file = e.target.files?.[0];
    if (!file) return;

    setActiveDocType(jenis as DokumenJenis);

    // Otomatisasi Pas Foto Background Putih & Auto Crop 3x4 (<= 200 KB)
    if (jenis === "pas_foto") {
      try {
        const cleanName = (selectedJamaah?.namaLengkap || "Jamaah").replace(/[/\\?%*:|"<>]/g, "_").trim();
        const processed = await autoProcessPasFoto(file, {
          aspectRatio: "3x4",
          targetBg: "white",
          maxBytes: 200 * 1024,
          fileName: `Pas_Foto_${cleanName}_3x4.jpg`,
        });
        setUploadPreviews((prev) => ({ ...prev, [jenis]: processed.dataUrl }));
        await uploadFile(processed.file, jenis);
        return;
      } catch (err) {
        console.warn("Auto-process pas foto failed, falling back to original:", err);
      }
    }

    // Create preview URL
    const previewUrl = URL.createObjectURL(file);
    setUploadPreviews((prev) => ({ ...prev, [jenis]: previewUrl }));

    // Upload file
    uploadFile(file, jenis);
  }

  async function uploadFile(file: File, jenis: string) {
    if (!selectedJamaah || deletingDocument) return;
    setUploading(true);

    try {
      // Kompres dokumen <= 200 KB jika file asli > 200 KB
      const fileToUpload = await compressOcrDocument(file, 200 * 1024);

      const formData = new FormData();
      formData.append("file", fileToUpload);
      formData.append("jamaahId", selectedJamaah.id);
      formData.append("jenisDokumen", jenis);

      const res = await fetch("/api/dokumen/upload", {
        method: "POST",
        body: formData,
      });

      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.message || "Gagal mengupload file");
      }

      // Update documents list in upload tab
      const uploadedDoc = json.data.dokumen;
      const finalFileUrl = json.data.fileUrl ?? uploadedDoc?.fileUrl ?? "";
      const docId = uploadedDoc?.id ?? `${selectedJamaah.id}_${jenis}`;

      setUploadDocuments((prev) => {
        const existing = prev.find((d) => d.jenis === jenis);
        if (existing) {
          return prev.map((d) => (d.jenis === jenis ? { ...d, ...uploadedDoc, fileUrl: finalFileUrl, status: "verified", dataStatus: "valid" } : d));
        } else {
          return [...prev, { ...(uploadedDoc || {}), id: docId, jenis, fileUrl: finalFileUrl, status: "verified", dataStatus: "valid" }];
        }
      });

      // Spontaneous sync: Update storeJamaah and completion matrix immediately
      if (storeJamaah) {
        const updated = storeJamaah.map((j: any) => {
          if (j.id === selectedJamaah.id) {
            const existingDocs = j.dokumen ?? [];
            const docIndex = existingDocs.findIndex((d: any) => d.jenis === jenis);
            const newDocItem = {
              id: docId,
              jamaahId: j.id,
              jenis,
              fileUrl: finalFileUrl,
              status: "verified",
              dataStatus: "valid",
              uploadedAt: new Date().toISOString(),
            };
            const updatedDocs = docIndex >= 0
              ? existingDocs.map((d: any, idx: number) => (idx === docIndex ? { ...d, ...newDocItem } : d))
              : [...existingDocs, newDocItem];
            return {
              ...j,
              dokumen: updatedDocs,
            };
          }
          return j;
        });
        setStoreJamaah(updated);
        if (activeMatrixPackageId) {
          setCompletionMatrix(buildMatrixFromJamaah(updated, activeMatrixPackageId, groups));
        }
      }

      // ── Auto-OCR setelah upload berhasil ──────────────────
      // Trigger ekstraksi otomatis tanpa harus klik tombol
      if (finalFileUrl && docId) {
        // Jalankan OCR di background tanpa block UI upload
        // Jika endorsement mode: gunakan prompt tanpa nama untuk hal.1
        const ocrMode = (jenis === "paspor" && pasporHasEndorsement === true)
          ? "paspor_tanpa_nama"
          : undefined;
        handleExtractOcr(jenis, { fileUrl: finalFileUrl, id: docId }, ocrMode);
      }
    } catch (err) {
      console.error("Upload error:", err);
      alert(`Gagal mengupload file: ${(err as Error).message}`);
    } finally {
      setUploading(false);
    }
  }

  /**
   * Ekstrak data OCR untuk dokumen tertentu.
   * @param jenis       - Jenis dokumen
   * @param overrideDoc - Opsional: pass dokumen langsung (digunakan saat auto-OCR setelah upload)
   * @param mode        - Opsional: OCR mode khusus (misal paspor_tanpa_nama)
   */
  async function handleExtractOcr(
    jenis: string,
    overrideDoc?: { id: string; fileUrl: string },
    mode?: string,
  ) {
    const doc = overrideDoc ?? uploadDocuments.find((d) => d.jenis === jenis);
    if (!doc?.fileUrl) return;

    setExtractingOcr(jenis);
    try {
      const res = await fetch("/api/dokumen/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dokumenId: doc.id,
          fileUrl: doc.fileUrl,
          jenis,
          mode: mode ?? (jenis === "paspor" && pasporHasEndorsement ? "paspor_tanpa_nama" : undefined),
          forceFresh: !overrideDoc, // User manual click "Ekstrak Ulang" always forces fresh OCR
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Gagal mengekstrak data");

      // Jika mode endorsement halaman 1 — simpan di ocrResults[jenis] tanpa nama
      // Nama akan digabung dari endorsementOcrResult saat submit
      setOcrResults((prev) => ({
        ...prev,
        [jenis]: jenis === "paspor" && pasporHasEndorsement && !json.data.namaLengkap
          ? { ...json.data, namaLengkap: prev.paspor?.namaLengkap ?? "" }
          : json.data,
      }));

      // Spontaneously sync OCR results to storeJamaah & completion matrix
      if (storeJamaah && selectedJamaah) {
        const hasPassport = Boolean(
          (selectedJamaah.nomorPaspor && selectedJamaah.nomorPaspor !== "-") ||
          uploadDocuments.some((d: any) => d.jenis === "paspor" && (d.manualData?.namaLengkap || d.ocrData?.namaLengkap))
        );

        const updated = storeJamaah.map((j: any) => {
          if (j.id === selectedJamaah.id) {
            const existingDocs = j.dokumen ?? [];
            const docIndex = existingDocs.findIndex((d: any) => d.jenis === jenis);
            const newDocItem = {
              id: doc.id,
              jamaahId: j.id,
              jenis,
              fileUrl: doc.fileUrl,
              ocrData: json.data,
              status: "verified",
              dataStatus: "valid",
              uploadedAt: new Date().toISOString(),
            };
            const updatedDocs = docIndex >= 0
              ? existingDocs.map((d: any, idx: number) => (idx === docIndex ? { ...d, ...newDocItem } : d))
              : [...existingDocs, newDocItem];
            return {
              ...j,
              dokumen: updatedDocs,
              ...(json.data.namaLengkap && (jenis === "paspor" || !hasPassport) ? { namaLengkap: json.data.namaLengkap } : {}),
              ...(json.data.nik ? { nik: json.data.nik } : {}),
              ...(json.data.nomorPaspor ? { nomorPaspor: json.data.nomorPaspor } : {}),
              ...(json.data.tanggalLahir ? { tanggalLahir: json.data.tanggalLahir } : {}),
              ...(json.data.tempatLahir ? { tempatLahir: json.data.tempatLahir } : {}),
            };
          }
          return j;
        });
        setStoreJamaah(updated);
        if (activeMatrixPackageId) {
          setCompletionMatrix(buildMatrixFromJamaah(updated, activeMatrixPackageId, groups));
        }
      }
    } catch (err) {
      console.error("OCR error:", err);
      // Tidak alert saat auto-OCR, hanya log — user bisa klik manual jika gagal
      if (!overrideDoc) {
        alert(`Gagal mengekstrak data: ${(err as Error).message}`);
      }
    } finally {
      setExtractingOcr(null);
    }
  }

  /**
   * Upload halaman kedua paspor endorsement nama.
   * File diupload menggunakan endpoint yang sama, kemudian OCR dijalankan
   * dengan mode paspor_endorsement_nama untuk mengambil hanya namaLengkap.
   */
  async function uploadEndorsementFile(file: File) {
    if (!selectedJamaah || deletingDocument) return;

    const previewUrl = URL.createObjectURL(file);
    setEndorsementPreview(previewUrl);
    setUploadingEndorsement(true);

    try {
      // Kompres dokumen <= 200 KB jika file asli > 200 KB
      const fileToUpload = await compressOcrDocument(file, 200 * 1024);

      const formData = new FormData();
      formData.append("file", fileToUpload);
      formData.append("jamaahId", selectedJamaah.id);
      formData.append("jenisDokumen", "paspor");
      formData.append("passportPage", "endorsement");

      const res = await fetch("/api/dokumen/upload", {
        method: "POST",
        body: formData,
      });

      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.message || "Gagal mengupload halaman endorsement");

      const uploadedDoc = json.data.dokumen ?? { id: json.data.id, fileUrl: json.data.fileUrl };
      const fileUrl: string = json.data.fileUrl ?? uploadedDoc?.fileUrl ?? "";
      const dokumenId: string = uploadedDoc?.id ?? "";

      setEndorsementDoc({ id: dokumenId, fileUrl });
      setEndorsementOcrResult(null);
      setOcrResults((prev) => ({ ...prev, paspor: { ...prev.paspor, namaLengkap: "" } }));
      if (json.data.dokumen) {
        setUploadDocuments((prev) => [
          ...prev.filter((doc) => doc.jenis !== "paspor"),
          json.data.dokumen,
        ]);
      }

      // Auto-OCR halaman endorsement — hanya ekstrak nama
      if (fileUrl && dokumenId) {
        await handleExtractEndorsementOcr({ id: dokumenId, fileUrl });
      }
    } catch (err) {
      console.error("Endorsement upload error:", err);
      alert(`Gagal mengupload halaman endorsement: ${(err as Error).message}`);
    } finally {
      setUploadingEndorsement(false);
    }
  }

  async function handleEndorsementFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadEndorsementFile(file);
  }

  /**
   * Universal Drop Handler for single document cards and preview container.
   * Supports files from File Explorer, WhatsApp Web/Desktop drag, and web tabs.
   */
  async function handleDropOnDoc(e: React.DragEvent, jenis: string, isEndorsement: boolean = false) {
    e.preventDefault();
    e.stopPropagation();
    setDragOverDocType(null);

    const files = await extractFilesFromEvent(e);
    const file = files[0];
    if (!file) return;

    setActiveDocType(jenis as DokumenJenis);

    if (isEndorsement) {
      setPasporPageTab("hal2");
      await uploadEndorsementFile(file);
    } else {
      if (jenis === "pas_foto") {
        try {
          const cleanName = (selectedJamaah?.namaLengkap || "Jamaah").replace(/[/\\?%*:|"<>]/g, "_").trim();
          const processed = await autoProcessPasFoto(file, {
            aspectRatio: "3x4",
            targetBg: "white",
            maxBytes: 200 * 1024,
            fileName: `Pas_Foto_${cleanName}_3x4.jpg`,
          });
          setUploadPreviews((prev) => ({ ...prev, [jenis]: processed.dataUrl }));
          await uploadFile(processed.file, jenis);
          return;
        } catch (err) {
          console.warn("Auto-process pas foto failed on drop, falling back:", err);
        }
      }

      const previewUrl = URL.createObjectURL(file);
      setUploadPreviews((prev) => ({ ...prev, [jenis]: previewUrl }));
      await uploadFile(file, jenis);
    }
  }

  // Universal clipboard paste (Ctrl+V) listener (e.g. from WhatsApp or Screenshot)
  useEffect(() => {
    if (!selectedJamaah) return;

    const handlePaste = async (e: ClipboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA")) {
        return;
      }

      const files = await extractFilesFromEvent(e);
      const file = files[0];
      if (file && activeDocType) {
        e.preventDefault();
        if (activeDocType === "paspor" && pasporHasEndorsement === true && pasporPageTab === "hal2") {
          await uploadEndorsementFile(file);
        } else {
          if (activeDocType === "pas_foto") {
            try {
              const cleanName = (selectedJamaah?.namaLengkap || "Jamaah").replace(/[/\\?%*:|"<>]/g, "_").trim();
              const processed = await autoProcessPasFoto(file, {
                aspectRatio: "3x4",
                targetBg: "white",
                maxBytes: 200 * 1024,
                fileName: `Pas_Foto_${cleanName}_3x4.jpg`,
              });
              setUploadPreviews((prev) => ({ ...prev, [activeDocType]: processed.dataUrl }));
              await uploadFile(processed.file, activeDocType);
              return;
            } catch (err) {
              console.warn("Auto-process pas foto failed on paste, falling back:", err);
            }
          }

          const previewUrl = URL.createObjectURL(file);
          setUploadPreviews((prev) => ({ ...prev, [activeDocType]: previewUrl }));
          await uploadFile(file, activeDocType);
        }
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [selectedJamaah, activeDocType, pasporHasEndorsement, pasporPageTab]);

  /**
   * OCR khusus halaman endorsement nama (halaman 2).
   * Menggunakan mode paspor_endorsement_nama → ekstrak hanya namaLengkap.
   */
  async function handleExtractEndorsementOcr(overrideDoc?: { id: string; fileUrl: string }) {
    const doc = overrideDoc ?? endorsementDoc;
    if (!doc?.fileUrl) return;

    setExtractingEndorsement(true);
    try {
      const res = await fetch("/api/dokumen/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dokumenId: doc.id,
          fileUrl: doc.fileUrl,
          jenis: "paspor",
          mode: "paspor_endorsement_nama",
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Gagal mengekstrak nama endorsement");

      setEndorsementOcrResult(json.data);
      setUploadDocuments((prev) => prev.map((item) => item.id === doc.id
        ? { ...item, endorsementName: json.data.namaLengkap }
        : item));

      // Gabungkan nama dari endorsement ke ocrResults paspor
      setOcrResults((prev) => ({
        ...prev,
        paspor: {
          ...(prev.paspor ?? {}),
          namaLengkap: json.data?.namaLengkap ?? prev.paspor?.namaLengkap ?? "",
        },
      }));
    } catch (err) {
      console.error("Endorsement OCR error:", err);
      alert(`Gagal mengekstrak nama endorsement: ${(err as Error).message}`);
    } finally {
      setExtractingEndorsement(false);
    }
  }

  async function handleSubmitOcrResults() {
    if (!selectedJamaah || Object.keys(ocrResults).length === 0) return;
    setSubmitting(true);

    try {
      // Submit each OCR result
      for (const [jenis, ocrData] of Object.entries(ocrResults)) {
        const doc = uploadDocuments.find((d) => d.jenis === jenis);
        if (!doc) continue;

        await fetch("/api/dokumen/review", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            dokumenId: doc.id,
            manualData: ocrData,
            dataStatus: "valid",
          }),
        });
      }

      alert("Data berhasil disimpan ke manifest jamaah");
      handleClearJamaah();
    } catch (err) {
      console.error("Submit error:", err);
      alert("Gagal menyimpan data");
    } finally {
      setSubmitting(false);
    }
  }

  // --- Document Actions ---
  async function handleDeleteUpload(jenis: DokumenJenis) {
    if (!canRemoveUpload || !selectedJamaah || deletingDocument) return;
    const jamaahId = selectedJamaah.id;
    const doc = uploadDocuments.find((item) => item.jenis === jenis);
    if (!window.confirm(`Hapus ${LABEL_DOKUMEN[jenis]} untuk ${selectedJamaah.namaLengkap}? File yang terhubung akan dipindahkan ke Sampah Google Drive.`)) return;

    setDeletingDocument(true);
    try {
      if (doc) {
        const query = doc.uploadedAt ? `?uploadedAt=${encodeURIComponent(doc.uploadedAt)}` : "";
        const res = await fetch(`/api/dokumen/${encodeURIComponent(doc.id)}${query}`, { method: "DELETE" });
        if (!res.ok && res.status !== 404) {
          const json = await res.json().catch(() => ({}));
          throw new Error(json.message || "Gagal menghapus dokumen");
        }
      }

      if (selectedUploadJamaahId.current === jamaahId) {
        setUploadDocuments((prev) => prev.filter((item) => item.jenis !== jenis));
        setUploadPreviews(({ [jenis]: removed, ...rest }) => {
          if (removed?.startsWith("blob:")) URL.revokeObjectURL(removed);
          return rest;
        });
        setOcrResults(({ [jenis]: _removed, ...rest }) => rest);
        setSavedOcrDocs((prev) => ({ ...prev, [jenis]: false }));
        setEditingOcrDocs((prev) => ({ ...prev, [jenis]: false }));
        if (jenis === "paspor") {
          setEndorsementDoc(null);
          setEndorsementPreview("");
          setEndorsementOcrResult(null);
          setPasporHasEndorsement(null);
          setPasporPageTab("hal1");
        }
      }

      const latestJamaah = useOperationalStore.getState().jamaahList;
      const updated = latestJamaah.map((member) => member.id === jamaahId
        ? { ...member, dokumen: member.dokumen?.filter((item) => item.jenis !== jenis) }
        : member);
      setStoreJamaah(updated);
      if (activeMatrixPackageId) setCompletionMatrix(buildMatrixFromJamaah(updated, activeMatrixPackageId, groups));
    } catch (error) {
      alert((error as Error).message);
    } finally {
      setDeletingDocument(false);
    }
  }

  async function handleApprove() {
    if (!selectedReview) return;
    setUpdating(true);
    try {
      await fetch(`/api/dokumen/${selectedReview.dokumen.id}/status`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "verified" }),
      });
    } catch { /* graceful */ }
    setUpdating(false);
    setSelectedReview(null);
    loadReviewQueue(reviewFilter);
  }

  async function handleRevisi() {
    if (!selectedReview) return;
    const note = revisiNote.trim() || "Perlu revisi dokumen";
    setUpdating(true);
    try {
      await fetch(`/api/dokumen/${selectedReview.dokumen.id}/status`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "revisi", catatan: note }),
      });
    } catch { /* graceful */ }
    setUpdating(false);
    setSelectedReview(null);
    loadReviewQueue(reviewFilter);
  }

  async function handleTolak() {
    if (!selectedReview) return;
    setUpdating(true);
    try {
      await fetch(`/api/dokumen/${selectedReview.dokumen.id}/status`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "rejected" }),
      });
    } catch { /* graceful */ }
    setUpdating(false);
    setSelectedReview(null);
    loadReviewQueue(reviewFilter);
  }

  async function handleGoToUpload(row: any) {
    setUploadSearching(true);
    setUploadError("");
    selectedUploadJamaahId.current = undefined;
    setSelectedJamaah(null);
    setFoundMembers([]);
    setUploadPreviews({});
    setOcrResults({});

    try {
      const res = await fetch(`/api/jamaah?groupId=${row.groupId}&limit=50`);
      if (!res.ok) throw new Error("Gagal mencari data jamaah");

      const json = await res.json();
      const jamaahList = json.data ?? [];

      if (jamaahList.length === 0) {
        setUploadError("Jamaah tidak ditemukan");
        return;
      }

      const sortedMatches = [...jamaahList].sort((a: any, b: any) => {
        const numA = parseInt((a.nomorPeserta || a.registrationId || "0").replace(/\D/g, ""), 10) || 0;
        const numB = parseInt((b.nomorPeserta || b.registrationId || "0").replace(/\D/g, ""), 10) || 0;
        if (numA !== numB) return numA - numB;
        return (a.registrationId || "").localeCompare(b.registrationId || "");
      });

      setFoundMembers(sortedMatches);
      const targetMember = sortedMatches.find((m: any) => m.id === row.jamaahId) || sortedMatches[0];
      await selectJamaahMember(targetMember);
      
      setActiveTab("upload");
      setUploadSearchId(row.nomorPeserta || row.kodeRegistrasi);
    } catch (err) {
      setUploadError((err as Error).message);
    } finally {
      setUploadSearching(false);
    }
  }

  // --- Render ---
  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Dokumen Jamaah</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Monitoring & review kelengkapan dokumen seluruh jamaah
          </p>
        </div>
        {loading && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/40 px-3 py-1.5 rounded-lg border border-border/40">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            <span>Sinkronisasi data paket...</span>
          </div>
        )}
      </div>

      {/* Tabs */}
      <Tabs
        tabs={[
          { value: "rekap", label: "Rekap Dokumen" },
          { value: "arsip", label: "Arsip Dokumen", count: packagePartition.archive.length },
          { value: "review", label: "Review Dokumen", count: reviewCounts.semua },
          { value: "upload", label: "Upload Dokumen" },
        ]}
        activeTab={activeTab}
        onTabChange={(val) => {
          if (val === "rekap" || val === "arsip") {
            setLastMatrixTab(val);
          }
          setActiveTab(val);
        }}
      >
        {() => (
          <>
            {/* ================================================================ */}
            {/* TAB: REKAP DOKUMEN & ARSIP DOKUMEN                               */}
            {/* ================================================================ */}
            {(activeTab === "rekap" || activeTab === "arsip") && (
              <div className="space-y-4">
                {activeTab === "arsip" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mr-1">
                        <Archive className="h-3.5 w-3.5" />
                        Status Paket:
                      </span>
                      {(
                        [
                          { value: "all", label: "Semua Arsip", count: packagePartition.archive.length },
                          { value: "in_progress", label: "Sedang Berangkat", count: packagePartition.inProgress.length },
                          { value: "returned", label: "Sudah Pulang", count: packagePartition.returned.length },
                        ] as const
                      ).map((pill) => (
                        <Button
                          key={pill.value}
                          size="sm"
                          variant={archiveLifecycleFilter === pill.value ? "default" : "outline"}
                          className="h-7 text-xs"
                          onClick={() => setArchiveLifecycleFilter(pill.value)}
                        >
                          {pill.label}
                          <span className="ml-1 text-[10px] opacity-75">({pill.count})</span>
                        </Button>
                      ))}
                    </div>
                    {activeMatrixPackage && (() => {
                      const archiveStatus = getArchivePackageStatus(activeMatrixPackage);
                      return (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Badge variant={archiveStatus.status === "in_progress" ? "info" : "muted"} size="sm">
                            {archiveStatus.label}
                          </Badge>
                          <span>
                            {activeMatrixPackage.tanggalBerangkat ? formatDateShort(activeMatrixPackage.tanggalBerangkat) : "-"}
                            {" - "}
                            {activeMatrixPackage.tanggalPulang ? formatDateShort(activeMatrixPackage.tanggalPulang) : "-"}
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Package filter + actions */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="w-80 sm:w-96">
                    <SearchableSelect
                      options={activeTab === "arsip" ? archivePackageOptions : packageOptions}
                      placeholder={activeTab === "arsip" ? "Pilih Paket Arsip / Berangkat" : "Pilih Paket Keberangkatan"}
                      searchPlaceholder="Cari nama paket, kode, tanggal..."
                      value={activeMatrixPackageId}
                      onChange={(val) => {
                        if (activeTab === "arsip") {
                          setSelectedArchivePackage(val);
                        } else {
                          setSelectedPackage(val);
                        }
                      }}
                      size="sm"
                    />
                  </div>
                  <div className="w-40">
                    <Select
                      options={[
                        { value: "", label: "Semua Status" },
                        { value: "lengkap", label: "Lengkap" },
                        { value: "belum_lengkap", label: "Belum Lengkap" },
                      ]}
                      placeholder="Semua Status"
                      value={activeStatusFilter}
                      onChange={(e) => {
                        if (activeTab === "arsip") {
                          setArchiveStatusFilter(e.target.value);
                        } else {
                          setStatusFilter(e.target.value);
                        }
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 ml-auto">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!activeMatrixPackageId || zipLoading === "semua"}
                      onClick={() => handleZipDownload()}
                    >
                      <Download className="mr-1 h-3.5 w-3.5" />
                      {zipLoading === "semua" ? "..." : "Download Semua"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!activeMatrixPackageId || zipLoading === "paspor"}
                      onClick={() => handleZipDownload("paspor")}
                    >
                      <Download className="mr-1 h-3.5 w-3.5" />
                      {zipLoading === "paspor" ? "..." : "Download Semua Paspor"}
                    </Button>
                    <Button
                      size="sm"
                      variant="default"
                      disabled={reminderCount === 0}
                      onClick={() => setShowReminderModal(true)}
                    >
                      <Send className="mr-1 h-3.5 w-3.5" />
                      Kirim Reminder
                    </Button>
                  </div>
                </div>

                {/* Summary cards */}
                <div className="grid grid-cols-3 gap-4">
                  <Card>
                    <CardContent className="pt-4 pb-4">
                      <div className="flex items-center gap-3">
                        <Users className="h-5 w-5 text-muted-foreground" />
                        <div>
                          <p className="text-2xl font-bold">{matrixStats.total}</p>
                          <p className="text-xs text-muted-foreground">Total Jamaah</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-4 pb-4">
                      <div className="flex items-center gap-3">
                        <CheckCircle className="h-5 w-5 text-success" />
                        <div>
                          <p className="text-2xl font-bold text-success">{matrixStats.lengkap}</p>
                          <p className="text-xs text-muted-foreground">Dokumen Lengkap</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-4 pb-4">
                      <div className="flex items-center gap-3">
                        <AlertTriangle className="h-5 w-5 text-warning" />
                        <div>
                          <p className="text-2xl font-bold text-warning">{matrixStats.belum}</p>
                          <p className="text-xs text-muted-foreground">Belum Lengkap</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Completion Matrix Table */}
                <Card>
                  <CardContent className="p-0">
                    {matrixLoading ? (
                      <div className="flex items-center justify-center py-20">
                        <RefreshCw className="h-5 w-5 animate-spin text-muted-foreground" />
                        <span className="ml-2 text-sm text-muted-foreground">Memuat data...</span>
                      </div>
                    ) : (activeTab === "arsip" ? archivePackageOptions : packageOptions).length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                        <FileText className="h-10 w-10 mb-2" />
                        <p className="text-sm">
                          {activeTab === "arsip"
                            ? "Belum ada paket yang sedang berangkat atau sudah pulang"
                            : "Belum ada paket akan berangkat"}
                        </p>
                      </div>
                    ) : filteredMatrix.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                        <FileText className="h-10 w-10 mb-2" />
                        <p className="text-sm">Tidak ada data jamaah untuk paket ini</p>
                      </div>
                    ) : (
                      <div className="relative w-full overflow-x-auto">
                        <table className="w-full caption-bottom text-sm dense-table">
                          <thead>
                            <tr className="border-b">
                              <th className="h-10 px-3 text-left font-medium text-muted-foreground text-xs">Nama Jamaah</th>
                              <th className="h-10 px-3 text-left font-medium text-muted-foreground text-xs">ID Reg Group</th>
                              {ALL_DOC_JENIS.map((jenis) => (
                                <th key={jenis} className="h-10 px-2 text-center font-medium text-muted-foreground text-xs">
                                  {LABEL_DOKUMEN[jenis] ?? jenis}
                                </th>
                              ))}
                              <th className="h-10 px-3 text-center font-medium text-muted-foreground text-xs">Completion</th>
                              <th className="h-10 px-3 text-center font-medium text-muted-foreground text-xs">Aksi</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredMatrix.map((row) => (
                              <tr key={row.jamaahId} className="border-b hover:bg-muted/50 transition-colors">
                                <td className="px-3 py-2.5">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <p className="text-xs font-semibold text-foreground">{row.namaLengkap}</p>
                                    {row.dynamicReq?.isSingleWordRequired && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                        1 Kata
                                      </span>
                                    )}
                                    {row.dynamicReq?.isDoubleUpgradeRequired && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                                        Double (2 Pax)
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 text-[10px] text-muted-foreground mt-0.5">
                                    {row.dynamicReq?.age !== null ? (
                                      row.dynamicReq?.isLansiaRequired ? (
                                        <span className="text-amber-600 dark:text-amber-400 font-medium">Usia: {row.dynamicReq.age} thn (Lansia)</span>
                                      ) : row.dynamicReq?.age < 17 ? (
                                        <span className="text-blue-600 dark:text-blue-400 font-medium">Usia: {row.dynamicReq.age} thn (Anak)</span>
                                      ) : (
                                        <span>Usia: {row.dynamicReq.age} thn</span>
                                      )
                                    ) : null}
                                    <span>• {row.groupName}</span>
                                  </div>
                                </td>
                                <td className="px-3 py-2.5">
                                  <span className="font-mono text-[10px] text-muted-foreground">{row.kodeRegistrasi}</span>
                                </td>
                                {ALL_DOC_JENIS.map((jenis) => {
                                  const doc = row.dokumen[jenis];
                                  const badge = getDocCellBadge(doc, jenis, row.dynamicReq);
                                  if (badge.isDash) {
                                    return (
                                      <td key={jenis} className="px-2 py-2.5 text-center">
                                        <span className="text-stone-300 dark:text-stone-700 font-bold select-none text-xs">—</span>
                                      </td>
                                    );
                                  }
                                  return (
                                    <td key={jenis} className="px-2 py-2.5 text-center">
                                      <span
                                        className={cn(
                                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium",
                                          badge.variant === "success" && "bg-success/10 text-success",
                                          badge.variant === "warning" && "bg-warning/10 text-warning",
                                          badge.variant === "destructive" && "bg-destructive/10 text-destructive",
                                          badge.variant === "info" && "bg-info/10 text-info",
                                          badge.variant === "muted" && "bg-muted text-muted-foreground"
                                        )}
                                      >
                                        <span className={cn("h-1.5 w-1.5 rounded-full", badge.dotClass)} />
                                        {badge.label}
                                      </span>
                                    </td>
                                  );
                                })}
                                <td className="px-3 py-2.5">
                                  <div className="flex flex-col gap-1 min-w-[110px]">
                                    <div className="flex items-center justify-between text-[10px]">
                                      <span className="font-semibold text-foreground">{row.completionPercentage}%</span>
                                      <span className="text-muted-foreground font-mono">({row.completeCount}/{row.totalCount})</span>
                                    </div>
                                    <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                                      <div
                                        className={cn(
                                          "h-full rounded-full transition-all",
                                          row.completionPercentage >= 100 ? "bg-success" : row.completionPercentage >= 50 ? "bg-warning" : "bg-destructive"
                                        )}
                                        style={{ width: `${row.completionPercentage}%` }}
                                      />
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 text-center">
                                  <div className="flex items-center justify-center gap-1.5 min-w-[200px]">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 text-[10px] font-bold gap-1 border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-850"
                                      onClick={() => handleGoToUpload(row)}
                                    >
                                      <Edit3 className="h-3.5 w-3.5" />
                                      Lengkapi Data
                                    </Button>

                                    {(() => {
                                      const { waUrl, tooltipText } = buildPicWaReminderUrl(row, completionMatrix);
                                      if (waUrl) {
                                        return (
                                          <a
                                            href={waUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            title={tooltipText}
                                            className="inline-flex items-center justify-center h-7 px-2.5 text-[10px] font-bold gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white transition-colors shadow-sm"
                                          >
                                            <Send className="h-3 w-3" />
                                            Reminder
                                          </a>
                                        );
                                      }
                                      return (
                                        <span title={tooltipText}>
                                          <Button
                                            size="sm"
                                            variant="outline"
                                            disabled
                                            className="h-7 text-[10px] font-bold gap-1 opacity-50 cursor-not-allowed"
                                          >
                                            <Send className="h-3 w-3" />
                                            Reminder
                                          </Button>
                                        </span>
                                      );
                                    })()}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}

            {/* ================================================================ */}
            {/* TAB: REVIEW DOKUMEN                                              */}
            {/* ================================================================ */}
            {activeTab === "review" && (
              <div className="space-y-4">
                {/* Filter pills */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative max-w-xs flex-1">
                    <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder="Cari jamaah atau jenis dokumen..."
                      className="pl-9 h-9 text-sm"
                      value={reviewSearch}
                      onChange={(e) => setReviewSearch(e.target.value)}
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[
                      { value: "", label: "Semua", count: reviewCounts.semua },
                      { value: "pending", label: "Pending", count: reviewCounts.pending },
                      { value: "ocr_failed", label: "OCR Gagal", count: reviewCounts.ocrFailed },
                      { value: "low_confidence", label: "Confidence Rendah", count: reviewCounts.lowConf },
                      { value: "revisi", label: "Perlu Revisi", count: reviewCounts.revisi },
                    ].map((pill) => (
                      <Button
                        key={pill.value}
                        size="sm"
                        variant={reviewFilter === pill.value ? "default" : "outline"}
                        className="h-7 text-xs"
                        onClick={() => setReviewFilter(pill.value)}
                      >
                        {pill.label}
                        {pill.count > 0 && (
                          <span className="ml-1 text-[10px] opacity-70">({pill.count})</span>
                        )}
                      </Button>
                    ))}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs ml-auto"
                    onClick={() => loadReviewQueue(reviewFilter)}
                    disabled={reviewLoading}
                  >
                    <RefreshCw className={cn("mr-1 h-3 w-3", reviewLoading && "animate-spin")} />
                    Refresh
                  </Button>
                </div>

                {/* Review Table */}
                <Card>
                  <CardContent className="p-0">
                    {reviewLoading ? (
                      <div className="flex items-center justify-center py-20">
                        <RefreshCw className="h-5 w-5 animate-spin text-muted-foreground" />
                        <span className="ml-2 text-sm text-muted-foreground">Memuat data...</span>
                      </div>
                    ) : filteredQueue.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                        <CheckCircle className="h-10 w-10 mb-2 text-success" />
                        <p className="text-sm">Tidak ada dokumen yang perlu ditinjau</p>
                        <p className="text-xs mt-1">Semua dokumen telah diverifikasi</p>
                      </div>
                    ) : (
                      <div className="relative w-full overflow-x-auto">
                        <table className="w-full caption-bottom text-sm dense-table">
                          <thead>
                            <tr className="border-b">
                              <th className="h-10 px-3 text-left font-medium text-muted-foreground text-xs">Jamaah</th>
                              <th className="h-10 px-3 text-left font-medium text-muted-foreground text-xs">Paket</th>
                              <th className="h-10 px-3 text-left font-medium text-muted-foreground text-xs">Jenis Dokumen</th>
                              <th className="h-10 px-3 text-center font-medium text-muted-foreground text-xs">Status</th>
                              <th className="h-10 px-3 text-center font-medium text-muted-foreground text-xs">OCR</th>
                              <th className="h-10 px-3 text-center font-medium text-muted-foreground text-xs">Confidence</th>
                              <th className="h-10 px-3 text-left font-medium text-muted-foreground text-xs">Validasi</th>
                              <th className="h-10 px-3 text-left font-medium text-muted-foreground text-xs">Upload</th>
                              <th className="h-10 px-3 text-center font-medium text-muted-foreground text-xs">Aksi</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredQueue.map((item) => {
                              const doc = item.dokumen;
                              const jamaah = item.jamaah;
                              const groupInfo = groups[jamaah.groupId];
                              const kbr = keberangkatanList.find((k) => k.id === groupInfo?.paketId);
                              const statusBadge = getDocumentStatusBadge(doc);
                              const ocrLabel = getOcrStatusLabel(doc);
                              const confVariant = getOcrConfidenceVariant(doc.ocrData?.confidence);
                              const priority = getValidationPriority(doc.jenis);
                              const canManualEdit = canEditManualData(doc.jenis, doc.dataStatus);

                              return (
                                <tr key={doc.id} className="border-b hover:bg-muted/50">
                                  <td className="px-3 py-2.5">
                                    <p className="text-xs font-medium">{jamaah.namaLengkap}</p>
                                    <p className="text-[10px] text-muted-foreground font-mono">{jamaah.nomorPeserta}</p>
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <span className="text-xs font-medium">
                                      {kbr?.namaPaket || (kbr as any)?.paketUmroh?.namaPaket || (kbr?.kode ? `[${kbr.kode}]` : "-")}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <span className="text-xs font-medium">{LABEL_DOKUMEN[doc.jenis] ?? doc.jenis}</span>
                                  </td>
                                  <td className="px-3 py-2.5 text-center">
                                    <span
                                      className={cn(
                                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium",
                                        statusBadge.dotClass.replace("bg-", "bg-") + "/10",
                                        statusBadge.dotClass === "bg-success" && "text-success",
                                        statusBadge.dotClass === "bg-warning" && "text-warning",
                                        statusBadge.dotClass === "bg-destructive" && "text-destructive",
                                        statusBadge.dotClass === "bg-info" && "text-info",
                                        !["bg-success", "bg-warning", "bg-destructive", "bg-info"].includes(statusBadge.dotClass) && "text-muted-foreground bg-muted"
                                      )}
                                    >
                                      <span className={cn("h-1.5 w-1.5 rounded-full", statusBadge.dotClass)} />
                                      {statusBadge.label}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2.5 text-center">
                                    <span className={cn(
                                      "text-[10px] font-medium",
                                      ocrLabel === "Berhasil" && "text-success",
                                      ocrLabel === "Confidence Rendah" && "text-warning",
                                      ocrLabel === "Gagal" && "text-destructive",
                                      ocrLabel === "Manual" && "text-info",
                                      !["Berhasil", "Confidence Rendah", "Gagal", "Manual"].includes(ocrLabel) && "text-muted-foreground"
                                    )}>
                                      {ocrLabel}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2.5 text-center">
                                    {doc.ocrData?.confidence ? (
                                      <Badge variant={confVariant} size="sm">
                                        {Math.round(doc.ocrData.confidence * 100)}%
                                      </Badge>
                                    ) : (
                                      <span className="text-[10px] text-muted-foreground">-</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <Badge variant={priority === "strict" ? "destructive" : "muted"} size="sm">
                                      {priority === "strict" ? "Strict" : "Flexible"}
                                    </Badge>
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <span className="text-[10px] text-muted-foreground">
                                      {doc.uploadedAt ? formatDateShort(doc.uploadedAt) : "-"}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2.5 text-center">
                                    <div className="flex items-center justify-center gap-1">
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 text-[10px]"
                                        onClick={() => setSelectedReview(item)}
                                      >
                                        <Eye className="mr-1 h-3 w-3" />
                                        Review
                                      </Button>
                                      {canManualEdit && (
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          className="h-7 text-[10px]"
                                          onClick={() => {
                                            setSelectedReview(item);
                                            setManualEditMode(true);
                                          }}
                                        >
                                          <Edit3 className="mr-1 h-3 w-3" />
                                          Edit
                                        </Button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}

            {/* ================================================================ */}
            {/* TAB: UPLOAD DOKUMEN                                              */}
            {/* ================================================================ */}
            {activeTab === "upload" && (
              <div className="space-y-4">
                {/* 1. SMART 4/5-DIGIT LOOKUP CONTROL (Sesuai Gambar 3) */}
                <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2 relative shadow-xs">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                      <Search className="h-4 w-4 text-amber-600" />
                      1. Cari &amp; Pilih Group Registrasi Jamaah (Dikunci 4 Digit)
                    </label>
                    {currentFullCode && (
                      <span className="font-mono text-[11px] font-extrabold bg-amber-200 text-amber-900 px-2 py-0.5 rounded">
                        Target: {currentFullCode}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Visual GRP Prefix */}
                    <span className="px-3 py-2 bg-[#cb6806] text-white font-mono font-bold rounded-lg shrink-0 text-sm shadow-xs">
                      GRP-
                    </span>

                    {/* Year Select Dropdown */}
                    <select
                      value={searchYear}
                      onChange={(e) => setSearchYear(e.target.value)}
                      className="px-2.5 py-2 bg-background border border-slate-300 dark:border-slate-700 font-mono font-bold rounded-lg text-sm shrink-0 cursor-pointer shadow-xs focus:ring-2 focus:ring-amber-500 focus:outline-none"
                    >
                      <option value="2026">2026</option>
                      <option value="2025">2025</option>
                      <option value="2027">2027</option>
                      <option value="2028">2028</option>
                    </select>

                    <span className="font-mono font-bold text-amber-800 dark:text-amber-200">-</span>

                    {/* 4-Digit Sequence Input */}
                    <div className="relative flex-1">
                      <input
                        type="text"
                        maxLength={5}
                        placeholder="0004"
                        value={searchSeq}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw.toUpperCase().includes("GRP-")) {
                            const m = raw.toUpperCase().match(/GRP-(\d{4})-(\d+)/);
                            if (m && m[1] && m[2]) {
                              setSearchYear(m[1]);
                              setSearchSeq(m[2]);
                              return;
                            }
                          }
                          const val = raw.replace(/\D/g, "").slice(0, 5);
                          setSearchSeq(val);
                        }}
                        onBlur={() => {
                          if (searchSeq.trim()) {
                            const clean = searchSeq.trim();
                            const padded = clean.length <= 4 ? clean.padStart(4, "0") : clean.padStart(5, "0");
                            setSearchSeq(padded);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleSearchJamaah();
                          }
                        }}
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono font-bold rounded-lg text-sm tracking-widest text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 focus:outline-none shadow-xs"
                      />
                    </div>

                    <Button
                      type="button"
                      onClick={() => handleSearchJamaah()}
                      disabled={uploadSearching || !searchSeq.trim()}
                      className="bg-[#e3a869] hover:bg-[#d69554] text-white font-bold px-5 py-2 rounded-lg shrink-0 shadow-xs cursor-pointer"
                    >
                      {uploadSearching ? (
                        <RefreshCw className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <Search className="mr-1.5 h-4 w-4" />
                      )}
                      {uploadSearching ? "Mencari..." : "Cari Group"}
                    </Button>
                  </div>

                  {uploadError && (
                    <div className="mt-2 rounded-md bg-destructive/10 p-2 text-sm text-destructive">
                      {uploadError}
                    </div>
                  )}
                </div>

                {/* Selected Jamaah Info & Rombongan Switcher */}
                {selectedJamaah && (
                  <Card>
                    <CardContent className="pt-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-lg font-bold text-stone-900 dark:text-white">{selectedJamaah.namaLengkap}</h3>
                            <span className="inline-block px-2 py-0.5 text-[10px] font-bold rounded bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                              {selectedJamaah.jenisKelamin === "P" ? "Perempuan" : "Laki-laki"}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            No. Peserta: <span className="font-mono font-semibold">{selectedJamaah.nomorPeserta}</span> | ID Registrasi: <span className="font-mono font-semibold">{selectedJamaah.registrationId}</span>
                          </p>
                        </div>
                        <Button variant="outline" size="sm" onClick={handleClearJamaah}>
                          Ganti Jamaah / Clear
                        </Button>
                      </div>

                      {/* Multi-member switcher for family/group */}
                      {foundMembers.length > 1 && (
                        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-stone-200 dark:border-stone-800">
                          <span className="text-xs font-bold text-stone-600 dark:text-stone-400 mr-1">Anggota Rombongan ({foundMembers.length} Pax):</span>
                          {foundMembers.map((m: any, idx: number) => {
                            const isCurrent = selectedJamaah.id === m.id;
                            return (
                              <Button
                                key={m.id}
                                type="button"
                                size="sm"
                                variant={isCurrent ? "default" : "outline"}
                                className={cn(
                                  "h-7 text-xs font-semibold rounded-lg transition-all",
                                  isCurrent ? "shadow-sm bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                                )}
                                onClick={() => selectJamaahMember(m)}
                              >
                                {idx + 1}. {m.namaLengkap} {idx === 0 ? "(Ketua)" : ""}
                              </Button>
                            );
                          })}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}

                {/* Document Upload & OCR Master-Detail Side-by-Side (2 Columns Main, 2 Sub-Columns Right) */}
                {selectedJamaah && (
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    {/* ── LEFT COLUMN (lg:col-span-4): Narrow Document List & Dropzones ── */}
                    <div className="lg:col-span-4 space-y-3">
                      <div className="flex items-center justify-between px-1">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-stone-600 dark:text-stone-400">
                          Daftar Dokumen ({ALL_DOC_JENIS.length})
</h4>
                        <span className="text-[11px] text-muted-foreground">Klik 👁️ / baris</span>
                      </div>

                      {ALL_DOC_JENIS.map((jenis) => {
                        const document = uploadDocuments.find((d) => d.jenis === jenis);
                        const isUploaded = Boolean(document?.fileUrl || document?.endorsementFileUrl || uploadPreviews[jenis]);
                        const isSelected = activeDocType === jenis;
                        const isSaved = savedOcrDocs[jenis];
                        const isDraggingOverThis = dragOverDocType === jenis;

                        return (
                          <div
                            key={jenis}
                            onClick={() => setActiveDocType(jenis)}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setDragOverDocType(jenis);
                            }}
                            onDragEnter={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setDragOverDocType(jenis);
                            }}
                            onDragLeave={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setDragOverDocType((prev) => (prev === jenis ? null : prev));
                            }}
                            onDrop={(e) => handleDropOnDoc(e, jenis)}
                            className={cn(
                              "p-2.5 rounded-xl border transition-all cursor-pointer space-y-2 relative overflow-hidden",
                              isDraggingOverThis
                                ? "border-primary ring-2 ring-primary/60 bg-primary/10 scale-[1.01]"
                                : isSelected
                                ? "border-primary bg-primary/5 shadow-sm ring-1 ring-primary"
                                : "border-stone-200 dark:border-stone-800 bg-card hover:border-stone-400 dark:hover:border-stone-700"
                            )}
                          >
                            {/* Dragging Highlight Overlay */}
                            {isDraggingOverThis && (
                              <div className="absolute inset-0 z-20 bg-primary/15 backdrop-blur-[1px] flex items-center justify-center gap-1.5 pointer-events-none animate-in fade-in duration-150">
                                <UploadCloud className="h-4 w-4 text-primary animate-bounce" />
                                <span className="text-[11px] font-bold text-primary">Lepaskan File / WA</span>
                              </div>
                            )}

                            {/* Header Item */}
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <FileText className={cn("h-4 w-4", isSelected ? "text-primary" : "text-stone-500")} />
                                <span className="text-xs font-bold text-stone-900 dark:text-white">
                                  {LABEL_DOKUMEN[jenis]}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {extractingOcr === jenis ? (
                                  <Badge variant="info" size="sm" className="text-[10px] h-5">
                                    <RefreshCw className="h-2.5 w-2.5 mr-1 animate-spin" />
                                    OCR...
                                  </Badge>
                                ) : isSaved ? (
                                  <Badge variant="success" size="sm" className="text-[10px] h-5">
                                    <CheckCircle className="h-2.5 w-2.5 mr-1" />
                                    Tersimpan
                                  </Badge>
                                ) : isUploaded ? (
                                  <Badge variant="warning" size="sm" className="text-[10px] h-5">
                                    Terupload
                                  </Badge>
                                ) : (
                                  <Badge variant="muted" size="sm" className="text-[10px] h-5">Belum</Badge>
                                )}
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={isSelected ? "default" : "ghost"}
                                  className="h-6 w-6 p-0 rounded-full"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveDocType(jenis);
                                  }}
                                  title="Lihat Detail & Form OCR"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </Button>
                                {canRemoveUpload && (isUploaded || document?.id) && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 w-6 rounded-full p-0 text-destructive"
                                    disabled={deletingDocument || uploading || uploadingEndorsement || Boolean(extractingOcr) || extractingEndorsement || submitting}
                                    title={`Hapus ${LABEL_DOKUMEN[jenis]}`}
                                    aria-label={`Hapus ${LABEL_DOKUMEN[jenis]}`}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void handleDeleteUpload(jenis);
                                    }}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </div>
                            </div>

                            {/* Option Endorsement khusus Paspor (Jika Belum Terupload) */}
                            {jenis === "paspor" && !isUploaded && (
                              <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-1.5" onClick={(e) => e.stopPropagation()}>
                                <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                                  Endorsement Nama?
                                </p>
                                <div className="flex gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={pasporHasEndorsement === false ? "default" : "outline"}
                                    className="h-6 text-[10px] flex-1"
                                    onClick={() => setPasporHasEndorsement(false)}
                                  >
                                    Tidak
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={pasporHasEndorsement === true ? "default" : "outline"}
                                    className={cn("h-6 text-[10px] flex-1", pasporHasEndorsement === true && "bg-amber-600 hover:bg-amber-700")}
                                    onClick={() => setPasporHasEndorsement(true)}
                                  >
                                    Ada (2 Hal)
                                  </Button>
                                </div>
                              </div>
                            )}

                            {/* Dropzone Upload Input */}
                            {jenis === "paspor" && pasporHasEndorsement === true ? (
                              <div className="grid grid-cols-2 gap-2" onClick={(e) => e.stopPropagation()}>
                                <div
                                  className="relative border border-dashed rounded-lg p-2 text-center hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                                  onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragOverDocType("paspor_hal1"); }}
                                  onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setDragOverDocType(null); }}
                                  onDrop={(e) => handleDropOnDoc(e, "paspor", false)}
                                >
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/jpg"
                                    className="absolute inset-0 cursor-pointer opacity-0 z-10"
                                    onChange={(e) => {
                                      setActiveDocType("paspor");
                                      handleFileSelect(e, "paspor");
                                    }}
                                    disabled={uploading || deletingDocument}
                                  />
                                  <p className="text-[10px] font-semibold text-stone-700 dark:text-stone-300">Hal.1 (Data)</p>
                                  <p className="text-[9px] text-muted-foreground">{document?.fileUrl || uploadPreviews[jenis] ? "Ganti / Drop" : "Upload / Drop"}</p>
                                </div>
                                <div
                                  className="relative border border-dashed rounded-lg p-2 text-center hover:bg-amber-100/50 dark:hover:bg-amber-950/40 transition-colors border-amber-300"
                                  onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragOverDocType("paspor_hal2"); }}
                                  onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setDragOverDocType(null); }}
                                  onDrop={(e) => handleDropOnDoc(e, "paspor", true)}
                                >
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/jpg"
                                    className="absolute inset-0 cursor-pointer opacity-0 z-10"
                                    onChange={(e) => {
                                      setActiveDocType("paspor");
                                      handleEndorsementFileSelect(e);
                                    }}
                                    disabled={uploadingEndorsement || deletingDocument}
                                  />
                                  <p className="text-[10px] font-semibold text-amber-800 dark:text-amber-300">Hal.2 (Nama)</p>
                                  <p className="text-[9px] text-muted-foreground">{endorsementDoc ? "Ganti / Drop" : "Upload / Drop"}</p>
                                </div>
                              </div>
                            ) : (
                              <div
                                className="relative border border-dashed border-stone-300 dark:border-stone-700 rounded-lg p-2 text-center hover:border-primary hover:bg-primary/5 transition-all"
                                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragOverDocType(jenis); }}
                                onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setDragOverDocType(null); }}
                                onDrop={(e) => handleDropOnDoc(e, jenis)}
                              >
                                <input
                                  type="file"
                                  accept="image/jpeg,image/jpg"
                                  className="absolute inset-0 cursor-pointer opacity-0 z-10"
                                  onChange={(e) => {
                                    setActiveDocType(jenis);
                                    handleFileSelect(e, jenis);
                                  }}
                                  disabled={uploading || deletingDocument}
                                />
                                <div className="flex items-center justify-center gap-1.5 text-stone-600 dark:text-stone-400">
                                  <FileImage className="h-3.5 w-3.5 text-stone-400" />
                                  <span className="text-[11px] font-medium">
                                    {isUploaded ? "Klik / Drag file baru / WA" : `Upload / Drag ${LABEL_DOKUMEN[jenis]}`}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* ── RIGHT COLUMN (lg:col-span-8): Wide Detail Master Card ── */}
                    <div className="lg:col-span-8">
                      <Card className="sticky top-6 shadow-sm border-stone-200 dark:border-stone-800">
                        <CardContent className="pt-4 space-y-4">
                          {/* Card Header */}
                          <div className="flex items-center justify-between pb-3 border-b border-stone-200 dark:border-stone-800">
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="text-base font-bold text-stone-900 dark:text-white">
                                  Detail & Form: {LABEL_DOKUMEN[activeDocType]}
                                </h3>
                                {savedOcrDocs[activeDocType] ? (
                                  <Badge variant="success" size="sm">✓ Tersimpan di Manifest</Badge>
                                ) : uploadDocuments.some((d) => d.jenis === activeDocType) ? (
                                  <Badge variant="warning" size="sm">Belum Disimpan</Badge>
                                ) : (
                                  <Badge variant="muted" size="sm">Belum Upload</Badge>
                                )}
                              </div>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                Pemeriksaan foto dokumen bersandingan dengan formulir data manifest
                              </p>
                            </div>
                            {uploadDocuments.some((d) => d.jenis === activeDocType) && activeDocType !== "pas_foto" && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs"
                                onClick={() => {
                                  if (activeDocType === "paspor" && pasporHasEndorsement && pasporPageTab === "hal2") {
                                    void handleExtractEndorsementOcr();
                                  } else {
                                    void handleExtractOcr(activeDocType);
                                  }
                                }}
                                disabled={extractingOcr === activeDocType || extractingEndorsement || deletingDocument}
                              >
                                <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", extractingOcr === activeDocType && "animate-spin")} />
                                {extractingOcr === activeDocType ? "Mengekstrak..." : "Ekstrak Ulang"}
                              </Button>
                            )}
                          </div>

                          {/* ── Side-by-Side Grid (Preview Left, Form Right) ── */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
                            {/* ── SUB-COLUMN 1 (LEFT): Document Image Preview ── */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <h4 className="text-xs font-bold text-stone-700 dark:text-stone-300">Foto Dokumen:</h4>
                                {activeDocType === "paspor" && pasporHasEndorsement === true && (
                                  <div className="flex gap-1">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={pasporPageTab === "hal1" ? "default" : "outline"}
                                      className="h-6 text-[10px] px-2"
                                      onClick={() => setPasporPageTab("hal1")}
                                    >
                                      Hal.1 (Data)
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={pasporPageTab === "hal2" ? "default" : "outline"}
                                      className="h-6 text-[10px] px-2"
                                      onClick={() => setPasporPageTab("hal2")}
                                    >
                                      Hal.2 (Nama)
                                    </Button>
                                  </div>
                                )}
                              </div>

                              <div
                                className={cn(
                                  "relative aspect-[3/4] rounded-xl border transition-all flex items-center justify-center overflow-hidden group",
                                  dragOverDocType === "preview"
                                    ? "border-primary ring-4 ring-primary/30 bg-primary/10 scale-[1.01]"
                                    : "border-stone-200 dark:border-stone-800 bg-stone-100/50 dark:bg-stone-900 hover:border-stone-400"
                                )}
                                onDragOver={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setDragOverDocType("preview");
                                }}
                                onDragEnter={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setDragOverDocType("preview");
                                }}
                                onDragLeave={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setDragOverDocType((prev) => (prev === "preview" ? null : prev));
                                }}
                                onDrop={(e) =>
                                  handleDropOnDoc(
                                    e,
                                    activeDocType,
                                    activeDocType === "paspor" && pasporHasEndorsement === true && pasporPageTab === "hal2"
                                  )
                                }
                              >
                                {/* Dragging Feedback Overlay */}
                                {dragOverDocType === "preview" && (
                                  <div className="absolute inset-0 z-30 bg-primary/20 backdrop-blur-sm flex flex-col items-center justify-center p-4 text-center animate-in fade-in duration-150">
                                    <UploadCloud className="h-12 w-12 text-primary animate-bounce mb-2" />
                                    <p className="text-xs font-bold text-primary">Lepaskan file di sini</p>
                                    <p className="text-[10px] text-stone-700 dark:text-stone-200">
                                      File foto dari komputer atau seret langsung dari WhatsApp
                                    </p>
                                  </div>
                                )}

                                {(activeDocType === "paspor" && pasporHasEndorsement === true && pasporPageTab === "hal2"
                                  ? endorsementPreview || endorsementDoc?.fileUrl
                                  : uploadPreviews[activeDocType] || uploadDocuments.find((d) => d.jenis === activeDocType)?.fileUrl) ? (
                                  <img
                                    src={resolveDocumentImageUrl(
                                      (activeDocType === "paspor" && pasporHasEndorsement === true && pasporPageTab === "hal2"
                                        ? endorsementPreview || endorsementDoc?.fileUrl
                                        : uploadPreviews[activeDocType] || uploadDocuments.find((d) => d.jenis === activeDocType)?.fileUrl) || ""
                                    )}
                                    alt={LABEL_DOKUMEN[activeDocType]}
                                    className="max-h-full max-w-full object-contain rounded-md"
                                  />
                                ) : (
                                  <div className="text-center p-6 space-y-2">
                                    <FileImage className="mx-auto h-16 w-16 text-stone-300 dark:text-stone-700" />
                                    <p className="text-xs text-muted-foreground">
                                      Belum ada foto <strong>{LABEL_DOKUMEN[activeDocType]}</strong>.
                                    </p>
                                    <p className="text-[11px] text-stone-400">
                                      Seret file / foto WhatsApp ke sini, atau tekan <strong>Ctrl+V</strong> untuk paste gambar.
                                    </p>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* ── SUB-COLUMN 2 (RIGHT): Interactive OCR Form OR Pas Foto Studio ── */}
                            {activeDocType === "pas_foto" ? (
                              <PasFotoStudio
                                imageUrl={resolveDocumentImageUrl(
                                  uploadPreviews["pas_foto"] ||
                                    uploadDocuments.find((d) => d.jenis === "pas_foto")?.fileUrl ||
                                    ""
                                )}
                                jamaahName={selectedJamaah?.namaLengkap || "Jamaah"}
                                onSave={async (processedFile: File) => {
                                  await uploadFile(processedFile, "pas_foto");
                                }}
                                isSaving={uploading}
                              />
                            ) : (
                              <div className="space-y-4 rounded-xl border border-stone-200 dark:border-stone-800 p-4 bg-stone-50/50 dark:bg-stone-900/50">
                                <div className="flex items-center justify-between pb-2 border-b border-stone-200 dark:border-stone-800">
                                  <h4 className="text-xs font-bold text-stone-800 dark:text-stone-200">
                                    Form Hasil Ekstraksi OCR
                                  </h4>
                                  {ocrResults[activeDocType]?.confidence && (
                                    <Badge variant={ocrResults[activeDocType].confidence >= 0.7 ? "success" : "warning"} size="sm">
                                      {Math.round(ocrResults[activeDocType].confidence * 100)}% Confidence
                                    </Badge>
                                  )}
                                </div>

                                {extractingOcr === activeDocType || (extractingEndorsement && activeDocType === "paspor") ? (
                                  <div className="p-6 text-center space-y-3">
                                    <RefreshCw className="mx-auto h-6 w-6 animate-spin text-primary" />
                                    <p className="text-xs text-muted-foreground font-medium">
                                      {extractingEndorsement ? "Mengekstrak nama dari halaman endorsement..." : "Mengekstrak data otomatis menggunakan Gemini AI Studio..."}
                                    </p>
                                  </div>
                                ) : (
                                  <div className="space-y-3">
                                    {/* Banner info upload jika file foto belum ada */}
                                    {!(activeDocType === "paspor" && pasporHasEndorsement === true && pasporPageTab === "hal2" ? (endorsementPreview || endorsementDoc?.fileUrl) : (uploadPreviews[activeDocType] || uploadDocuments.find((d) => d.jenis === activeDocType)?.fileUrl)) && (
                                      <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 text-[11px] text-amber-900 dark:text-amber-300 flex items-start gap-2">
                                        <Sparkles className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                                        <div className="leading-tight">
                                          <p className="font-semibold">Foto dokumen belum diunggah</p>
                                          <p className="text-[10px] text-stone-500 dark:text-stone-400">Kolom di bawah ini siap diisi manual, atau akan otomatis terisi tatkala foto diunggah.</p>
                                        </div>
                                      </div>
                                    )}

                                    {/* Info Endorsement jika ada */}
                                    {endorsementOcrResult?.namaLengkap && activeDocType === "paspor" && (
                                      <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs">
                                        <span className="font-semibold text-amber-900 dark:text-amber-300">Nama (Endorsement Hal.2): </span>
                                        <span className="font-bold text-amber-950 dark:text-amber-200">{endorsementOcrResult.namaLengkap}</span>
                                      </div>
                                    )}

                                    {/* Field: Nama Lengkap */}
                                    {(() => {
                                      const passport = uploadDocuments.find((d) => d.jenis === "paspor");
                                      const usesEndorsementName = activeDocType === "paspor" && Boolean(passport?.endorsementFileUrl);
                                      const hasPassportName = Boolean(
                                        passport?.endorsementName ||
                                        passport?.manualData?.namaLengkap ||
                                        passport?.ocrData?.namaLengkap ||
                                        (selectedJamaah?.nomorPaspor && selectedJamaah.nomorPaspor !== "-" && selectedJamaah?.namaLengkap)
                                      );
                                      const passportNamaLengkap =
                                        passport?.endorsementName ||
                                        passport?.manualData?.namaLengkap ||
                                        passport?.ocrData?.namaLengkap ||
                                        selectedJamaah?.namaLengkap ||
                                        "";

                                      return (
                                        <div className="space-y-1">
                                          <div className="flex items-center justify-between">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Nama Lengkap:
                                            </label>
                                            {activeDocType === "ktp" && hasPassportName && (
                                              <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/30">
                                                (Nama Paspor)
                                              </span>
                                            )}
                                          </div>
                                          <Input
                                            value={
                                              usesEndorsementName
                                                ? (passport?.endorsementName ?? "")
                                                : activeDocType === "ktp" && hasPassportName
                                                ? (ocrResults[activeDocType]?.namaLengkap || passportNamaLengkap)
                                                : (ocrResults[activeDocType]?.namaLengkap || "")
                                            }
                                            onChange={(e) => handleOcrFieldChange(activeDocType, "namaLengkap", e.target.value)}
                                            readOnly={usesEndorsementName}
                                            disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                            placeholder="NAMA LENGKAP PADA DOKUMEN"
                                            className="h-8 text-xs font-semibold"
                                          />
                                          {activeDocType === "ktp" && hasPassportName && (
                                            <p className="text-[10px] text-muted-foreground">
                                              * Nama di manifest menggunakan nama Paspor (Single Source of Truth)
                                            </p>
                                          )}
                                        </div>
                                      );
                                    })()}

                                    {/* Paspor Fields */}
                                    {activeDocType === "paspor" && (
                                      <>
                                        <div className="space-y-1">
                                          <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                            Nomor Paspor:
                                          </label>
                                          <Input
                                            value={ocrResults[activeDocType]?.nomorPaspor || ""}
                                            onChange={(e) => handleOcrFieldChange(activeDocType, "nomorPaspor", e.target.value.toUpperCase())}
                                            disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                            placeholder="X1234567"
                                            className="h-8 text-xs font-mono font-bold text-primary"
                                          />
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Tempat Terbit:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.tempatTerbitPaspor || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "tempatTerbitPaspor", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="Kota / Kantor Penerbit"
                                              className="h-8 text-xs"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Tgl. Terbit:
                                            </label>
                                            <Input
                                              type="text"
                                              value={ocrResults[activeDocType]?.tanggalTerbitPaspor || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "tanggalTerbitPaspor", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="YYYY-MM-DD"
                                              className="h-8 text-xs font-mono"
                                            />
                                          </div>
                                        </div>

                                        <div className="space-y-1">
                                          <div className="flex items-center justify-between">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              NIK (Hasil Ekstraksi Paspor / MRZ):
                                            </label>
                                            {ocrResults[activeDocType]?.nik && (
                                              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                                                ✓ Otomatis dari MRZ
                                              </span>
                                            )}
                                          </div>
                                          <Input
                                            value={ocrResults[activeDocType]?.nik || ""}
                                            onChange={(e) => handleOcrFieldChange(activeDocType, "nik", e.target.value)}
                                            disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                            placeholder="16 digit NIK hasil rekonstruksi paspor"
                                            className="h-8 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400"
                                          />
                                        </div>

                                        <div className="space-y-1">
                                          <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                            Tanggal Kadaluarsa:
                                          </label>
                                          <Input
                                            type="text"
                                            value={ocrResults[activeDocType]?.tanggalKadaluarsa || ""}
                                            onChange={(e) => handleOcrFieldChange(activeDocType, "tanggalKadaluarsa", e.target.value)}
                                            disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                            placeholder="YYYY-MM-DD"
                                            className={cn(
                                              "h-8 text-xs font-mono font-semibold",
                                              ocrResults[activeDocType]?.tanggalKadaluarsa && (new Date(ocrResults[activeDocType].tanggalKadaluarsa).getTime() - Date.now()) < 180 * 24 * 60 * 60 * 1000 && "text-destructive border-destructive"
                                            )}
                                          />
                                          {ocrResults[activeDocType]?.tanggalKadaluarsa && (new Date(ocrResults[activeDocType].tanggalKadaluarsa).getTime() - Date.now()) < 180 * 24 * 60 * 60 * 1000 && (
                                            <p className="text-[10px] text-destructive font-medium flex items-center gap-1">
                                              <AlertTriangle className="h-3 w-3" /> Paspor kadaluarsa dalam &lt; 6 bulan
                                            </p>
                                          )}
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Tempat Lahir:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.tempatLahir || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "tempatLahir", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="Tempat Lahir"
                                              className="h-8 text-xs"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Tanggal Lahir:
                                            </label>
                                            <Input
                                              type="text"
                                              value={ocrResults[activeDocType]?.tanggalLahir || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "tanggalLahir", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="YYYY-MM-DD"
                                              className="h-8 text-xs font-mono"
                                            />
                                          </div>
                                        </div>
                                      </>
                                    )}

                                    {/* KTP Specific Fields */}
                                    {activeDocType === "ktp" && (
                                      <>
                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              NIK (16 Digit):
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.nik || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "nik", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="16 digit NIK"
                                              className="h-8 text-xs font-mono font-bold text-primary"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Status Perkawinan:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.statusPerkawinan || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "statusPerkawinan", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="KAWIN / BELUM KAWIN"
                                              className="h-8 text-xs font-semibold"
                                            />
                                          </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Tempat Lahir:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.tempatLahir || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "tempatLahir", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="Kota Lahir"
                                              className="h-8 text-xs"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Tanggal Lahir:
                                            </label>
                                            <Input
                                              type="text"
                                              value={ocrResults[activeDocType]?.tanggalLahir || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "tanggalLahir", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="YYYY-MM-DD"
                                              className="h-8 text-xs font-mono"
                                            />
                                          </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Provinsi:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.provinsi || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "provinsi", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="PROVINSI"
                                              className="h-8 text-xs font-semibold"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Kota / Kabupaten:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.kota || ocrResults[activeDocType]?.kotaKabupaten || ""}
                                              onChange={(e) => {
                                                handleOcrFieldChange(activeDocType, "kota", e.target.value);
                                                handleOcrFieldChange(activeDocType, "kotaKabupaten", e.target.value);
                                              }}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="KOTA / KABUPATEN"
                                              className="h-8 text-xs font-semibold"
                                            />
                                          </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Kecamatan:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.kecamatan || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "kecamatan", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="Kecamatan"
                                              className="h-8 text-xs"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Kelurahan / Desa:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.kelurahan || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "kelurahan", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="Kelurahan / Desa"
                                              className="h-8 text-xs"
                                            />
                                          </div>
                                        </div>

                                        <div className="space-y-1">
                                          <div className="flex items-center justify-between">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Alamat Lengkap:
                                            </label>
                                            <span className="text-[9px] text-muted-foreground">
                                              (Alamat, RT/RW, Kel, Kec, Kota)
                                            </span>
                                          </div>
                                          <Input
                                            value={ocrResults[activeDocType]?.alamatLengkap || ""}
                                            onChange={(e) => handleOcrFieldChange(activeDocType, "alamatLengkap", e.target.value)}
                                            disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                            placeholder="JL. ... RT.000/RW.000 Kel. ... Kec. ... Kota ..."
                                            className="h-8 text-xs font-medium"
                                          />
                                        </div>
                                      </>
                                    )}

                                    {/* KK Specific Fields (Nama Ayah Kandung - Utama) */}
                                    {activeDocType === "kk" && (
                                      <>
                                        <div className="space-y-1.5 p-3 rounded-lg bg-emerald-500/5 dark:bg-emerald-500/10 border border-emerald-500/30">
                                          <div className="flex items-center justify-between">
                                            <label className="text-[11px] font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                                              <span>Nama Ayah Kandung:</span>
                                              <span className="text-[9px] bg-emerald-600 text-white font-semibold px-1.5 py-0.2 rounded">
                                                Wajib Siskopatuh & Visa
                                              </span>
                                            </label>
                                          </div>
                                          <Input
                                            value={ocrResults[activeDocType]?.namaAyah || ""}
                                            onChange={(e) => handleOcrFieldChange(activeDocType, "namaAyah", e.target.value.toUpperCase())}
                                            disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                            placeholder="NAMA AYAH KANDUNG (CONTOH: H. AHMAD SOFWAN)"
                                            className="h-9 text-xs font-bold text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 bg-white dark:bg-stone-900 focus-visible:ring-emerald-500"
                                          />
                                          <p className="text-[10px] text-stone-500 dark:text-stone-400">
                                            * Diekstrak dari kolom Nama Ayah pada baris data jamaah di Kartu Keluarga (KK) dan otomatis tersinkron ke profil Jamaah & Manifest.
                                          </p>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              NIK (Nomor Induk Kependudukan):
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.nik || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "nik", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="16 digit NIK"
                                              className="h-8 text-xs font-mono font-medium"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Nomor KK (Opsional):
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.nomorKk || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "nomorKk", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="16 digit No. KK"
                                              className="h-8 text-xs font-mono"
                                            />
                                          </div>
                                        </div>
                                      </>
                                    )}

                                    {/* Buku Nikah Specific Fields */}
                                    {activeDocType === "buku_nikah" && (
                                      <>
                                        <div className="space-y-1.5 p-3 rounded-lg bg-emerald-500/5 dark:bg-emerald-500/10 border border-emerald-500/30">
                                          <div className="flex items-center justify-between">
                                            <label className="text-[11px] font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                                              <span>Nama Ayah Kandung:</span>
                                              <span className="text-[9px] bg-emerald-600 text-white font-semibold px-1.5 py-0.2 rounded">
                                                Wajib Siskopatuh & Visa
                                              </span>
                                            </label>
                                          </div>
                                          <Input
                                            value={ocrResults[activeDocType]?.namaAyah || ""}
                                            onChange={(e) => handleOcrFieldChange(activeDocType, "namaAyah", e.target.value.toUpperCase())}
                                            disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                            placeholder="NAMA AYAH KANDUNG (HASIL EKSTRAKSI BUKU NIKAH)"
                                            className="h-9 text-xs font-bold text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 bg-white dark:bg-stone-900 focus-visible:ring-emerald-500"
                                          />
                                          <p className="text-[10px] text-stone-500 dark:text-stone-400">
                                            * Diekstrak dari data orang tua / nasab (bin/binti) mempelai pada Buku Nikah dan otomatis tersinkron ke profil Jamaah & Manifest.
                                          </p>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Nama Suami:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.namaSuami || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "namaSuami", e.target.value.toUpperCase())}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="NAMA SUAMI"
                                              className="h-8 text-xs font-semibold"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Nama Istri:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.namaIstri || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "namaIstri", e.target.value.toUpperCase())}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="NAMA ISTRI"
                                              className="h-8 text-xs font-semibold"
                                            />
                                          </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Nomor Akta Nikah:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.nomorAktaNikah || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "nomorAktaNikah", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="Contoh: 0123/045/VI/2020"
                                              className="h-8 text-xs font-mono font-medium"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Nomor Seri / Porporasi:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.nomorSeriBukuNikah || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "nomorSeriBukuNikah", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="No. Seri Buku Nikah"
                                              className="h-8 text-xs font-mono"
                                            />
                                          </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Tanggal Akad Nikah:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.tanggalNikah || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "tanggalNikah", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="YYYY-MM-DD"
                                              className="h-8 text-xs font-mono"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              KUA / Lokasi Pernikahan:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.kuaKecamatan || ocrResults[activeDocType]?.kotaKabupaten || ""}
                                              onChange={(e) => {
                                                handleOcrFieldChange(activeDocType, "kuaKecamatan", e.target.value);
                                                handleOcrFieldChange(activeDocType, "kotaKabupaten", e.target.value);
                                              }}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="KUA Kec. ..."
                                              className="h-8 text-xs"
                                            />
                                          </div>
                                        </div>
                                      </>
                                    )}

                                    {/* Akta Fields */}
                                    {activeDocType === "akta" && (
                                      <>
                                        <div className="grid grid-cols-2 gap-2">
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Tempat Lahir:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.tempatLahir || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "tempatLahir", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="Kota / Kab. Lahir"
                                              className="h-8 text-xs"
                                            />
                                          </div>
                                          <div className="space-y-1">
                                            <label className="text-[11px] font-semibold text-stone-600 dark:text-stone-400">
                                              Tanggal Lahir:
                                            </label>
                                            <Input
                                              value={ocrResults[activeDocType]?.tanggalLahir || ""}
                                              onChange={(e) => handleOcrFieldChange(activeDocType, "tanggalLahir", e.target.value)}
                                              disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                              placeholder="YYYY-MM-DD"
                                              className="h-8 text-xs font-mono"
                                            />
                                          </div>
                                        </div>

                                        <div className="space-y-1.5 p-3 rounded-lg bg-emerald-500/5 dark:bg-emerald-500/10 border border-emerald-500/30">
                                          <div className="flex items-center justify-between">
                                            <label className="text-[11px] font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                                              <span>Nama Ayah Kandung:</span>
                                              <span className="text-[9px] bg-emerald-600 text-white font-semibold px-1.5 py-0.2 rounded">
                                                Wajib Siskopatuh & Visa
                                              </span>
                                            </label>
                                          </div>
                                          <Input
                                            value={ocrResults[activeDocType]?.namaAyah || ""}
                                            onChange={(e) => handleOcrFieldChange(activeDocType, "namaAyah", e.target.value.toUpperCase())}
                                            disabled={savedOcrDocs[activeDocType] && !editingOcrDocs[activeDocType]}
                                            placeholder="NAMA AYAH KANDUNG (HASIL EKSTRAKSI AKTA LAHIR)"
                                            className="h-9 text-xs font-bold text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 bg-white dark:bg-stone-900 focus-visible:ring-emerald-500"
                                          />
                                          <p className="text-[10px] text-stone-500 dark:text-stone-400">
                                            * Diekstrak dari nama orang tua / ayah kandung pada Akta Kelahiran dan disinkronkan ke Manifest jika data belum ada di manifest.
                                          </p>
                                        </div>
                                      </>
                                    )}

                                    <div className="pt-3 border-t border-stone-200 dark:border-stone-800">
                                      {!savedOcrDocs[activeDocType] ? (
                                        /* Kondisi A: Unsaved Baru Terekstrak */
                                        <Button
                                          type="button"
                                          size="sm"
                                          className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-9"
                                          onClick={() => handleSaveSingleOcr(activeDocType)}
                                          disabled={submitting}
                                        >
                                          {submitting ? (
                                            <>
                                              <RefreshCw className="mr-1.5 h-4 w-4 animate-spin" />
                                              Menyimpan ke Manifest...
                                            </>
                                          ) : (
                                            <>
                                              <CheckCircle className="mr-1.5 h-4 w-4" />
                                              Simpan Data ke Manifest
                                            </>
                                          )}
                                        </Button>
                                      ) : !editingOcrDocs[activeDocType] ? (
                                        /* Kondisi B: Saved Read-only View */
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                                            <CheckCircle className="h-3.5 w-3.5" /> Tersimpan di Manifest
                                          </span>
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-8 text-xs font-semibold"
                                            onClick={() => setEditingOcrDocs((prev) => ({ ...prev, [activeDocType]: true }))}
                                          >
                                            <Edit3 className="mr-1.5 h-3.5 w-3.5 text-primary" />
                                            Edit / Koreksi Data
                                          </Button>
                                        </div>
                                      ) : (
                                        /* Kondisi C: Editing Mode */
                                        <div className="flex items-center gap-2">
                                          <Button
                                            type="button"
                                            size="sm"
                                            className="flex-1 bg-primary text-primary-foreground font-bold h-8 text-xs"
                                            onClick={() => handleSaveSingleOcr(activeDocType)}
                                            disabled={submitting}
                                          >
                                            {submitting ? (
                                              <>
                                                <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                                Menyimpan...
                                              </>
                                            ) : (
                                              <>
                                                <Save className="mr-1.5 h-3.5 w-3.5" />
                                                Simpan Perubahan
                                              </>
                                            )}
                                          </Button>
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-8 text-xs"
                                            onClick={() => handleCancelEditOcr(activeDocType)}
                                            disabled={submitting}
                                          >
                                            <XCircle className="mr-1 h-3.5 w-3.5 text-stone-500" />
                                            Batal
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                  </div>
                )}

                {/* Submit Button */}
                {selectedJamaah && Object.keys(ocrResults).length > 0 && (
                  <Card>
                    <CardContent className="pt-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-sm font-medium">Simpan Hasil Ekstraksi</h4>
                          <p className="text-xs text-muted-foreground">
                            Data yang diekstrak akan disimpan ke dalam data manifest jamaah.
                          </p>
                        </div>
                        <Button
                          onClick={handleSubmitOcrResults}
                          disabled={submitting}
                        >
                          {submitting ? (
                            <>
                              <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                              Menyimpan...
                            </>
                          ) : (
                            <>
                              <Save className="mr-1.5 h-3.5 w-3.5" />
                              Simpan ke Manifest
                            </>
                          )}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}
          </>
        )}
      </Tabs>

      {/* ================================================================ */}
      {/* DOCUMENT REVIEW + OCR MODAL                                     */}
      {/* ================================================================ */}
      <Modal
        open={!!selectedReview}
        onClose={() => { setSelectedReview(null); setManualEditMode(false); }}
        title={
          selectedReview
            ? `Review ${LABEL_DOKUMEN[selectedReview.dokumen.jenis] ?? selectedReview.dokumen.jenis} — ${selectedReview.jamaah.namaLengkap}`
            : ""
        }
        size="xl"
      >
        {selectedReview && (() => {
          const doc = selectedReview.dokumen;
          const jamaah = selectedReview.jamaah;
          const priority = getValidationPriority(doc.jenis);
          const pasporExpirySoon = doc.jenis === "paspor" && doc.ocrData?.masaBerlaku
            ? (new Date(doc.ocrData.masaBerlaku).getTime() - Date.now()) < 180 * 24 * 60 * 60 * 1000
            : false;

          return (
            <div className="space-y-4">
              {/* Summary bar */}
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground bg-muted/30 rounded-md px-3 py-2">
                <span>No. Peserta: <strong className="text-foreground">{jamaah.nomorPeserta}</strong></span>
                <span className="text-muted-foreground/50">|</span>
                <span>Status: <StatusBadge status={doc.status} /></span>
                <span className="text-muted-foreground/50">|</span>
                <span>Upload: {doc.uploadedAt ? formatDate(doc.uploadedAt) : "-"}</span>
                <span className="text-muted-foreground/50">|</span>
                <Badge variant={priority === "strict" ? "destructive" : "muted"} size="sm">
                  Validasi {priority === "strict" ? "Strict" : "Flexible"}
                </Badge>
              </div>

              {/* Strict validation — passport expiry warning */}
              {doc.jenis === "paspor" && pasporExpirySoon && (
                <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-destructive">Paspor Hampir Kadaluarsa</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Masa berlaku paspor kurang dari 6 bulan ({doc.ocrData?.masaBerlaku}). Harap verifikasi dengan teliti.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Strict validation — paspor/pas_foto info */}
              {priority === "strict" && doc.jenis === "paspor" && !pasporExpirySoon && (
                <div className="rounded-md border border-success/20 bg-success/5 p-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-success" />
                    <p className="text-xs text-muted-foreground">
                      Paspor dalam masa berlaku — verifikasi manual tetap diperlukan untuk dokumen strict.
                    </p>
                  </div>
                </div>
              )}

              {/* Data Status vs File Status */}
              {(doc.dataStatus || doc.fileStatus) && (
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-muted-foreground">Data:</span>
                  <Badge
                    variant={doc.dataStatus === "valid" || doc.dataStatus === "manual_edit" ? "success" : doc.dataStatus === "ocr_error" ? "destructive" : "warning"}
                    size="sm"
                  >
                    {doc.dataStatus === "valid" ? "Valid" : doc.dataStatus === "manual_edit" ? "Manual Edit" : doc.dataStatus === "ocr_error" ? "OCR Error" : "Pending"}
                  </Badge>
                  <span className="text-muted-foreground">File:</span>
                  <Badge
                    variant={doc.fileStatus === "valid" ? "success" : doc.fileStatus === "rejected" ? "destructive" : "warning"}
                    size="sm"
                  >
                    {doc.fileStatus === "valid" ? "Valid" : doc.fileStatus === "blurry" ? "Blur" : doc.fileStatus === "revisi" ? "Revisi" : doc.fileStatus === "rejected" ? "Ditolak" : "-"}
                  </Badge>
                </div>
              )}

              {/* Two-column: Foto | OCR / Manual Edit */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* LEFT: Document Preview */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-sm font-semibold">Foto Dokumen</h4>
                    {doc.fileUrl && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs px-2"
                        onClick={() => window.open(resolveDocumentImageUrl(doc.fileUrl), "_blank")}
                      >
                        <ExternalLink className="mr-1 h-3 w-3" />
                        Buka Gambar Penuh
                      </Button>
                    )}
                  </div>

                  <div
                    className={cn(
                      "relative flex aspect-[3/4] items-center justify-center rounded-xl border-2 transition-all overflow-hidden group bg-stone-900/5 dark:bg-stone-950/40",
                      modalDragOver
                        ? "border-primary ring-4 ring-primary/30 bg-primary/10"
                        : "border-dashed border-stone-300 dark:border-stone-700"
                    )}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setModalDragOver(true);
                    }}
                    onDragEnter={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setModalDragOver(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setModalDragOver(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setModalDragOver(false);
                      const files = e.dataTransfer.files;
                      if (files && files.length > 0 && files[0]) {
                        handleUploadInReviewModal(files[0]);
                      }
                    }}
                  >
                    {/* Dragging Feedback Overlay */}
                    {modalDragOver && (
                      <div className="absolute inset-0 z-30 bg-primary/20 backdrop-blur-sm flex flex-col items-center justify-center p-4 text-center animate-in fade-in duration-150">
                        <UploadCloud className="h-10 w-10 text-primary animate-bounce mb-2" />
                        <p className="text-xs font-bold text-primary">Lepaskan foto di sini</p>
                        <p className="text-[10px] text-stone-700 dark:text-stone-200">
                          Foto dari WA atau komputer akan langsung tersimpan & diekstrak OCR
                        </p>
                      </div>
                    )}

                    {modalUploading ? (
                      <div className="text-center p-6 space-y-3">
                        <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
                        <p className="text-xs font-medium text-muted-foreground">Mengunggah & memproses dokumen...</p>
                      </div>
                    ) : doc.fileUrl ? (
                      <div className="relative w-full h-full flex items-center justify-center p-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={resolveDocumentImageUrl(doc.fileUrl)}
                          alt={LABEL_DOKUMEN[doc.jenis] ?? doc.jenis}
                          className="max-h-full max-w-full object-contain rounded-lg shadow-sm transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                        <div className="absolute bottom-3 right-3 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="h-7 text-xs shadow-md bg-background/90 backdrop-blur-sm"
                            onClick={() => window.open(resolveDocumentImageUrl(doc.fileUrl), "_blank")}
                          >
                            <ExternalLink className="mr-1 h-3 w-3" />
                            Lihat Full
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-center p-6 space-y-3">
                        <FileImage className="mx-auto h-14 w-14 text-muted-foreground/30" />
                        <div>
                          <p className="text-sm font-medium text-foreground">
                            {LABEL_DOKUMEN[doc.jenis] ?? doc.jenis}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">{jamaah.namaLengkap}</p>
                          <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                            Foto dokumen belum ada di penyimpanan server.
                          </p>
                        </div>
                        <div className="pt-2">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer rounded-lg border border-dashed border-primary/50 bg-primary/5 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors">
                            <UploadCloud className="h-4 w-4" />
                            <span>Upload / Drag Foto Sekarang</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/jpg"
                              className="hidden"
                              onChange={(e) => {
                                if (e.target.files && e.target.files[0]) {
                                  handleUploadInReviewModal(e.target.files[0]);
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* RIGHT: OCR Results or Manual Edit */}
                <div>
                  {manualEditMode ? (
                    /* --- Manual Data Edit Mode --- */
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold">Edit Data Manual</h4>
                        <Badge variant="info" size="sm">Flexible — Admin Edit</Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Data yang diinput admin tidak akan ditimpa oleh OCR otomatis.
                      </p>
                      <div className="space-y-3">
                        <div>
                          <label className="text-xs font-medium">Nama Lengkap</label>
                          <Input
                            value={manualEditData.namaLengkap}
                            onChange={(e) => handleManualFieldEdit("namaLengkap", e.target.value)}
                            placeholder="Nama sesuai dokumen"
                            className="text-sm mt-0.5"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-medium">NIK</label>
                          <Input
                            value={manualEditData.nik}
                            onChange={(e) => handleManualFieldEdit("nik", e.target.value)}
                            placeholder="Nomor Induk Kependudukan"
                            className="text-sm mt-0.5"
                          />
                        </div>
                        {doc.jenis === "paspor" && (
                          <div>
                            <label className="text-xs font-medium">Nomor Paspor</label>
                            <Input
                              value={manualEditData.nomorPaspor}
                              onChange={(e) => handleManualFieldEdit("nomorPaspor", e.target.value)}
                              placeholder="Nomor paspor"
                              className="text-sm mt-0.5"
                            />
                          </div>
                        )}
                        <div>
                          <label className="text-xs font-medium">Tanggal Lahir</label>
                          <Input
                            value={manualEditData.tanggalLahir}
                            onChange={(e) => handleManualFieldEdit("tanggalLahir", e.target.value)}
                            placeholder="YYYY-MM-DD"
                            className="text-sm mt-0.5"
                          />
                        </div>
                      </div>
                      <div className="flex gap-2 pt-2">
                        <Button
                          size="sm"
                          onClick={handleSaveManualData}
                          disabled={updating}
                        >
                          <Save className="mr-1.5 h-3.5 w-3.5" />
                          {updating ? "Menyimpan..." : "Simpan Data Manual"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setManualEditMode(false)}
                        >
                          Batal
                        </Button>
                      </div>
                    </div>
                  ) : (
                    /* --- OCR Results --- */
                    <>
                      <div className="flex items-center justify-between mb-2">
                        <h4 className="text-sm font-semibold">Hasil Ekstraksi OCR</h4>
                        {ocrFields.length > 0 && !editMode && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => { setEditMode(true); setChangesSaved(false); }}
                          >
                            <RefreshCw className="mr-1 h-3 w-3" />
                            Edit Hasil OCR
                          </Button>
                        )}
                      </div>

                      {ocrFields.length === 0 ? (
                        <div className="flex h-48 flex-col items-center justify-center rounded-lg border border-dashed gap-3">
                          <p className="text-sm text-muted-foreground">Belum ada data OCR untuk dokumen ini</p>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setOcrProcessing(true);
                              setTimeout(() => {
                                if (selectedReview) setOcrFields(generateOcrFields(selectedReview.dokumen));
                                setOcrProcessing(false);
                              }, 1200);
                            }}
                            disabled={ocrProcessing}
                          >
                            {ocrProcessing ? (
                              <>
                                <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                Memproses OCR...
                              </>
                            ) : (
                              <>
                                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                Proses OCR
                              </>
                            )}
                          </Button>
                        </div>
                      ) : (
                        <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                          {ocrFields.map((field) => {
                            const Icon = confidenceIcon(field.confidence);
                            const variant = field.confidence >= 0.85 ? "success" : field.confidence >= 0.7 ? "warning" : "destructive";
                            const isEdited = field.editedValue !== field.ocrValue;
                            return (
                              <div key={field.key} className="space-y-1">
                                <div className="flex items-center justify-between">
                                  <label className="text-xs font-medium text-muted-foreground">{field.label}</label>
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1 text-[10px] font-medium rounded-full px-1.5 py-0.5",
                                      variant === "success" && "bg-success/10 text-success",
                                      variant === "warning" && "bg-warning/10 text-warning",
                                      variant === "destructive" && "bg-destructive/10 text-destructive"
                                    )}
                                  >
                                    <Icon className="h-3 w-3" />
                                    {Math.round(field.confidence * 100)}%
                                  </span>
                                </div>
                                {editMode ? (
                                  <div>
                                    <Input
                                      value={field.editedValue}
                                      onChange={(e) => handleFieldEdit(field.key, e.target.value)}
                                      className={cn("text-sm", isEdited && "border-warning ring-1 ring-warning/20")}
                                    />
                                    {isEdited && (
                                      <p className="text-[10px] text-warning mt-0.5">
                                        OCR asli: <span className="line-through text-muted-foreground">{field.ocrValue}</span>
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <p className={cn(
                                    "text-sm py-1.5 px-3 rounded-md border border-transparent",
                                    changesSaved && isEdited && "bg-warning/5 border-warning/20"
                                  )}>
                                    {field.editedValue}
                                    {changesSaved && isEdited && (
                                      <span className="ml-1.5 text-[10px] text-warning">(dikoreksi)</span>
                                    )}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {doc.ocrData && (
                        <div className="mt-3 flex items-center gap-2">
                          <Badge
                            variant={doc.ocrData.confidence >= 0.85 ? "success" : doc.ocrData.confidence >= 0.6 ? "warning" : "destructive"}
                            size="sm"
                          >
                            OCR Confidence: {Math.round(doc.ocrData.confidence * 100)}%
                          </Badge>
                          <span className="text-[10px] text-muted-foreground">
                            Admin adalah validator final
                          </span>
                        </div>
                      )}

                      {/* Simpan Perubahan button */}
                      {editMode && (
                        <div className="mt-3">
                          <Button
                            size="sm"
                            onClick={() => { setEditMode(false); setChangesSaved(true); }}
                            className="w-full"
                          >
                            <Save className="mr-1.5 h-4 w-4" />
                            Simpan Perubahan (Stage Lokal)
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Revisi note input */}
              {showRevisiInput && (
                <div className="rounded-md border border-warning/30 bg-warning/5 p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-warning" />
                    <p className="text-sm font-medium">Alasan Revisi</p>
                  </div>
                  <textarea
                    value={revisiNote}
                    onChange={(e) => setRevisiNote(e.target.value)}
                    placeholder="Contoh: paspor blur, foto kurang jelas, nama tidak terbaca..."
                    rows={2}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none"
                  />
                </div>
              )}

              {/* Action Buttons */}
              {!manualEditMode && (
                <div className="flex flex-wrap gap-2 pt-3 border-t">
                  <Button
                    variant="default"
                    size="sm"
                    disabled={updating}
                    onClick={handleApprove}
                  >
                    <CheckCircle className="mr-1.5 h-4 w-4" />
                    Setujui
                  </Button>

                  {!showRevisiInput ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={updating}
                      onClick={() => setShowRevisiInput(true)}
                    >
                      <RefreshCw className="mr-1.5 h-4 w-4" />
                      Minta Revisi
                    </Button>
                  ) : (
                    <Button
                      variant="default"
                      size="sm"
                      disabled={updating || !revisiNote.trim()}
                      onClick={handleRevisi}
                    >
                      <Save className="mr-1.5 h-4 w-4" />
                      Kirim Revisi
                    </Button>
                  )}

                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={updating}
                    onClick={handleTolak}
                  >
                    <XCircle className="mr-1.5 h-4 w-4" />
                    Tolak
                  </Button>

                  {canEditManualData(doc.jenis, doc.dataStatus) && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setManualEditMode(true)}
                    >
                      <Edit3 className="mr-1.5 h-4 w-4" />
                      Edit Data Manual
                    </Button>
                  )}

                  {showRevisiInput && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => { setShowRevisiInput(false); setRevisiNote(""); }}
                    >
                      Batal Revisi
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* ================================================================ */}
      {/* REMINDER MASSAL MODAL                                            */}
      {/* ================================================================ */}
      <Modal
        open={showReminderModal}
        onClose={() => setShowReminderModal(false)}
        title="Kirim Reminder Massal"
        description={`${reminderCount} jamaah dengan dokumen belum lengkap`}
        size="default"
      >
        <div className="space-y-4">
          <div className="rounded-md border bg-muted/20 p-4">
            <p className="text-sm text-muted-foreground whitespace-pre-wrap">
              {`Assalamu'alaikum Wr. Wb.,

Yth. Bapak/Ibu Jamaah yang kami hormati,

Kami mengingatkan bahwa masih terdapat ${reminderCount} jamaah dengan kelengkapan dokumen yang belum memenuhi syarat. Mohon segera melengkapi dokumen berikut:

- Paspor (masa berlaku minimal 6 bulan)
- Pas Foto (background putih, 4x6)
- Sertifikat Vaksin (lengkap)
- KTP

Kelengkapan dokumen paling lambat 14 hari sebelum keberangkatan. Terima kasih atas perhatian dan kerjasamanya.

Jazakumullah khairan katsiran.

Wassalamu'alaikum Wr. Wb.
Tim Operasional`}
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowReminderModal(false)}>
              Batal
            </Button>
            <Button
              variant="default"
              onClick={() => {
                window.alert(`[MOCK] Reminder terkirim ke ${reminderCount} jamaah`);
                setShowReminderModal(false);
              }}
            >
              <Send className="h-4 w-4 mr-2" />
              Kirim
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default function DokumenPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 text-primary animate-spin" />
            <p className="text-xs text-muted-foreground">Memuat modul dokumen jamaah...</p>
          </div>
        </div>
      }
    >
      <DokumenPageContent />
    </Suspense>
  );
}
