import {
  SuratKeluar,
  SuratTugasDinas,
  PembuatSuratRecord,
  IdentitasSekolah,
  SKKBM,
  SKTugasTambahan,
  SKPanitiaASTS,
} from '../types';
import { extractNomorUrutFromNoSurat } from './suratTemplates';

/**
 * Helper to generate standard agenda format dynamically based on document number.
 * Example:
 * - noSurat: "090/065/SMP.02/ST/VIII/2026" and typeCode: "ST" -> "065/ST/2026"
 * - noSurat: "094/066/SPPD/SMP.02/VIII/2026" and typeCode: "SPPD" -> "066/SPPD/2026"
 */
export function generateAgendaFromNoSurat(noSurat: string | undefined | null, typeCode: 'ST' | 'SPPD' | 'SK'): string {
  if (!noSurat) {
    return `001/${typeCode}/2026`;
  }
  const num = extractNomorUrutFromNoSurat(noSurat);
  const yearMatch = noSurat.match(/\b(20\d{2})\b/);
  const year = yearMatch ? yearMatch[1] : '2026';
  if (num !== null) {
    const padded = String(num).padStart(3, '0');
    return `${padded}/${typeCode}/${year}`;
  }
  return `001/${typeCode}/${year}`;
}

/**
 * Konversi record Surat Perintah Tugas (SPT) menjadi entri Buku Agenda Surat Keluar
 * (Dipertahankan sebagai fallback untuk kompatibilitas tipe lama jika dipanggil langsung)
 */
export function convertSuratTugasToSuratKeluar(
  tugas: SuratTugasDinas,
  identitas: IdentitasSekolah,
  _existingAgenda?: string,
  _existingSuratKeluarList: SuratKeluar[] = []
): SuratKeluar {
  return convertSuratTugasToSuratKeluarSPT(tugas, identitas);
}

/**
 * Konversi record Surat Perintah Tugas (SPT) menjadi entri Buku Agenda Surat Keluar (SPT saja)
 */
export function convertSuratTugasToSuratKeluarSPT(
  tugas: SuratTugasDinas,
  identitas: IdentitasSekolah
): SuratKeluar {
  const personilNames = (tugas.personil || [])
    .map((p) => p.nama)
    .filter(Boolean)
    .join(', ') || 'Personil Sekolah';

  const kode = tugas.kodeKlasifikasi || tugas.noSuratTugas?.split('/')[0] || '090';
  const noAgenda = generateAgendaFromNoSurat(tugas.noSuratTugas, 'ST');

  const statusVerif: SuratKeluar['statusVerifikasi'] =
    tugas.status === 'Terbit' || tugas.status === 'Selesai Dilaksanakan'
      ? 'Sudah Dikirim'
      : 'Draf';

  return {
    id: `SK-ST-${tugas.id}-SPT`,
    noAgenda,
    noSurat: tugas.noSuratTugas,
    kodeKlasifikasi: kode,
    tanggalSurat: tugas.tanggalSurat || tugas.tanggalBerangkat || new Date().toISOString().split('T')[0],
    tujuanSurat: `${tugas.tempatTujuan} (Ditugaskan: ${personilNames})`,
    perihal: `Surat Perintah Tugas (SPT): ${tugas.maksudTugas}`,
    sifat: 'Penting',
    lampiran: '1 Lembar (SPT)',
    pengonsep: `${identitas.namaKepalaTU || 'Rustam, S.Pd.I'} (Ka TU)`,
    penandatangan: identitas.namaKepalaSekolah || 'ADRIS, S.Pd.,M.Si',
    nipPenandatangan: identitas.nipKepalaSekolah || '19710110 199412 1 0012',
    isiSuratRingkas: `Penugasan dinas ke ${tugas.tempatTujuan} selama ${tugas.lamaHari} hari (${tugas.tanggalBerangkat} s.d ${tugas.tanggalKembali}). Dasar: ${tugas.dasarPenugasan}`,
    statusVerifikasi: statusVerif,
    statusDrive: tugas.statusDrive || 'Lokal Saja',
    lampiranNama: `SPT_${(tugas.noSuratTugas || 'tugas').replace(/[/\\?%*:|"<>]/g, '_')}.pdf`,
    sumberModul: 'surat-tugas',
    referensiId: tugas.id,
  };
}

