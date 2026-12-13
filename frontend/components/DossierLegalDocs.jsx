import React, { useState, useMemo } from 'react';
import { IconBook, IconX, IconExternalLink } from '../Icons.jsx';
import { FileTypeIcon, FileName, fileExt } from './DossierFiles.jsx';
import { foldText, fmtDay, libraryFileUrl, statusBadge, openLegalDocInNewTab } from '../library.js';

const libraryViewerFile = (doc, f) => ({ key: `tv:${f.path}`, fileName: f.fileName, url: libraryFileUrl(f.path), category: `Văn bản tham khảo · ${doc.docType}` });

// Văn bản pháp luật liên quan của một hồ sơ. File văn bản chỉ nằm ở thư mục Văn bản tham khảo; hồ sơ lưu liên kết (legalDocIds).
// onViewFile: mở file ở khung đọc của hồ sơ (null nếu hồ sơ không có khung đọc thì mở ở tab Văn bản tham khảo).
const DossierLegalDocs = ({ dossier, legalDocs, linkDossierLegalDoc, onViewFile, selectedKey }) => {
    const [adding, setAdding] = useState(false);
    const [q, setQ] = useState('');
    const ids = dossier.legalDocIds || [];
    const linked = ids.map(id => legalDocs.find(d => d.id === id)).filter(Boolean);

    // Gợi ý: văn bản trong thư viện cùng số với văn bản gốc hoặc một mốc của hồ sơ mà chưa liên kết.
    const suggested = useMemo(() => {
        const nums = new Set([dossier.originalDoc?.number, ...(dossier.relatedDocs || []).map(r => r.number)].map(foldText).filter(Boolean));
        return legalDocs.filter(d => !ids.includes(d.id) && nums.has(foldText(d.number)));
    }, [dossier, legalDocs]); // eslint-disable-line react-hooks/exhaustive-deps

    const candidates = useMemo(() => {
        const words = foldText(q).split(' ').filter(Boolean);
        return legalDocs.filter(d => !ids.includes(d.id))
            .filter(d => { const t = ` ${foldText([d.number, d.docType, d.summary, d.issuer].join(' '))} `; return words.every(w => t.includes(w)); })
            .sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || '')).slice(0, 30);
    }, [legalDocs, ids, q]);

    if (!linked.length && !suggested.length && !legalDocs.length) return null;

    const link = (id) => { linkDossierLegalDoc(dossier.id, id, true); };

    return (
        <div className="bg-white border border-indigo-200 rounded-2xl shadow-sm p-4 md:p-5">
            <div className="flex items-center justify-between gap-2 mb-2">
                <h4 className="font-bold text-slate-800 flex items-center gap-1.5 text-sm"><IconBook className="w-4 h-4 text-indigo-500" /> Văn bản pháp luật liên quan ({linked.length})</h4>
                {!adding && legalDocs.length > 0 && <button onClick={() => setAdding(true)} className="text-xs font-semibold text-indigo-700 hover:bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-md">+ Liên kết văn bản</button>}
            </div>

            {adding && (
                <div className="border border-indigo-200 bg-indigo-50/40 rounded-lg p-2.5 mb-2.5">
                    <div className="flex items-center gap-2 mb-1.5">
                        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm trong Văn bản tham khảo (số, trích yếu, gõ không dấu)..." className="flex-1 min-w-0 bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500" />
                        <button onClick={() => { setAdding(false); setQ(''); }} className="text-slate-400 hover:text-slate-700"><IconX className="w-4 h-4" /></button>
                    </div>
                    <ul className="max-h-56 overflow-y-auto divide-y divide-indigo-100">
                        {candidates.map(d => (
                            <li key={d.id}>
                                <button onClick={() => link(d.id)} className="w-full text-left px-2 py-1.5 text-xs hover:bg-white rounded">
                                    <span className="font-semibold text-slate-800">{d.number || '(không số)'}</span>
                                    <span className="text-slate-400"> · {d.docType}</span>
                                    <span className="block text-slate-600 truncate">{d.summary}</span>
                                </button>
                            </li>
                        ))}
                        {!candidates.length && <li className="text-xs text-slate-400 italic px-2 py-1.5">Không tìm thấy. Thêm văn bản ở mục Văn bản tham khảo trước.</li>}
                    </ul>
                </div>
            )}

            {suggested.length > 0 && (
                <div className="mb-2.5 space-y-1">
                    {suggested.map(d => (
                        <div key={d.id} className="flex items-center gap-2 text-xs text-indigo-800 bg-indigo-50 border border-indigo-100 rounded-lg px-2.5 py-1.5">
                            <span className="min-w-0 flex-1 truncate">💡 Thư viện có <b>{d.number}</b> ({d.summary})</span>
                            <button onClick={() => link(d.id)} className="shrink-0 font-semibold bg-white border border-indigo-200 hover:bg-indigo-100 px-2 py-0.5 rounded">Liên kết</button>
                        </div>
                    ))}
                </div>
            )}

            {linked.length === 0 && !adding && !suggested.length && <p className="text-xs text-slate-400 italic">Chưa liên kết văn bản nào. Văn bản pháp luật lưu ở mục Văn bản tham khảo, hồ sơ chỉ liên kết tới.</p>}
            <ul className="space-y-2">
                {linked.map(d => (
                    <li key={d.id} className="border border-slate-200 rounded-xl px-3 py-2">
                        <div className="flex items-start gap-2">
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                    <span className="text-[10px] font-semibold uppercase tracking-wide bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">{d.docType}</span>
                                    <span className="font-bold text-slate-800">{d.number || '(không số)'}</span>
                                    {d.issueDate && <span className="text-slate-400">· {fmtDay(d.issueDate)}</span>}
                                    <span className={`text-[10px] font-medium border px-1.5 py-0.5 rounded ${statusBadge(d.status)}`}>{d.status || 'Không xác định'}</span>
                                </div>
                                <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{d.summary}</p>
                            </div>
                            <button onClick={() => openLegalDocInNewTab(d.id)} title="Mở ở mục Văn bản tham khảo (tab mới)" className="shrink-0 flex items-center gap-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md"><IconExternalLink className="w-3 h-3" /> Văn bản tham khảo</button>
                            <button onClick={() => linkDossierLegalDoc(dossier.id, d.id, false)} title="Bỏ liên kết (văn bản vẫn còn trong thư viện)" className="shrink-0 text-slate-300 hover:text-rose-600"><IconX className="w-4 h-4" /></button>
                        </div>
                        {(d.files || []).length > 0 && (
                            <div className="mt-1.5 space-y-1">
                                {d.files.map(f => {
                                    const vf = libraryViewerFile(d, f);
                                    return (
                                        <button key={f.path} onClick={() => (onViewFile ? onViewFile(vf) : openLegalDocInNewTab(d.id))} title={f.fileName}
                                            className={`w-full flex items-center gap-2 text-left px-2.5 py-1 rounded-lg border text-xs ${selectedKey === vf.key ? 'bg-sky-50 border-sky-300 ring-1 ring-sky-200' : 'bg-slate-50 border-slate-200 hover:bg-white hover:border-sky-200'}`}>
                                            <FileTypeIcon ext={fileExt(f.fileName)} className="w-4 h-5" />
                                            <FileName name={f.fileName} className="min-w-0 flex-1 truncate text-slate-700" />
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </li>
                ))}
            </ul>
        </div>
    );
};

export default DossierLegalDocs;
