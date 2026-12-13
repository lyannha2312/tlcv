import React, { useState, useMemo, useEffect, useCallback } from 'react';
import * as XLSX from 'xlsx';
import Modal from '../components/Modal.jsx';
import LegalDocForm from '../components/LegalDocForm.jsx';
import PdfViewer from '../components/PdfViewer.jsx';
import { FileTypeIcon, FileName, fileExt } from '../components/DossierFiles.jsx';
import { IconBook, IconPlus, IconSearch, IconEdit, IconTrash, IconStar, IconX, IconFolder, IconDownload, IconExternalLink } from '../Icons.jsx';
import {
    LEGAL_DOC_TYPES, LEGAL_STATUSES, NO_TOPIC, statusBadge, matchQuery, fmtDay, docYear, libraryFileUrl,
    guessFromFileName, listLibraryFiles, openLibraryFolder, fileKey, fileUrl, relatedDossiers, openDossierInNewTab,
} from '../library.js';

const SORTS = {
    issueDesc: { label: 'Ngày ban hành mới nhất', fn: (a, b) => (b.issueDate || '').localeCompare(a.issueDate || '') },
    issueAsc: { label: 'Ngày ban hành cũ nhất', fn: (a, b) => (a.issueDate || '9999').localeCompare(b.issueDate || '9999') },
    added: { label: 'Mới nhập gần đây', fn: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || '') },
    type: { label: 'Theo loại văn bản', fn: (a, b) => typeRank(a.docType) - typeRank(b.docType) || (b.issueDate || '').localeCompare(a.issueDate || '') },
};
const typeRank = (t) => { const i = LEGAL_DOC_TYPES.indexOf(t); return i < 0 ? 999 : i; };

const toViewerFile = (doc, f) => ({ key: fileKey(f), fileName: f.fileName, url: fileUrl(f), category: doc?.docType || '' });

// Các hồ sơ liên quan tới văn bản: đã liên kết (bỏ được) và hồ sơ cũ có văn bản cùng số ký hiệu (tự nhận ra). Bấm để mở ở tab mới.
const RelatedDossiers = ({ doc, dossiers, linkDossier }) => {
    const [adding, setAdding] = useState(false);
    const list = relatedDossiers(doc, dossiers);
    const shown = new Set(list.map(x => x.dossier.id));
    const candidates = dossiers.filter(d => !shown.has(d.id)).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const day = (d) => fmtDay(d.originalDoc?.date || (d.createdAt || '').slice(0, 10));
    const addBtn = <button onClick={() => setAdding(true)} className="text-brand-700 text-xs font-semibold hover:underline">Liên kết hồ sơ</button>;
    return (
        <div className="min-w-0">
            {list.length === 0 && !adding && <span className="text-slate-600">Chưa có · {addBtn}</span>}
            {adding && (
                <div className="flex items-center gap-1.5 mb-1.5">
                    <select autoFocus defaultValue="" onChange={e => { if (e.target.value) { linkDossier(e.target.value, doc.id, true); setAdding(false); } }} className="flex-1 min-w-0 bg-white border border-slate-300 rounded-md px-2 py-1 text-xs">
                        <option value="">— Chọn hồ sơ để liên kết —</option>
                        {candidates.map(d => <option key={d.id} value={d.id}>{d.status === 'archived' ? '✓ ' : ''}{d.title}</option>)}
                    </select>
                    <button onClick={() => setAdding(false)} className="text-slate-500 hover:text-slate-700"><IconX className="w-3.5 h-3.5" /></button>
                </div>
            )}
            {list.length > 0 && (
                <ul className="space-y-1">
                    {list.map(({ dossier: ds, linked }) => (
                        <li key={ds.id} className="flex items-center gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                            <button onClick={() => openDossierInNewTab(ds.id)} title="Mở hồ sơ ở tab mới" className="min-w-0 flex-1 text-left group/ds">
                                <span className="block truncate text-slate-800 group-hover/ds:underline">📁 {ds.title}</span>
                                <span className="text-[11px] text-slate-500">{[ds.originalDoc?.number, day(ds), ds.status === 'archived' ? 'Đã hoàn thành' : 'Đang xử lý'].filter(Boolean).join(' · ')}{linked ? '' : ' · cùng số ký hiệu'}</span>
                            </button>
                            <IconExternalLink className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            {linked && <button onClick={() => linkDossier(ds.id, doc.id, false)} title="Bỏ liên kết" className="text-slate-400 hover:text-rose-600 shrink-0"><IconX className="w-3.5 h-3.5" /></button>}
                        </li>
                    ))}
                </ul>
            )}
            {list.length > 0 && !adding && <div className="mt-1">{addBtn}</div>}
        </div>
    );
};

