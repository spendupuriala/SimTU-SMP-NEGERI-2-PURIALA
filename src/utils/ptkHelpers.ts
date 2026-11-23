import { GuruPTK, IdentitasSekolah } from '../types';

const PTK_DIRTY_KEY = 'SIPEDAS_PTK_UNSYNCED_LOCAL';
const PTK_LAST_MODIFIED_KEY = 'SIPEDAS_PTK_LAST_MODIFIED_AT';
const PTK_LAST_SYNCED_KEY = 'SIPEDAS_PTK_LAST_SYNCED_AT';

export const markPTKLocalEdited = (): void => {
  try {
    localStorage.setItem(PTK_DIRTY_KEY, '1');
    localStorage.setItem(PTK_LAST_MODIFIED_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
};

export const markPTKSyncedToSheet = (): void => {
  try {
    localStorage.removeItem(PTK_DIRTY_KEY);
    localStorage.setItem(PTK_LAST_SYNCED_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
};

export const hasUnsyncedLocalPTKEdits = (): boolean => {
  try {
    return localStorage.getItem(PTK_DIRTY_KEY) === '1';
  } catch {
    return false;
  }
};

export const normalizeNIP = (nip?: string): string => {
  if (!nip) return '';
  return String(nip).replace(/\D/g, '');
};

export const normalizePersonName = (name?: string): string => {
  if (!name) return '';
  return String(name)
    .toLowerCase()
    .replace(/^(drs\.|dra\.|dr\.|prof\.|h\.|hj\.|ust\.|ir\.)\s*/gi, '')
    .replace(/,\s*(s\.?\s*pd\.?|m\.?\s*pd\.?|s\.?\s*kom\.?|m\.?\s*kom\.?|s\.?\s*ag\.?|m\.?\s*ag\.?|s\.?\s*si\.?|m\.?\s*si\.?|s\.?\s*t\.?|m\.?\s*t\.?|s\.?\s*sos\.?|m\.?\s*ap\.?|s\.?\s*e\.?|m\.?\s*m\.?|s\.?\s*h\.?|gr\.?)+/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

export const formatPTKFullName = (g?: Partial<GuruPTK> | null): string => {
  if (!g) return '';
  const base = String(g.namaLengkap || (g as any).nama || '').trim();
  if (!base) return '';

  const front = String(g.gelarDepan || '').trim();
  const back = String(g.gelarBelakang || '').trim();

  let result = base;
  if (front && !result.toLowerCase().startsWith(front.toLowerCase())) {
    result = `${front} ${result}`;
  }
  if (back) {
    const normalizedBack = back.replace(/\s+/g, '').toLowerCase();
    const normalizedResult = result.replace(/\s+/g, '').toLowerCase();
    if (!normalizedResult.includes(normalizedBack)) {
      result = `${result}, ${back}`;
    }
  }
  return result.trim();
};

export const getPTKPangkatGol = (g?: Partial<GuruPTK> | null, fallback = '-'): string => {
  if (!g) return fallback;
  const gol = String(g.golongan || '').trim();
  const pangkat = String(g.pangkatGolongan || '').trim();
  if (gol && gol !== '-') return gol;
  if (pangkat && pangkat !== '-') return pangkat;
  return gol || pangkat || fallback;
};

export const findPTKMatch = (
  ptkList: GuruPTK[] = [],
  query: { id?: string; nip?: string; nuptk?: string; nama?: string }
): GuruPTK | undefined => {
  if (!ptkList || ptkList.length === 0) return undefined;

  // 1. Exact ID match
  if (query.id) {
    const byId = ptkList.find((p) => p.id && p.id === query.id);
    if (byId) return byId;
  }

  // 2. Normalized NIP match (>= 8 digits)
  const qNip = normalizeNIP(query.nip);
  if (qNip.length >= 8) {
    const byNip = ptkList.find((p) => {
      const pNip = normalizeNIP(p.nip);
      return pNip.length >= 8 && pNip === qNip;
    });
    if (byNip) return byNip;
  }

  // 3. Normalized NUPTK match (>= 8 digits)
  const qNuptk = normalizeNIP(query.nuptk);
  if (qNuptk.length >= 8) {
    const byNuptk = ptkList.find((p) => {
      const pNuptk = normalizeNIP(p.nuptk);
      return pNuptk.length >= 8 && pNuptk === qNuptk;
    });
    if (byNuptk) return byNuptk;
  }

  // 4. Normalized Core Name match
  const qCore = normalizePersonName(query.nama);
  if (qCore.length >= 4) {
    const byExactCore = ptkList.find((p) => {
      const pCore = normalizePersonName(formatPTKFullName(p));
      return pCore.length >= 4 && pCore === qCore;
    });
    if (byExactCore) return byExactCore;

    // Raw lowercase equality fallback (handles partial names if exact equals)
    const qRaw = String(query.nama || '').toLowerCase().trim();
    const byRaw = ptkList.find((p) => {
      const pFull = formatPTKFullName(p).toLowerCase().trim();
      const pRaw = String(p.namaLengkap || '').toLowerCase().trim();
      return pFull === qRaw || pRaw === qRaw;
    });
    if (byRaw) return byRaw;
  }

  return undefined;
};

export const findPrincipalFromPTK = (ptkList: GuruPTK[] = []): GuruPTK | undefined => {
  if (!ptkList || ptkList.length === 0) return undefined;
  const definitive = ptkList.find((g) => {
    const j = String(g.jabatan || '').toLowerCase();
    const t = String(g.jenisPTK || '').toLowerCase();
    const isKepsek = j.includes('kepala sekolah') || t.includes('kepala sekolah');
    const isDeputy = j.includes('wakil') || j.includes('wakasek') || j.includes('plt') || j.includes('pjs');
    return isKepsek && !isDeputy;
  });
  if (definitive) return definitive;

  return ptkList.find((g) => {
    const j = String(g.jabatan || '').toLowerCase();
    return j.includes('kepala sekolah') && !j.includes('wakil') && !j.includes('wakasek');
  });
};

export const findKepalaTUFromPTK = (ptkList: GuruPTK[] = []): GuruPTK | undefined => {
  if (!ptkList || ptkList.length === 0) return undefined;
  return ptkList.find((g) => {
    const j = String(g.jabatan || '').toLowerCase();
    const t = String(g.jenisPTK || '').toLowerCase();
    return (
      j.includes('kepala tata usaha') ||
      j.includes('kepala urusan tata usaha') ||
      j.includes('koordinator tata usaha') ||
      j.includes('koordinator urusan tata usaha') ||
      j.includes('ka. tu') ||
      j.includes('ka tu') ||
      ((j.includes('tata usaha') || t.includes('tata usaha')) &&
        (j.includes('kepala') || j.includes('koordinator') || j.includes('ka.')))
    );
  });
};

export const resolvePrincipalInfo = (
  ptkList: GuruPTK[] = [],
  identitas?: Partial<IdentitasSekolah>
): { nama: string; nip: string; pangkatGol: string } => {
  const kepsek = findPrincipalFromPTK(ptkList);
  if (kepsek) {
    return {
      nama: formatPTKFullName(kepsek) || identitas?.namaKepalaSekolah || 'Kepala Sekolah',
      nip: (kepsek.nip && kepsek.nip !== '-' ? kepsek.nip : identitas?.nipKepalaSekolah) || '-',
      pangkatGol: getPTKPangkatGol(kepsek, identitas?.pangkatKepsek || 'Pembina Tk. I, IV/b'),
    };
  }
  return {
    nama: identitas?.namaKepalaSekolah || 'ADRIS, S.Pd.,M.Si',
    nip: identitas?.nipKepalaSekolah || '19710110 199412 1 0012',
    pangkatGol: identitas?.pangkatKepsek || 'Pembina Tk. I, IV/b',
  };
};

export const resolveKaTUInfo = (
  ptkList: GuruPTK[] = [],
  identitas?: Partial<IdentitasSekolah>
): { nama: string; nip: string; pangkatGol: string } => {
  const katu = findKepalaTUFromPTK(ptkList);
  if (katu) {
    return {
      nama: formatPTKFullName(katu) || identitas?.namaKepalaTU || 'Kepala Tata Usaha',
      nip: (katu.nip && katu.nip !== '-' ? katu.nip : identitas?.nipKepalaTU) || '-',
      pangkatGol: getPTKPangkatGol(katu, 'Penata Tk. I, III/d'),
    };
  }
  return {
    nama: identitas?.namaKepalaTU || 'Rustam, S.Pd.I',
    nip: identitas?.nipKepalaTU || '19790415 200801 1 014',
    pangkatGol: 'Penata Tk. I, III/d',
  };
};

export const syncIdentitasWithPTK = (
  identitas: IdentitasSekolah,
  ptkList: GuruPTK[] = []
): IdentitasSekolah => {
  if (!ptkList || ptkList.length === 0) return identitas;

  const kepsek = findPrincipalFromPTK(ptkList);
  const katu = findKepalaTUFromPTK(ptkList);

  const nextNamaKepsek = kepsek ? formatPTKFullName(kepsek) : identitas.namaKepalaSekolah;
  const nextNipKepsek =
    kepsek && kepsek.nip && kepsek.nip !== '-' ? kepsek.nip : identitas.nipKepalaSekolah;
  const nextPangkatKepsek = kepsek
    ? getPTKPangkatGol(kepsek, identitas.pangkatKepsek)
    : identitas.pangkatKepsek;

  const nextNamaKaTU = katu ? formatPTKFullName(katu) : identitas.namaKepalaTU;
  const nextNipKaTU =
    katu && katu.nip && katu.nip !== '-' ? katu.nip : identitas.nipKepalaTU;

  if (
    nextNamaKepsek === identitas.namaKepalaSekolah &&
    nextNipKepsek === identitas.nipKepalaSekolah &&
    nextPangkatKepsek === identitas.pangkatKepsek &&
    nextNamaKaTU === identitas.namaKepalaTU &&
    nextNipKaTU === identitas.nipKepalaTU
  ) {
    return identitas;
  }

  return {
    ...identitas,
    namaKepalaSekolah: nextNamaKepsek,
    nipKepalaSekolah: nextNipKepsek,
    pangkatKepsek: nextPangkatKepsek,
    namaKepalaTU: nextNamaKaTU,
    nipKepalaTU: nextNipKaTU,
  };
};

/**
 * Merges PTK records pulled from Google Sheets/Drive with existing local PTK records
 * so that:
 * - Sheet row order and edited fields from Sheet are strictly preserved (and deleted rows are removed)
 * - Existing IDs and real berkasDigital attachments are preserved instead of replaced by random IDs/mocks
 * - Dual fields (golongan / pangkatGolongan, tmtPengangkatan / tmtKerja) are always synchronized
 */
export const mergePTKListsPreservingDetails = (
  incoming: GuruPTK[],
  existing: GuruPTK[] = []
): GuruPTK[] => {
  if (!Array.isArray(incoming)) return existing;

  return incoming.map((item, idx) => {
    const match = findPTKMatch(existing, {
      id: item.id,
      nip: item.nip,
      nuptk: item.nuptk,
      nama: item.namaLengkap,
    });

    const resolvedGol = getPTKPangkatGol(item, getPTKPangkatGol(match, '-'));
    const resolvedTmt =
      item.tmtPengangkatan || item.tmtKerja || match?.tmtPengangkatan || match?.tmtKerja || '';

    const incomingBerkas = Array.isArray(item.berkasDigital)
      ? item.berkasDigital.filter((b) => b.namaFile !== 'SK_Pangkat_Berkala.pdf' || b.driveFileId)
      : [];
    const existingBerkas = Array.isArray(match?.berkasDigital)
      ? match!.berkasDigital.filter((b) => b.namaFile !== 'SK_Pangkat_Berkala.pdf' || b.driveFileId)
      : [];

    const mergedBerkas =
      incomingBerkas.length > 0
        ? incomingBerkas
        : existingBerkas;

    return {
      ...match,
      ...item,
      id: match?.id || item.id || `ptk-${idx + 1}`,
      namaLengkap: formatPTKFullName(item) || item.namaLengkap,
      gelarDepan: '',
      gelarBelakang: '',
      golongan: resolvedGol,
      pangkatGolongan: resolvedGol,
      tmtPengangkatan: resolvedTmt,
      tmtKerja: resolvedTmt,
      berkasDigital: mergedBerkas,
    };
  });
};