/**
 * Konversi record Surat Perintah Tugas (SPT) menjadi entri Buku Agenda Surat Keluar (SPPD saja)
 */
export function convertSuratTugasToSuratKeluarSPPD(
  tugas: SuratTugasDinas,
  identitas: IdentitasSekolah
): SuratKeluar {
  const personilNames = (tugas.personil || [])
    .map((p) => p.nama)
    .filter(Boolean)
    .join(', ') || 'Personil Sekolah';

  const kode = '094'; // SPPD standar 094
  const noAgenda = generateAgendaFromNoSurat(tugas.noSPPD, 'SPPD');

  const statusVerif: SuratKeluar['statusVerifikasi'] =
    tugas.status === 'Terbit' || tugas.status === 'Selesai Dilaksanakan'
      ? 'Sudah Dikirim'
      : 'Draf';

  return {
    id: `SK-ST-${tugas.id}-SPPD`,
    noAgenda,
    noSurat: tugas.noSPPD || `094/xxxx/SPPD/SMP.02/2026`,
    kodeKlasifikasi: kode,
    tanggalSurat: tugas.tanggalSurat || tugas.tanggalBerangkat || new Date().toISOString().split('T')[0],
    tujuanSurat: `${tugas.tempatTujuan} (Ditugaskan: ${personilNames})`,
    perihal: `Surat Perjalanan Dinas (SPPD): ${tugas.maksudTugas}`,
    sifat: 'Penting',
    lampiran: '1 Berkas (SPPD)',
    pengonsep: `${identitas.namaKepalaTU || 'Rustam, S.Pd.I'} (Ka TU)`,
    penandatangan: identitas.namaKepalaSekolah || 'ADRIS, S.Pd.,M.Si',
    nipPenandatangan: identitas.nipKepalaSekolah || '19710110 199412 1 0012',
    isiSuratRingkas: `Surat Perjalanan Dinas (SPPD) ke ${tugas.tempatTujuan} selama ${tugas.lamaHari} hari (${tugas.tanggalBerangkat} s.d ${tugas.tanggalKembali}). Beban Anggaran: ${tugas.bebanAnggaran}`,
    statusVerifikasi: statusVerif,
    statusDrive: tugas.statusDrive || 'Lokal Saja',
    lampiranNama: `SPPD_${(tugas.noSPPD || 'sppd').replace(/[/\\?%*:|"<>]/g, '_')}.pdf`,
    sumberModul: 'surat-tugas',
    referensiId: tugas.id,
  };
}

/**
 * Konversi record Pembuat Surat menjadi entri Buku Agenda Surat Keluar
 */
