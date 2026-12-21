import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import './index.css';

// Helpers & constants
import { generateId, collectSupportLogs, formatDate, getLocalDateTimeString, getMonday, CATEGORY_COLORS, CATEGORIES, WORK_TIME, BREAK_TIME } from './helpers.js';

// Icons
import {
    IconFolder, IconClock, IconCheckCircle, IconPlus, IconArchive,
    IconPlay, IconSquare, IconSearch, IconSave, IconUpload,
    IconLifeBuoy, IconBriefcase, IconCalendar, IconUsers,
    IconMaximize, IconMinimize, IconSun, IconMoon, IconEdit, IconFileText, IconBook
} from './Icons.jsx';

// Components
import Modal from './components/Modal.jsx';
import DossierTree from './components/DossierTree.jsx';
import { DossierForm, AddDocForm, SupportLogForm, CoordLogForm, ScheduleForm, MeetingForm } from './components/Forms.jsx';

// Views
import WorkspaceView from './views/WorkspaceView.jsx';
import ArchiveView from './views/ArchiveView.jsx';
import SupportView from './views/SupportView.jsx';
import CoordinationsView from './views/CoordinationsView.jsx';
import MeetingsView from './views/MeetingsView.jsx';
import PlannerView from './views/PlannerView.jsx';
import LibraryView from './views/LibraryView.jsx';
import { deleteLibraryFile } from './library.js';
import DetailView from './views/DetailView.jsx';
import { initGoogleAuth, loginAndSync, uploadToDrive, downloadFromDrive } from './driveSync.js';
import { detectBackend, loadServerData, loadDossiers, saveCollection } from './serverSync.js';
import { APP_PASSWORD } from './security.js';
import { DOC_TYPE_CONSULT, CONSULT_LABEL } from './fileMatch.js';
import { noteToText } from './richText.js';
import DriveCompareModal from './components/DriveCompareModal.jsx';
import { BackupModal, RestoreModal } from './components/BackupModals.jsx';
import { BACKUP_GROUPS, buildBackup, backupFileName, readBackup, mergeGroup, previewGroup } from './partialBackup.js';
import { compareData, mergeData, lastEdit, getMachineName, contentKey } from './driveCompare.js';

// Thanh menu: icon kèm nhãn ngắn bên dưới; mỗi mục một tông màu riêng: `on` khi đang chọn, `off` khi chưa chọn,
// `icon` màu icon (viết đủ tên class để Tailwind nhận ra).
const NAV_ITEMS = [
    { view: 'workspace', label: 'Bàn làm việc', short: 'Bàn việc', Icon: IconFolder, on: 'bg-brand-100 text-brand-700 font-semibold', off: 'text-brand-700 hover:bg-brand-50', icon: 'text-brand-600' },
    { view: 'archive', label: 'Kho hồ sơ', short: 'Kho hồ sơ', Icon: IconArchive, on: 'bg-orange-100 text-orange-800 font-semibold', off: 'text-orange-800 hover:bg-orange-50', icon: 'text-orange-600' },
    { view: 'support', label: 'Hỗ trợ', short: 'Hỗ trợ', Icon: IconLifeBuoy, on: 'bg-violet-100 text-violet-800 font-semibold', off: 'text-violet-800 hover:bg-violet-50', icon: 'text-violet-600' },
    { view: 'coordinations', label: 'Phối hợp', short: 'Phối hợp', Icon: IconBriefcase, on: 'bg-emerald-100 text-emerald-800 font-semibold', off: 'text-emerald-800 hover:bg-emerald-50', icon: 'text-emerald-600' },
    { view: 'meetings', label: 'Cuộc họp', short: 'Cuộc họp', Icon: IconUsers, on: 'bg-teal-100 text-teal-800 font-semibold', off: 'text-teal-800 hover:bg-teal-50', icon: 'text-teal-600' },
    { view: 'library', label: 'Văn bản tham khảo', short: 'VB tham khảo', Icon: IconBook, on: 'bg-indigo-100 text-indigo-800 font-semibold', off: 'text-indigo-800 hover:bg-indigo-50', icon: 'text-indigo-600' },
    { view: 'planner', label: 'Kế hoạch tuần', short: 'Kế hoạch', Icon: IconCalendar, on: 'bg-amber-100 text-amber-800 font-semibold', off: 'text-amber-800 hover:bg-amber-50', icon: 'text-amber-600' },
];
// Các màn hình làm việc với hồ sơ: hiện danh sách hồ sơ dạng cây bên trái.
const DOSSIER_VIEWS = ['workspace', 'archive', 'detail'];

