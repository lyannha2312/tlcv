import React, { useState, useMemo, useRef, useEffect } from 'react';
import { IconPlus, IconX, IconStar } from '../Icons.jsx';
import { FileTypeIcon, FileName, fileExt } from './DossierFiles.jsx';
import {
    AMEND_KINDS, LEGAL_DOC_TYPES, LEGAL_STATUSES, DEFAULT_ISSUERS, DEFAULT_TOPICS, foldText, uploadLibraryFiles, deleteLibraryFile,
    fileKey, shortLegalName, findDossierMatches, listDossierFiles, copyFromDossier,
} from '../library.js';
import { folderLabel } from '../fileMatch.js';

const compact = (s) => foldText(s).replace(/ /g, '');

// Chọn file đang nằm trong một hồ sơ để chép sang Văn bản tham khảo (văn bản cũ; file trong hồ sơ giữ nguyên).
// Tên file chuẩn: ngày-ban-hành_SỐ-KÝ-HIỆU_tên-rút-gọn.đuôi (cùng quy ước với tên thư mục hồ sơ: không dấu, không ký tự cấm, dưới 70 ký tự).
const AUTO_NAME_KEY = 'tlcv_tv_dat_ten_file_chuan';
const MAX_FILE_NAME = 70;
const extOf = (name) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i) : ''; };
const cleanFileName = (name, original) => {
    let n = String(name || '').replace(/[\\/:*?"<>|]/g, '').trim();
    const ext = extOf(original);
    if (!n || n === ext) return original;
    if (ext && extOf(n).toLowerCase() !== ext.toLowerCase()) n += ext;
    return n;
};
// Ô sửa tên file sắp đính kèm; hiện tên gốc nếu đã bị đổi, cảnh báo nếu tên dài quá 70 ký tự.
const NameBox = ({ att, onChange }) => {
    if (!att) return null;
    const changed = att.name !== att.original;
    return (
        <div className="min-w-0 flex-1">
            <input value={att.name} onChange={e => onChange(e.target.value)} spellCheck={false} className="w-full border border-slate-300 rounded px-2 py-1 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            {changed && <div className="text-[11px] text-slate-500 truncate" title={att.original}>tên gốc: {att.original}</div>}
            {att.name.length > MAX_FILE_NAME && <div className="text-[11px] text-amber-700">Tên dài {att.name.length} ký tự (nên dưới {MAX_FILE_NAME}, dễ lỗi khi xem qua Drive)</div>}
        </div>
    );
};

const copyKey = (c) => `${c.dossierId}/${c.category}/${c.fileName}`;
const DossierFilePicker = ({ number, dossiers, initialDossierId, attachedKeys, onAttach, onClose }) => {
    const matches = useMemo(() => findDossierMatches(number, dossiers), [number, dossiers]);
    const others = useMemo(() => dossiers.filter(d => d.folderPath && !matches.includes(d)).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')), [dossiers, matches]);
    const [dossierId, setDossierId] = useState(initialDossierId || matches[0]?.id || '');
    const [files, setFiles] = useState(null);
    const [error, setError] = useState('');
    const [picked, setPicked] = useState(new Set());
    const dossier = dossiers.find(d => d.id === dossierId);

    useEffect(() => {
        setFiles(null); setError(''); setPicked(new Set());
        if (!dossier?.folderPath) return;
        let alive = true;
        listDossierFiles(dossier.folderPath).then(list => {
            if (!alive) return;
            setFiles(list);
            // Chọn sẵn file có số ký hiệu trong tên; không có thì file văn bản chỉ đạo nếu đây là văn bản gốc của hồ sơ.
            const num = compact(number);
            let pre = num ? list.filter(f => compact(f.fileName).includes(num)) : [];
            if (!pre.length && num && compact(dossier.originalDoc?.number) === num) pre = list.filter(f => folderLabel(f.category) === 'Chỉ đạo');
            setPicked(new Set(pre.map(f => `${f.category}/${f.fileName}`)));
        }).catch(e => alive && setError(e.message));
        return () => { alive = false; };
    }, [dossierId]); // eslint-disable-line react-hooks/exhaustive-deps

    const toggle = (k) => setPicked(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
    const attach = () => {
        onAttach(files.filter(f => picked.has(`${f.category}/${f.fileName}`)).map(f => ({ dossierId, category: f.category, fileName: f.fileName })));
        onClose();
    };

    return (
        <div className="mt-2 border border-orange-200 bg-orange-50/50 rounded-lg p-3 space-y-2">
            <div className="flex items-center gap-2">
                <select value={dossierId} onChange={e => setDossierId(e.target.value)} className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-2 py-1.5 text-sm">
                    <option value="">— Chọn hồ sơ —</option>
                    {matches.length > 0 && <optgroup label="Có văn bản cùng số ký hiệu">{matches.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}</optgroup>}
                    <optgroup label="Các hồ sơ khác">{others.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}</optgroup>
                </select>
                <button type="button" onClick={onClose} className="text-slate-500 hover:text-slate-700"><IconX className="w-4 h-4" /></button>
            </div>
            {error && <p className="text-xs text-rose-600">{error}</p>}
            {dossierId && !files && !error && <p className="text-xs text-slate-500">Đang đọc file của hồ sơ...</p>}
            {files && files.length === 0 && <p className="text-xs text-slate-500 italic">Hồ sơ này chưa có file.</p>}
            {files && files.length > 0 && (
                <ul className="max-h-48 overflow-y-auto space-y-0.5">
                    {files.map(f => {
                        const k = `${f.category}/${f.fileName}`;
                        const already = attachedKeys.has(copyKey({ dossierId, ...f }));
                        return (
                            <li key={k}>
                                <label className={`flex items-center gap-2 text-xs px-2 py-1 rounded ${already ? 'opacity-50' : 'hover:bg-white cursor-pointer'}`}>
                                    <input type="checkbox" disabled={already} checked={already || picked.has(k)} onChange={() => toggle(k)} />
                                    <span className="shrink-0 text-[10px] uppercase tracking-wide text-slate-500 w-20 truncate">{folderLabel(f.category)}</span>
                                    <FileTypeIcon ext={fileExt(f.fileName)} className="w-4 h-5" />
                                    <FileName name={f.fileName} className="flex-1 min-w-0 truncate text-slate-700" />
                                </label>
                            </li>
                        );
                    })}
                </ul>
            )}
            {files && files.length > 0 && <div className="flex justify-end"><button type="button" disabled={!picked.size} onClick={attach} className="px-3 py-1 text-xs font-semibold bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white rounded-md">Chọn {picked.size} file</button></div>}
        </div>
    );
};

const UPLOAD_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.gif,.txt,.rtf,.zip,.rar';
const input = 'w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500';
const Label = ({ children, required, hint }) => (
    <label className="block text-sm font-medium text-slate-700 mb-1">{children}{required && <span className="text-rose-500"> *</span>}{hint && <span className="text-slate-500 font-normal"> {hint}</span>}</label>
);

const EMPTY = {
    number: '', docType: 'Nghị định', issuer: '', signer: '', issueDate: '', effectiveDate: '', status: 'Còn hiệu lực',
    summary: '', topics: [], notes: '', related: '', link: '', files: [], starred: false, amendments: [],
};

// initialData: văn bản đang sửa (hoặc bản mới có sẵn vài trường, vd file chưa nhập thông tin), editId: id khi sửa.
const LegalDocForm = ({ initialData, editId, allDocs, dossiers = [], pickDossierId, serverMode, onSave, onClose }) => {
    const [form, setForm] = useState(() => ({ ...EMPTY, ...initialData, topics: [...(initialData?.topics || [])], files: [...(initialData?.files || [])], amendments: (initialData?.amendments || []).map(a => ({ ...a })) }));
    const [topicDraft, setTopicDraft] = useState('');
    const [pending, setPending] = useState([]);     // { id, file }: file chọn từ máy, tải lên khi bấm Lưu
    const [toDelete, setToDelete] = useState([]);   // file đã có, xóa khỏi thư mục khi bấm Lưu
    const [busy, setBusy] = useState(false);
    const [picking, setPicking] = useState(!!pickDossierId);
    const [copies, setCopies] = useState([]);       // file chọn từ hồ sơ, chép sang thư viện khi bấm Lưu
    const [autoName, setAutoName] = useState(() => { try { return localStorage.getItem(AUTO_NAME_KEY) !== '0'; } catch (e) { return true; } });
    const [renames, setRenames] = useState({});     // tên do người dùng tự gõ, theo từng file chờ đính kèm
    const fileInput = useRef(null);
    const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

    const issuers = useMemo(() => [...new Set([...allDocs.map(d => d.issuer).filter(Boolean), ...DEFAULT_ISSUERS])], [allDocs]);
    const topicSuggestions = useMemo(() => {
        const used = new Set(form.topics);
        return [...new Set([...allDocs.flatMap(d => d.topics || []), ...DEFAULT_TOPICS])].filter(t => !used.has(t)).sort((a, b) => a.localeCompare(b, 'vi'));
    }, [allDocs, form.topics]);

    const duplicate = useMemo(() => {
        const key = foldText(form.number);
        return key ? allDocs.find(d => d.id !== editId && foldText(d.number) === key) : null;
    }, [form.number, allDocs, editId]);

    const addTopic = (raw) => {
        const parts = String(raw).split(/[,;]/).map(s => s.trim()).filter(Boolean);
        if (!parts.length) return;
        setForm(f => {
            const have = new Set(f.topics.map(foldText));
            return { ...f, topics: [...f.topics, ...parts.filter(p => !have.has(foldText(p)))] };
        });
        setTopicDraft('');
    };

    // Văn bản sửa đổi/thay thế: gõ số ký hiệu trùng với một văn bản trong thư viện thì tự nối (docId) để bấm nhảy tới được.
    const libraryByNumber = useMemo(() => new Map(allDocs.filter(d => d.id !== editId && d.number).map(d => [foldText(d.number), d])), [allDocs, editId]);
    const setAmend = (i, patch) => setForm(f => ({ ...f, amendments: f.amendments.map((a, j) => {
        if (j !== i) return a;
        const next = { ...a, ...patch };
        if ('text' in patch) { const hit = libraryByNumber.get(foldText(next.text)); next.docId = hit ? hit.id : ''; }
        return next;
    }) }));

    // Tên mới cho các file sắp đính kèm (file chép từ hồ sơ trước, rồi file tải lên). File thứ hai trở đi thêm _2, _3...
    const stdBase = useMemo(() => shortLegalName(form.number, form.summary, form.docType), [form.number, form.summary, form.docType]);
    const attachments = useMemo(() => [
        ...copies.map(c => ({ key: copyKey(c), original: c.fileName })),
        ...pending.map(p => ({ key: p.id, original: p.file.name })),
    ].map((a, i) => {
        const suggested = `${stdBase}${form.files.length + i > 0 ? `_${form.files.length + i + 1}` : ''}${extOf(a.original)}`;
        const typed = renames[a.key];
        return { ...a, name: cleanFileName(typed !== undefined ? typed : (autoName ? suggested : a.original), a.original) };
    }), [copies, pending, renames, autoName, stdBase, form.files.length]);
    const finalName = (key) => attachments.find(a => a.key === key)?.name;
    const toggleAutoName = (on) => { setAutoName(on); setRenames({}); try { localStorage.setItem(AUTO_NAME_KEY, on ? '1' : '0'); } catch (e) { /* bỏ qua */ } };

    const dossierMatches = useMemo(() => findDossierMatches(form.number, dossiers), [form.number, dossiers]);
    const attachedKeys = useMemo(() => new Set(copies.map(copyKey)), [copies]);
    const dossierTitle = (id) => dossiers.find(d => d.id === id)?.title || 'hồ sơ đã xóa';
    const addCopies = (refs) => setCopies(list => [...list, ...refs.filter(r => !list.some(c => copyKey(c) === copyKey(r)))]);

    const removeExisting = (file) => {
        if (!window.confirm(`Bỏ file "${file.fileName}" khỏi văn bản này và xóa khỏi thư mục khi bấm Lưu?`)) return;
        setForm(f => ({ ...f, files: f.files.filter(x => x.path !== file.path) }));
        setToDelete(list => [...list, file.path]);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!form.summary.trim() && !form.number.trim()) { alert('Nhập ít nhất số ký hiệu hoặc trích yếu.'); return; }
        const topics = topicDraft.trim() ? [...form.topics, ...topicDraft.split(/[,;]/).map(s => s.trim()).filter(Boolean)] : form.topics;
        setBusy(true);
        try {
            let files = form.files;
            if (pending.length) {
                const out = await uploadLibraryFiles(form.docType, pending.map(p => { const n = finalName(p.id); return n && n !== p.file.name ? new File([p.file], n, { type: p.file.type }) : p.file; }));
                files = [...files, ...out.saved.map(({ path, fileName }) => ({ path, fileName }))];
                if (out.skipped.length) alert(`Bỏ qua file sai định dạng: ${out.skipped.join(', ')}`);
                if (out.warnings.length) alert(`Lưu ý độ dài đường dẫn (dễ lỗi khi xem qua Drive):\n\n${out.warnings.join('\n')}`);
            }
            for (const c of copies) files = [...files, await copyFromDossier(c, form.docType, finalName(copyKey(c)))];
            for (const path of toDelete) {
                try { await deleteLibraryFile(path); } catch (err) { alert(`Không xóa được file ${path}: ${err.message}`); }
            }
            const amendments = form.amendments.map(a => ({ ...a, text: (a.text || '').trim(), url: (a.url || '').trim() })).filter(a => a.text || a.docId);
            const clean = Object.fromEntries(Object.entries({ ...form, amendments, topics: [...new Set(topics)], files }).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
            // Chép từ hồ sơ nào thì văn bản liên quan tới hồ sơ đó.
            onSave(clean, editId, { linkDossierIds: [...new Set(copies.map(c => c.dossierId))] });
            onClose();
        } catch (err) {
            alert('Không lưu được file: ' + err.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1"><Label>Loại văn bản</Label>
                    <select value={form.docType} onChange={e => set('docType', e.target.value)} className={input}>
                        {[...new Set([...LEGAL_DOC_TYPES, form.docType])].map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                </div>
                <div className="sm:col-span-2"><Label hint="(vd 13/2023/NĐ-CP)">Số ký hiệu</Label>
                    <input value={form.number} onChange={e => set('number', e.target.value)} className={input} autoFocus />
                    {duplicate && <p className="text-xs text-amber-600 mt-1">⚠️ Đã có văn bản cùng số: {duplicate.summary || duplicate.number}</p>}
                </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><Label>Cơ quan ban hành</Label>
                    <input list="tv-issuers" value={form.issuer} onChange={e => set('issuer', e.target.value)} className={input} />
                    <datalist id="tv-issuers">{issuers.map(i => <option key={i} value={i} />)}</datalist>
                </div>
                <div><Label>Người ký</Label><input value={form.signer} onChange={e => set('signer', e.target.value)} className={input} /></div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div><Label>Ngày ban hành</Label><input type="date" value={form.issueDate} onChange={e => set('issueDate', e.target.value)} className={input} /></div>
                <div><Label>Ngày hiệu lực</Label><input type="date" value={form.effectiveDate} onChange={e => set('effectiveDate', e.target.value)} className={input} /></div>
                <div><Label>Tình trạng</Label>
                    <select value={form.status} onChange={e => set('status', e.target.value)} className={input}>
                        {LEGAL_STATUSES.map(s => <option key={s.key} value={s.key}>{s.key}</option>)}
                    </select>
                </div>
            </div>
            <div><Label required>Trích yếu</Label><textarea rows="2" value={form.summary} onChange={e => set('summary', e.target.value)} className={input} /></div>

            <div>
                <Label hint="(một văn bản có thể thuộc nhiều chuyên mục; Enter hoặc dấu phẩy để thêm)">Chuyên mục</Label>
                <div className="flex flex-wrap items-center gap-1.5 border border-slate-300 rounded-lg px-2 py-1.5 bg-white focus-within:ring-2 focus-within:ring-indigo-500">
                    {form.topics.map(t => (
                        <span key={t} className="flex items-center gap-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-full pl-2.5 pr-1 py-0.5 text-xs font-medium">
                            {t}<button type="button" onClick={() => set('topics', form.topics.filter(x => x !== t))} className="hover:text-rose-600"><IconX className="w-3 h-3" /></button>
                        </span>
                    ))}
                    <input
                        list="tv-topics" value={topicDraft} placeholder={form.topics.length ? '' : 'Gõ hoặc chọn chuyên mục...'}
                        onChange={e => { const v = e.target.value; if (/[,;]$/.test(v)) addTopic(v); else setTopicDraft(v); }}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTopic(topicDraft); } if (e.key === 'Backspace' && !topicDraft && form.topics.length) set('topics', form.topics.slice(0, -1)); }}
                        onBlur={() => topicDraft.trim() && topicSuggestions.includes(topicDraft.trim()) && addTopic(topicDraft)}
                        className="flex-1 min-w-[10rem] text-sm py-1 px-1 outline-none bg-transparent"
                    />
                    <datalist id="tv-topics">{topicSuggestions.map(t => <option key={t} value={t} />)}</datalist>
                </div>
            </div>

            <div><Label hint="(nội dung chính, điều khoản cần nhớ...)">Ghi chú</Label><textarea rows="4" value={form.notes} onChange={e => set('notes', e.target.value)} className={input} /></div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><Label hint="(thay thế, sửa đổi, hướng dẫn...)">Văn bản liên quan</Label><input value={form.related} onChange={e => set('related', e.target.value)} placeholder="vd: Thay thế NĐ 52/2013/NĐ-CP" className={input} /></div>
                <div><Label hint="(Thư viện pháp luật, Cổng VBPL...)">Đường link</Label><input type="url" value={form.link} onChange={e => set('link', e.target.value)} placeholder="https://" className={input} /></div>
            </div>

            <div className="border border-slate-200 rounded-lg p-3">
                <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm font-medium text-slate-700">Văn bản sửa đổi / thay thế <span className="text-slate-600 font-normal">(không bắt buộc)</span></span>
                    <button type="button" onClick={() => setForm(f => ({ ...f, amendments: [...f.amendments, { kind: AMEND_KINDS[0], docId: '', text: '', url: '' }] }))} className="text-xs font-semibold text-indigo-700 hover:bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-md">+ Thêm</button>
                </div>
                {form.amendments.length === 0 && <p className="text-xs text-slate-600">Văn bản này đã bị văn bản nào khác sửa đổi, thay thế hay bãi bỏ? Ghi ở đây để biết khi tra cứu.</p>}
                <datalist id="tv-docnums">{allDocs.filter(d => d.id !== editId && d.number).map(d => <option key={d.id} value={d.number}>{d.summary}</option>)}</datalist>
                <ul className="space-y-1.5">
                    {form.amendments.map((a, i) => (
                        <li key={i} className="grid grid-cols-[8.5rem,1fr,auto] sm:grid-cols-[8.5rem,1fr,1fr,auto] gap-1.5 items-center">
                            <select value={a.kind} onChange={e => setAmend(i, { kind: e.target.value })} className={`${input} !py-1.5`}>{AMEND_KINDS.map(k => <option key={k} value={k}>{k}</option>)}</select>
                            <div className="min-w-0">
                                <input list="tv-docnums" value={a.text || ''} onChange={e => setAmend(i, { text: e.target.value })} placeholder="Số ký hiệu, vd 99/2025/NĐ-CP" className={`${input} !py-1.5`} />
                                {a.docId && <span className="text-[11px] text-emerald-700">✓ có trong thư viện, bấm được để mở</span>}
                            </div>
                            <input type="url" value={a.url || ''} onChange={e => setAmend(i, { url: e.target.value })} placeholder="Link (nếu có)" disabled={!!a.docId} className={`${input} !py-1.5 hidden sm:block disabled:bg-slate-50 disabled:text-slate-400`} />
                            <button type="button" onClick={() => setForm(f => ({ ...f, amendments: f.amendments.filter((_, j) => j !== i) }))} title="Xóa dòng" className="text-slate-500 hover:text-rose-600"><IconX className="w-4 h-4" /></button>
                        </li>
                    ))}
                </ul>
            </div>

            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">
                <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-medium text-slate-700">File văn bản <span className="text-slate-500 font-normal">({form.files.length + pending.length + copies.length})</span></span>
                    {serverMode ? (
                        <div className="flex gap-1.5">
                            <button type="button" onClick={() => setPicking(v => !v)} title="Chép file đang nằm trong một hồ sơ sang Văn bản tham khảo (file trong hồ sơ giữ nguyên)" className="flex items-center gap-1 text-xs font-semibold text-orange-700 hover:bg-orange-50 border border-orange-200 bg-white px-2.5 py-1 rounded-md">📁 Từ hồ sơ</button>
                            <button type="button" onClick={() => fileInput.current?.click()} className="flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 border border-indigo-200 bg-white px-2.5 py-1 rounded-md"><IconPlus className="w-3.5 h-3.5" /> Tải file lên</button>
                        </div>
                    ) : <span className="text-xs text-slate-500">Chỉ đính kèm file được khi chạy trên máy (localhost:5001)</span>}
                    <input ref={fileInput} type="file" multiple accept={UPLOAD_ACCEPT} className="hidden" onChange={e => { const picked = Array.from(e.target.files); e.target.value = ''; setPending(p => [...p, ...picked.map(file => ({ id: `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`, file }))]); }} />
                </div>
                {serverMode && !picking && dossierMatches.length > 0 && form.files.length + pending.length + copies.length === 0 && (
                    <button type="button" onClick={() => setPicking(true)} className="w-full text-left text-xs text-orange-800 bg-orange-50 border border-orange-200 rounded px-2.5 py-1.5 mb-2 hover:bg-orange-100">
                        💡 Văn bản này có trong hồ sơ <b>{dossierMatches[0].title}</b>{dossierMatches.length > 1 ? ` (và ${dossierMatches.length - 1} hồ sơ khác)` : ''}. Bấm để chép file từ hồ sơ sang đây, không cần tải lên lại.
                    </button>
                )}
                {picking && <DossierFilePicker number={form.number} dossiers={dossiers} initialDossierId={pickDossierId} attachedKeys={attachedKeys} onAttach={addCopies} onClose={() => setPicking(false)} />}
                {form.files.length + pending.length + copies.length === 0 && <p className="text-xs text-slate-500 italic">Chưa có file</p>}
                {attachments.length > 0 && (
                    <label className="flex items-start gap-2 text-xs text-slate-700 mt-2 cursor-pointer select-none" title="Ví dụ: 2026-09-29_162-2026-TT-BCA_thong-tu-quy-dinh-ve-nghien-cuu.pdf">
                        <input type="checkbox" checked={autoName} onChange={e => toggleAutoName(e.target.checked)} className="mt-0.5 accent-indigo-600" />
                        <span><b>Tự đặt tên file theo chuẩn</b> <span className="text-slate-600">ngày-ban-hành_SỐ-KÝ-HIỆU_tên-rút-gọn (không dấu, tra cứu và sắp xếp theo ngày được). Vẫn sửa được từng tên.</span></span>
                    </label>
                )}
                <ul className="space-y-1 mt-2">
                    {form.files.map(f => (
                        <li key={fileKey(f)} className="flex items-center gap-2 text-xs bg-white border border-slate-200 rounded px-2 py-1">
                            <FileTypeIcon ext={fileExt(f.fileName)} className="w-4 h-5" />
                            <FileName name={f.fileName} className="flex-1 min-w-0 truncate text-slate-700" />
                            {serverMode && <button type="button" onClick={() => removeExisting(f)} title="Bỏ file" className="text-slate-500 hover:text-rose-600"><IconX className="w-3.5 h-3.5" /></button>}
                        </li>
                    ))}
                    {copies.map(c => (
                        <li key={copyKey(c)} className="bg-white border border-dashed border-orange-300 rounded px-2 py-1.5 text-xs">
                            <div className="flex items-center gap-2">
                                <FileTypeIcon ext={fileExt(c.fileName)} className="w-4 h-5" />
                                <NameBox att={attachments.find(a => a.key === copyKey(c))} onChange={v => setRenames(r => ({ ...r, [copyKey(c)]: v }))} />
                                <button type="button" onClick={() => setCopies(list => list.filter(x => copyKey(x) !== copyKey(c)))} className="text-slate-500 hover:text-rose-600"><IconX className="w-3.5 h-3.5" /></button>
                            </div>
                            <div className="pl-7 text-orange-700 truncate" title={dossierTitle(c.dossierId)}>sẽ chép từ 📁 {dossierTitle(c.dossierId)}</div>
                        </li>
                    ))}
                    {pending.map(p => (
                        <li key={p.id} className="bg-white border border-dashed border-indigo-300 rounded px-2 py-1.5 text-xs">
                            <div className="flex items-center gap-2">
                                <FileTypeIcon ext={fileExt(p.file.name)} className="w-4 h-5" />
                                <NameBox att={attachments.find(a => a.key === p.id)} onChange={v => setRenames(r => ({ ...r, [p.id]: v }))} />
                                <button type="button" onClick={() => setPending(list => list.filter(x => x.id !== p.id))} className="text-slate-500 hover:text-rose-600"><IconX className="w-3.5 h-3.5" /></button>
                            </div>
                            <div className="pl-7 text-indigo-700">sẽ tải lên vào thư mục "{form.docType}"</div>
                        </li>
                    ))}
                </ul>
            </div>

            <div className="pt-2 flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer select-none">
                    <input type="checkbox" checked={!!form.starred} onChange={e => set('starred', e.target.checked)} className="accent-amber-500" />
                    <IconStar filled={form.starred} className="w-4 h-4 text-amber-500" /> Thường dùng
                </label>
                <div className="flex gap-3">
                    <button type="button" onClick={onClose} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg">Hủy</button>
                    <button type="submit" disabled={busy} className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white rounded-lg font-medium shadow-md">{busy ? 'Đang lưu...' : 'Lưu văn bản'}</button>
                </div>
            </div>
        </form>
    );
};

export default LegalDocForm;