export function convertPembuatSuratToSuratKeluar(
  surat: PembuatSuratRecord,
  identitas: IdentitasSekolah,
  existingAgenda?: string,
  existingSuratKeluarList: SuratKeluar[] = []
): SuratKeluar {
  const subjek = surat.subjekData;
  const tujuanStr =
    surat.targetSubjek === 'siswa'
      ? `Siswa: ${subjek.nama} (Kelas ${subjek.kelas || '-'} / NISN ${subjek.nisn || '-'})`
      : `PTK: ${subjek.nama} (NIP: ${subjek.nip || '-'}, ${subjek.jabatan || 'Guru'})`;

  const kode = surat.kodeKlasifikasi || surat.noSurat?.split('/')[0] || '400.3.5';

  let noAgenda = existingAgenda;
  if (!noAgenda) {
    const extracted = extractNomorUrutFromNoSurat(surat.noSurat);
    if (extracted !== null) {
      noAgenda = generateAgendaFromNoSurat(surat.noSurat, 'SK');
    } else {
      let maxNum = 0;
      existingSuratKeluarList.forEach((sk) => {
        const match = (sk.noAgenda || '').match(/^(\d+)/);
        if (match) {
          const n = parseInt(match[1], 10);
          if (!isNaN(n) && n > maxNum) maxNum = n;
        }
      });
      const nextNum = String(maxNum + 1).padStart(3, '0');
      noAgenda = `${nextNum}/SK/2026`;
    }
  }

  const statusVerif: SuratKeluar['statusVerifikasi'] =
    surat.status === 'Terbit' ? 'Sudah Dikirim' : 'Draf';

  return {
    id: `SK-PS-${surat.id}`,
    noAgenda,
    noSurat: surat.noSurat || '',
    kodeKlasifikasi: kode,
    tanggalSurat: surat.tanggalSurat || new Date().toISOString().split('T')[0],
    tujuanSurat: tujuanStr,
    perihal: `${surat.jenisSuratNama} - a.n. ${subjek.nama}`,
    sifat: 'Biasa',
    lampiran: '1 Lembar',
    pengonsep: `${identitas.namaKepalaTU || 'Rustam, S.Pd.I'} (Ka TU)`,
    penandatangan: surat.penandatangan?.nama || identitas.namaKepalaSekolah || 'ADRIS, S.Pd.,M.Si',
    nipPenandatangan: surat.penandatangan?.nip || identitas.nipKepalaSekolah || '19710110 199412 1 0012',
    isiSuratRingkas: surat.perihal
      ? `${surat.perihal}. Keperluan: ${surat.detailSurat?.keperluan || '-'}`
      : `Penerbitan ${surat.jenisSuratNama}`,
    statusVerifikasi: statusVerif,
    statusDrive: surat.statusDrive || 'Lokal Saja',
    lampiranNama: `${(surat.jenisSuratNama || 'surat').replace(/[^a-zA-Z0-9]/g, '_')}_${(subjek.nama || 'subjek').replace(/[^a-zA-Z0-9]/g, '_')}.pdf`,
    sumberModul: 'pembuat-surat',
    referensiId: surat.id,
  };
}

/**
 * Konversi dokumen SK KBM & Beban Ajar menjadi entri Buku Agenda Surat Keluar
 */
export function convertSKKBMToSuratKeluar(
  sk: SKKBM,
  identitas: IdentitasSekolah
): SuratKeluar {
  const noSK = (sk.noSK || '').trim();
  const kode = noSK.split('/')[0]?.trim() || '400.3.12.2';
  const noAgenda = generateAgendaFromNoSurat(noSK, 'SK');
  const guruCount = (sk.daftarGuru || []).length;

  return {
    id: `SK-KBM-${sk.id}`,
    noAgenda,
    noSurat: noSK,
    kodeKlasifikasi: kode,
    tanggalSurat: sk.tanggalSK || new Date().toISOString().split('T')[0],
    tujuanSurat: `Dewan Guru & Staf SMPN 2 Puriala (${guruCount} PTK)`,
    perihal: `SK KBM & Beban Ajar (${sk.semester} T.P. ${sk.tahunAjaran}): ${sk.tentang || 'Pembagian Tugas Mengajar'}`,
    sifat: 'Penting',
    lampiran: '1 Berkas (Lampiran Pembagian Tugas)',
    pengonsep: `${identitas.namaKepalaTU || 'Rustam, S.Pd.I'} (Ka TU)`,
    penandatangan: identitas.namaKepalaSekolah || 'ADRIS, S.Pd.,M.Si',
    nipPenandatangan: identitas.nipKepalaSekolah || '19710110 199412 1 0012',
    isiSuratRingkas: `SK Pembagian Tugas Guru & Beban Mengajar Semester ${sk.semester} T.P. ${sk.tahunAjaran} (${guruCount} guru).`,
    statusVerifikasi: 'Sudah Dikirim',
    statusDrive: sk.statusDrive || 'Lokal Saja',
    lampiranNama: `SK_KBM_${(noSK || 'sk').replace(/[/\\?%*:|"<>]/g, '_')}.html`,
    sumberModul: 'sk-kbm',
    referensiId: sk.id,
  };
}

/**
 * Konversi kelompok SK Tugas Tertentu / Tambahan (dikelompokkan per noSK) menjadi entri Buku Agenda Surat Keluar
 */