// Tên miền của link cho gọn (https://www.abc.vn/x/y -> abc.vn); link không hợp lệ thì để nguyên.
const linkHost = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url; } };

// Văn bản sửa đổi / thay thế, hiện cạnh tình trạng hiệu lực. Có trong thư viện thì bấm để nhảy tới; có link ngoài thì mở tab mới.
const AmendChips = ({ doc, allDocs, onJump }) => (doc.amendments || []).map((a, i) => {
    const target = a.docId && allDocs.find(x => x.id === a.docId);
    const label = `${a.kind} ${target?.number || a.text || ''}`.trim();
    const cls = 'inline-flex items-center gap-1 text-[11px] font-medium border border-rose-200 bg-rose-50 text-rose-800 px-1.5 py-0.5 rounded';
    if (target) return <button key={i} onClick={e => { e.stopPropagation(); onJump(target.id); }} title="Mở văn bản này trong thư viện" className={`${cls} hover:bg-rose-100 underline decoration-dotted`}>{label}</button>;
    if (a.url) return <a key={i} href={a.url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} title="Mở link ở tab mới" className={`${cls} hover:bg-rose-100 underline decoration-dotted`}>{label} <IconExternalLink className="w-3 h-3" /></a>;
    return <span key={i} className={cls}>{label}</span>;
});

