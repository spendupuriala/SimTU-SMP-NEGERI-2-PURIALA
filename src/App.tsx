import React, { useState, useEffect, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X, RefreshCw, CloudDownload } from 'lucide-react';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { Dashboard } from './components/Dashboard';
import { SuratMasukModule } from './components/SuratMasukModule';
import { SuratKeluarModule } from './components/SuratKeluarModule';
import { BukuAgendaModule } from './components/BukuAgendaModule';
import { SKKBMModule } from './components/SKKBMModule';
import { SKTugasTambahanModule } from './components/SKTugasTambahanModule';
import { SKPanitiaASTSModule } from './components/SKPanitiaASTSModule';
import { SuratTugasDinasModule } from './components/SuratTugasDinasModule';
import { PembuatSuratModule } from './components/PembuatSuratModule';
import { BukuIndukModule } from './components/BukuIndukModule';
import { PPDBRaporModule } from './components/PPDBRaporModule';
import { AlumniIjazahModule } from './components/AlumniIjazahModule';
import { GuruPTKModule } from './components/GuruPTKModule';
import { DriveExplorerModule } from './components/DriveExplorerModule';
import { PengaturanModule } from './components/PengaturanModule';

import {
  ActiveTab,
  DatabaseState,
  SuratMasuk,
  SuratKeluar,
  SKKBM,
  SKTugasTambahan,
  SKPanitiaASTS,
  SuratTugasDinas,
  PembuatSuratRecord,
  Siswa,
  AlumniIjazah,
  GuruPTK,
  DriveFolder,
  DriveFile,
  IdentitasSekolah,
  KodeKlasifikasiSurat,
} from './types';
import { getStoredData, saveStoredData, resetToInitialData } from './utils/storage';
import { DEFAULT_KODE_KLASIFIKASI, fetchKodeKlasifikasiFromSheet } from './services/googleSheets';
import {
  upsertSuratTugasInSuratKeluar,
  upsertPembuatSuratInSuratKeluar,
  upsertSKKBMInSuratKeluar,
  syncSKTugasTambahanInSuratKeluar,
  upsertSKPanitiaASTSInSuratKeluar,
  removeModuleFromSuratKeluar,
  syncAllModulesToSuratKeluar,
} from './utils/syncPersuratan';
import {
  initAuth,
  googleSignIn,
  logoutGoogle,
  getAccessToken,
  setAccessToken,
  invalidateGoogleAuth,
  verifyGoogleAccessToken,
  getStoredGoogleUser,
  getValidStoredToken,
  hasStoredSession,
} from './services/googleAuth';
import {
  getDriveQuotaAndUser,
  uploadDatabaseBackupToDrive,
  syncLiveDatabaseToTataUsahaFolder,
  GoogleDriveQuota,
  loadSuratTugasDataFromDrive,
  loadPembuatSuratDataFromDrive,
  saveGuruPTKDataToDrive,
  loadGuruPTKDataFromDrive,
} from './services/googleDrive';
import { runCentralSync } from './services/centralSync';
import { notifyGlobalSync, subscribeToGlobalSync } from './services/globalSync';
import {
  syncIdentitasWithPTK,
  mergePTKListsPreservingDetails,
  hasUnsyncedLocalPTKEdits,
  markPTKLocalEdited,
  markPTKSyncedToSheet,
} from './utils/ptkHelpers';