export function convertSKTugasGroupToSuratKeluar(
  items: SKTugasTambahan[],
  identitas: IdentitasSekolah
): SuratKeluar {
  const rep = items[0];
  const noSK = (rep.noSK || '').trim();
  const kode = noSK.split('/')[0]?.trim() || '400.3.12.2';
  const noAgenda = generateAgendaFromNoSurat(noSK, 'SK');
  const sampleNames = items
    .slice(0, 3)
    .map((i) => i.namaPetugas)
    .filter(Boolean)
    .join(', ');
  const hasSavedDrive = items.some((i) => i.statusDrive === 'Tersimpan');

  return {
    id: `SK-TT-${rep.id}`,
    noAgenda,
    noSurat: noSK,
    kodeKlasifikasi: kode,
    tanggalSurat: rep.tanggalSK || new Date().toISOString().split('T')[0],
    tujuanSurat: `Dewan Guru & PTK (${items.length} Personil Tugas Tertentu)`,
    perihal: `SK Tugas Tertentu / Tambahan (${rep.semester || 'Ganjil'} T.P. ${rep.tahunAjaran}): ${rep.tentang || `Pembagian Tugas Tertentu T.P. ${rep.tahunAjaran}`}`,
    sifat: 'Penting',
    lampiran: '1 Berkas (Lampiran Tugas Tertentu)',
    pengonsep: `${identitas.namaKepalaTU || 'Rustam, S.Pd.I'} (Ka TU)`,
    penandatangan: identitas.namaKepalaSekolah || 'ADRIS, S.Pd.,M.Si',
    nipPenandatangan: identitas.nipKepalaSekolah || '19710110 199412 1 0012',
    isiSuratRingkas: `Penetapan tugas tambahan untuk ${items.length} PTK (${sampleNames}${items.length > 3 ? ', dll.' : ''}).`,
    statusVerifikasi: 'Sudah Dikirim',
    statusDrive: hasSavedDrive ? 'Tersimpan' : rep.statusDrive || 'Lokal Saja',
    lampiranNama: `SK_Tugas_${(noSK || 'sk').replace(/[/\\?%*:|"<>]/g, '_')}.html`,
    sumberModul: 'sk-tugas',
    referensiId: rep.id,
  };
}

/**
 * Konversi dokumen SK Panitia ASTS / UTS menjadi entri Buku Agenda Surat Keluar
 */
export function convertSKPanitiaASTSToSuratKeluar(
  sk: SKPanitiaASTS,
  identitas: IdentitasSekolah
): SuratKeluar {
  const noSK = (sk.noSK || '').trim();
  const num = sk.nomorUrut || extractNomorUrutFromNoSurat(noSK) || 76;
  const yearMatch = (noSK || sk.tanggalSK || '').match(/\b(20\d{2})\b/);
  const year = yearMatch ? yearMatch[1] : '2026';
  const padNomor = String(num).padStart(3, '0');
  const kode = sk.kodeKlasifikasi?.trim() || noSK.split('/')[0]?.trim() || '400.3.12.2';
  const id =
    sk.agendaSuratId ||
    (sk.id && sk.id.startsWith('sk-panitia-asts') ? sk.id : `sk-panitia-asts-${sk.id || 'aktif'}`);

  return {
    id,
    noAgenda: `${padNomor}/SK-ASTS/${year}`,
    noSurat: noSK,
    kodeKlasifikasi: kode,
    tanggalSurat: sk.tanggalSK || new Date().toISOString().split('T')[0],
    tujuanSurat: `Dewan Guru & Panitia Pelaksana ASTS (${(sk.susunanPanitia || []).length} Personil)`,
    perihal: sk.tentang || `SK Panitia Pelaksana ASTS/UTS Semester ${sk.semester} T.P. ${sk.tahunAjaran}`,
    sifat: 'Penting',
    lampiran: '1 Berkas',
    pengonsep: `${identitas.namaKepalaTU || 'Rustam, S.Pd.I'} (Ka TU / Kurikulum)`,
    penandatangan: identitas.namaKepalaSekolah || 'ADRIS, S.Pd.,M.Si',
    nipPenandatangan: identitas.nipKepalaSekolah || '19710110 199412 1 0012',
    isiSuratRingkas: `SK Panitia Pelaksana Asesmen Tengah Semester (ASTS) ${sk.semester} T.P. ${sk.tahunAjaran}.`,
    statusVerifikasi: 'Sudah Dikirim',
    statusDrive: sk.statusDrive || 'Lokal Saja',
    lampiranNama: `SK_Panitia_ASTS_${(noSK || 'asts').replace(/[/\\?%*:|"<>]/g, '_')}.html`,
    sumberModul: 'sk-panitia-asts',
    referensiId: sk.id,
  };
}