// Một mục ở cột trái (chuyên mục / loại văn bản) kèm số lượng.
const SideItem = ({ active, onClick, label, count, accent = 'indigo' }) => (
    <button onClick={onClick} className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-sm text-left transition-colors ${active ? (accent === 'amber' ? 'bg-amber-100 text-amber-800 font-semibold' : 'bg-indigo-100 text-indigo-800 font-semibold') : 'text-slate-600 hover:bg-slate-100'}`}>
        <span className="truncate">{label}</span><span className={`text-xs shrink-0 ${active ? '' : 'text-slate-500'}`}>{count}</span>
    </button>
);

const LibraryView = ({ legalDocs, dossiers = [], linkDossier, focusId, serverMode, saveLegalDoc, requestDeleteLegalDoc, toggleStarLegalDoc, showToast }) => {
    const [query, setQuery] = useState('');
    const [topic, setTopic] = useState(null);     // null = mọi chuyên mục, NO_TOPIC = chưa phân chuyên mục
    const [docType, setDocType] = useState(null);
    const [starredOnly, setStarredOnly] = useState(false);
    const [issuer, setIssuer] = useState('');
    const [year, setYear] = useState('');
    const [status, setStatus] = useState('');
    const [sort, setSort] = useState('issueDesc');
    const [selectedId, setSelectedId] = useState(null);
    const [viewFile, setViewFile] = useState(null);
    const [form, setForm] = useState(null);       // { data, editId }
    const [diskFiles, setDiskFiles] = useState(null);
    const [showUnlinked, setShowUnlinked] = useState(false);
    const [moreFilters, setMoreFilters] = useState(false);

    const reloadDisk = useCallback(async () => {
        if (!serverMode) return;
        try { setDiskFiles(await listLibraryFiles()); } catch (e) { setDiskFiles(null); }
    }, [serverMode]);
    useEffect(() => { reloadDisk(); }, [reloadDisk, legalDocs]);

    // Mở từ hồ sơ (#legalDoc=...): chọn sẵn văn bản đó, bỏ bộ lọc để chắc chắn nó hiện ra.
    useEffect(() => {
        const d = focusId && legalDocs.find(x => x.id === focusId);
        if (!d) return;
        clearFilters();
        setSelectedId(d.id);
        setViewFile(d.files?.length ? toViewerFile(d, d.files[0]) : null);
        setTimeout(() => document.getElementById(`tv-${d.id}`)?.scrollIntoView({ block: 'center' }), 100);
    }, [focusId]); // eslint-disable-line react-hooks/exhaustive-deps

    const unlinked = useMemo(() => {
        if (!diskFiles) return [];
        const used = new Set(legalDocs.flatMap(d => (d.files || []).map(f => f.path)));
        return diskFiles.filter(f => !used.has(f.path));
    }, [diskFiles, legalDocs]);

    // Số lượng ở cột trái tính trên các bộ lọc còn lại, để biết bấm vào sẽ ra bao nhiêu.
    const base = useMemo(() => legalDocs.filter(d =>
        (!starredOnly || d.starred) && (!issuer || d.issuer === issuer) && (!year || docYear(d) === year)
        && (!status || (d.status || 'Không xác định') === status) && matchQuery(d, query)), [legalDocs, starredOnly, issuer, year, status, query]);
    const inTopic = (d) => !topic || (topic === NO_TOPIC ? !(d.topics || []).length : (d.topics || []).includes(topic));
    const inType = (d) => !docType || d.docType === docType;

    const topicCounts = useMemo(() => {
        const m = new Map();
        base.filter(inType).forEach(d => (d.topics?.length ? d.topics : [NO_TOPIC]).forEach(t => m.set(t, (m.get(t) || 0) + 1)));
        return m;
    }, [base, docType]); // eslint-disable-line react-hooks/exhaustive-deps
    const allTopics = useMemo(() => [...new Set(legalDocs.flatMap(d => d.topics || []))].sort((a, b) => a.localeCompare(b, 'vi')), [legalDocs]);
    const typeCounts = useMemo(() => {
        const m = new Map();
        base.filter(inTopic).forEach(d => m.set(d.docType, (m.get(d.docType) || 0) + 1));
        return m;
    }, [base, topic]); // eslint-disable-line react-hooks/exhaustive-deps
    const usedTypes = useMemo(() => [...new Set(legalDocs.map(d => d.docType).filter(Boolean))].sort((a, b) => typeRank(a) - typeRank(b)), [legalDocs]);

    const filtered = useMemo(() => base.filter(d => inTopic(d) && inType(d)).sort(SORTS[sort].fn), [base, topic, docType, sort]); // eslint-disable-line react-hooks/exhaustive-deps

    const issuers = useMemo(() => [...new Set(legalDocs.map(d => d.issuer).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi')), [legalDocs]);
    const years = useMemo(() => [...new Set(legalDocs.map(docYear).filter(Boolean))].sort().reverse(), [legalDocs]);

    const selected = legalDocs.find(d => d.id === selectedId) || null;
    const selectedFiles = selected ? (selected.files || []).map(f => toViewerFile(selected, f)) : [];
    const select = (d) => {
        if (selectedId === d.id) { setSelectedId(null); setViewFile(null); return; }
        setSelectedId(d.id);
        setViewFile(d.files?.length ? toViewerFile(d, d.files[0]) : null);
    };

    // Nhảy tới một văn bản khác trong thư viện (vd. văn bản thay thế): bỏ bộ lọc để chắc chắn nó hiện ra.
    const jumpTo = (id) => {
        const d = legalDocs.find(x => x.id === id);
        if (!d) return;
        clearFilters();
        setSelectedId(d.id);
        setViewFile(d.files?.length ? toViewerFile(d, d.files[0]) : null);
        setTimeout(() => document.getElementById(`tv-${d.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80);
    };
    const otherFilterCount = [issuer, year, status].filter(Boolean).length;

    const filtersOn = topic || docType || starredOnly || issuer || year || status || query;
    const clearFilters = () => { setTopic(null); setDocType(null); setStarredOnly(false); setIssuer(''); setYear(''); setStatus(''); setQuery(''); };

    const exportExcel = () => {
        const rows = filtered.map((d, i) => ({
            'STT': i + 1, 'Số ký hiệu': d.number || '', 'Loại văn bản': d.docType || '', 'Cơ quan ban hành': d.issuer || '', 'Người ký': d.signer || '',
            'Ngày ban hành': fmtDay(d.issueDate), 'Ngày hiệu lực': fmtDay(d.effectiveDate), 'Tình trạng': d.status || '', 'Trích yếu': d.summary || '',
            'Chuyên mục': (d.topics || []).join('; '), 'Sửa đổi/thay thế': (d.amendments || []).map(a => `${a.kind} ${a.text || ''}`.trim()).join('; '), 'Văn bản liên quan': d.related || '', 'Ghi chú': d.notes || '', 'Link': d.link || '',
            'File': (d.files || []).map(f => f.path).join('; '),
        }));
        const ws = XLSX.utils.json_to_sheet(rows);
        ws['!cols'] = [5, 20, 14, 24, 18, 12, 12, 14, 50, 26, 30, 26, 40, 30, 40].map(wch => ({ wch }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'VanBanThamKhao');
        XLSX.writeFile(wb, `VanBanThamKhao_${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    const openFolder = async (path = '') => {
        try { await openLibraryFolder(path); } catch (e) { alert('Không mở được thư mục: ' + e.message); }
    };

    const newFromFile = (f) => {
        const folder = f.path.includes('/') ? f.path.split('/')[0] : '';
        setForm({ data: { ...guessFromFileName(f.fileName), docType: LEGAL_DOC_TYPES.includes(folder) ? folder : 'Tài liệu khác', files: [{ path: f.path, fileName: f.fileName }] }, editId: null });
    };

    // Ô lọc đang được chọn thì tô màu để phân biệt với ô chưa lọc.
    const sel = (active) => `rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 ${active ? 'bg-indigo-50 border border-indigo-400 text-indigo-800 font-semibold' : 'bg-white border border-slate-300 text-slate-700'}`;

    return (
        <div className="pb-10">
            <div className="mb-4 border-b border-slate-200 pb-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2"><IconBook className="text-indigo-600 w-5 h-5 shrink-0" /> Văn bản tham khảo</h2>
                    <p className="text-sm text-slate-600 mt-0.5 truncate">Kho văn bản quy phạm pháp luật, phân theo chuyên mục và loại văn bản.</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    {serverMode && <button onClick={() => openFolder()} title="Mở thư mục Văn bản tham khảo trong kho" className="btn-act btn-act-lg btn-folder !py-2"><IconFolder className="w-4 h-4" /> Thư mục</button>}
                    <button onClick={exportExcel} disabled={!filtered.length} title="Xuất danh sách đang hiện ra Excel" className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 border border-slate-300 rounded-lg disabled:opacity-40"><IconDownload className="w-4 h-4" /> Excel</button>
                    <button onClick={() => setForm({ data: topic && topic !== NO_TOPIC ? { topics: [topic], ...(docType ? { docType } : {}) } : (docType ? { docType } : null), editId: null })} className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg text-sm font-medium shadow-sm flex items-center gap-2"><IconPlus className="w-4 h-4" /> Thêm văn bản</button>
                </div>
            </div>

            {serverMode && unlinked.length > 0 && (
                <div className="mb-4 border border-amber-200 bg-amber-50 rounded-xl">
                    <button onClick={() => setShowUnlinked(v => !v)} className="w-full flex items-center justify-between px-4 py-2.5 text-sm text-amber-800">
                        <span><b>{unlinked.length} file</b> trong thư mục chưa có thông tin văn bản (chép thẳng vào thư mục). Nhập thông tin để tra cứu được.</span>
                        <span className="text-xs font-semibold">{showUnlinked ? 'Thu gọn' : 'Xem'}</span>
                    </button>
                    {showUnlinked && (
                        <ul className="border-t border-amber-200 divide-y divide-amber-100 max-h-64 overflow-y-auto">
                            {unlinked.map(f => (
                                <li key={f.path} className="flex items-center gap-2 px-4 py-1.5 text-xs">
                                    <FileTypeIcon ext={fileExt(f.fileName)} className="w-4 h-5" />
                                    <span className="min-w-0 flex-1 truncate text-slate-700" title={f.path}>{f.path}</span>
                                    <a href={f.url} target="_blank" rel="noreferrer" className="text-slate-600 hover:text-indigo-600 shrink-0">Xem</a>
                                    <button onClick={() => newFromFile(f)} className="shrink-0 font-semibold text-indigo-700 hover:bg-indigo-50 border border-indigo-200 bg-white px-2 py-0.5 rounded">Nhập thông tin</button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}

            <div className="flex gap-4 items-start">
                {/* Cột trái: chuyên mục, loại văn bản */}
                <aside className="hidden lg:block w-56 shrink-0 sticky top-2 max-h-[calc(100vh-6rem)] overflow-y-auto bg-white border border-slate-200 rounded-2xl p-3 space-y-4">
                    <div className="space-y-0.5">
                        <SideItem active={!topic && !docType && !starredOnly} onClick={() => { setTopic(null); setDocType(null); setStarredOnly(false); }} label="Tất cả văn bản" count={legalDocs.length} />
                        <SideItem accent="amber" active={starredOnly} onClick={() => setStarredOnly(v => !v)} label="★ Thường dùng" count={legalDocs.filter(d => d.starred).length} />
                    </div>
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 px-2.5 mb-1">Chuyên mục</div>
                        <div className="space-y-0.5">
                            {allTopics.map(t => <SideItem key={t} active={topic === t} onClick={() => setTopic(topic === t ? null : t)} label={t} count={topicCounts.get(t) || 0} />)}
                            {legalDocs.some(d => !(d.topics || []).length) && <SideItem active={topic === NO_TOPIC} onClick={() => setTopic(topic === NO_TOPIC ? null : NO_TOPIC)} label="Chưa phân chuyên mục" count={topicCounts.get(NO_TOPIC) || 0} />}
                            {!allTopics.length && <p className="text-xs text-slate-500 italic px-2.5">Chưa có chuyên mục</p>}
                        </div>
                    </div>
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 px-2.5 mb-1">Loại văn bản</div>
                        <div className="space-y-0.5">
                            {usedTypes.map(t => <SideItem key={t} active={docType === t} onClick={() => setDocType(docType === t ? null : t)} label={t} count={typeCounts.get(t) || 0} />)}
                            {!usedTypes.length && <p className="text-xs text-slate-500 italic px-2.5">Chưa có văn bản</p>}
                        </div>
                    </div>
                </aside>

                {/* Giữa: tìm kiếm và danh sách */}
                <section className="flex-1 min-w-0">
                    <div className="bg-white border border-slate-200 rounded-2xl p-3 mb-3 space-y-2">
                        <div className="relative">
                            <IconSearch className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm theo số ký hiệu, trích yếu, ghi chú, cơ quan... (gõ không dấu cũng được, vd: nd 13 2023)" className={`w-full pl-9 pr-8 py-2 border rounded-lg text-sm placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${query ? 'bg-indigo-50 border-indigo-400' : 'bg-white border-slate-300'}`} />
                            {query && <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"><IconX className="w-4 h-4" /></button>}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {/* Trên màn hình hẹp (dưới 1024px) không có cột trái: chọn chuyên mục, loại, Thường dùng ở đây */}
                            <select value={topic || ''} onChange={e => setTopic(e.target.value || null)} className={`${sel(!!topic)} lg:hidden`}>
                                <option value="">Mọi chuyên mục</option>{allTopics.map(t => <option key={t} value={t}>{t}</option>)}<option value={NO_TOPIC}>Chưa phân chuyên mục</option>
                            </select>
                            <select value={docType || ''} onChange={e => setDocType(e.target.value || null)} className={`${sel(!!docType)} lg:hidden`}>
                                <option value="">Mọi loại văn bản</option>{usedTypes.map(t => <option key={t} value={t}>{t}</option>)}
                            </select>
                            <button onClick={() => setStarredOnly(v => !v)} className={`${sel(starredOnly)} lg:hidden`}>★ Thường dùng</button>
                            <button onClick={() => setMoreFilters(v => !v)} aria-expanded={moreFilters} className={`${sel(otherFilterCount > 0)} flex items-center gap-1.5`}>
                                Bộ lọc khác{otherFilterCount > 0 && <span className="bg-indigo-600 text-white text-[11px] rounded-full px-1.5 leading-4">{otherFilterCount}</span>}
                                <span className="text-xs">{moreFilters ? '▴' : '▾'}</span>
                            </button>
                            <select value={sort} onChange={e => setSort(e.target.value)} title="Sắp xếp" className={`${sel(false)} ml-auto`}>
                                {Object.entries(SORTS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
                            </select>
                        </div>
                        {moreFilters && (
                            <div className="flex flex-wrap items-center gap-2">
                                <select value={issuer} onChange={e => setIssuer(e.target.value)} className={sel(!!issuer)}>
                                    <option value="">Mọi cơ quan ban hành</option>{issuers.map(i => <option key={i} value={i}>{i}</option>)}
                                </select>
                                <select value={year} onChange={e => setYear(e.target.value)} className={sel(!!year)}>
                                    <option value="">Mọi năm</option>{years.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                                <select value={status} onChange={e => setStatus(e.target.value)} className={sel(!!status)}>
                                    <option value="">Mọi tình trạng</option>{LEGAL_STATUSES.map(s => <option key={s.key} value={s.key}>{s.key}</option>)}
                                </select>
                            </div>
                        )}
                        <div className="flex items-center justify-between text-xs text-slate-600">
                            <span>Hiển thị <b className="text-slate-800">{filtered.length}/{legalDocs.length}</b> văn bản</span>
                            {filtersOn && <button onClick={clearFilters} className="text-indigo-700 font-medium hover:underline">Bỏ mọi bộ lọc</button>}
                        </div>
                    </div>

                    {filtered.length === 0 ? (
                        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500 text-sm">
                            {legalDocs.length ? 'Không có văn bản nào khớp bộ lọc.' : 'Chưa có văn bản nào. Bấm "Thêm văn bản" để bắt đầu xây dựng kho tra cứu.'}
                        </div>
                    ) : (
                        <ul className="space-y-2">
                            {filtered.map(d => {
                                const open = selectedId === d.id;
                                                                return (
                                <li key={d.id} id={`tv-${d.id}`}>
                                    <div className={`bg-white border rounded-xl transition-colors ${open ? 'border-indigo-400 ring-1 ring-indigo-200' : 'border-slate-200 hover:border-indigo-200'}`}>
                                        <div onClick={() => select(d)} className="cursor-pointer px-4 py-3 flex items-start gap-3">
                                            <button onClick={e => { e.stopPropagation(); toggleStarLegalDoc(d.id); }} title={d.starred ? 'Bỏ khỏi Thường dùng' : 'Đánh dấu Thường dùng'} className={`mt-0.5 shrink-0 ${d.starred ? 'text-amber-500' : 'text-slate-300 hover:text-amber-400'}`}><IconStar filled={d.starred} className="w-4 h-4" /></button>
                                            <div className="min-w-0 flex-1">
                                                {/* Dòng 1: tiêu đề (trái) và hiệu lực (phải). Dòng 2: số ký hiệu · cơ quan · ngày. Dòng 3: thẻ phân loại */}
                                                <div className="flex items-start gap-3">
                                                    <p className={`min-w-0 flex-1 text-[13px] font-bold text-slate-900 leading-snug ${open ? '' : 'line-clamp-2'}`}>{[d.docType, d.summary].filter(Boolean).join(' ')}</p>
                                                    <span className="shrink-0 flex flex-wrap items-center justify-end gap-1.5 max-w-[45%]">
                                                        <span className={`text-[10px] font-medium border px-2 py-0.5 rounded-full ${statusBadge(d.status)}`}>{d.status || 'Không xác định'}</span>
                                                        <AmendChips doc={d} allDocs={legalDocs} onJump={jumpTo} />
                                                    </span>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5 text-[11px]">
                                                    <span className="text-slate-600">{[d.number, d.issuer, fmtDay(d.issueDate)].filter(Boolean).join(' · ')}</span>
                                                </div>
                                                {((d.topics || []).length > 0 || (!open && (d.files || []).length > 0)) && (
                                                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                                                        {(d.topics || []).map(t => (
                                                            <button key={t} onClick={e => { e.stopPropagation(); setTopic(t); }} className="text-[10px] bg-slate-100 text-slate-700 rounded-md px-1.5 py-0.5 hover:bg-slate-200">{t}</button>
                                                        ))}
                                                        {!open && (d.files || []).length > 0 && <span className="ml-auto flex items-center gap-1 text-[11px] text-slate-600">{(d.files || []).slice(0, 3).map(f => <FileTypeIcon key={fileKey(f)} ext={fileExt(f.fileName)} className="w-3.5 h-4" />)}{d.files.length > 3 && `+${d.files.length - 3}`}</span>}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                        {/* Mở rộng tại chỗ: chỉ những gì thẻ chưa hiện, không lặp lại số hiệu, trích yếu... */}
                                        {open && (
                                            <>
                                            <div className="px-4 pb-3 ml-7 text-[11px]">
                                                <dl className="grid grid-cols-[5.5rem,1fr] gap-x-3 gap-y-1.5 text-[11px]">
                                                    <dt className="text-slate-500">Người ký</dt><dd className="text-slate-900">{d.signer || '—'}</dd>
                                                    <dt className="text-slate-500">Hiệu lực từ</dt><dd className="text-slate-800">{fmtDay(d.effectiveDate) || '—'}</dd>
                                                    {d.related && <><dt className="text-slate-500">Liên quan</dt><dd className="text-slate-800">{d.related}</dd></>}
                                                    {d.link && <><dt className="text-slate-500">Liên kết</dt><dd><a href={d.link} target="_blank" rel="noreferrer" title={d.link} className="inline-flex items-center gap-1 text-brand-700 hover:underline"><IconExternalLink className="w-3.5 h-3.5 shrink-0" /> Xem trên {linkHost(d.link)}</a></dd></>}
                                                    <dt className="text-slate-500">Tệp</dt>
                                                    <dd className="min-w-0">
                                                        {selectedFiles.length === 0 ? <span className="text-slate-600">Chưa có</span> : (
                                                            <div className="space-y-1">
                                                                {selectedFiles.map(f => (
                                                                    <button key={f.key} onClick={() => setViewFile(f)} title={f.key} className={`max-w-full flex items-center gap-2 text-left text-brand-700 hover:underline ${viewFile?.key === f.key ? 'font-semibold' : ''}`}>
                                                                        <FileTypeIcon ext={fileExt(f.fileName)} className="w-4 h-5 shrink-0" /><FileName name={f.fileName} className="min-w-0 truncate" />
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </dd>
                                                    <dt className="text-slate-500">Hồ sơ</dt>
                                                    <dd className="min-w-0"><RelatedDossiers doc={d} dossiers={dossiers} linkDossier={linkDossier} /></dd>
                                                </dl>
                                            </div>
                                            <div className="border-t border-slate-200 px-4 py-3 flex items-center gap-2">
                                                    <button onClick={() => setForm({ data: d, editId: d.id })} className="btn-act btn-edit !text-[11px] !px-2 !py-0.5"><IconEdit className="w-3 h-3" /> Sửa</button>
                                                    {serverMode && selectedFiles.length > 0 && <button onClick={() => openFolder(d.files[0].path)} className="btn-act btn-folder !text-[11px] !px-2 !py-0.5"><IconFolder className="w-3 h-3" /> Mở thư mục</button>}
                                                    <button onClick={() => requestDeleteLegalDoc(d, () => { setSelectedId(null); setViewFile(null); })} className="btn-act btn-delete ml-auto !text-[11px] !px-2 !py-0.5"><IconTrash className="w-3 h-3" /> Xóa</button>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </li>
                                );
                            })}
                        </ul>
                    )}
                </section>

                {/* Phải: chỉ khung đọc file (thông tin văn bản nằm ở thẻ đang mở bên trái) */}
                {selected && viewFile && (
                    <aside className="fixed inset-0 z-40 bg-slate-900/40 p-3 xl:p-0 xl:bg-transparent xl:z-auto xl:w-[46%] xl:shrink-0 xl:sticky xl:top-2">
                        <div className="h-full xl:h-[calc(100vh-6rem)]">
                            <PdfViewer file={viewFile} files={selectedFiles} onSelect={setViewFile} onClose={() => setViewFile(null)} overlay={typeof window !== 'undefined' && window.innerWidth < 1280} />
                        </div>
                    </aside>
                )}
            </div>

            <Modal isOpen={!!form} onClose={() => setForm(null)} title={form?.editId ? 'Sửa văn bản tham khảo' : 'Thêm văn bản tham khảo'} maxWidth="max-w-3xl">
                {form && <LegalDocForm
                    initialData={form.data} editId={form.editId} allDocs={legalDocs} dossiers={dossiers} pickDossierId={form.pickDossierId} serverMode={serverMode}
                    onSave={(data, editId, extra) => {
                        const id = saveLegalDoc(data, editId);
                        (extra?.linkDossierIds || []).forEach(dsId => linkDossier(dsId, id, true));
                        if (id) { setSelectedId(id); setViewFile(data.files?.length ? toViewerFile(data, data.files[0]) : null); }
                        reloadDisk();
                    }}
                    onClose={() => setForm(null)}
                />}
            </Modal>
        </div>
    );
};

export default LibraryView;