const App = () => {
    // Notifications State
    const [toastMsg, setToastMsg] = useState(null);
    const [confirmDialog, setConfirmDialog] = useState({ isOpen: false, title: '', message: '', onConfirm: null });

    const showToast = (msg) => {
        setToastMsg(msg);
        setTimeout(() => setToastMsg(null), 3000);
    };

    // Password Gate (bảo vệ các thao tác: Lưu lên Drive, Sao lưu, Phục hồi, Import hồ sơ từ file)
    const [passwordGate, setPasswordGate] = useState({ isOpen: false, value: '', error: '' });
    const pendingActionRef = useRef(null);

    const requirePassword = (action) => {
        pendingActionRef.current = action;
        setPasswordGate({ isOpen: true, value: '', error: '' });
    };
    const confirmPasswordGate = () => {
        if (APP_PASSWORD && passwordGate.value === APP_PASSWORD) {
            const action = pendingActionRef.current;
            pendingActionRef.current = null;
            setPasswordGate({ isOpen: false, value: '', error: '' });
            if (action) action();
        } else {
            setPasswordGate(prev => ({ ...prev, value: '', error: APP_PASSWORD ? 'Sai mật khẩu, vui lòng thử lại!' : 'Chưa cấu hình mật khẩu: đặt VITE_APP_PASSWORD trong frontend/.env.local rồi build lại.' }));
        }
    };
    const cancelPasswordGate = () => {
        pendingActionRef.current = null;
        setPasswordGate({ isOpen: false, value: '', error: '' });
    };

    // Data State
    const [dossiers, setDossiers] = useState(() => {
        const saved = localStorage.getItem('hoso_data_light_v4');
        return saved ? JSON.parse(saved) : [];
    });
    // Sổ Hỗ trợ gộp từ hai sổ DNIS và Mail công vụ cũ: lần đầu mở bản mới thì chuyển dữ liệu từ khóa cũ sang (khóa cũ vẫn giữ nguyên làm dự phòng).
    const [supportLogs, setSupportLogs] = useState(() => {
        const saved = localStorage.getItem('hoso_data_light_support_logs_v4');
        if (saved) return JSON.parse(saved);
        const old = (key) => { const v = localStorage.getItem(key); return v ? JSON.parse(v) : []; };
        return collectSupportLogs({ dnisLogs: old('hoso_data_light_dnis_logs_v4'), mailLogs: old('hoso_data_light_mail_logs_v4') });
    });
    const [coordLogs, setCoordLogs] = useState(() => {
        const saved = localStorage.getItem('hoso_data_light_coord_logs_v4');
        return saved ? JSON.parse(saved) : [];
    });
    const [schedules, setSchedules] = useState(() => {
        const saved = localStorage.getItem('hoso_data_light_schedules_v4');
        return saved ? JSON.parse(saved) : [];
    });
    const [meetings, setMeetings] = useState(() => {
        const saved = localStorage.getItem('hoso_data_light_meetings_v4');
        return saved ? JSON.parse(saved) : [];
    });
    // Thư viện văn bản tham khảo (xem library.js).
    const [legalDocs, setLegalDocs] = useState(() => {
        const saved = localStorage.getItem('hoso_data_light_legal_docs_v4');
        return saved ? JSON.parse(saved) : [];
    });

    // UI State
    const [currentView, setCurrentView] = useState('workspace');
    const [treeOpen, setTreeOpen] = useState(true);
    // Màn hình timeline cần chỗ cho khung đọc file: cửa sổ hẹp thì tự thu gọn danh sách hồ sơ, rời đi thì mở lại.
    const treeAutoCollapsed = useRef(false);
    useEffect(() => {
        if (currentView === 'detail' && window.innerWidth < 1536) {
            setTreeOpen(prev => { if (prev) treeAutoCollapsed.current = true; return false; });
        } else if (treeAutoCollapsed.current) {
            treeAutoCollapsed.current = false;
            setTreeOpen(true);
        }
    }, [currentView]);
    const [activeDossierId, setActiveDossierId] = useState(null);
    const [focusMode, setFocusMode] = useState(false);
    const [focusDark, setFocusDark] = useState(false);
    const [isDriveSyncing, setIsDriveSyncing] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    // Bộ lọc dùng chung cho cột Danh sách hồ sơ bên trái và màn hình Kho hồ sơ
    const [khoCategory, setKhoCategory] = useState(null);
    const [khoStatus, setKhoStatus] = useState(null);
    // Cột trái khi ở Bàn làm việc: bộ lọc riêng, mặc định chỉ hồ sơ đang xử lý
    const [wsTreeFilter, setWsTreeFilter] = useState({ query: '', category: null, status: 'active' });
    const [currentWeekStart, setCurrentWeekStart] = useState(() => getMonday(new Date()).toISOString().split('T')[0]);

    // Timer State
    const [freePomoConfig, setFreePomoConfig] = useState({ name: '', minutes: 25 });
    const [timerState, setTimerState] = useState({ timeLeft: WORK_TIME, initialDuration: WORK_TIME, isRunning: false, mode: 'work', activeTaskId: null, isFree: false, activeTaskName: '' });
    const timerRef = useRef(null);
    const [taskDurations, setTaskDurations] = useState({});

    // Modal State
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [editDossierConfig, setEditDossierConfig] = useState({ isOpen: false, data: null });
    const [docModalConfig, setDocModalConfig] = useState({ isOpen: false, data: null });
    const [supportLogModalConfig, setSupportLogModalConfig] = useState({ isOpen: false, data: null, defaultType: undefined });
    const [coordLogModalConfig, setCoordLogModalConfig] = useState({ isOpen: false, data: null });
    const [scheduleModalConfig, setScheduleModalConfig] = useState({ isOpen: false, data: null, targetDate: '' });
    const [meetingModalConfig, setMeetingModalConfig] = useState({ isOpen: false, data: null });
    const [newTaskTitle, setNewTaskTitle] = useState('');
    const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
    const [driveCompare, setDriveCompare] = useState(null); // hộp thoại so sánh khi lưu lên / tải từ Drive

    // Nơi lưu dữ liệu: null = đang kiểm tra, true = Flask (dossiers.json + data.json), false = localStorage của trình duyệt.
    // Khi dùng Flask, localStorage không được ghi nữa nên bản cũ trong trình duyệt còn nguyên làm dự phòng.
    const [serverMode, setServerMode] = useState(null);
    const lastSyncedRef = useRef({});
    const syncTimersRef = useRef({});

    // Auto-save (localStorage)
    useEffect(() => { if (serverMode !== true) localStorage.setItem('hoso_data_light_v4', JSON.stringify(dossiers)); }, [dossiers, serverMode]);
    useEffect(() => { if (serverMode !== true) localStorage.setItem('hoso_data_light_support_logs_v4', JSON.stringify(supportLogs)); }, [supportLogs, serverMode]);
    useEffect(() => { if (serverMode !== true) localStorage.setItem('hoso_data_light_coord_logs_v4', JSON.stringify(coordLogs)); }, [coordLogs, serverMode]);
    useEffect(() => { if (serverMode !== true) localStorage.setItem('hoso_data_light_schedules_v4', JSON.stringify(schedules)); }, [schedules, serverMode]);
    useEffect(() => { if (serverMode !== true) localStorage.setItem('hoso_data_light_meetings_v4', JSON.stringify(meetings)); }, [meetings, serverMode]);
    useEffect(() => { if (serverMode !== true) localStorage.setItem('hoso_data_light_legal_docs_v4', JSON.stringify(legalDocs)); }, [legalDocs, serverMode]);

    // Gắn giờ sửa (updatedAt) cho bản ghi nào vừa bị người dùng sửa, để so sánh giữa các máy biết bên nào sửa sau.
    // Nạp dữ liệu (máy chủ, Drive, phục hồi...) không phải là "sửa" nên gọi rebaseline() trước khi đặt dữ liệu mới vào.
    const stampSnapshotRef = useRef({});
    const baselineRef = useRef(false);
    const rebaseline = () => { baselineRef.current = true; setTimeout(() => { baselineRef.current = false; }, 1500); };
    useEffect(() => {
        const state = { dossiers, supportLogs, coordLogs, schedules, meetings, legalDocs };
        const setters = { dossiers: setDossiers, supportLogs: setSupportLogs, coordLogs: setCoordLogs, schedules: setSchedules, meetings: setMeetings, legalDocs: setLegalDocs };
        const snap = stampSnapshotRef.current;
        const skip = baselineRef.current || Object.keys(snap).length === 0;
        baselineRef.current = false;
        Object.entries(state).forEach(([name, items]) => {
            const next = new Map(items.filter(x => x && x.id).map(x => [x.id, contentKey(x)]));
            if (!skip && snap[name]) {
                const changed = new Set(items.filter(x => x && x.id && snap[name].has(x.id) && snap[name].get(x.id) !== next.get(x.id)).map(x => x.id));
                if (changed.size) {
                    const now = new Date().toISOString();
                    setters[name](cur => cur.map(x => (x && changed.has(x.id) ? { ...x, updatedAt: now } : x)));
                }
            }
            snap[name] = next;
        });
    }, [dossiers, supportLogs, coordLogs, schedules, meetings, legalDocs]);

    // Khi chạy dưới Flask: nạp dữ liệu từ máy chủ một lần lúc mở trang.
    useEffect(() => {
        (async () => {
            if (!(await detectBackend())) { setServerMode(false); return; }
            try {
                const s = await loadServerData();
                rebaseline();
                // Máy chủ còn trống mà trình duyệt có dữ liệu: lấy dữ liệu trình duyệt làm bản khởi tạo (sẽ được ghi lên máy chủ).
                const pick = (name, local) => (s[name].length === 0 && local.length > 0 ? local : s[name]);
                lastSyncedRef.current = Object.fromEntries(Object.keys(s).map(k => [k, JSON.stringify(s[k])]));
                setDossiers(pick('dossiers', dossiers));
                setSupportLogs(pick('supportLogs', supportLogs));
                setCoordLogs(pick('coordLogs', coordLogs));
                setSchedules(pick('schedules', schedules));
                setMeetings(pick('meetings', meetings));
                // Máy chủ bản cũ chưa có sổ legalDocs: giữ dữ liệu trình duyệt.
                setLegalDocs(Array.isArray(s.legalDocs) ? pick('legalDocs', legalDocs) : legalDocs);
                setServerMode(true);
            } catch (e) {
                showToast('Không nạp được dữ liệu từ máy chủ, dùng dữ liệu trong trình duyệt: ' + e.message);
                setServerMode(false);
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Auto-save (Flask): ghi nhóm nào vừa đổi, gom các thay đổi liên tiếp trong 0,6 giây.
    useEffect(() => {
        if (serverMode !== true) return;
        const state = { dossiers, supportLogs, coordLogs, schedules, meetings, legalDocs };
        Object.entries(state).forEach(([name, items]) => {
            const json = JSON.stringify(items);
            if (lastSyncedRef.current[name] === json) return;
            clearTimeout(syncTimersRef.current[name]);
            syncTimersRef.current[name] = setTimeout(async () => {
                try {
                    await saveCollection(name, items);
                    lastSyncedRef.current[name] = json;
                } catch (e) {
                    if (name === 'dossiers' && e.status === 409) {
                        // Máy chủ từ chối thay đổi hồ sơ (vd. thư mục đích đã có file): nạp lại bản đúng, không giữ giá trị sai trên màn hình.
                        try {
                            const fresh = await loadDossiers();
                            lastSyncedRef.current.dossiers = JSON.stringify(fresh);
                            rebaseline();
                            setDossiers(fresh);
                        } catch (reloadError) { /* giữ nguyên, người dùng tải lại trang */ }
                        alert(`Không lưu được thay đổi hồ sơ:\n${e.message}\n\nHồ sơ đã được trả về như cũ.`);
                        return;
                    }
                    showToast('⚠️ Chưa lưu được lên máy chủ: ' + e.message);
                }
            }, 600);
        });
    }, [serverMode, dossiers, supportLogs, coordLogs, schedules, meetings, legalDocs]);

    useEffect(() => {
        initGoogleAuth(); // Kích hoạt ngầm thư viện Google khi web tải xong
    }, []);

    // Mở nhanh chi tiết 1 hồ sơ qua hash URL (#dossier=<id>) — dùng khi mở ở tab mới từ Sổ kế hoạch.
    // Chạy lại mỗi khi danh sách hồ sơ đổi: ở bản chạy qua Flask, hồ sơ được nạp từ máy chủ SAU khi trang vừa mở,
    // nên lần đọc đầu tiên chưa thấy hồ sơ; đến khi nạp xong thì áp dụng (và xóa #dossier khỏi địa chỉ).
    useEffect(() => {
        const applyHash = () => {
            const lm = window.location.hash.match(/^#legalDoc=(.+)$/);
            if (lm) {
                const id = decodeURIComponent(lm[1]);
                if (!legalDocs.some(d => d.id === id)) return;
                setFocusLegalDocId(id);
                setCurrentView('library');
                history.replaceState(null, '', window.location.pathname + window.location.search);
                return;
            }
            const m = window.location.hash.match(/^#dossier=(.+)$/);
            if (!m) return;
            const id = decodeURIComponent(m[1]);
            if (!dossiers.some(d => d.id === id)) return;
            setActiveDossierId(id);
            setCurrentView('detail');
            history.replaceState(null, '', window.location.pathname + window.location.search);
        };
        applyHash();
        window.addEventListener('hashchange', applyHash);
        return () => window.removeEventListener('hashchange', applyHash);
    }, [dossiers, legalDocs]);

    useEffect(() => {
        if (timerState.isRunning) {
            timerRef.current = setInterval(() => {
                setTimerState(prev => {
                    if (prev.timeLeft <= 1) {
                        clearInterval(timerRef.current);
                        const isWork = prev.mode === 'work';
                        playBeep();
                        if (isWork && !prev.isFree && prev.activeTaskId && activeDossierId) handlePomodoroComplete(activeDossierId, prev.activeTaskId);
                        const nextMode = isWork ? 'break' : 'work';
                        const nextTime = isWork ? BREAK_TIME : prev.initialDuration;
                        return { ...prev, isRunning: false, mode: nextMode, timeLeft: nextTime };
                    }
                    return { ...prev, timeLeft: prev.timeLeft - 1 };
                });
            }, 1000);
        } else {
            clearInterval(timerRef.current);
        }
        return () => clearInterval(timerRef.current);
    }, [timerState.isRunning, activeDossierId]);

    const playBeep = () => {
        try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain); gain.connect(ctx.destination);
            osc.type = 'sine'; osc.frequency.setValueAtTime(880, ctx.currentTime);
            gain.gain.setValueAtTime(0.1, ctx.currentTime);
            osc.start(); osc.stop(ctx.currentTime + 0.3);
        } catch(e) { console.log('Audio not supported'); }
    };

    const toggleTimer = (taskId = null, taskName = '', customMinutes = 25) => {
        setTimerState(prev => {
            if (!prev.isRunning && taskId) {
                const durationSeconds = customMinutes * 60;
                return { ...prev, isRunning: true, activeTaskId: taskId, mode: 'work', timeLeft: durationSeconds, initialDuration: durationSeconds, isFree: false, activeTaskName: taskName };
            }
            return { ...prev, isRunning: !prev.isRunning };
        });
    };

    const startFreeTimer = () => {
        if (!freePomoConfig.name.trim()) { showToast('Vui lòng nhập tên công việc để tập trung!'); return; }
        const durationSeconds = freePomoConfig.minutes * 60;
        setTimerState({ timeLeft: durationSeconds, initialDuration: durationSeconds, isRunning: true, mode: 'work', activeTaskId: 'free', isFree: true, activeTaskName: freePomoConfig.name.trim() });
        setActiveDossierId(null);
        setFocusMode(true);
    };

    const saveDossier = (data, editId = null) => {
        if (editId) {
            setDossiers(dossiers.map(d => d.id === editId ? { ...d, ...data, originalDoc: { ...d.originalDoc, ...data.originalDoc } } : d));
            showToast('Đã cập nhật thông tin hồ sơ!');
        } else {
            const newDossier = { id: generateId(), status: 'active', relatedDocs: [], tasks: [], finalResult: '', ...data };
            setDossiers([...dossiers, newDossier]);
            setActiveDossierId(newDossier.id);
            setCurrentView('workspace');
            showToast('Đã tạo hồ sơ mới!');
        }
    };

    const saveRelatedDoc = (dossierId, docData, editId = null) => {
        if (editId) {
            setDossiers(prev => prev.map(d => d.id === dossierId ? { ...d, relatedDocs: d.relatedDocs.map(rd => rd.id === editId ? { ...rd, ...docData } : rd) } : d));
            showToast('Đã cập nhật nội dung xử lý!');
        } else {
            setDossiers(prev => prev.map(d => d.id === dossierId ? { ...d, relatedDocs: [...d.relatedDocs, { id: generateId(), addedAt: new Date().toISOString(), ...docData }] } : d));
            showToast('Đã thêm nội dung xử lý!');
        }
    };

    const requestDeleteDossier = (dossier) => {
        requirePassword(() => {
            setConfirmDialog({ isOpen: true, title: 'Xóa hồ sơ?', message: `Bạn có chắc chắn muốn xóa hồ sơ "${dossier.title}"? Toàn bộ văn bản và công việc liên quan sẽ bị xóa, không thể hoàn tác.`, onConfirm: () => { setDossiers(prev => prev.filter(d => d.id !== dossier.id)); if (activeDossierId === dossier.id) setActiveDossierId(null); showToast('Đã xóa hồ sơ!'); } });
        });
    };

    const requestDeleteRelatedDoc = (dossierId, docId) => {
        setConfirmDialog({ isOpen: true, title: 'Xóa nội dung xử lý?', message: 'Bạn có chắc chắn muốn xóa nội dung này?', onConfirm: () => { setDossiers(dossiers.map(d => d.id === dossierId ? { ...d, relatedDocs: d.relatedDocs.filter(rd => rd.id !== docId) } : d)); showToast('Đã xóa thành công!'); } });
    };

    const addTask = (dossierId, title) => {
        setDossiers(dossiers.map(d => d.id === dossierId ? { ...d, tasks: [...d.tasks, { id: generateId(), title: title, isCompleted: false, pomodoros: 0, completedAt: null, createdAt: new Date().toISOString() }] } : d));
    };

    const toggleTaskComplete = (dossierId, taskId) => {
        setDossiers(dossiers.map(d => d.id === dossierId ? { ...d, tasks: d.tasks.map(t => t.id === taskId ? { ...t, isCompleted: !t.isCompleted, completedAt: !t.isCompleted ? new Date().toISOString() : null } : t) } : d));
    };

    const handlePomodoroComplete = (dossierId, taskId) => {
        setDossiers(prev => prev.map(d => d.id === dossierId ? { ...d, tasks: d.tasks.map(t => t.id === taskId ? { ...t, pomodoros: t.pomodoros + 1 } : t) } : d));
    };

    const updateFinalResult = (dossierId, result, closedDate) => {
        // Ngày đóng hồ sơ chỉ chọn ngày (YYYY-MM-DD) → gán mặc định 23:59 để luôn nằm cuối ngày đó
        const normalizedClose = /^\d{4}-\d{2}-\d{2}$/.test(closedDate || '') ? `${closedDate}T23:59:00` : closedDate;
        const finalClosedAt = normalizedClose ? new Date(normalizedClose).toISOString() : new Date().toISOString();
        setDossiers(dossiers.map(d => d.id === dossierId ? { ...d, finalResult: result, status: 'archived', closedAt: finalClosedAt } : d));
        showToast('Đã đóng hồ sơ thành công!');
    };

    const reopenDossier = (dossierId) => {
        setDossiers(dossiers.map(d => d.id === dossierId ? { ...d, status: 'active', closedAt: null } : d));
        showToast('Đã chuyển hồ sơ về trạng thái Đang thực hiện!');
    };

    const saveSupportLog = (data, editId = null) => {
        if (editId) { setSupportLogs(supportLogs.map(l => l.id === editId ? { ...l, ...data } : l)); showToast('Đã cập nhật yêu cầu hỗ trợ!'); }
        else { setSupportLogs([{ id: generateId(), createdAt: new Date().toISOString(), ...data }, ...supportLogs]); showToast('Đã thêm yêu cầu hỗ trợ mới!'); }
    };
    const requestDeleteSupportLog = (id) => {
        setConfirmDialog({ isOpen: true, title: 'Xóa yêu cầu hỗ trợ?', message: 'Bạn có chắc chắn muốn xóa bản ghi này? Không thể hoàn tác.', onConfirm: () => { setSupportLogs(supportLogs.filter(l => l.id !== id)); showToast('Đã xóa thành công!'); } });
    };

    const saveCoordLog = (data, editId = null) => {
        if (editId) { setCoordLogs(coordLogs.map(l => l.id === editId ? { ...l, ...data } : l)); showToast('Đã cập nhật nhiệm vụ phối hợp!'); }
        else { setCoordLogs([{ id: generateId(), createdAt: new Date().toISOString(), ...data }, ...coordLogs]); showToast('Đã thêm nhiệm vụ phối hợp mới!'); }
    };
    const requestDeleteCoordLog = (id) => {
        setConfirmDialog({ isOpen: true, title: 'Xóa nhiệm vụ phối hợp?', message: 'Bạn có chắc chắn muốn xóa bản ghi này?', onConfirm: () => { setCoordLogs(coordLogs.filter(l => l.id !== id)); showToast('Đã xóa thành công!'); } });
    };

    const saveSchedule = (scheduleData, editId = null) => {
        if (editId) { setSchedules(schedules.map(s => s.id === editId ? { ...s, ...scheduleData } : s)); showToast('Đã cập nhật kế hoạch công tác!'); }
        else { setSchedules([...schedules, { id: generateId(), createdAt: new Date().toISOString(), ...scheduleData }]); showToast('Đã thêm kế hoạch công tác mới!'); }
    };
    const saveScheduleRange = (dates, scheduleData, editId = null) => {
        const createdAt = new Date().toISOString();
        if (editId) {
            // Sửa: giữ bản ghi gốc (ngày đầu), các ngày còn lại được nhân bản thêm
            const [firstDate, ...restDates] = dates;
            const newItems = restDates.map(date => ({ ...scheduleData, id: generateId(), createdAt, date }));
            setSchedules([...schedules.map(s => s.id === editId ? { ...s, ...scheduleData, date: firstDate } : s), ...newItems]);
            showToast(`Đã cập nhật kế hoạch và thêm cho ${newItems.length} ngày khác!`);
            return;
        }
        const newItems = dates.map(date => ({ id: generateId(), createdAt, ...scheduleData, date }));
        setSchedules([...schedules, ...newItems]);
        showToast(`Đã thêm kế hoạch công tác cho ${newItems.length} ngày!`);
    };
    const requestDeleteSchedule = (id) => {
        setConfirmDialog({ isOpen: true, title: 'Xóa kế hoạch?', message: 'Bạn có chắc chắn muốn xóa mục kế hoạch này?', onConfirm: () => { setSchedules(schedules.filter(s => s.id !== id)); showToast('Đã xóa thành công!'); } });
    };

    const saveMeeting = (data, editId = null) => {
        if (editId) { setMeetings(meetings.map(m => m.id === editId ? { ...m, ...data } : m)); showToast('Đã cập nhật thông tin cuộc họp!'); }
        else { setMeetings([{ id: generateId(), createdAt: new Date().toISOString(), ...data }, ...meetings]); showToast('Đã thêm cuộc họp mới!'); }
    };
    const requestDeleteMeeting = (id) => {
        setConfirmDialog({ isOpen: true, title: 'Xóa cuộc họp?', message: 'Bạn có chắc chắn muốn xóa bản ghi cuộc họp này?', onConfirm: () => { setMeetings(meetings.filter(m => m.id !== id)); showToast('Đã xóa thành công!'); } });
    };

    // Trả về id của văn bản (để màn hình chọn văn bản vừa lưu).
    const saveLegalDoc = (data, editId = null) => {
        if (editId) { setLegalDocs(prev => prev.map(d => d.id === editId ? { ...d, ...data } : d)); showToast('Đã cập nhật văn bản!'); return editId; }
        const id = generateId();
        setLegalDocs(prev => [{ ...data, id, createdAt: new Date().toISOString() }, ...prev]);
        showToast('Đã thêm văn bản vào thư viện!');
        return id;
    };
    // Liên kết hồ sơ ↔ văn bản tham khảo, lưu ở hồ sơ (dossier.legalDocIds).
    const linkDossierLegalDoc = (dossierId, legalDocId, on) => setDossiers(prev => prev.map(d => {
        if (d.id !== dossierId) return d;
        const ids = d.legalDocIds || [];
        if (on === ids.includes(legalDocId)) return d;
        return { ...d, legalDocIds: on ? [...ids, legalDocId] : ids.filter(x => x !== legalDocId) };
    }));
    const [focusLegalDocId, setFocusLegalDocId] = useState(null);
    const toggleStarLegalDoc = (id) => setLegalDocs(prev => prev.map(d => d.id === id ? { ...d, starred: !d.starred } : d));
    const requestDeleteLegalDoc = (doc, after) => {
        const files = doc.files || [];
        const withFiles = serverMode === true && files.length > 0;
        setConfirmDialog({
            isOpen: true, title: 'Xóa văn bản tham khảo?',
            message: `Xóa "${doc.number || doc.summary}" khỏi thư viện?${withFiles ? `\n${files.length} file kèm theo cũng bị xóa khỏi thư mục.` : ''} Không thể hoàn tác.`,
            onConfirm: async () => {
                setLegalDocs(prev => prev.filter(d => d.id !== doc.id));
                setDossiers(prev => prev.map(d => (d.legalDocIds || []).includes(doc.id) ? { ...d, legalDocIds: d.legalDocIds.filter(x => x !== doc.id) } : d));
                after?.();
                if (withFiles) {
                    const failed = [];
                    for (const f of files) { try { await deleteLibraryFile(f.path); } catch (e) { failed.push(f.fileName); } }
                    if (failed.length) alert(`Không xóa được file: ${failed.join(', ')}`);
                }
                showToast('Đã xóa văn bản!');
            },
        });
    };

    // --- Đồng bộ Google Drive: luôn so sánh hai bên trước khi ghi, để lưu từ nhiều máy không làm mất dữ liệu ---
    const localLists = () => ({ dossiers, supportLogs, coordLogs, schedules, meetings, legalDocs });
    // Nhóm nào bản trên Drive không có thì coi như giống máy này (không so sánh, không thay thế).
    const remoteLists = (data, local) => ({
        dossiers: Array.isArray(data.dossiers) ? data.dossiers : local.dossiers,
        supportLogs: collectSupportLogs(data) || local.supportLogs,
        coordLogs: Array.isArray(data.coordLogs) ? data.coordLogs : local.coordLogs,
        schedules: Array.isArray(data.schedules) ? data.schedules : local.schedules,
        meetings: Array.isArray(data.meetings) ? data.meetings : local.meetings,
        legalDocs: Array.isArray(data.legalDocs) ? data.legalDocs : local.legalDocs,
    });
    const applyLists = (lists) => {
        rebaseline();
        setDossiers(lists.dossiers); setSupportLogs(lists.supportLogs); setCoordLogs(lists.coordLogs);
        setSchedules(lists.schedules); setMeetings(lists.meetings); setLegalDocs(lists.legalDocs);
        setActiveDossierId(cur => (lists.dossiers.some(d => d.id === cur) ? cur : null));
    };
    const readLocalName = () => { try { return localStorage.getItem('tlcv_ten_may') || ''; } catch (e) { return ''; } };
    const driveMeta = (remote, rs, local) => ({
        remoteSavedAt: remote.data.savedAt || null, remoteSavedBy: remote.data.savedBy || '', remoteModified: remote.modifiedTime,
        remoteEdit: lastEdit(rs), localEdit: lastEdit(local), localName: readLocalName(),
    });
    const uploadLists = async (lists, label) => {
        await uploadToDrive({ ...lists, version: 2, savedAt: new Date().toISOString(), savedBy: getMachineName() });
        showToast(label || '✅ Đã lưu dữ liệu lên Google Drive!');
    };
    const withDriveBusy = async (job) => {
        setIsDriveSyncing(true);
        try { await job(); } catch (e) { showToast('Lỗi: ' + e.message); } finally { setIsDriveSyncing(false); }
    };

    const handleDriveUpload = () => {
        loginAndSync(() => withDriveBusy(async () => {
            const local = localLists();
            getMachineName(); // hỏi tên máy một lần để ghi vào file trên Drive
            const remote = await downloadFromDrive();
            if (!remote) { await uploadLists(local); return; }
            const rs = remoteLists(remote.data, local);
            const result = compareData(local, rs);
            // Máy này đã có đủ những gì Drive có (không mục nào chỉ có trên Drive, không mục nào khác nội dung): ghi luôn.
            if (!result.some(c => c.onlyRemote.length || c.diff.length)) { await uploadLists(local); return; }
            setDriveCompare({
                mode: 'upload', result, meta: driveMeta(remote, rs, local),
                onMerge: (choices) => withDriveBusy(async () => {
                    const merged = mergeData(local, rs, choices);
                    applyLists(merged);
                    await uploadLists(merged, '✅ Đã gộp hai bên và lưu lên Google Drive!');
                }),
                onOverwrite: () => withDriveBusy(() => uploadLists(local, '✅ Đã ghi đè bản trên Drive bằng dữ liệu máy này.')),
            });
        }));
    };

    const handleDriveDownload = () => {
        loginAndSync(() => withDriveBusy(async () => {
            const local = localLists();
            const remote = await downloadFromDrive();
            if (!remote) { showToast('Không tìm thấy bản sao lưu nào trên Drive.'); return; }
            const rs = remoteLists(remote.data, local);
            const result = compareData(local, rs);
            const added = result.reduce((n, c) => n + c.onlyRemote.length, 0);
            // Không có gì chỉ ở máy này và không có mục nào khác nội dung: gộp thẳng, không cần hỏi.
            if (!result.some(c => c.onlyLocal.length || c.diff.length)) {
                if (added) applyLists(mergeData(local, rs, {}));
                showToast(added ? `✅ Đã tải từ Google Drive — thêm ${added} mục mới.` : '✅ Máy này đã giống bản trên Drive.');
                return;
            }
            setDriveCompare({
                mode: 'download', result, meta: driveMeta(remote, rs, local),
                onMerge: (choices) => { applyLists(mergeData(local, rs, choices)); showToast('✅ Đã gộp dữ liệu từ Google Drive vào máy này.'); setDriveCompare(null); },
                onOverwrite: () => { applyLists(rs); showToast('✅ Đã thay dữ liệu máy này bằng bản trên Drive.'); setDriveCompare(null); },
            });
        }));
    };

    // Sao lưu / phục hồi theo nhóm dữ liệu (xem partialBackup.js).
    const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
    const [restoreFile, setRestoreFile] = useState(null); // { fileName, lists }
    const handleBackup = (keys) => {
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(buildBackup(localLists(), keys)));
        const downloadAnchorNode = document.createElement('a'); downloadAnchorNode.setAttribute("href", dataStr); downloadAnchorNode.setAttribute("download", backupFileName(keys, new Date().toISOString().split('T')[0]));
        document.body.appendChild(downloadAnchorNode); downloadAnchorNode.click(); downloadAnchorNode.remove();
        setIsBackupModalOpen(false);
    };

    const handleImportDossier = (event) => {
        const file = event.target.files[0]; if (!file) return; const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = JSON.parse(e.target.result);
                if (data.type === 'import_dossiers' && Array.isArray(data.dossiers) && data.dossiers.length > 0) {
                    const existingIds = new Set(dossiers.map(d => d.id));
                    const newDossiers = data.dossiers.map(d => ({
                        status: 'active', relatedDocs: [], tasks: [], finalResult: '',
                        ...d,
                        id: existingIds.has(d.id) ? generateId() : d.id,
                    }));
                    setDossiers(prev => [...prev, ...newDossiers]);
                    showToast(`✅ Đã thêm ${newDossiers.length} hồ sơ mới vào hệ thống!`);
                } else {
                    showToast('File không đúng định dạng import. Vui lòng dùng file template.');
                }
            } catch (err) { showToast("Lỗi đọc file: " + err.message); }
        };
        reader.readAsText(file); event.target.value = '';
    };

    // Đọc file rồi mở hộp xem trước; chỉ ghi dữ liệu khi người dùng bấm "Phục hồi".
    const handleRestore = (event) => {
        const file = event.target.files[0]; if (!file) return; const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const lists = readBackup(JSON.parse(e.target.result));
                if (lists) setRestoreFile({ fileName: file.name, lists });
                else showToast("File không đúng định dạng!");
            } catch (err) { showToast("Lỗi đọc file: " + err.message); }
        };
        reader.readAsText(file); event.target.value = '';
    };
    const applyRestore = (keys) => {
        rebaseline();
        const current = localLists();
        const setters = { dossiers: setDossiers, supportLogs: setSupportLogs, coordLogs: setCoordLogs, schedules: setSchedules, meetings: setMeetings, legalDocs: setLegalDocs };
        const done = BACKUP_GROUPS.filter(g => keys.includes(g.key) && restoreFile.lists[g.key]).map(g => {
            const counts = previewGroup(g, current[g.key], restoreFile.lists[g.key]);
            setters[g.key](mergeGroup(g, current[g.key], restoreFile.lists[g.key]).items);
            return `${g.label}: thêm ${counts.added}, cập nhật ${counts.updated}`;
        });
        setRestoreFile(null);
        showToast(`Phục hồi thành công — ${done.join('; ')}.`);
    };

    const exportToExcel = () => {
        let stt = 0;
        const vanBanData = [];
        dossiers.forEach(d => {
            // Dòng VB gốc (VB chỉ đạo)
            stt++;
            vanBanData.push({
                "STT": stt,
                "Tên Hồ sơ": d.title,
                "Phân loại": "VB chỉ đạo",
                "Số Ký hiệu VB": d.originalDoc.number || '',
                "Ngày phát hành": d.originalDoc.date ? d.originalDoc.date.split('-').reverse().join('/') : '',
                "Đơn vị phát hành": d.originalDoc.sender || '',
                "Trích yếu": d.originalDoc.summary || d.originalDoc.content || '',
                "Ghi chú": '',
            });
            // Các VB liên quan (chỉ type='document')
            (d.relatedDocs || []).filter(rd => rd.type === 'document').forEach(rd => {
                stt++;
                vanBanData.push({
                    "STT": stt,
                    "Tên Hồ sơ": d.title,
                    "Phân loại": rd.docType === DOC_TYPE_CONSULT ? CONSULT_LABEL : (rd.docType || 'Văn bản đính kèm'),
                    "Số Ký hiệu VB": rd.number || '',
                    "Ngày phát hành": rd.date ? rd.date.split('-').reverse().join('/') : '',
                    "Đơn vị phát hành": rd.sender || '',
                    "Trích yếu": rd.content || '',
                    "Ghi chú": noteToText(rd.note),
                });
            });
        });

        let coordData = coordLogs.map(c => ({
            "Ngày giao việc": c.assignedDate ? c.assignedDate.split('-').reverse().join('/') : '',
            "Số/Ký hiệu VB": c.docNumber, "Ngày VB": c.docDate ? c.docDate.split('-').reverse().join('/') : '',
            "Trích yếu": c.summary, "Nội dung chỉ đạo": c.content, "Tiến độ thực hiện": c.progress, "Trạng thái": c.status
        }));

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(vanBanData), "DanhSachVanBan");
        if (coordData.length > 0) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(coordData), "NhiemVuPhoiHop");
        XLSX.writeFile(wb, `BaoCao_HoSoCongViec_${new Date().toISOString().split('T')[0]}.xlsx`);
    };

    // Xuất 1 hồ sơ ra file Excel theo đúng cấu trúc Mau_Nhap_Ho_So.xlsx (sheet "Danh_Muc_Ho_So", 13 cột)
    const HO_SO_EXPORT_HEADERS = [
        "STT", "Tên thư mục hồ sơ", "Tiêu đề công việc", "Lĩnh vực", "Trạng thái",
        "Số hiệu VB đến", "Ngày VB đến", "Nơi gửi", "Trích yếu VB đến",
        "Kết quả xử lý / VB tham mưu", "Ngày tạo hồ sơ", "Hạn xử lý", "Ghi chú",
    ];
    const exportDossierToExcel = (d) => {
        const toYMD = (iso) => iso ? getLocalDateTimeString(iso).slice(0, 10) : '';
        const row = {
            "STT": 1,
            "Tên thư mục hồ sơ": d.folderPath || '',
            "Tiêu đề công việc": d.title || '',
            "Lĩnh vực": d.category || '',
            "Trạng thái": d.status === 'archived' ? 'Đã hoàn thành' : 'Đang xử lý',
            "Số hiệu VB đến": d.originalDoc?.number || '',
            "Ngày VB đến": d.originalDoc?.date || '',
            "Nơi gửi": d.originalDoc?.sender || '',
            "Trích yếu VB đến": d.originalDoc?.summary || '',
            "Kết quả xử lý / VB tham mưu": d.finalResult || '',
            "Ngày tạo hồ sơ": toYMD(d.createdAt),
            "Hạn xử lý": d.deadline || '',
            "Ghi chú": d.originalDoc?.content || '',
        };

        const ws = XLSX.utils.json_to_sheet([row], { header: HO_SO_EXPORT_HEADERS });
        ws['!cols'] = [4, 30, 36, 22, 14, 20, 14, 24, 36, 36, 14, 14, 36].map(wch => ({ wch }));

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Danh_Muc_Ho_So");

        const safeName = (d.folderPath || d.title || 'HoSo').toString().trim().replace(/[\\/:*?"<>|]/g, '_');
        XLSX.writeFile(wb, `HoSo_${safeName}.xlsx`);
    };

    // Xuất 1 hồ sơ ra file JSON (dùng lại được với chức năng "Import hồ sơ từ file")
    const exportDossierToJson = (d) => {
        const payload = { type: 'import_dossiers', dossiers: [d] };
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(payload, null, 2));
        const safeName = (d.folderPath || d.title || 'HoSo').toString().trim().replace(/[\\/:*?"<>|]/g, '_');
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", dataStr);
        downloadAnchorNode.setAttribute("download", `HoSo_${safeName}.json`);
        document.body.appendChild(downloadAnchorNode); downloadAnchorNode.click(); downloadAnchorNode.remove();
    };

    const activeDossier = dossiers.find(d => d.id === activeDossierId);
    const matchesQuery = (d, q) => !q || d.title.toLowerCase().includes(q) || d.originalDoc.number.toLowerCase().includes(q) || (d.category && d.category.toLowerCase().includes(q)) || d.relatedDocs.some(rd => (rd.number && rd.number.toLowerCase().includes(q)) || rd.content.toLowerCase().includes(q));
    const filteredDossiers = useMemo(() => {
        let filtered = [...dossiers];
        if (searchQuery) {
            const lowerQ = searchQuery.toLowerCase();
            filtered = filtered.filter(d => matchesQuery(d, lowerQ));
        }
        const priorityWeight = { 'Cao': 3, 'Trung bình': 2, 'Thấp': 1 };
        return filtered.sort((a, b) => {
            if (a.status === 'active' && b.status !== 'active') return -1; if (a.status !== 'active' && b.status === 'active') return 1;
            // Hồ sơ đã hoàn thành: chỉ sắp theo ngày tạo, mới nhất ở trên
            if (a.status !== 'active') return new Date(b.createdAt) - new Date(a.createdAt);
            const weightA = priorityWeight[a.priority || 'Trung bình'] || 0; const weightB = priorityWeight[b.priority || 'Trung bình'] || 0; if (weightA !== weightB) return weightB - weightA;
            if (a.deadline && b.deadline) return new Date(a.deadline) - new Date(b.deadline); if (a.deadline) return -1; if (b.deadline) return 1;
            return new Date(b.createdAt) - new Date(a.createdAt);
        });
    }, [dossiers, searchQuery]);

    // Cột trái theo bộ lọc của Kho hồ sơ khi đang ở Kho hồ sơ (hoặc xem hồ sơ đã kết thúc), ngược lại theo Bàn làm việc
    const treeIsKho = currentView === 'archive' || (currentView === 'detail' && activeDossier?.status === 'archived');

    const formatTime = (seconds) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;

    // Focus mode screen
    if (focusMode) {
        const taskName = timerState.activeTaskName || 'Tự do tập trung';
        const parentTitle = timerState.isFree ? 'POMODORO TỰ DO' : (activeDossier?.title || 'TẬP TRUNG');
        const progressPct = ((timerState.initialDuration - timerState.timeLeft) / timerState.initialDuration) * 100;
        const pomosCount = timerState.isFree ? 0 : (activeDossier?.tasks.find(t => t.id === timerState.activeTaskId)?.pomodoros || 0);
        const ringColor = timerState.mode === 'work' ? '#3b82f6' : '#10b981';

        return (
            <div className={`min-h-screen flex flex-col items-center justify-center p-6 relative transition-colors duration-500 ${focusDark ? 'bg-gray-950' : 'bg-slate-50'}`}>
                <div className="absolute top-6 right-6 flex items-center gap-2">
                    <button onClick={() => setFocusDark(!focusDark)} title={focusDark ? 'Chuyển chế độ sáng' : 'Chuyển chế độ tối'} className={`flex items-center justify-center w-10 h-10 rounded-lg shadow-sm border transition-colors ${focusDark ? 'bg-slate-800 border-slate-700 text-slate-300 hover:text-yellow-300 hover:border-slate-600' : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'}`}>
                        {focusDark ? <IconSun /> : <IconMoon />}
                    </button>
                    <button onClick={() => setFocusMode(false)} className={`flex items-center gap-2 px-4 py-2 rounded-lg shadow-sm border transition-colors text-sm font-medium ${focusDark ? 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:border-slate-600' : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'}`}>
                        <IconMinimize /> Thoát
                    </button>
                </div>

                <div className="text-center max-w-xl w-full">
                    <p className={`text-xs font-bold tracking-widest uppercase mb-3 ${focusDark ? 'text-slate-600' : 'text-slate-400'}`}>{parentTitle}</p>
                    <h1 className={`text-2xl md:text-3xl font-bold mb-10 leading-snug ${focusDark ? 'text-slate-200' : 'text-slate-700'}`}>
                        <span className={focusDark ? 'text-slate-500' : 'text-slate-400'}>Đang làm: </span>
                        <span style={{color: ringColor}}>{taskName}</span>
                    </h1>

                    <div className="relative w-72 h-72 mx-auto mb-10 flex items-center justify-center">
                        {focusDark && (
                            <div className="absolute inset-0 rounded-full pointer-events-none" style={{background: `radial-gradient(circle, ${ringColor}18 0%, transparent 68%)`}}></div>
                        )}
                        <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 100 100">
                            <circle cx="50" cy="50" r="44" fill="none" stroke={focusDark ? '#1e293b' : '#e2e8f0'} strokeWidth="6" />
                            <circle cx="50" cy="50" r="44" fill="none" stroke={ringColor} strokeWidth="6"
                                strokeDasharray={`${progressPct * 2.76} 276`} strokeLinecap="round"
                                className="transition-all duration-1000 ease-linear"
                                style={focusDark ? {filter: `drop-shadow(0 0 5px ${ringColor})`} : {}}
                            />
                        </svg>
                        <div className={`text-6xl font-light tracking-tighter z-10 ${focusDark ? 'text-white' : 'text-slate-800'}`}>{formatTime(timerState.timeLeft)}</div>
                        <div className="absolute bottom-10 left-0 right-0 text-center text-xs font-bold tracking-widest z-10" style={{color: ringColor}}>
                            {timerState.mode === 'work' ? 'LÀM VIỆC' : 'NGHỈ NGƠI'}
                        </div>
                    </div>

                    <div className="flex justify-center">
                        <button onClick={() => toggleTimer()} className={`w-20 h-20 rounded-full flex items-center justify-center text-white shadow-xl transition-transform hover:scale-105 active:scale-95 ${timerState.isRunning ? 'bg-rose-500 shadow-rose-500/30' : 'bg-brand-600 shadow-brand-500/40'}`}>
                            {timerState.isRunning ? <IconSquare /> : <IconPlay />}
                        </button>
                    </div>

                    {!timerState.isFree && (
                        <div className={`mt-10 flex justify-center items-center gap-2 text-sm ${focusDark ? 'text-slate-600' : 'text-slate-400'}`}>
                            <span>Pomodoro hoàn thành:</span>
                            <span className="flex items-center gap-1.5 font-bold" style={{color: ringColor}}>
                                <span className="w-2 h-2 rounded-full inline-block" style={{background: ringColor}}></span> {pomosCount}
                            </span>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-col h-screen bg-slate-50 overflow-hidden">
            {/* Thanh điều hướng trên cùng */}
            <header className="bg-white border-b border-slate-200 shrink-0 z-20 flex flex-wrap md:flex-nowrap items-center gap-x-3 gap-y-1 px-3 md:px-4 py-2 md:py-0 md:h-14">
                <div className="shrink-0">
                    <h1 className="text-lg font-bold bg-clip-text text-transparent bg-gradient-to-r from-brand-600 to-emerald-500 flex items-center gap-1.5 leading-tight"><IconCheckCircle /> Trợ lý công việc</h1>
                    {serverMode === true && <div className="text-[10px] text-emerald-600 leading-none" title="Dữ liệu được lưu vào dossiers.json và data.json trên máy chạy Flask">● Đang lưu trên máy chủ</div>}
                </div>
                <nav className="order-last w-full grid grid-cols-4 gap-1 md:order-none md:w-auto md:flex-1 md:min-w-0 md:flex md:items-center md:overflow-x-auto">
                    {NAV_ITEMS.map(({ view, label, short, Icon, on, off, icon }) => {
                        const current = currentView === 'detail' ? (activeDossier?.status === 'archived' ? 'archive' : 'workspace') : currentView;
                        const active = current === view;
                        return (
                            <button key={view} onClick={() => setCurrentView(view)} title={label} aria-current={active ? 'page' : undefined}
                                className={`shrink-0 flex flex-col items-center justify-center gap-0.5 md:min-w-[3.9rem] px-1 md:px-2 py-1 rounded-lg transition-colors ${active ? on : off}`}>
                                <Icon className={`w-[18px] h-[18px] ${icon}`} />
                                <span className="text-[11px] leading-none whitespace-nowrap">{short}</span>
                            </button>
                        );
                    })}
                </nav>
                <div className="shrink-0 ml-auto md:ml-0 flex items-center gap-2">
                    {DOSSIER_VIEWS.includes(currentView) && !treeOpen && (
                        <button onClick={() => setTreeOpen(true)} title="Mở danh sách hồ sơ" className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-600 hover:text-brand-600 hover:bg-slate-50 border border-slate-200 rounded-lg"><IconFolder className="w-4 h-4" /><span className="hidden sm:inline">Danh sách hồ sơ</span></button>
                    )}
                    <button onClick={() => setIsSyncModalOpen(true)} title="Đồng bộ Google Drive, sao lưu, phục hồi, import" className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 border border-slate-200 rounded-lg"><IconSave className="w-4 h-4" /><span className="hidden lg:inline">Đồng bộ & Sao lưu</span></button>
                    <button onClick={() => setIsCreateModalOpen(true)} title="Tạo hồ sơ công việc mới (không phải thêm văn bản tham khảo)" className="flex items-center gap-2 px-3 py-2 bg-brand-600 hover:bg-brand-500 text-white rounded-lg text-sm font-medium shadow-sm"><IconPlus className="w-4 h-4" /><span className="hidden md:inline">Tạo hồ sơ</span></button>
                </div>
            </header>

            <div className="flex-1 flex min-h-0 overflow-hidden">
            {DOSSIER_VIEWS.includes(currentView) && treeOpen && (
                <DossierTree
                    dossiers={treeIsKho ? filteredDossiers : dossiers.filter(d => matchesQuery(d, wsTreeFilter.query.trim().toLowerCase()))}
                    query={treeIsKho ? searchQuery : wsTreeFilter.query}
                    setQuery={treeIsKho ? setSearchQuery : (v => setWsTreeFilter(f => ({ ...f, query: v })))}
                    category={treeIsKho ? khoCategory : wsTreeFilter.category}
                    setCategory={treeIsKho ? setKhoCategory : (v => setWsTreeFilter(f => ({ ...f, category: v })))}
                    status={treeIsKho ? khoStatus : wsTreeFilter.status}
                    setStatus={treeIsKho ? setKhoStatus : (v => setWsTreeFilter(f => ({ ...f, status: v })))}
                    defaultStatus={treeIsKho ? null : 'active'}
                    activeDossierId={activeDossierId}
                    onSelect={d => { setActiveDossierId(d.id); setCurrentView(d.status === 'active' ? 'workspace' : 'detail'); }}
                    onEdit={d => setEditDossierConfig({ isOpen: true, data: d })}
                    onCollapse={() => setTreeOpen(false)}
                />
            )}
            <div className="flex-1 flex flex-col h-full overflow-hidden relative min-w-0">
                {timerState.isRunning && !focusMode && (
                    <div className="bg-brand-600 text-white px-4 py-2 flex items-center justify-between shadow-md z-10 shrink-0">
                        <div className="flex items-center gap-3">
                            <span className="relative flex h-3 w-3"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span><span className="relative inline-flex rounded-full h-3 w-3 bg-white"></span></span>
                            <span className="font-medium text-sm">
                                {timerState.mode === 'work' ? 'Đang Focus: ' : 'Nghỉ ngơi: '}
                                <span className="font-bold ml-1 mr-1">{timerState.activeTaskName}</span>
                                ({formatTime(timerState.timeLeft)})
                            </span>
                        </div>
                        <button onClick={() => setFocusMode(true)} className="text-xs bg-black/20 hover:bg-black/40 px-3 py-1 rounded flex items-center gap-1"><IconMaximize /> Mở rộng</button>
                    </div>
                )}

                <div className="flex-1 overflow-y-auto p-4 md:p-7 pt-2 md:pt-2">
                    {currentView === 'workspace' && (
                        <WorkspaceView
                            serverMode={serverMode}
                            dossiers={dossiers}
                            activeDossier={activeDossier}
                            setActiveDossierId={setActiveDossierId}
                            setIsCreateModalOpen={setIsCreateModalOpen}
                            setEditDossierConfig={setEditDossierConfig}
                            setDocModalConfig={setDocModalConfig}
                            setCurrentView={setCurrentView}
                            freePomoConfig={freePomoConfig}
                            setFreePomoConfig={setFreePomoConfig}
                            startFreeTimer={startFreeTimer}
                            timerState={timerState}
                            taskDurations={taskDurations}
                            setTaskDurations={setTaskDurations}
                            toggleTimer={toggleTimer}
                            setFocusMode={setFocusMode}
                            newTaskTitle={newTaskTitle}
                            setNewTaskTitle={setNewTaskTitle}
                            addTask={addTask}
                            toggleTaskComplete={toggleTaskComplete}
                        />
                    )}

                    {currentView === 'archive' && (
                        <ArchiveView
                            serverMode={serverMode}
                            filteredDossiers={filteredDossiers}
                            searchQuery={searchQuery}
                            setSearchQuery={setSearchQuery}
                            activeCategory={khoCategory}
                            setActiveCategory={setKhoCategory}
                            activeStatus={khoStatus}
                            setActiveStatus={setKhoStatus}
                            setActiveDossierId={setActiveDossierId}
                            setCurrentView={setCurrentView}
                            exportToExcel={exportToExcel}
                            requestDeleteDossier={requestDeleteDossier}
                        />
                    )}

                    {currentView === 'support' && (
                        <SupportView
                            supportLogs={supportLogs}
                            meetings={meetings}
                            dossiers={dossiers}
                            setSupportLogModalConfig={setSupportLogModalConfig}
                            requestDeleteSupportLog={requestDeleteSupportLog}
                            setActiveDossierId={setActiveDossierId}
                            setCurrentView={setCurrentView}
                            setIsCreateModalOpen={setIsCreateModalOpen}
                        />
                    )}

                    {currentView === 'coordinations' && (
                        <CoordinationsView
                            coordLogs={coordLogs}
                            setCoordLogModalConfig={setCoordLogModalConfig}
                            requestDeleteCoordLog={requestDeleteCoordLog}
                        />
                    )}

                    {currentView === 'meetings' && (
                        <MeetingsView
                            meetings={meetings}
                            serverMode={serverMode}
                            saveMeeting={saveMeeting}
                            setMeetingModalConfig={setMeetingModalConfig}
                            requestDeleteMeeting={requestDeleteMeeting}
                        />
                    )}

                    {currentView === 'library' && (
                        <LibraryView
                            legalDocs={legalDocs}
                            dossiers={dossiers}
                            linkDossier={linkDossierLegalDoc}
                            focusId={focusLegalDocId}
                            serverMode={serverMode === true}
                            saveLegalDoc={saveLegalDoc}
                            requestDeleteLegalDoc={requestDeleteLegalDoc}
                            toggleStarLegalDoc={toggleStarLegalDoc}
                            showToast={showToast}
                        />
                    )}

                    {currentView === 'planner' && (
                        <PlannerView
                            currentWeekStart={currentWeekStart}
                            setCurrentWeekStart={setCurrentWeekStart}
                            schedules={schedules}
                            dossiers={dossiers}
                            supportLogs={supportLogs}
                            coordLogs={coordLogs}
                            meetings={meetings}
                            setScheduleModalConfig={setScheduleModalConfig}
                            requestDeleteSchedule={requestDeleteSchedule}
                        />
                    )}

                    {currentView === 'detail' && activeDossier && (
                        <DetailView
                            activeDossier={activeDossier}
                            setCurrentView={setCurrentView}
                            setEditDossierConfig={setEditDossierConfig}
                            setDocModalConfig={setDocModalConfig}
                            requestDeleteRelatedDoc={requestDeleteRelatedDoc}
                            saveRelatedDoc={saveRelatedDoc}
                            updateFinalResult={updateFinalResult}
                            reopenDossier={reopenDossier}
                            exportDossierToJson={exportDossierToJson}
                            treeOpen={treeOpen}
                            serverMode={serverMode}
                            showToast={showToast}
                            legalDocs={legalDocs}
                            linkDossierLegalDoc={linkDossierLegalDoc}
                        />
                    )}
                </div>
            </div>
            </div>

            {/* Modals */}
            <Modal isOpen={isSyncModalOpen} onClose={() => setIsSyncModalOpen(false)} title="Đồng bộ & Sao lưu dữ liệu">
                <div className="space-y-4">
                    <div className="p-4 bg-blue-50 rounded-xl border border-blue-100">
                        <h3 className="font-bold text-blue-800 mb-2">Đồng bộ Google Drive</h3>
                        <p className="text-xs text-blue-600 mb-4">Lưu hoặc tải dữ liệu từ Google Drive để đồng bộ giữa các thiết bị.</p>
                        <div className="flex gap-2">
                            <button onClick={() => { setIsSyncModalOpen(false); requirePassword(handleDriveUpload); }} disabled={isDriveSyncing} className={`flex-1 py-2.5 rounded-lg text-sm font-medium shadow-sm transition-colors border ${isDriveSyncing ? 'bg-slate-100 text-slate-400 border-slate-200' : 'bg-white border-blue-200 hover:bg-blue-100 text-blue-700'}`}>{isDriveSyncing ? '⏳ Đang xử lý...' : '☁️ Lưu lên Drive'}</button>
                            <button onClick={() => { setIsSyncModalOpen(false); handleDriveDownload(); }} disabled={isDriveSyncing} className={`flex-1 py-2.5 rounded-lg text-sm font-medium shadow-sm transition-colors border ${isDriveSyncing ? 'bg-slate-100 text-slate-400 border-slate-200' : 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100 text-emerald-700'}`}>{isDriveSyncing ? '⏳ Đang xử lý...' : '⬇️ Tải từ Drive'}</button>
                        </div>
                    </div>
                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                        <h3 className="font-bold text-slate-800 mb-2">Sao lưu thủ công</h3>
                        <p className="text-xs text-slate-500 mb-4">Tải file dữ liệu về máy hoặc phục hồi từ file có sẵn.</p>
                        <div className="flex gap-2 mb-3">
                            <button onClick={() => { setIsSyncModalOpen(false); requirePassword(() => setIsBackupModalOpen(true)); }} className="flex-1 flex justify-center items-center gap-2 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium shadow-sm"><IconSave className="w-4 h-4"/> Sao lưu</button>
                            <label className="flex-1 flex justify-center items-center gap-2 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-sm font-medium shadow-sm cursor-pointer"><IconUpload className="w-4 h-4"/> Phục hồi<input type="file" accept=".json" onChange={(e) => { setIsSyncModalOpen(false); requirePassword(() => handleRestore(e)); }} className="hidden" /></label>
                        </div>
                        <label className="w-full flex justify-center items-center gap-2 py-2.5 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-700 rounded-lg text-sm font-medium shadow-sm cursor-pointer"><IconPlus className="w-4 h-4"/> Import hồ sơ từ file (không xóa dữ liệu cũ)<input type="file" accept=".json" onChange={(e) => { setIsSyncModalOpen(false); requirePassword(() => handleImportDossier(e)); }} className="hidden" /></label>
                    </div>
                </div>
            </Modal>

            <BackupModal isOpen={isBackupModalOpen} lists={localLists()} onClose={() => setIsBackupModalOpen(false)} onBackup={handleBackup} />
            <RestoreModal restore={restoreFile} current={localLists()} onClose={() => setRestoreFile(null)} onRestore={applyRestore} />

            {driveCompare && (
                <DriveCompareModal
                    mode={driveCompare.mode} result={driveCompare.result} meta={driveCompare.meta}
                    onClose={() => setDriveCompare(null)}
                    onMerge={(choices) => { setDriveCompare(null); driveCompare.onMerge(choices); }}
                    onOverwrite={() => { setDriveCompare(null); driveCompare.onOverwrite(); }}
                />
            )}

            <Modal isOpen={isCreateModalOpen} onClose={() => setIsCreateModalOpen(false)} title="Tạo Hồ Sơ Công Việc Mới">
                <DossierForm onClose={() => setIsCreateModalOpen(false)} saveDossier={saveDossier} />
            </Modal>

            <Modal isOpen={editDossierConfig.isOpen} onClose={() => setEditDossierConfig({isOpen: false, data: null})} title="Chỉnh sửa Thông tin Hồ Sơ">
                {editDossierConfig.data && <DossierForm initialData={editDossierConfig.data} onClose={() => setEditDossierConfig({isOpen: false, data: null})} saveDossier={saveDossier} />}
            </Modal>

            <Modal isOpen={docModalConfig.isOpen} onClose={() => setDocModalConfig({isOpen: false, data: null})} title={docModalConfig.data ? "Sửa Nội Dung Xử Lý" : "Cập Nhật Nội Dung Xử Lý"}>
                <AddDocForm
                    dossierId={docModalConfig.dossierId || activeDossier?.id}
                    initialData={docModalConfig.data}
                    isArchived={false}
                    onClose={() => setDocModalConfig({isOpen: false, data: null})}
                    saveRelatedDoc={saveRelatedDoc}
                    updateFinalResult={updateFinalResult}
                    setActiveDossierId={setActiveDossierId}
                    serverMode={serverMode}
                    folderPath={dossiers.find(d => d.id === (docModalConfig.dossierId || activeDossier?.id))?.folderPath}
                />
            </Modal>

            <Modal isOpen={supportLogModalConfig.isOpen} onClose={() => setSupportLogModalConfig({isOpen: false, data: null})} title={supportLogModalConfig.data ? "Cập nhật Yêu cầu Hỗ trợ" : "Thêm Yêu cầu Hỗ trợ mới"} maxWidth="max-w-2xl">
                <SupportLogForm initialData={supportLogModalConfig.data} defaultType={supportLogModalConfig.defaultType} onClose={() => setSupportLogModalConfig({isOpen: false, data: null})} saveSupportLog={saveSupportLog} />
            </Modal>

            <Modal isOpen={coordLogModalConfig.isOpen} onClose={() => setCoordLogModalConfig({isOpen: false, data: null})} title={coordLogModalConfig.data ? "Cập nhật Nhiệm vụ Phối hợp" : "Thêm Nhiệm vụ Phối hợp mới"} maxWidth="max-w-2xl">
                <CoordLogForm initialData={coordLogModalConfig.data} onClose={() => setCoordLogModalConfig({isOpen: false, data: null})} saveCoordLog={saveCoordLog} />
            </Modal>

            <Modal isOpen={scheduleModalConfig.isOpen} onClose={() => setScheduleModalConfig({isOpen: false, data: null, targetDate: ''})} title={scheduleModalConfig.data ? "Sửa Kế Hoạch Công Tác" : "Thêm Kế Hoạch Công Tác"}>
                <ScheduleForm initialData={scheduleModalConfig.data} targetDate={scheduleModalConfig.targetDate} onClose={() => setScheduleModalConfig({isOpen: false, data: null, targetDate: ''})} saveSchedule={saveSchedule} saveScheduleRange={saveScheduleRange} />
            </Modal>

            <Modal isOpen={meetingModalConfig.isOpen} onClose={() => setMeetingModalConfig({isOpen: false, data: null})} title={meetingModalConfig.data ? "Cập nhật Cuộc họp" : "Thêm Cuộc họp mới"} maxWidth="max-w-2xl">
                <MeetingForm initialData={meetingModalConfig.data} onClose={() => setMeetingModalConfig({isOpen: false, data: null})} saveMeeting={saveMeeting} />
            </Modal>

            {/* Custom Confirm Dialog */}
            {confirmDialog.isOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
                    <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm p-6 text-center">
                        <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4">
                            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                        </div>
                        <h3 className="text-lg font-bold text-slate-800 mb-2">{confirmDialog.title}</h3>
                        <p className="text-slate-600 mb-6 text-sm whitespace-pre-line">{confirmDialog.message}</p>
                        <div className="flex gap-3 justify-center">
                            <button onClick={() => setConfirmDialog({isOpen: false})} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors">Hủy</button>
                            <button onClick={() => { confirmDialog.onConfirm(); setConfirmDialog({isOpen: false}); }} className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-medium transition-colors shadow-md shadow-rose-500/20">Đồng ý</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Password Gate Dialog */}
            {passwordGate.isOpen && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
                    <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm p-6 text-center">
                        <div className="w-12 h-12 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center mx-auto mb-4">
                            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                        </div>
                        <h3 className="text-lg font-bold text-slate-800 mb-2">Yêu cầu mật khẩu</h3>
                        <p className="text-slate-600 mb-4 text-sm">Vui lòng nhập mật khẩu để tiếp tục thao tác này.</p>
                        <input
                            type="password"
                            autoFocus
                            value={passwordGate.value}
                            onChange={(e) => setPasswordGate(prev => ({ ...prev, value: e.target.value, error: '' }))}
                            onKeyDown={(e) => { if (e.key === 'Enter') confirmPasswordGate(); if (e.key === 'Escape') cancelPasswordGate(); }}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-center focus:outline-none focus:ring-2 focus:ring-brand-500"
                            placeholder="Nhập mật khẩu"
                        />
                        {passwordGate.error && <p className="text-rose-600 text-xs mt-2">{passwordGate.error}</p>}
                        <div className="flex gap-3 justify-center mt-5">
                            <button onClick={cancelPasswordGate} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors">Hủy</button>
                            <button onClick={confirmPasswordGate} className="px-4 py-2 bg-brand-600 hover:bg-brand-500 text-white rounded-lg font-medium transition-colors shadow-md shadow-brand-500/20">Xác nhận</button>
                        </div>
                    </div>
                </div>
            )}

            {/* Toast Notification */}
            {toastMsg && (
                <div className="fixed bottom-4 right-4 bg-slate-800 text-white px-5 py-3 rounded-lg shadow-xl z-[70] flex items-center gap-3 animate-[slideIn_0.2s_ease-out]">
                    <IconCheckCircle className="text-emerald-400 w-5 h-5"/>
                    <span className="font-medium text-sm">{toastMsg}</span>
                </div>
            )}
        </div>
    );
};

export default App;