/**
 * Tambah atau perbarui satu Surat Tugas di Buku Agenda Surat Keluar
 * Aturan Wajib: melanjutkan nomor urut terakhir dan diletakkan di baris paling bawah nomor surat yang ada.
 */
export function upsertSuratTugasInSuratKeluar(
  currentSuratKeluar: SuratKeluar[],
  tugas: SuratTugasDinas,
  identitas: IdentitasSekolah
): SuratKeluar[] {
  const normSpt = (tugas.noSuratTugas || '').trim().toLowerCase();
  const normSppd = (tugas.noSPPD || '').trim().toLowerCase();

  // Filter out any legacy entries or duplicate noSurat rows for this reference ID
  const result = currentSuratKeluar.filter((sk) => {
    if (
      sk.referensiId === tugas.id ||
      sk.id === `SK-ST-${tugas.id}` ||
      sk.id === `SK-ST-${tugas.id}-SPT` ||
      sk.id === `SK-ST-${tugas.id}-SPPD`
    ) {
      return false;
    }
    const skNo = (sk.noSurat || '').trim().toLowerCase();
    if (skNo && ((normSpt && skNo === normSpt) || (normSppd && skNo === normSppd))) {
      return false;
    }
    return true;
  });

  // 1. Create SPT entry and push at the bottom of the array
  if (tugas.noSuratTugas) {
    const sptRecord = convertSuratTugasToSuratKeluarSPT(tugas, identitas);
    result.push(sptRecord);
  }

  // 2. Create SPPD entry (if noSPPD is present) and push at the bottom of the array
  if (tugas.noSPPD) {
    const sppdRecord = convertSuratTugasToSuratKeluarSPPD(tugas, identitas);
    result.push(sppdRecord);
  }

  return result;
}

/**
 * Tambah atau perbarui satu entri Pembuat Surat di Buku Agenda Surat Keluar
 * Aturan Wajib: diletakkan di baris paling bawah.
 */
export function upsertPembuatSuratInSuratKeluar(
  currentSuratKeluar: SuratKeluar[],
  surat: PembuatSuratRecord,
  identitas: IdentitasSekolah
): SuratKeluar[] {
  const normNo = (surat.noSurat || '').trim().toLowerCase();
  const result = currentSuratKeluar.filter((sk) => {
    if (sk.referensiId === surat.id || sk.id === `SK-PS-${surat.id}`) {
      return false;
    }
    const skNo = (sk.noSurat || '').trim().toLowerCase();
    if (skNo && normNo && skNo === normNo) {
      return false;
    }
    return true;
  });
  if (normNo) {
    const created = convertPembuatSuratToSuratKeluar(surat, identitas, undefined, result);
    result.push(created);
  }
  return result;
}

/**
 * Tambah atau perbarui satu entri SK KBM & Beban Ajar di Buku Agenda Surat Keluar
 */
export function upsertSKKBMInSuratKeluar(
  currentSuratKeluar: SuratKeluar[],
  sk: SKKBM,
  identitas: IdentitasSekolah
): SuratKeluar[] {
  const normNo = (sk.noSK || '').trim().toLowerCase();
  const result = currentSuratKeluar.filter((item) => {
    if (item.referensiId === sk.id || item.id === `SK-KBM-${sk.id}`) {
      return false;
    }
    const itemNo = (item.noSurat || '').trim().toLowerCase();
    if (itemNo && normNo && itemNo === normNo) {
      return false;
    }
    return true;
  });
  if (normNo) {
    result.push(convertSKKBMToSuratKeluar(sk, identitas));
  }
  return result;
}

