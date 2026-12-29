import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db/client";
import { invoiceRepo } from "@/server/repositories";
import { getPackagePickupLifecycle } from "@/shared/lib/package-lifecycle";
import {
  deriveEquipmentPickupStatus,
  getDefaultUniformSizeCode,
  hasActiveEquipmentAddon,
  isEquipmentItemEligible,
  isEquipmentItemForJamaah,
  isReadyMadeUniformSelection,
  packageIncludesStandardEquipment,
  SERAGAM_JADI_SEWING_FEE_IDR,
} from "@/shared/lib/equipment-pickup";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = request.nextUrl;
  const paketId = searchParams.get("paketId") || undefined;
  const packageStatusFilter = searchParams.get("packageStatus");
  const statusFilter = searchParams.get("status") || undefined;
  const search = searchParams.get("search") || undefined;

  try {
    // Packages for dropdown filter
    const packageRows = await prisma.keberangkatan.findMany({
      select: {
        id: true,
        namaPaket: true,
        kodeIndividu: true,
        tanggalBerangkat: true,
        tanggalPulang: true,
        status: true,
      },
      orderBy: { tanggalBerangkat: "desc" },
    });
    const packages = packageRows.map((pkg) => ({
      ...pkg,
      pickupLifecycle: getPackagePickupLifecycle(pkg),
    }));
    const lifecycleFilteredPackageIds =
      packageStatusFilter === "active" || packageStatusFilter === "archived"
        ? packages.filter((pkg) => pkg.pickupLifecycle === packageStatusFilter).map((pkg) => pkg.id)
        : null;

    // Active warehouse list
    const gudangList = await prisma.masterGudang.findMany({
      where: { isActive: true },
      orderBy: { kodeGudang: "asc" },
    });

    // Master items for checklist with variants & stock per warehouse
    const masterItems = await prisma.masterPerlengkapan.findMany({
      where: { isActive: true },
      include: {
        ukuran: {
          include: {
            stokGudang: {
              include: {
                gudang: true,
              },
            },
          },
        },
      },
      orderBy: { name: "asc" },
    });

    const where: any = {
      status: { not: "batal" },
    };

    if (lifecycleFilteredPackageIds) {
      const requestedPackageIds = paketId && paketId !== "all"
        ? lifecycleFilteredPackageIds.includes(paketId) ? [paketId] : []
        : lifecycleFilteredPackageIds;
      where.group = {
        paketKeberangkatanId: { in: requestedPackageIds },
      };
    } else if (paketId && paketId !== "all") {
      where.group = {
        paketKeberangkatanId: paketId,
      };
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { namaLengkap: { contains: q, mode: "insensitive" } },
        { registrationId: { contains: q, mode: "insensitive" } },
        { nomorPaspor: { contains: q, mode: "insensitive" } },
        { nik: { contains: q, mode: "insensitive" } },
      ];
    }

    const jamaahList = await prisma.jamaah.findMany({
      where,
      include: {
        group: {
          include: {
            keberangkatan: { select: { id: true, namaPaket: true, tanggalBerangkat: true, hotelOptions: true } },
            registrationRequests: {
              select: { hotelUpgrade: true },
              orderBy: { createdAt: "desc" },
              take: 1,
            },
            anggota: { select: { id: true, namaLengkap: true, nomorPeserta: true, registrationId: true } },
            invoices: {
              include: {
                items: true,
              },
            },
          },
        },
        detailPengambilan: {
          include: {
            barang: true,
          },
        },
      },
      orderBy: [
        { registrationId: "asc" },
        { createdAt: "asc" },
      ],
    });

    // Calculate status counts
    let countTanpa = 0;
    let countBelumAmbil = 0;
    let countSebagian = 0;
    let countSudahAmbil = 0;

    const formattedJamaah = jamaahList.map((j: any) => {
      const selectedVariantName = j.group?.registrationRequests?.[0]?.hotelUpgrade;
      const packageIncludesEquipment = packageIncludesStandardEquipment(
        j.group?.keberangkatan?.hotelOptions,
        selectedVariantName,
        j.statusPerlengkapan
      );
      const hasAddon = hasActiveEquipmentAddon(
        j.group?.invoices || [],
        j.id,
        masterItems.flatMap((item) => [item.code, item.name]),
        (j.group?.anggota || []).map((member: any) => ({
          id: member.id,
          tokens: [member.namaLengkap, member.nomorPeserta, member.registrationId].filter(Boolean),
        })),
        j.group?.jumlahAnggota || 1
      );
      const allowedBarangIds = masterItems
        .filter((item) => item.tipePengambilan !== "SERENTAK_HARI_H")
        .filter((item) => isEquipmentItemForJamaah(item.genderTarget, j.jenisKelamin))
        .filter((item) => isEquipmentItemEligible(item.sifatPerlengkapan, packageIncludesEquipment, hasAddon))
        .map((item) => item.id);
      const eligibleChecklist = (j.detailPengambilan || []).filter((detail: any) => allowedBarangIds.includes(detail.barangId));
      const effectiveStatus = deriveEquipmentPickupStatus({
        packageIncludesEquipment,
        hasAddon,
        itemStatuses: allowedBarangIds.map((barangId) =>
          eligibleChecklist.some((detail: any) => detail.barangId === barangId && detail.status === "SUDAH") ? "SUDAH" : "BELUM"
        ),
      });

      if (effectiveStatus === "TANPA") countTanpa++;
      else if (effectiveStatus === "SUDAH_AMBIL") countSudahAmbil++;
      else if (effectiveStatus === "SEBAGIAN") countSebagian++;
      else countBelumAmbil++;

      return {
        id: j.id,
        registrationId: j.registrationId,
        nomorPeserta: j.nomorPeserta,
        namaLengkap: j.namaLengkap,
        jenisKelamin: j.jenisKelamin, // "L" | "P" | "LAKI_LAKI" | "PEREMPUAN"
        nomorTelepon: j.nomorTelepon,
        nomorPaspor: j.nomorPaspor,
        statusPerlengkapan: effectiveStatus,
        packageIncludesEquipment,
        hasAddon,
        allowedBarangIds,
        tanggalAmbilPerlengkapan: j.tanggalAmbilPerlengkapan,
        catatanPerlengkapan: j.catatanPerlengkapan,
        groupName: j.group?.namaGroup || "-",
        groupCode: j.group?.kodeRegistrasi || "-",
        paketId: j.group?.paketKeberangkatanId,
        namaPaket: j.group?.keberangkatan?.namaPaket || "-",
        tanggalKeberangkatan: j.group?.keberangkatan?.tanggalBerangkat,
        checklist: eligibleChecklist.map((dp: any) => {
          const kodeUkuran = dp.petugas?.match(/#UK:([^#]*)/)?.[1] || "";
          const petugasClean = (dp.petugas || "").replace(/#UK:[^#]*/g, "").replace(/#GD:[^#]*/g, "");
          return {
            barangId: dp.barangId,
            namaBarang: dp.barang?.name,
            code: dp.barang?.code,
            status: dp.status,
            tanggalAmbil: dp.tanggalAmbil,
            petugas: petugasClean,
            kodeUkuran: kodeUkuran || undefined,
          };
        }),
      };
    });

    // Filter by status if requested
    const filteredData = statusFilter && statusFilter !== "ALL"
      ? formattedJamaah.filter((j: any) => j.statusPerlengkapan === statusFilter)
      : formattedJamaah;

    return NextResponse.json({
      success: true,
      data: {
        packages,
        gudangList,
        masterItems,
        jamaah: filteredData,
        stats: {
          total: formattedJamaah.length,
          tanpa: countTanpa,
          belumAmbil: countBelumAmbil,
          sebagian: countSebagian,
          sudahAmbil: countSudahAmbil,
        },
      },
    });
  } catch (error) {
    return NextResponse.json({ success: false, message: (error as Error).message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { jamaahId, gudangId, tanggalAmbilPerlengkapan, catatanPerlengkapan } = body;
    const items = Array.isArray(body.items) ? body.items : [];

    if (!jamaahId) {
      return NextResponse.json({ success: false, message: "Jamaah ID wajib diisi" }, { status: 400 });
    }
    if (items.some((item: any) => !item?.barangId || !["SUDAH", "BELUM"].includes(item.status))) {
      return NextResponse.json({ success: false, message: "Checklist perlengkapan tidak valid" }, { status: 400 });
    }
    if (new Set(items.map((item: any) => item.barangId)).size !== items.length) {
      return NextResponse.json({ success: false, message: "Item checklist duplikat" }, { status: 400 });
    }

    const now = new Date();
    const petugasName = (session.user as any)?.name || "Admin";
    const result = await prisma.$transaction(async (tx) => {
      const jamaah = await tx.jamaah.findUnique({
        where: { id: jamaahId },
        include: {
          group: {
            include: {
              keberangkatan: { select: { hotelOptions: true } },
              registrationRequests: { select: { hotelUpgrade: true }, orderBy: { createdAt: "desc" }, take: 1 },
              anggota: { select: { id: true, namaLengkap: true, nomorPeserta: true, registrationId: true } },
              invoices: { include: { items: true } },
            },
          },
        },
      });
      if (!jamaah) throw new Error("Data jamaah tidak ditemukan");

      const packageIncludesEquipment = packageIncludesStandardEquipment(
        jamaah.group.keberangkatan.hotelOptions,
        jamaah.group.registrationRequests[0]?.hotelUpgrade,
        jamaah.statusPerlengkapan
      );
      const allMasterItems = await tx.masterPerlengkapan.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true },
      });
      const hasAddon = hasActiveEquipmentAddon(
        jamaah.group.invoices,
        jamaah.id,
        allMasterItems.flatMap((item) => [item.code, item.name]),
        jamaah.group.anggota.map((member) => ({
          id: member.id,
          tokens: [member.namaLengkap, member.nomorPeserta, member.registrationId].filter(Boolean),
        })),
        jamaah.group.jumlahAnggota
      );
      const masterItems = await tx.masterPerlengkapan.findMany({
        where: { id: { in: items.map((item: any) => item.barangId) }, isActive: true },
        include: { ukuran: true },
      });
      if (masterItems.length !== new Set(items.map((item: any) => item.barangId)).size) {
        throw new Error("Ada item perlengkapan yang tidak aktif atau tidak ditemukan");
      }
      const masterById = new Map(masterItems.map((item) => [item.id, item]));
      if (items.some((item: any) => !isEquipmentItemEligible(
        masterById.get(item.barangId)?.sifatPerlengkapan,
        packageIncludesEquipment,
        hasAddon
      ) || masterById.get(item.barangId)?.tipePengambilan === "SERENTAK_HARI_H" ||
        !isEquipmentItemForJamaah(masterById.get(item.barangId)?.genderTarget, jamaah.jenisKelamin))) {
        throw new Error("Item checklist tidak tersedia untuk paket atau entitlement add-on jamaah ini");
      }

      const itemStatuses = items.map((item: any) => item.status as "SUDAH" | "BELUM");
      const finalStatus = deriveEquipmentPickupStatus({ packageIncludesEquipment, hasAddon, itemStatuses });
      const warehouse = gudangId
        ? await tx.masterGudang.findFirst({ where: { id: gudangId, isActive: true } })
        : await tx.masterGudang.findFirst({ where: { isActive: true }, orderBy: { kodeGudang: "asc" } });
      if (items.some((item: any) => item.status === "SUDAH") && !warehouse) {
        throw new Error("Gudang aktif wajib dipilih untuk mencatat pengambilan");
      }

      for (const item of items) {
        const master = masterById.get(item.barangId)!;
        const existing = await tx.pengambilanPerlengkapanItem.findUnique({
          where: { jamaahId_barangId: { jamaahId, barangId: item.barangId } },
        });
        const transitioningToTaken = item.status === "SUDAH" && existing?.status !== "SUDAH";
        const transitioningToNotTaken = item.status === "BELUM" && existing?.status === "SUDAH";
        const isUniform = master.code.startsWith("SRG") || /seragam|batik/i.test(master.name);
        const selectedSizeCode = item.kodeUkuran || (isUniform
          ? getDefaultUniformSizeCode(master.ukuran.map((size) => size.kodeUkuran))
          : undefined);
        const selectedSize = selectedSizeCode
          ? master.ukuran.find((size) => size.kodeUkuran === selectedSizeCode)
          : master.ukuran[0];
        if (item.status === "SUDAH" && master.ukuran.length > 0 && !selectedSize) {
          throw new Error(`Ukuran untuk ${master.name} tidak valid`);
        }

        const oldWarehouseId = existing?.status === "SUDAH"
          ? existing.petugas?.match(/#GD:([^#]*)/)?.[1] || warehouse?.id
          : undefined;
        const oldSizeCode = existing?.status === "SUDAH"
          ? existing.petugas?.match(/#UK:([^#]*)/)?.[1] || item.kodeUkuran
          : undefined;
        const oldSize = oldSizeCode
          ? master.ukuran.find((size) => size.kodeUkuran === oldSizeCode)
          : master.ukuran[0];
        const locationChanged = existing?.status === "SUDAH" && item.status === "SUDAH" && (
          oldWarehouseId !== warehouse?.id || oldSize?.id !== selectedSize?.id
        );

        if (transitioningToNotTaken || locationChanged) {
          if (!oldWarehouseId) throw new Error(`Gudang pengambilan lama untuk ${master.name} tidak diketahui`);
          if (master.ukuran.length > 0 && !oldSize) throw new Error(`Ukuran pengambilan lama untuk ${master.name} tidak diketahui`);
          await tx.masterPerlengkapan.update({ where: { id: master.id }, data: { stokTersedia: { increment: 1 } } });
          if (oldSize) {
            await tx.stokGudangItem.upsert({
              where: { gudangId_ukuranId: { gudangId: oldWarehouseId, ukuranId: oldSize.id } },
              create: { gudangId: oldWarehouseId, ukuranId: oldSize.id, stokTersedia: 1 },
              update: { stokTersedia: { increment: 1 } },
            });
          }
          await tx.perlengkapanMutasi.create({
            data: {
              barangId: master.id,
              gudangId: oldWarehouseId,
              tipe: "MASUK",
              jumlah: 1,
              keterangan: `${locationChanged ? "Pemindahan" : "Pembatalan"} pengambilan jamaah ${jamaah.id}; ukuran ${oldSize?.kodeUkuran || "tanpa-varian"}`,
              petugas: petugasName,
            },
          });
        }

        if (transitioningToTaken || locationChanged) {
          const aggregate = await tx.masterPerlengkapan.updateMany({
            where: { id: master.id, stokTersedia: { gt: 0 } },
            data: { stokTersedia: { decrement: 1 } },
          });
          if (aggregate.count !== 1) throw new Error(`Stok agregat ${master.name} tidak mencukupi`);
          if (selectedSize && warehouse) {
            const warehouseStock = await tx.stokGudangItem.updateMany({
              where: { gudangId: warehouse.id, ukuranId: selectedSize.id, stokTersedia: { gt: 0 } },
              data: { stokTersedia: { decrement: 1 } },
            });
            if (warehouseStock.count !== 1) throw new Error(`Stok ${master.name} ukuran ${selectedSize.kodeUkuran} di gudang tidak mencukupi`);
          }
          await tx.perlengkapanMutasi.create({
            data: {
              barangId: master.id,
              gudangId: warehouse?.id,
              tipe: "KELUAR",
              jumlah: 1,
              keterangan: `Pengambilan jamaah ${jamaah.id}; ukuran ${selectedSize?.kodeUkuran || "tanpa-varian"}`,
              petugas: petugasName,
            },
          });
        }

        const metadata = item.status === "SUDAH"
          ? `${petugasName}#UK:${selectedSize?.kodeUkuran || ""}#GD:${warehouse?.id || ""}`
          : petugasName;
        await tx.pengambilanPerlengkapanItem.upsert({
          where: { jamaahId_barangId: { jamaahId, barangId: item.barangId } },
          update: {
            status: item.status,
            tanggalAmbil: item.status === "SUDAH" ? (tanggalAmbilPerlengkapan ? new Date(tanggalAmbilPerlengkapan) : now) : null,
            petugas: metadata,
          },
          create: {
            jamaahId,
            barangId: item.barangId,
            status: item.status,
            tanggalAmbil: item.status === "SUDAH" ? (tanggalAmbilPerlengkapan ? new Date(tanggalAmbilPerlengkapan) : now) : null,
            petugas: metadata,
          },
        });
      }

      const updatedJamaah = await tx.jamaah.update({
        where: { id: jamaahId },
        data: {
          statusPerlengkapan: finalStatus,
          tanggalAmbilPerlengkapan: finalStatus === "SUDAH_AMBIL" || finalStatus === "SEBAGIAN"
            ? (tanggalAmbilPerlengkapan ? new Date(tanggalAmbilPerlengkapan) : now)
            : null,
          catatanPerlengkapan: catatanPerlengkapan !== undefined ? catatanPerlengkapan : undefined,
        },
      });
      return { jamaah: updatedJamaah };
    }, { isolationLevel: "Serializable", timeout: 30_000 });

    // This fee applies only to a selected ready-made uniform. KAIN and other equipment
    // continue to use their normal invoice items and dynamic qty * unit price calculation.
    let billingWarning: string | undefined;
    try {
      const fullJamaah = await prisma.jamaah.findUnique({
        where: { id: jamaahId },
        include: { group: { include: { invoices: { include: { items: true }, orderBy: { createdAt: "asc" } } } } },
      });
      if (fullJamaah?.group) {
        const seragamMasters = await prisma.masterPerlengkapan.findMany({
          where: { OR: [{ code: { startsWith: "SRG" } }, { name: { contains: "seragam", mode: "insensitive" } }, { name: { contains: "batik", mode: "insensitive" } }] },
          select: { id: true },
        });
        const seragamIds = new Set(seragamMasters.map((seragam) => seragam.id));
        const tookSeragamJadi = items.some((item: any) => isReadyMadeUniformSelection({
          isUniform: seragamIds.has(item.barangId),
          status: item.status,
          sizeCode: item.kodeUkuran,
        }));
        const matchesJahit = (description: string) => {
          const lower = description.toLocaleLowerCase();
          const identifiesJamaah = [fullJamaah.namaLengkap, fullJamaah.nomorPeserta, fullJamaah.registrationId]
            .some((value) => value && description.includes(value));
          return identifiesJamaah && (lower.includes("ongkos jahit") || lower.includes("jahit seragam"));
        };
        const relevantInvoices = fullJamaah.group.invoices.filter((invoice) =>
          invoice.status !== "cancelled" && (!invoice.jamaahId || invoice.jamaahId === jamaahId)
        );
        const allItems = relevantInvoices.flatMap((invoice) => invoice.items);
        const activeJahits = allItems.filter((item) => item.status === "active" && matchesJahit(item.deskripsi || ""));
        const activeJahit = activeJahits[0];

        if (tookSeragamJadi) {
          if (activeJahit) {
            if (activeJahit.qty !== 1 || activeJahit.hargaSatuan !== SERAGAM_JADI_SEWING_FEE_IDR || activeJahit.jumlah !== SERAGAM_JADI_SEWING_FEE_IDR) {
              await prisma.invoiceItem.update({
                where: { id: activeJahit.id },
                data: { qty: 1, hargaSatuan: SERAGAM_JADI_SEWING_FEE_IDR, jumlah: SERAGAM_JADI_SEWING_FEE_IDR },
              });
              await invoiceRepo.recalculate(activeJahit.invoiceId);
            }
            for (const duplicate of activeJahits.slice(1)) {
              await invoiceRepo.cancelItem(duplicate.id, petugasName, "Duplikat ongkos jahit seragam jadi disinkronkan");
            }
          } else {
            let targetInvoiceId = relevantInvoices.find((invoice) => invoice.id.startsWith("BILL-"))?.id
              || relevantInvoices[0]?.id;
            if (!targetInvoiceId) targetInvoiceId = (await invoiceRepo.ensureInitialGroupLedger(fullJamaah.group.id))?.id;
            if (targetInvoiceId) {
              await invoiceRepo.addItem(targetInvoiceId, {
                kategori: "tambahan",
                deskripsi: `Ongkos Jahit Seragam Batik (${fullJamaah.namaLengkap})`,
                qty: 1,
                hargaSatuan: SERAGAM_JADI_SEWING_FEE_IDR,
                jumlah: SERAGAM_JADI_SEWING_FEE_IDR,
                status: "active",
              });
            } else {
              billingWarning = "Seragam jadi tercatat, tetapi invoice untuk ongkos jahit belum tersedia.";
            }
          }
        } else {
          for (const activeJahitItem of activeJahits) {
            await invoiceRepo.cancelItem(activeJahitItem.id, petugasName, "Ganti ke Bahan Kain / Batal Seragam Jadi");
          }
        }
      }
    } catch (invoiceErr) {
      console.error("[PICKUP SEWING BILLING ERROR]", invoiceErr);
      billingWarning = "Checklist tersimpan, tetapi sinkronisasi ongkos jahit invoice gagal. Periksa Manajemen Invoice.";
    }

    return NextResponse.json({ success: true, data: result.jamaah, billingWarning });
  } catch (error) {
    return NextResponse.json({ success: false, message: (error as Error).message }, { status: 500 });
  }
}