export default function App() {
  const [data, setData] = useState<DatabaseState>(() => {
    const initial = getStoredData();
    return {
      ...initial,
      identitasSekolah: syncIdentitasWithPTK(initial.identitasSekolah, initial.guruPTK || []),
    };
  });
  const latestDataRef = React.useRef<DatabaseState>(data);
  useEffect(() => {
    latestDataRef.current = data;
  }, [data]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [syncToast, setSyncToast] = useState<{ message: string; type: 'info' | 'success' | 'error' } | null>(null);

  // Kode Klasifikasi Master List (Synchronized across Surat Keluar, Surat Tugas, Pembuat Surat)
  const [kodeKlasifikasiList, setKodeKlasifikasiList] = useState<KodeKlasifikasiSurat[]>(DEFAULT_KODE_KLASIFIKASI);

  // Google Auth & Drive State - Lazy initialized from persistent storage so refresh NEVER loses login
  const [googleUser, setGoogleUser] = useState<any | null>(() => getStoredGoogleUser());
  const [googleToken, setGoogleToken] = useState<string | null>(() => getValidStoredToken());
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [driveQuota, setDriveQuota] = useState<GoogleDriveQuota | null>(null);

  // Auto-sync status to Google Drive Folder "TATA USAHA"
  const [autoSyncStatus, setAutoSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [lastSyncedTime, setLastSyncedTime] = useState<string | null>(null);
  const [realtimeNotification, setRealtimeNotification] = useState<{
    moduleName: string;
    updatedBy: string;
    actionType: 'CREATE' | 'UPDATE' | 'DRIVE_SYNC';
    timestamp: string;
  } | null>(null);
  const isFirstSyncRef = React.useRef(true);
  const [isDriveDataLoaded, setIsDriveDataLoaded] = useState(false);

  // Auto-sync status specifically for Google Sheet "Data Guru & PTK"
  const [guruSheetSyncStatus, setGuruSheetSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [guruSheetInfo, setGuruSheetInfo] = useState<{
    fileName: string;
    webViewLink?: string;
    lastUpdated?: string;
  } | null>(null);
  const pendingGuruSheetSyncRef = React.useRef(false);
  const guruSheetSyncTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Show Toast helper
  const showToast = (message: string, type: 'info' | 'success' | 'error' = 'info', duration: number = 3500) => {
    setSyncToast({ message, type });
    setTimeout(() => {
      setSyncToast(null);
    }, duration);
  };

  // Synchronize state changes to localStorage and Firestore real-time status
  const updateData = useCallback(
    (
      newDataOrUpdater: DatabaseState | ((prev: DatabaseState) => DatabaseState),
      moduleName?: string,
      actionType: 'CREATE' | 'UPDATE' | 'DRIVE_SYNC' = 'UPDATE'
    ) => {
      setData((prev) => {
        const next =
          typeof newDataOrUpdater === 'function' ? newDataOrUpdater(prev) : newDataOrUpdater;
        saveStoredData(next);
        return next;
      });
      if (moduleName) {
        const email = googleUser?.email || googleUser?.displayName || 'spendupuriala@gmail.com';
        notifyGlobalSync(moduleName, email, actionType);
      }
    },
    [googleUser]
  );

  // Refresh Google Drive Quota info
  const refreshQuota = useCallback(async (token: string) => {
    if (!token) return;
    try {
      const quota = await getDriveQuotaAndUser(token);
      setDriveQuota(quota);
    } catch (err: any) {
      console.warn('Could not fetch Google Drive quota:', err);
    }
  }, []);

  // Initialize Firebase Auth listener (Auto-connects to Drive on mount if session exists)
  useEffect(() => {
    const handleAuthExpired = () => {
      setGoogleToken(null);
      setDriveQuota(null);
      setAutoSyncStatus('idle');
      setIsDriveDataLoaded(false);
      showToast(
        'Sesi Google Drive telah berakhir. Silakan klik "Hubungkan Google" untuk menyambung kembali.',
        'info',
        5000
      );
    };

    window.addEventListener('simtu-auth-expired', handleAuthExpired);

    const unsubscribe = initAuth(
      (user, token) => {
        setGoogleUser(user);
        if (token) {
          setGoogleToken(token);
          setAccessToken(token);
          refreshQuota(token);
        }
      },
      () => {
        // Only clear if the user genuinely has no stored session
        if (!hasStoredSession()) {
          setGoogleUser(null);
          setGoogleToken(null);
          setAccessToken(null);
          setDriveQuota(null);
          setAutoSyncStatus('idle');
        }
      }
    );
    return () => {
      window.removeEventListener('simtu-auth-expired', handleAuthExpired);
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [refreshQuota]);

  // Real-time listener for database modifications in other active sessions
  useEffect(() => {
    const unsubscribe = subscribeToGlobalSync((newData) => {
      // Validate that this update is fresh (less than 15 seconds old)
      // to avoid showing historic/stale notifications on app startup
      const isFresh = newData.updatedAt 
        ? (Date.now() - newData.updatedAt.toMillis() < 15000)
        : true;

      const currentUserEmail = googleUser?.email || googleUser?.displayName || 'spendupuriala@gmail.com';
      
      if (isFresh && newData.updatedBy !== currentUserEmail) {
        setRealtimeNotification({
          moduleName: newData.moduleName,
          updatedBy: newData.updatedBy,
          actionType: newData.actionType,
          timestamp: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
        });
      }
    });

    return () => unsubscribe();
  }, [googleUser]);

  // Load Surat Tugas, Pembuat Surat, and Data Guru & PTK from Google Drive / Sheet when connected
  useEffect(() => {
    if (!googleToken) {
      setIsDriveDataLoaded(false);
      return;
    }

    let active = true;
    const loadArchives = async () => {
      try {
        setIsSyncing(true);
        const hasLocalUnsyncedPTK = hasUnsyncedLocalPTKEdits();
        const [driveSuratTugas, drivePembuatSurat, drivePTKRes] = await Promise.all([
          loadSuratTugasDataFromDrive(googleToken),
          loadPembuatSuratDataFromDrive(googleToken),
          loadGuruPTKDataFromDrive(googleToken, latestDataRef.current.guruPTK).catch(() => null),
        ]);

        if (!active) return;

        let hasChanges = false;
        let shouldPushLocalPTKToSheet = false;
        let snapshotToPush: GuruPTK[] = latestDataRef.current.guruPTK;

        setData((prev) => {
          const updatedData = { ...prev };

          if (driveSuratTugas && Array.isArray(driveSuratTugas)) {
            const driveIds = new Set(driveSuratTugas.map((d: any) => d.id));
            const localOnly = (prev.suratTugas || []).filter((t) => !driveIds.has(t.id));
            updatedData.suratTugas = [...driveSuratTugas, ...localOnly];
            hasChanges = true;
          }

          if (drivePembuatSurat && Array.isArray(drivePembuatSurat)) {
            const driveIds = new Set(drivePembuatSurat.map((d: any) => d.id));
            const localOnly = (prev.pembuatSurat || []).filter((p) => !driveIds.has(p.id));
            updatedData.pembuatSurat = [...drivePembuatSurat, ...localOnly];
            hasChanges = true;
          }

          if (hasLocalUnsyncedPTK) {
            // Preserve local PTK edits that haven't been pushed to Sheet yet
            shouldPushLocalPTKToSheet = true;
            snapshotToPush = prev.guruPTK || [];
            updatedData.identitasSekolah = syncIdentitasWithPTK(updatedData.identitasSekolah, updatedData.guruPTK || []);
          } else if (drivePTKRes && Array.isArray(drivePTKRes.data) && drivePTKRes.data.length > 0) {
            updatedData.guruPTK = mergePTKListsPreservingDetails(drivePTKRes.data, prev.guruPTK || []);
            updatedData.identitasSekolah = syncIdentitasWithPTK(updatedData.identitasSekolah, updatedData.guruPTK);
            markPTKSyncedToSheet();
            hasChanges = true;
          }

          if (hasChanges || shouldPushLocalPTKToSheet) {
            updatedData.suratKeluar = syncAllModulesToSuratKeluar(
              updatedData.suratKeluar || [],
              updatedData.suratTugas || [],
              updatedData.pembuatSurat || [],
              updatedData.identitasSekolah,
              updatedData.skKBM || [],
              updatedData.skTugasTambahan || [],
              updatedData.skPanitiaASTS || []
            );
            saveStoredData(updatedData);
            latestDataRef.current = updatedData;
            return updatedData;
          }
          return prev;
        });

        if (shouldPushLocalPTKToSheet && snapshotToPush.length > 0) {
          saveGuruPTKDataToDrive(googleToken, snapshotToPush)
            .then((res) => {
              markPTKSyncedToSheet();
              setGuruSheetSyncStatus('synced');
              setGuruSheetInfo({
                fileName: res.fileName,
                webViewLink: res.webViewLink,
                lastUpdated: res.lastUpdated,
              });
            })
            .catch((e) => console.warn('Push pending local PTK failed on load:', e));
        }

        if (hasChanges) {
          showToast('Data Guru & PTK serta Arsip Surat diselaraskan dari Google Drive!', 'success');
        }
      } catch (err: any) {
        console.warn('Error pulling archives from Google Drive:', err);
      } finally {
        if (active) {
          setIsDriveDataLoaded(true);
          setIsSyncing(false);
        }
      }
    };

    loadArchives();

    return () => {
      active = false;
    };
  }, [googleToken]);

  // REAL-TIME AUTO-SYNC: Sync every state update directly to Google Drive Folder "TATA USAHA"
  useEffect(() => {
    if (!googleToken || !isDriveDataLoaded) {
      setAutoSyncStatus('idle');
      return;
    }

    // Initial sync when token becomes available
    if (isFirstSyncRef.current) {
      isFirstSyncRef.current = false;
      syncLiveDatabaseToTataUsahaFolder(googleToken, data)
        .then(() => {
          setAutoSyncStatus('synced');
          setLastSyncedTime(new Date().toLocaleTimeString('id-ID'));
        })
        .catch((e: any) => {
          console.warn('Initial Tata Usaha drive sync skipped/delayed:', e?.message || e);
          setAutoSyncStatus('idle');
        });
      return;
    }

    // Debounced sync for continuous modifications (e.g. Surat Masuk & Surat Keluar edits)
    setAutoSyncStatus('syncing');
    const timer = setTimeout(async () => {
      try {
        await syncLiveDatabaseToTataUsahaFolder(googleToken, data);
        setAutoSyncStatus('synced');
        setLastSyncedTime(new Date().toLocaleTimeString('id-ID'));
      } catch (err: any) {
        console.warn('Auto sync to Google Drive folder TATA USAHA warning:', err?.message || err);
        setAutoSyncStatus('idle');
      }
    }, 1500);

    return () => clearTimeout(timer);
  }, [data, googleToken, isDriveDataLoaded]);

  // Initial Sync: Pastikan seluruh 5 modul (SK KBM, SK Tugas, SK Panitia ASTS, Surat Tugas, Pembuat Surat) tersinkronisasi ke Menu Surat Keluar saat aplikasi dimuat
  useEffect(() => {
    setData((prev) => {
      if (
        (prev.suratTugas && prev.suratTugas.length > 0) ||
        (prev.pembuatSurat && prev.pembuatSurat.length > 0) ||
        (prev.skKBM && prev.skKBM.length > 0) ||
        (prev.skTugasTambahan && prev.skTugasTambahan.length > 0) ||
        (prev.skPanitiaASTS && prev.skPanitiaASTS.length > 0)
      ) {
        const syncedSuratKeluar = syncAllModulesToSuratKeluar(
          prev.suratKeluar || [],
          prev.suratTugas || [],
          prev.pembuatSurat || [],
          prev.identitasSekolah,
          prev.skKBM || [],
          prev.skTugasTambahan || [],
          prev.skPanitiaASTS || []
        );

        if (JSON.stringify(syncedSuratKeluar) !== JSON.stringify(prev.suratKeluar || [])) {
          const updated = {
            ...prev,
            suratKeluar: syncedSuratKeluar,
          };
          saveStoredData(updated);
          return updated;
        }
      }
      return prev;
    });
  }, []);

  // Connect Google Drive
  const handleConnectGoogle = async () => {
    setIsGoogleLoading(true);
    try {
      const res = await googleSignIn();
      if (res && res.accessToken) {
        setGoogleUser(res.user);
        setGoogleToken(res.accessToken);
        await refreshQuota(res.accessToken);

        // Safely pull existing archives & Data Guru & PTK from Google Drive / Sheet first
        const hasLocalUnsyncedPTK = hasUnsyncedLocalPTKEdits();
        const [driveSuratTugas, drivePembuatSurat, drivePTKRes] = await Promise.all([
          loadSuratTugasDataFromDrive(res.accessToken),
          loadPembuatSuratDataFromDrive(res.accessToken),
          loadGuruPTKDataFromDrive(res.accessToken, latestDataRef.current.guruPTK).catch(() => null),
        ]);

        let syncedSnapshot: DatabaseState = latestDataRef.current;
        let shouldPushLocalPTK = false;
        setData((prev) => {
          let hasChanges = false;
          const updatedData = { ...prev };

          if (driveSuratTugas && Array.isArray(driveSuratTugas)) {
            const driveIds = new Set(driveSuratTugas.map((d: any) => d.id));
            const localOnly = (prev.suratTugas || []).filter((t) => !driveIds.has(t.id));
            updatedData.suratTugas = [...driveSuratTugas, ...localOnly];
            hasChanges = true;
          }

          if (drivePembuatSurat && Array.isArray(drivePembuatSurat)) {
            const driveIds = new Set(drivePembuatSurat.map((d: any) => d.id));
            const localOnly = (prev.pembuatSurat || []).filter((p) => !driveIds.has(p.id));
            updatedData.pembuatSurat = [...drivePembuatSurat, ...localOnly];
            hasChanges = true;
          }

          if (hasLocalUnsyncedPTK) {
            shouldPushLocalPTK = true;
            updatedData.identitasSekolah = syncIdentitasWithPTK(updatedData.identitasSekolah, updatedData.guruPTK || []);
            hasChanges = true;
          } else if (drivePTKRes && Array.isArray(drivePTKRes.data) && drivePTKRes.data.length > 0) {
            updatedData.guruPTK = mergePTKListsPreservingDetails(drivePTKRes.data, prev.guruPTK || []);
            updatedData.identitasSekolah = syncIdentitasWithPTK(updatedData.identitasSekolah, updatedData.guruPTK);
            markPTKSyncedToSheet();
            hasChanges = true;
          }

          if (hasChanges) {
            updatedData.suratKeluar = syncAllModulesToSuratKeluar(
              updatedData.suratKeluar || [],
              updatedData.suratTugas || [],
              updatedData.pembuatSurat || [],
              updatedData.identitasSekolah,
              updatedData.skKBM || [],
              updatedData.skTugasTambahan || [],
              updatedData.skPanitiaASTS || []
            );
            saveStoredData(updatedData);
            syncedSnapshot = updatedData;
            latestDataRef.current = updatedData;
            return updatedData;
          }
          syncedSnapshot = prev;
          return prev;
        });

        if (shouldPushLocalPTK && syncedSnapshot.guruPTK?.length > 0) {
          saveGuruPTKDataToDrive(res.accessToken, syncedSnapshot.guruPTK)
            .then((sheetRes) => {
              markPTKSyncedToSheet();
              setGuruSheetSyncStatus('synced');
              setGuruSheetInfo({
                fileName: sheetRes.fileName,
                webViewLink: sheetRes.webViewLink,
                lastUpdated: sheetRes.lastUpdated,
              });
            })
            .catch((e) => console.warn('Push pending PTK failed on connect:', e));
        }

        // Immediately sync to TATA USAHA folder with the latest integrated state
        await syncLiveDatabaseToTataUsahaFolder(res.accessToken, syncedSnapshot);
        setIsDriveDataLoaded(true);

        setAutoSyncStatus('synced');
        setLastSyncedTime(new Date().toLocaleTimeString('id-ID'));
        showToast(
          `Google Drive Terhubung! Data disinkronkan ke Folder "TATA USAHA" (Akun: ${res.user.email || 'Sekolah'})`,
          'success'
        );
      }
    } catch (error: any) {
      const errorCode = error?.code || '';
      const errorMsg = error?.message || '';
      if (
        errorCode === 'auth/popup-closed-by-user' ||
        errorCode === 'auth/cancelled-popup-request' ||
        errorMsg.includes('popup-closed-by-user') ||
        errorMsg.includes('cancelled-popup-request')
      ) {
        // User voluntarily closed popup, ignore
        return;
      }
      console.warn('Login warning:', error);
      showToast(`Gagal menghubungkan Google Drive: ${error?.message || 'Login gagal'}`, 'error');
    } finally {
      setIsGoogleLoading(false);
    }
  };

  // Disconnect Google Drive
  const handleDisconnectGoogle = async () => {
    try {
      await logoutGoogle();
      setGoogleUser(null);
      setGoogleToken(null);
      setDriveQuota(null);
      setAutoSyncStatus('idle');
      showToast('Koneksi Google Drive telah diputuskan.', 'info');
    } catch (error: any) {
      console.error('Logout error:', error);
    }
  };

  // Cloud Synchronization: Pull-only (One-Way Fetch) from Google Drive & Sheets
  const handleSync = async () => {
    setIsSyncing(true);
    showToast('Sedang menarik data terbaru dari Google Drive (Satu Arah)...', 'info', 3000);

    try {
      if (googleToken) {
        const result = await runCentralSync(googleToken, data);
        updateData(result.updatedData, 'Semua Modul', 'DRIVE_SYNC');
        await refreshQuota(googleToken);
        setAutoSyncStatus('synced');
        setLastSyncedTime(new Date().toLocaleTimeString('id-ID'));
        showToast(
          'Berhasil memperbarui semua data dari Google Drive (Satu Arah)',
          'success',
          5000
        );
        // Push notification of the Google Drive Sync action to global_sync
        const email = googleUser?.email || googleUser?.displayName || 'spendupuriala@gmail.com';
        notifyGlobalSync('Google Drive Sync (Pull Only)', email, 'DRIVE_SYNC');
      } else {
        showToast(
          'Silakan hubungkan Google Drive terlebih dahulu untuk menarik data terbaru.',
          'info',
          3500
        );
      }
    } catch (err: any) {
      console.error('Sync error:', err);
      showToast(`Gagal menarik data dari Google Drive: ${err?.message}`, 'error', 4000);
    } finally {
      setIsSyncing(false);
    }
  };

  // Surat Masuk CRUD
  const handleAddSuratMasuk = (surat: SuratMasuk) => {
    updateData(
      (prev) => ({
        ...prev,
        suratMasuk: [...prev.suratMasuk, surat],
      }),
      'Surat Masuk',
      'CREATE'
    );
  };

  const handleBatchSuratMasuk = (newList: SuratMasuk[], mode: 'replace' | 'merge') => {
    updateData(
      (prev) => {
        let updatedList: SuratMasuk[];
        if (mode === 'replace') {
          updatedList = newList;
        } else {
          const existingNoSuratSet = new Set(prev.suratMasuk.map((s) => s.noSurat.toLowerCase().trim()));
          const filteredNew = newList.filter((s) => !existingNoSuratSet.has(s.noSurat.toLowerCase().trim()));
          updatedList = [...prev.suratMasuk, ...filteredNew];
        }
        return {
          ...prev,
          suratMasuk: updatedList,
        };
      },
      'Surat Masuk',
      'DRIVE_SYNC'
    );
  };

  const handleUpdateSuratMasuk = (surat: SuratMasuk) => {
    updateData(
      (prev) => ({
        ...prev,
        suratMasuk: prev.suratMasuk.map((s) => (s.id === surat.id ? surat : s)),
      }),
      'Surat Masuk',
      'UPDATE'
    );
  };

  const handleDeleteSuratMasuk = (id: string) => {
    updateData(
      (prev) => ({
        ...prev,
        suratMasuk: prev.suratMasuk.filter((s) => s.id !== id),
      }),
      'Surat Masuk',
      'UPDATE'
    );
  };

  // Surat Keluar CRUD
  const handleAddSuratKeluar = (surat: SuratKeluar) => {
    let wasExisting = false;
    updateData(
      (prev) => {
        const existingIndex = prev.suratKeluar.findIndex(
          (s) =>
            s.id === surat.id ||
            (s.noSurat && surat.noSurat && s.noSurat === surat.noSurat) ||
            (s.id?.startsWith('sk-panitia-asts') && surat.id?.startsWith('sk-panitia-asts')) ||
            (s.noAgenda && surat.noAgenda && s.noAgenda.includes('SK-ASTS') && surat.noAgenda.includes('SK-ASTS'))
        );
        wasExisting = existingIndex !== -1;

        let updatedList: SuratKeluar[];
        if (existingIndex !== -1) {
          updatedList = [...prev.suratKeluar];
          updatedList[existingIndex] = surat;
        } else {
          updatedList = [...prev.suratKeluar, surat];
        }

        return {
          ...prev,
          suratKeluar: updatedList,
        };
      },
      'Surat Keluar',
      wasExisting ? 'UPDATE' : 'CREATE'
    );
  };

  const handleBatchSuratKeluar = (newList: SuratKeluar[], mode: 'replace' | 'merge') => {
    updateData(
      (prev) => {
        let updatedList: SuratKeluar[];
        if (mode === 'replace') {
          updatedList = newList;
        } else {
          const existingNoSuratSet = new Set(prev.suratKeluar.map((s) => s.noSurat.toLowerCase().trim()));
          const filteredNew = newList.filter((s) => !existingNoSuratSet.has(s.noSurat.toLowerCase().trim()));
          updatedList = [...prev.suratKeluar, ...filteredNew];
        }
        return {
          ...prev,
          suratKeluar: syncAllModulesToSuratKeluar(
            updatedList,
            prev.suratTugas || [],
            prev.pembuatSurat || [],
            prev.identitasSekolah,
            prev.skKBM || [],
            prev.skTugasTambahan || [],
            prev.skPanitiaASTS || []
          ),
        };
      },
      'Surat Keluar',
      'DRIVE_SYNC'
    );
  };

  const handleUpdateSuratKeluar = (surat: SuratKeluar) => {
    updateData(
      (prev) => ({
        ...prev,
        suratKeluar: prev.suratKeluar.map((s) => (s.id === surat.id ? surat : s)),
      }),
      'Surat Keluar',
      'UPDATE'
    );
  };

  const handleDeleteSuratKeluar = (id: string) => {
    updateData(
      (prev) => ({
        ...prev,
        suratKeluar: prev.suratKeluar.filter((s) => s.id !== id),
      }),
      'Surat Keluar',
      'UPDATE'
    );
  };

  // SK KBM CRUD (Otomatis terdaftar di Menu Surat Keluar)
  const handleAddSKKBM = (sk: SKKBM) => {
    updateData(
      (prev) => ({
        ...prev,
        skKBM: [sk, ...prev.skKBM],
        suratKeluar: upsertSKKBMInSuratKeluar(prev.suratKeluar || [], sk, prev.identitasSekolah),
      }),
      'SK KBM & Beban Jam',
      'CREATE'
    );
    if (sk.noSK) {
      showToast(`SK KBM "${sk.noSK}" otomatis terdaftar di Menu Surat Keluar`, 'success');
    }
  };

  const handleUpdateSKKBM = (sk: SKKBM) => {
    updateData(
      (prev) => ({
        ...prev,
        skKBM: prev.skKBM.map((item) => (item.id === sk.id ? sk : item)),
        suratKeluar: upsertSKKBMInSuratKeluar(prev.suratKeluar || [], sk, prev.identitasSekolah),
      }),
      'SK KBM & Beban Jam',
      'UPDATE'
    );
  };

  const handleDeleteSKKBM = (id: string) => {
    updateData(
      (prev) => ({
        ...prev,
        skKBM: prev.skKBM.filter((item) => item.id !== id),
        suratKeluar: removeModuleFromSuratKeluar(prev.suratKeluar || [], id),
      }),
      'SK KBM & Beban Jam',
      'UPDATE'
    );
  };

  // SK Tugas Tambahan CRUD (Otomatis terdaftar di Menu Surat Keluar)
  const handleAddSKTT = (sk: SKTugasTambahan) => {
    updateData(
      (prev) => {
        const nextList = [sk, ...prev.skTugasTambahan];
        return {
          ...prev,
          skTugasTambahan: nextList,
          suratKeluar: syncSKTugasTambahanInSuratKeluar(prev.suratKeluar || [], nextList, prev.identitasSekolah),
        };
      },
      'SK Tugas Tambahan',
      'CREATE'
    );
  };

  const handleUpdateSKTT = (sk: SKTugasTambahan) => {
    updateData(
      (prev) => {
        const nextList = prev.skTugasTambahan.map((item) => (item.id === sk.id ? sk : item));
        return {
          ...prev,
          skTugasTambahan: nextList,
          suratKeluar: syncSKTugasTambahanInSuratKeluar(prev.suratKeluar || [], nextList, prev.identitasSekolah),
        };
      },
      'SK Tugas Tambahan',
      'UPDATE'
    );
  };

  const handleDeleteSKTT = (id: string) => {
    updateData(
      (prev) => {
        const nextList = prev.skTugasTambahan.filter((item) => item.id !== id);
        return {
          ...prev,
          skTugasTambahan: nextList,
          suratKeluar: syncSKTugasTambahanInSuratKeluar(prev.suratKeluar || [], nextList, prev.identitasSekolah),
        };
      },
      'SK Tugas Tambahan',
      'UPDATE'
    );
  };

  const handleReorderSKTT = (newList: SKTugasTambahan[]) => {
    updateData(
      (prev) => ({
        ...prev,
        skTugasTambahan: newList,
        suratKeluar: syncSKTugasTambahanInSuratKeluar(prev.suratKeluar || [], newList, prev.identitasSekolah),
      }),
      'SK Tugas Tambahan',
      'UPDATE'
    );
  };

  // SK Panitia ASTS Handler (Otomatis terdaftar di Menu Surat Keluar)
  const handleSaveSKPanitiaASTS = (sk: SKPanitiaASTS) => {
    updateData(
      (prev) => {
        const existing = prev.skPanitiaASTS || [];
        const idx = existing.findIndex((s) => s.id === sk.id || s.noSK === sk.noSK);
        const updatedList = idx >= 0 ? existing.map((s, i) => (i === idx ? sk : s)) : [...existing, sk];
        return {
          ...prev,
          skPanitiaASTS: updatedList,
          suratKeluar: upsertSKPanitiaASTSInSuratKeluar(prev.suratKeluar || [], sk, prev.identitasSekolah),
        };
      },
      'SK Panitia ASTS / UTS',
      'UPDATE'
    );
  };

  // Surat Tugas Dinas CRUD (Synchronized with Surat Keluar agenda using functional state updates)
  const handleAddSuratTugas = (item: SuratTugasDinas) => {
    updateData(
      (prev) => {
        const updatedSuratKeluar = upsertSuratTugasInSuratKeluar(
          prev.suratKeluar || [],
          item,
          prev.identitasSekolah
        );
        const filteredExisting = (prev.suratTugas || []).filter((t) => t.id !== item.id);
        return {
          ...prev,
          suratTugas: [item, ...filteredExisting],
          suratKeluar: updatedSuratKeluar,
        };
      },
      'Surat Tugas Dinas/SPT',
      'CREATE'
    );
    showToast(`Surat Tugas "${item.noSuratTugas || item.noSPPD}" otomatis tercatat di Menu Surat Keluar`, 'success');
  };

  const handleUpdateSuratTugas = (item: SuratTugasDinas) => {
    updateData(
      (prev) => {
        const updatedSuratKeluar = upsertSuratTugasInSuratKeluar(
          prev.suratKeluar || [],
          item,
          prev.identitasSekolah
        );
        const currentList = prev.suratTugas || [];
        const exists = currentList.some((t) => t.id === item.id);
        const updatedSuratTugas = exists
          ? currentList.map((t) => (t.id === item.id ? item : t))
          : [item, ...currentList];
        return {
          ...prev,
          suratTugas: updatedSuratTugas,
          suratKeluar: updatedSuratKeluar,
        };
      },
      'Surat Tugas Dinas/SPT',
      'UPDATE'
    );
    showToast(`Surat Tugas "${item.noSuratTugas || item.noSPPD}" berhasil diperbarui dan tercatat di Surat Keluar`, 'info');
  };

  const handleDeleteSuratTugas = (id: string) => {
    updateData(
      (prev) => ({
        ...prev,
        suratTugas: (prev.suratTugas || []).filter((t) => t.id !== id),
        suratKeluar: removeModuleFromSuratKeluar(prev.suratKeluar || [], id),
      }),
      'Surat Tugas Dinas/SPT',
      'UPDATE'
    );
    showToast('Surat Tugas berhasil dihapus dari arsip dan agenda keluar', 'info');
  };

  // Pembuat Surat CRUD (Synchronized with Surat Keluar agenda using functional state updates)
  const handleAddPembuatSurat = (surat: PembuatSuratRecord) => {
    updateData(
      (prev) => {
        const updatedSuratKeluar = upsertPembuatSuratInSuratKeluar(
          prev.suratKeluar || [],
          surat,
          prev.identitasSekolah
        );
        const filteredExisting = (prev.pembuatSurat || []).filter((s) => s.id !== surat.id);
        return {
          ...prev,
          pembuatSurat: [surat, ...filteredExisting],
          suratKeluar: updatedSuratKeluar,
        };
      },
      'Pembuat Surat',
      'CREATE'
    );
    showToast(`Dokumen "${surat.noSurat}" otomatis tercatat di Menu Surat Keluar`, 'success');
  };

  const handleUpdatePembuatSurat = (surat: PembuatSuratRecord) => {
    updateData(
      (prev) => {
        const updatedSuratKeluar = upsertPembuatSuratInSuratKeluar(
          prev.suratKeluar || [],
          surat,
          prev.identitasSekolah
        );
        const currentList = prev.pembuatSurat || [];
        const exists = currentList.some((s) => s.id === surat.id);
        const updatedPembuatSurat = exists
          ? currentList.map((s) => (s.id === surat.id ? surat : s))
          : [surat, ...currentList];
        return {
          ...prev,
          pembuatSurat: updatedPembuatSurat,
          suratKeluar: updatedSuratKeluar,
        };
      },
      'Pembuat Surat',
      'UPDATE'
    );
    showToast(`Dokumen "${surat.noSurat}" berhasil diperbarui dan tercatat di Surat Keluar`, 'info');
  };

  const handleDeletePembuatSurat = (id: string) => {
    updateData(
      (prev) => ({
        ...prev,
        pembuatSurat: (prev.pembuatSurat || []).filter((s) => s.id !== id),
        suratKeluar: removeModuleFromSuratKeluar(prev.suratKeluar || [], id),
      }),
      'Pembuat Surat',
      'UPDATE'
    );
    showToast('Dokumen berhasil dihapus dari pembuat surat dan agenda keluar', 'info');
  };

  // Siswa CRUD
  const handleAddSiswa = (siswa: Siswa) => {
    updateData(
      (prev) => ({
        ...prev,
        siswa: [siswa, ...prev.siswa],
      }),
      'Buku Induk Siswa',
      'CREATE'
    );
  };

  const handleBatchSiswa = (newList: Siswa[], mode: 'replace' | 'merge' = 'replace') => {
    updateData(
      (prev) => {
        let updatedList: Siswa[];
        if (mode === 'replace') {
          updatedList = newList;
        } else {
          const existingKeySet = new Set(prev.siswa.map((s) => (s.nisn || s.nis || s.namaLengkap).toLowerCase().trim()));
          const filteredNew = newList.filter((s) => !existingKeySet.has((s.nisn || s.nis || s.namaLengkap).toLowerCase().trim()));
          updatedList = [...prev.siswa, ...filteredNew];
        }
        return {
          ...prev,
          siswa: updatedList,
        };
      },
      'Buku Induk Siswa',
      'DRIVE_SYNC'
    );
  };

  const handleUpdateSiswa = (siswa: Siswa) => {
    updateData(
      (prev) => ({
        ...prev,
        siswa: prev.siswa.map((s) => (s.id === siswa.id ? siswa : s)),
      }),
      'Buku Induk Siswa',
      'UPDATE'
    );
  };

  const handleDeleteSiswa = (id: string) => {
    updateData(
      (prev) => ({
        ...prev,
        siswa: prev.siswa.filter((s) => s.id !== id),
      }),
      'Buku Induk Siswa',
      'UPDATE'
    );
  };

  // Alumni CRUD
  const handleAddAlumni = (alumni: AlumniIjazah) => {
    updateData(
      (prev) => ({
        ...prev,
        alumni: [alumni, ...prev.alumni],
      }),
      'Buku Induk Siswa',
      'CREATE'
    );
  };

  const handleUpdateAlumni = (alumni: AlumniIjazah) => {
    updateData(
      (prev) => ({
        ...prev,
        alumni: prev.alumni.map((a) => (a.id === alumni.id ? alumni : a)),
      }),
      'Buku Induk Siswa',
      'UPDATE'
    );
  };

  const handleDeleteAlumni = (id: string) => {
    updateData(
      (prev) => ({
        ...prev,
        alumni: prev.alumni.filter((a) => a.id !== id),
      }),
      'Buku Induk Siswa',
      'UPDATE'
    );
  };

  // PTK CRUD (Every change automatically records to Google Sheet "Data Guru & PTK")
  const handleAddGuru = (guru: GuruPTK) => {
    markPTKLocalEdited();
    pendingGuruSheetSyncRef.current = true;
    updateData(
      (prev) => {
        const nextGuru = [guru, ...prev.guruPTK];
        return {
          ...prev,
          guruPTK: nextGuru,
          identitasSekolah: syncIdentitasWithPTK(prev.identitasSekolah, nextGuru),
        };
      },
      'Data Guru & PTK',
      'CREATE'
    );
  };

  const handleUpdateGuru = (guru: GuruPTK) => {
    markPTKLocalEdited();
    pendingGuruSheetSyncRef.current = true;
    updateData(
      (prev) => {
        const nextGuru = prev.guruPTK.map((g) => (g.id === guru.id ? guru : g));
        return {
          ...prev,
          guruPTK: nextGuru,
          identitasSekolah: syncIdentitasWithPTK(prev.identitasSekolah, nextGuru),
        };
      },
      'Data Guru & PTK',
      'UPDATE'
    );
  };

  const handleDeleteGuru = (id: string) => {
    markPTKLocalEdited();
    pendingGuruSheetSyncRef.current = true;
    updateData(
      (prev) => {
        const nextGuru = prev.guruPTK.filter((g) => g.id !== id);
        return {
          ...prev,
          guruPTK: nextGuru,
          identitasSekolah: syncIdentitasWithPTK(prev.identitasSekolah, nextGuru),
        };
      },
      'Data Guru & PTK',
      'UPDATE'
    );
  };

  const handleReorderGuru = (newList: GuruPTK[]) => {
    markPTKLocalEdited();
    pendingGuruSheetSyncRef.current = true;
    updateData(
      (prev) => ({
        ...prev,
        guruPTK: newList,
        identitasSekolah: syncIdentitasWithPTK(prev.identitasSekolah, newList),
      }),
      'Data Guru & PTK',
      'UPDATE'
    );
  };

  // Auto-record any changes in Data Guru & PTK to Google Sheet "Data Guru & PTK"
  useEffect(() => {
    if (!pendingGuruSheetSyncRef.current) return;
    if (!googleToken) {
      pendingGuruSheetSyncRef.current = false;
      return;
    }

    pendingGuruSheetSyncRef.current = false;
    if (guruSheetSyncTimerRef.current) {
      clearTimeout(guruSheetSyncTimerRef.current);
    }

    setGuruSheetSyncStatus('syncing');
    guruSheetSyncTimerRef.current = setTimeout(async () => {
      try {
        const currentSnapshot = latestDataRef.current;
        const res = await saveGuruPTKDataToDrive(googleToken, currentSnapshot.guruPTK);
        markPTKSyncedToSheet();
        // Also refresh master JSON snapshot in Drive immediately so backup stays 100% consistent
        await syncLiveDatabaseToTataUsahaFolder(googleToken, currentSnapshot).catch(() => null);
        setGuruSheetSyncStatus('synced');
        setGuruSheetInfo({
          fileName: res.fileName,
          webViewLink: res.webViewLink,
          lastUpdated: res.lastUpdated,
        });
        showToast(
          `Perubahan Data Guru & PTK otomatis tercatat ke Sheet "${res.fileName}"`,
          'success'
        );
      } catch (err: any) {
        console.warn('Auto sync Data Guru & PTK ke Sheet gagal:', err);
        setGuruSheetSyncStatus('error');
        showToast(
          err?.message || 'Gagal mencatat otomatis perubahan ke Sheet "Data Guru & PTK".',
          'error'
        );
      }
    }, 600);
  }, [data.guruPTK, googleToken]);

  useEffect(() => {
    return () => {
      if (guruSheetSyncTimerRef.current) {
        clearTimeout(guruSheetSyncTimerRef.current);
      }
    };
  }, []);

  // Drive CRUD (Local)
  const handleAddFolder = (folder: DriveFolder) => {
    updateData((prev) => ({
      ...prev,
      driveFolders: [...prev.driveFolders, folder],
    }));
  };

  const handleAddFileToFolder = (folderId: string, file: DriveFile) => {
    updateData((prev) => ({
      ...prev,
      driveFolders: prev.driveFolders.map((f) => {
        if (f.id === folderId) {
          return {
            ...f,
            jumlahFile: f.jumlahFile + 1,
            files: [...f.files, file],
          };
        }
        return f;
      }),
    }));
  };

  // Identitas Sekolah Update
  const handleUpdateIdentitas = (identitas: IdentitasSekolah) => {
    updateData((prev) => ({
      ...prev,
      identitasSekolah: identitas,
    }));
  };

  const handleResetData = () => {
    if (confirm('Apakah Anda yakin ingin mengatur ulang basis data ke data standar SMP Negeri 2 Puriala?')) {
      const initial = resetToInitialData();
      setData(initial);
      showToast('Basis data berhasil dikembalikan ke standar awal!', 'info');
    }
  };

  // Global search trigger
  const handleSearchSubmit = (term: string) => {
    setSearchQuery(term);
    const low = term.toLowerCase();
    if (low.includes('masuk') || low.includes('dinas')) {
      setActiveTab('surat-masuk');
    } else if (low.includes('keluar') || low.includes('undangan')) {
      setActiveTab('surat-keluar');
    } else if (low.includes('siswa') || low.includes('nisn')) {
      setActiveTab('buku-induk');
    } else if (low.includes('guru') || low.includes('ptk')) {
      setActiveTab('guru-ptk');
    } else if (low.includes('sk') || low.includes('kbm')) {
      setActiveTab('sk-kbm');
    } else if (low.includes('buat') || low.includes('pembuat') || low.includes('keterangan') || low.includes('rekomendasi')) {
      setActiveTab('pembuat-surat');
    } else if (low.includes('drive') || low.includes('file') || low.includes('arsip')) {
      setActiveTab('drive-explorer');
    }
  };

  const isGoogleConnected = Boolean(googleUser && googleToken);

  return (
    <div className="flex h-screen bg-slate-100 font-sans overflow-hidden text-slate-800">
      {/* Toast Notification */}
      {syncToast && (
        <div
          className={`fixed top-4 right-4 z-50 text-white px-4 py-3 rounded-xl shadow-2xl text-xs font-semibold flex items-center gap-2.5 border transition-all animate-in fade-in slide-in-from-top-4 duration-200 ${
            syncToast.type === 'success'
              ? 'bg-slate-900 border-emerald-500/50'
              : syncToast.type === 'error'
              ? 'bg-rose-950 border-rose-500/50'
              : 'bg-slate-900 border-blue-500/50'
          }`}
        >
          <div
            className={`w-2.5 h-2.5 rounded-full ${
              syncToast.type === 'success'
                ? 'bg-emerald-400 animate-ping'
                : syncToast.type === 'error'
                ? 'bg-rose-400 animate-pulse'
                : 'bg-blue-400 animate-ping'
            }`}
          ></div>
          <span>{syncToast.message}</span>
        </div>
      )}

      {/* Navigation Sidebar */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isOpen={isSidebarOpen}
        setIsOpen={setIsSidebarOpen}
        counts={{
          suratMasuk: data.suratMasuk.length,
          suratKeluar: data.suratKeluar.length,
          siswa: data.siswa.length,
          guru: data.guruPTK.length,
          pembuatSurat: (data.pembuatSurat || []).length,
        }}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header */}
        <Header
          identitasSekolah={data.identitasSekolah}
          activeTab={activeTab}
          onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
          onSync={handleSync}
          isSyncing={isSyncing}
          onSearch={handleSearchSubmit}
          googleUser={googleUser}
          isGoogleConnected={isGoogleConnected}
          isGoogleLoading={isGoogleLoading}
          driveQuota={driveQuota}
          onConnectGoogle={handleConnectGoogle}
          onDisconnectGoogle={handleDisconnectGoogle}
          autoSyncStatus={autoSyncStatus}
          lastSyncedTime={lastSyncedTime}
        />

        {/* Real-time Global Synchronization Notification Banner */}
        <AnimatePresence>
          {realtimeNotification && (
            <motion.div
              initial={{ height: 0, opacity: 0, y: -10 }}
              animate={{ height: 'auto', opacity: 1, y: 0 }}
              exit={{ height: 0, opacity: 0, y: -10 }}
              transition={{ duration: 0.3, ease: 'easeInOut' }}
              className="bg-emerald-50 border-b border-emerald-200 px-4 md:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 overflow-hidden shadow-sm shrink-0"
            >
              <div className="flex items-start md:items-center gap-3">
                <div className="p-2 bg-emerald-100 rounded-lg text-emerald-800 shrink-0">
                  <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-800 leading-snug">
                    Pembaruan Real-time Terdeteksi
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Admin <strong className="text-slate-800 font-semibold">{realtimeNotification.updatedBy}</strong> baru saja mengubah modul <strong className="text-slate-800 font-semibold">{realtimeNotification.moduleName}</strong> pada pukul {realtimeNotification.timestamp}.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                <button
                  onClick={() => {
                    if (['Buku Induk Siswa', 'Data Guru & PTK', 'Surat Masuk', 'Surat Keluar'].includes(realtimeNotification.moduleName)) {
                      window.dispatchEvent(new CustomEvent('simtu-pull-data', { detail: { moduleName: realtimeNotification.moduleName } }));
                      showToast(`Menarik data terbaru untuk modul ${realtimeNotification.moduleName}...`, 'info');
                    } else {
                      handleSync();
                    }
                    setRealtimeNotification(null);
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold text-xs py-2 px-3.5 rounded-lg flex items-center gap-1.5 shadow-sm transition"
                >
                  <CloudDownload className="w-3.5 h-3.5" />
                  <span>
                    {['Buku Induk Siswa', 'Data Guru & PTK', 'Surat Masuk', 'Surat Keluar'].includes(realtimeNotification.moduleName)
                      ? 'Tarik Data Modul Ini'
                      : 'Sinkronisasi Penuh'}
                  </span>
                </button>
                <button
                  onClick={() => setRealtimeNotification(null)}
                  className="p-1.5 hover:bg-slate-200/60 rounded-lg text-slate-400 hover:text-slate-600 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Dynamic Module Container */}
        <main className="flex-1 overflow-y-auto p-4 md:p-6 light-scrollbar">
          <div className="max-w-7xl mx-auto">
            {activeTab === 'dashboard' && (
              <Dashboard
                data={data}
                onNavigate={(tab) => setActiveTab(tab)}
                isGoogleConnected={isGoogleConnected}
                googleUser={googleUser}
                driveQuota={driveQuota}
                onConnectGoogle={handleConnectGoogle}
              />
            )}

            {activeTab === 'surat-masuk' && (
              <SuratMasukModule
                suratList={data.suratMasuk}
                onAdd={handleAddSuratMasuk}
                onUpdate={handleUpdateSuratMasuk}
                onDelete={handleDeleteSuratMasuk}
                identitasSekolah={data.identitasSekolah}
                googleUser={googleUser}
                googleToken={googleToken}
                isGoogleConnected={isGoogleConnected}
                isGoogleLoading={isGoogleLoading}
                onConnectGoogle={handleConnectGoogle}
                onBatchUpdate={handleBatchSuratMasuk}
              />
            )}

            {activeTab === 'surat-keluar' && (
              <SuratKeluarModule
                suratList={data.suratKeluar}
                onAdd={handleAddSuratKeluar}
                onUpdate={handleUpdateSuratKeluar}
                onDelete={handleDeleteSuratKeluar}
                identitasSekolah={data.identitasSekolah}
                guruPTKList={data.guruPTK}
                googleUser={googleUser}
                googleToken={googleToken}
                isGoogleConnected={isGoogleConnected}
                isGoogleLoading={isGoogleLoading}
                onConnectGoogle={handleConnectGoogle}
                onBatchUpdate={handleBatchSuratKeluar}
                kodeKlasifikasiList={kodeKlasifikasiList}
              />
            )}

            {activeTab === 'buku-agenda' && (
              <BukuAgendaModule
                suratMasuk={data.suratMasuk}
                suratKeluar={data.suratKeluar}
                identitasSekolah={data.identitasSekolah}
              />
            )}

            {activeTab === 'sk-kbm' && (
              <SKKBMModule
                skList={data.skKBM}
                suratKeluarList={data.suratKeluar || []}
                suratTugasList={data.suratTugas || []}
                pembuatSuratList={data.pembuatSurat || []}
                skTugasTambahanList={data.skTugasTambahan || []}
                onAdd={handleAddSKKBM}
                onUpdate={handleUpdateSKKBM}
                onDelete={handleDeleteSKKBM}
                identitasSekolah={data.identitasSekolah}
                guruPTKList={data.guruPTK}
                googleToken={googleToken}
                googleUser={googleUser}
                isGoogleConnected={isGoogleConnected}
                onConnectGoogle={handleConnectGoogle}
              />
            )}

            {activeTab === 'sk-tugas-tambahan' && (
              <SKTugasTambahanModule
                skList={data.skTugasTambahan}
                suratKeluarList={data.suratKeluar || []}
                suratTugasList={data.suratTugas || []}
                pembuatSuratList={data.pembuatSurat || []}
                skKBMList={data.skKBM || []}
                onAdd={handleAddSKTT}
                onUpdate={handleUpdateSKTT}
                onDelete={handleDeleteSKTT}
                onReorder={handleReorderSKTT}
                identitasSekolah={data.identitasSekolah}
                guruPTKList={data.guruPTK}
                googleToken={googleToken}
                googleUser={googleUser}
                isGoogleConnected={isGoogleConnected}
                onConnectGoogle={handleConnectGoogle}
              />
            )}

            {activeTab === 'sk-panitia-asts' && (
              <SKPanitiaASTSModule
                identitasSekolah={data.identitasSekolah}
                guruPTKList={data.guruPTK || []}
                suratKeluarList={data.suratKeluar || []}
                kodeKlasifikasiList={kodeKlasifikasiList}
                onAddSuratKeluar={handleAddSuratKeluar}
                googleToken={googleToken}
                googleUser={googleUser}
                isGoogleConnected={isGoogleConnected}
                onConnectGoogle={handleConnectGoogle}
                savedSK={data.skPanitiaASTS?.[0]}
                onSaveSK={handleSaveSKPanitiaASTS}
              />
            )}

            {activeTab === 'surat-tugas' && (
              <SuratTugasDinasModule
                tugasList={data.suratTugas}
                suratKeluarList={data.suratKeluar || []}
                pembuatSuratList={data.pembuatSurat || []}
                skKBMList={data.skKBM || []}
                skTugasTambahanList={data.skTugasTambahan || []}
                onAdd={handleAddSuratTugas}
                onUpdate={handleUpdateSuratTugas}
                onDelete={handleDeleteSuratTugas}
                identitasSekolah={data.identitasSekolah}
                guruPTKList={data.guruPTK}
                googleToken={googleToken}
                googleUser={googleUser}
                isGoogleConnected={isGoogleConnected}
                onConnectGoogle={handleConnectGoogle}
                kodeKlasifikasiList={kodeKlasifikasiList}
                onBatchUpdate={(newList) => {
                  updateData((prev) => {
                    const syncedSuratKeluar = syncAllModulesToSuratKeluar(
                      prev.suratKeluar || [],
                      newList,
                      prev.pembuatSurat || [],
                      prev.identitasSekolah,
                      prev.skKBM || [],
                      prev.skTugasTambahan || [],
                      prev.skPanitiaASTS || []
                    );
                    return {
                      ...prev,
                      suratTugas: newList,
                      suratKeluar: syncedSuratKeluar,
                    };
                  });
                  showToast(`Berhasil menyelaraskan ${newList.length} data Surat Tugas Dinas & Menu Surat Keluar!`, 'success');
                }}
              />
            )}

            {activeTab === 'pembuat-surat' && (
              <PembuatSuratModule
                suratList={data.pembuatSurat || []}
                suratKeluarList={data.suratKeluar || []}
                suratTugasList={data.suratTugas || []}
                skKBMList={data.skKBM || []}
                skTugasTambahanList={data.skTugasTambahan || []}
                onAdd={handleAddPembuatSurat}
                onUpdate={handleUpdatePembuatSurat}
                onDelete={handleDeletePembuatSurat}
                identitasSekolah={data.identitasSekolah}
                siswaList={data.siswa}
                guruPTKList={data.guruPTK}
                googleToken={googleToken}
                googleUser={googleUser}
                isGoogleConnected={isGoogleConnected}
                onConnectGoogle={handleConnectGoogle}
                kodeKlasifikasiList={kodeKlasifikasiList}
                onBatchUpdate={(newList) => {
                  updateData((prev) => {
                    const syncedSuratKeluar = syncAllModulesToSuratKeluar(
                      prev.suratKeluar || [],
                      prev.suratTugas || [],
                      newList,
                      prev.identitasSekolah,
                      prev.skKBM || [],
                      prev.skTugasTambahan || [],
                      prev.skPanitiaASTS || []
                    );
                    return {
                      ...prev,
                      pembuatSurat: newList,
                      suratKeluar: syncedSuratKeluar,
                    };
                  });
                  showToast(`Berhasil menyelaraskan ${newList.length} data Pembuat Surat & Menu Surat Keluar!`, 'success');
                }}
              />
            )}

            {activeTab === 'buku-induk' && (
              <BukuIndukModule
                siswaList={data.siswa}
                onAdd={handleAddSiswa}
                onUpdate={handleUpdateSiswa}
                onDelete={handleDeleteSiswa}
                identitasSekolah={data.identitasSekolah}
                googleToken={googleToken}
                googleUser={googleUser}
                isGoogleConnected={isGoogleConnected}
                isGoogleLoading={isGoogleLoading}
                onConnectGoogle={handleConnectGoogle}
                onBatchUpdate={handleBatchSiswa}
              />
            )}

            {activeTab === 'ppdb-rapor' && (
              <PPDBRaporModule identitasSekolah={data.identitasSekolah} />
            )}

            {activeTab === 'alumni-ijazah' && (
              <AlumniIjazahModule
                alumniList={data.alumni}
                onAdd={handleAddAlumni}
                onUpdate={handleUpdateAlumni}
                onDelete={handleDeleteAlumni}
                identitasSekolah={data.identitasSekolah}
              />
            )}

            {activeTab === 'guru-ptk' && (
              <GuruPTKModule
                guruList={data.guruPTK}
                onAdd={handleAddGuru}
                onUpdate={handleUpdateGuru}
                onDelete={handleDeleteGuru}
                onReorder={handleReorderGuru}
                identitasSekolah={data.identitasSekolah}
                googleUser={googleUser}
                googleToken={googleToken}
                isGoogleConnected={isGoogleConnected}
                isGoogleLoading={isGoogleLoading}
                isDriveDataLoaded={isDriveDataLoaded}
                onConnectGoogle={handleConnectGoogle}
                guruSheetSyncStatus={guruSheetSyncStatus}
                guruSheetInfo={guruSheetInfo}
                onSheetSynced={(info) => {
                  setGuruSheetInfo(info);
                  setGuruSheetSyncStatus('synced');
                }}
                onSyncSnapshotNow={async () => {
                  if (googleToken) {
                    await syncLiveDatabaseToTataUsahaFolder(googleToken, latestDataRef.current).catch(() => null);
                  }
                }}
                onBatchUpdate={(newList, options) => {
                  if (options?.fromDriveSync) {
                    markPTKSyncedToSheet();
                  } else {
                    markPTKLocalEdited();
                  }
                  updateData(
                    (prev) => ({
                      ...prev,
                      guruPTK: newList,
                      identitasSekolah: syncIdentitasWithPTK(prev.identitasSekolah, newList),
                    }),
                    'Data Guru & PTK',
                    'DRIVE_SYNC'
                  );
                  if (options?.fromDriveSync) {
                    showToast(`Berhasil memperbarui ${newList.length} data Guru & PTK dari Google Drive!`, 'success');
                  }
                }}
              />
            )}

            {activeTab === 'drive-explorer' && (
              <DriveExplorerModule
                folders={data.driveFolders}
                onAddFolder={handleAddFolder}
                onAddFile={handleAddFileToFolder}
                identitasSekolah={data.identitasSekolah}
                googleUser={googleUser}
                googleToken={googleToken}
                isGoogleConnected={isGoogleConnected}
                isGoogleLoading={isGoogleLoading}
                driveQuota={driveQuota}
                onConnectGoogle={handleConnectGoogle}
                onDisconnectGoogle={handleDisconnectGoogle}
                databaseState={data}
                onUpdateDatabase={(updated) => {
                  updateData(updated, 'Semua Modul', 'DRIVE_SYNC');
                  showToast('Berhasil memperbarui semua data dari Google Drive (Satu Arah)', 'success', 5000);
                }}
              />
            )}

            {activeTab === 'pengaturan' && (
              <PengaturanModule
                identitasSekolah={data.identitasSekolah}
                onUpdateIdentitas={handleUpdateIdentitas}
                onResetData={handleResetData}
                googleUser={googleUser}
                googleToken={googleToken}
                isGoogleConnected={isGoogleConnected}
                isGoogleLoading={isGoogleLoading}
                driveQuota={driveQuota}
                onConnectGoogle={handleConnectGoogle}
                onDisconnectGoogle={handleDisconnectGoogle}
                databaseState={data}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