/**
 * Sinkronkan seluruh SK Tugas Tambahan (dikelompokkan per Nomor SK unik) ke Buku Agenda Surat Keluar
 */
export function syncSKTugasTambahanInSuratKeluar(
  currentSuratKeluar: SuratKeluar[],
  skTugasList: SKTugasTambahan[],
  identitas: IdentitasSekolah
): SuratKeluar[] {
  const grouped = new Map<string, SKTugasTambahan[]>();
  (skTugasList || []).forEach((item) => {
    const normNo = (item.noSK || '').trim().toLowerCase();
    if (!normNo) return;
    const arr = grouped.get(normNo) || [];
    arr.push(item);
    grouped.set(normNo, arr);
  });

  const result = currentSuratKeluar.filter((sk) => {
    if (sk.sumberModul === 'sk-tugas' || sk.id.startsWith('SK-TT-')) {
      return false;
    }
    const skNo = (sk.noSurat || '').trim().toLowerCase();
    if (skNo && grouped.has(skNo)) {
      return false;
    }
    return true;
  });

  grouped.forEach((items) => {
    result.push(convertSKTugasGroupToSuratKeluar(items, identitas));
  });

  return result;
}

/**
 * Tambah atau perbarui SK Panitia ASTS/UTS ke Buku Agenda Surat Keluar
 */
export function upsertSKPanitiaASTSInSuratKeluar(
  currentSuratKeluar: SuratKeluar[],
  sk: SKPanitiaASTS,
  identitas: IdentitasSekolah
): SuratKeluar[] {
  const normNo = (sk.noSK || '').trim().toLowerCase();
  const targetRecord = convertSKPanitiaASTSToSuratKeluar(sk, identitas);

  const result = currentSuratKeluar.filter((item) => {
    if (
      item.id === targetRecord.id ||
      (sk.agendaSuratId && item.id === sk.agendaSuratId) ||
      item.referensiId === sk.id ||
      (item.id.startsWith('sk-panitia-asts') && sk.id === 'sk-panitia-asts-aktif')
    ) {
      return false;
    }
    const itemNo = (item.noSurat || '').trim().toLowerCase();
    if (itemNo && normNo && itemNo === normNo) {
      return false;
    }
    return true;
  });

  if (normNo) {
    result.push(targetRecord);
  }
  return result;
}

/**
 * Hapus entri tersinkronisasi di Surat Keluar berdasarkan referensiId
 */
export function removeModuleFromSuratKeluar(
  currentSuratKeluar: SuratKeluar[],
  referensiId: string
): SuratKeluar[] {
  return currentSuratKeluar.filter(
    (sk) =>
      sk.referensiId !== referensiId &&
      sk.id !== referensiId &&
      sk.id !== `SK-ST-${referensiId}` &&
      sk.id !== `SK-ST-${referensiId}-SPT` &&
      sk.id !== `SK-ST-${referensiId}-SPPD` &&
      sk.id !== `SK-PS-${referensiId}` &&
      sk.id !== `SK-KBM-${referensiId}` &&
      sk.id !== `SK-TT-${referensiId}` &&
      sk.id !== `sk-panitia-asts-${referensiId}`
  );
}

/**
 * Sinkronisasi seluruh 5 modul persuratan & SK ke Menu Surat Keluar:
 * 1. SK KBM & Beban Ajar
 * 2. SK Tugas Tertentu / Tambahan
 * 3. SK Panitia ASTS / UTS
 * 4. Surat Tugas Dinas (SPT & SPPD)
 * 5. Pembuat Surat
 */
export function syncAllModulesToSuratKeluar(
  currentSuratKeluar: SuratKeluar[],
  suratTugasList: SuratTugasDinas[],
  pembuatSuratList: PembuatSuratRecord[],
  identitas: IdentitasSekolah,
  skKBMList: SKKBM[] = [],
  skTugasTambahanList: SKTugasTambahan[] = [],
  skPanitiaASTSList: SKPanitiaASTS[] = []
): SuratKeluar[] {
  const moduleNoSuratSet = new Set<string>();
  (suratTugasList || []).forEach((st) => {
    if (st.noSuratTugas) moduleNoSuratSet.add(st.noSuratTugas.trim().toLowerCase());
    if (st.noSPPD) moduleNoSuratSet.add(st.noSPPD.trim().toLowerCase());
  });
  (pembuatSuratList || []).forEach((ps) => {
    if (ps.noSurat) moduleNoSuratSet.add(ps.noSurat.trim().toLowerCase());
  });
  (skKBMList || []).forEach((sk) => {
    if (sk.noSK) moduleNoSuratSet.add(sk.noSK.trim().toLowerCase());
  });
  const skTugasGroups = new Map<string, SKTugasTambahan[]>();
  (skTugasTambahanList || []).forEach((tt) => {
    const normNo = (tt.noSK || '').trim().toLowerCase();
    if (!normNo) return;
    moduleNoSuratSet.add(normNo);
    const arr = skTugasGroups.get(normNo) || [];
    arr.push(tt);
    skTugasGroups.set(normNo, arr);
  });
  const hasSavedASTS = (skPanitiaASTSList || []).length > 0;
  (skPanitiaASTSList || []).forEach((asts) => {
    if (asts.noSK) moduleNoSuratSet.add(asts.noSK.trim().toLowerCase());
  });

  // Filter out all auto-synced entries and any matching noSurat duplicates to avoid corruption
  const resultList = currentSuratKeluar.filter((sk) => {
    if (
      sk.sumberModul === 'surat-tugas' ||
      sk.sumberModul === 'pembuat-surat' ||
      sk.sumberModul === 'sk-kbm' ||
      sk.sumberModul === 'sk-tugas' ||
      sk.id.startsWith('SK-ST-') ||
      sk.id.startsWith('SK-PS-') ||
      sk.id.startsWith('SK-KBM-') ||
      sk.id.startsWith('SK-TT-') ||
      sk.id.startsWith('sk-sync-')
    ) {
      return false;
    }
    if (
      hasSavedASTS &&
      (sk.sumberModul === 'sk-panitia-asts' ||
        sk.id.startsWith('sk-panitia-asts') ||
        (sk.noAgenda && sk.noAgenda.includes('SK-ASTS')))
    ) {
      return false;
    }
    const skNo = (sk.noSurat || '').trim().toLowerCase();
    if (skNo && moduleNoSuratSet.has(skNo)) {
      return false;
    }
    return true;
  });

  // 1. Rebuild and push SK KBM & Beban Ajar
  (skKBMList || []).forEach((sk) => {
    if (sk.noSK && sk.noSK.trim()) {
      resultList.push(convertSKKBMToSuratKeluar(sk, identitas));
    }
  });

  // 2. Rebuild and push SK Tugas Tertentu (per unique noSK)
  skTugasGroups.forEach((items) => {
    resultList.push(convertSKTugasGroupToSuratKeluar(items, identitas));
  });

  // 3. Rebuild and push SK Panitia ASTS / UTS
  (skPanitiaASTSList || []).forEach((asts) => {
    if (asts.noSK && asts.noSK.trim()) {
      resultList.push(convertSKPanitiaASTSToSuratKeluar(asts, identitas));
    }
  });

  // 4. Rebuild and push Surat Tugas (separated into SPT and SPPD)
  (suratTugasList || []).forEach((st) => {
    if (st.noSuratTugas) {
      resultList.push(convertSuratTugasToSuratKeluarSPT(st, identitas));
    }
    if (st.noSPPD) {
      resultList.push(convertSuratTugasToSuratKeluarSPPD(st, identitas));
    }
  });

  // 5. Rebuild and push Pembuat Surat
  (pembuatSuratList || []).forEach((ps) => {
    if (ps.noSurat && ps.noSurat.trim()) {
      resultList.push(convertPembuatSuratToSuratKeluar(ps, identitas, undefined, resultList));
    }
  });

  return resultList;
}
