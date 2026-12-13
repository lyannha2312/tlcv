import React, { useState } from 'react';
import { formatDate, SUPPORT_TYPES, getSupportType } from '../helpers.js';
import { IconLifeBuoy, IconSearch, IconX, IconPlus, IconEdit, IconTrash, IconTag, IconFileText, IconCheckCircle } from '../Icons.jsx';
import { foldText } from '../library.js';

const STATUS_STYLE = {
    'Hoàn thành': 'bg-emerald-50 text-emerald-600 border-emerald-200',
    'Đang thực hiện': 'bg-amber-50 text-amber-600 border-amber-200',
};

// Hồ sơ văn bản và cuộc họp vẫn xếp theo chuyên mục DNIS / MAIL CÔNG VỤ; QLVB V3 chưa có chuyên mục riêng nên không có mục này.
const SupportView = ({
    supportLogs,
    meetings = [],
    dossiers,
    setSupportLogModalConfig,
    requestDeleteSupportLog,
    setActiveDossierId,
    setCurrentView,
    setIsCreateModalOpen,
}) => {
    const [filter, setFilter] = useState('ALL');
    const [query, setQuery] = useState('');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const inTab = supportLogs.filter(l => filter === 'ALL' || (l.type || 'DNIS') === filter);
    // Tìm không phân biệt dấu trong đơn vị, người liên hệ, nội dung, email, số văn bản; mọi từ gõ vào đều phải có.
    const words = foldText(query).split(/\s+/).filter(Boolean);
    const shown = inTab.filter(l => {
        const day = (l.date || l.createdAt || '').slice(0, 10);
        if (dateFrom && !(day && day >= dateFrom)) return false;
        if (dateTo && !(day && day <= dateTo)) return false;
        if (!words.length) return true;
        const text = foldText([l.unit, l.contact, l.content, l.email, l.docNumber].filter(Boolean).join(' '));
        return words.every(w => text.includes(w));
    });
    const searching = !!(query || dateFrom || dateTo);
    const clearSearch = () => { setQuery(''); setDateFrom(''); setDateTo(''); };
    // Sắp xếp theo thời gian mới nhất lên đầu, không phụ thuộc thứ tự lưu (tránh mục gộp từ sao lưu bị đẩy xuống cuối).
    const sortedLogs = [...shown].sort((a, b) => new Date(b.date || b.createdAt || 0) - new Date(a.date || a.createdAt || 0));
    const countOf = (key) => supportLogs.filter(l => (l.type || 'DNIS') === key).length;

    const docCategories = SUPPORT_TYPES.map(t => t.key).filter(k => (filter === 'ALL' || filter === k) && k !== 'QLVB V3');
    const shownDossiers = dossiers.filter(d => docCategories.includes(d.category));
    const shownMeetings = [...meetings].filter(m => m.category === 'DNIS' && (filter === 'ALL' || filter === 'DNIS')).sort((a, b) => new Date(b.date) - new Date(a.date));
    const createCategory = filter === 'MAIL CÔNG VỤ' ? 'MAIL CÔNG VỤ' : 'DNIS';

    return (
        <div className="max-w-6xl mx-auto pb-10">
            <div className="mb-6 border-b border-slate-200 pb-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2"><IconLifeBuoy className="text-brand-600 w-5 h-5"/> Hỗ Trợ</h2>
                    <p className="text-sm text-slate-500 mt-1">Theo dõi các yêu cầu hỗ trợ DNIS, Mail công vụ và QLVB V3.</p>
                </div>
                <button onClick={() => setSupportLogModalConfig({ isOpen: true, data: null, defaultType: filter === 'ALL' ? undefined : filter })} className="bg-brand-600 hover:bg-brand-500 text-white px-4 py-2 rounded-lg text-sm font-medium shadow-sm flex items-center gap-2"><IconPlus className="w-4 h-4"/> Thêm Yêu Cầu Mới</button>
            </div>

            <div className="flex flex-wrap gap-2 mb-5">
                {[{ key: 'ALL', label: 'Tất cả', count: supportLogs.length }, ...SUPPORT_TYPES.map(t => ({ key: t.key, label: t.label, count: countOf(t.key) }))].map(tab => (
                    <button key={tab.key} onClick={() => setFilter(tab.key)} className={`px-3.5 py-1.5 rounded-full text-sm border transition-colors ${filter === tab.key ? 'bg-brand-600 text-white border-brand-600 font-semibold' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
                        {tab.label} <span className={filter === tab.key ? 'text-white/80' : 'text-slate-400'}>({tab.count})</span>
                    </button>
                ))}
            </div>

            {/* Tìm và lọc trong danh sách yêu cầu */}
            <div className="flex flex-wrap items-center gap-2 mb-3 text-xs text-slate-600">
                <div className="relative flex-1 min-w-[16rem]">
                    <IconSearch className="w-4 h-4 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm theo đơn vị, tên cán bộ, nội dung… (gõ không dấu cũng được)"
                        className="w-full pl-8 pr-8 py-1.5 text-xs bg-white border border-slate-200 rounded-lg placeholder:text-slate-500 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20" />
                    {query && <button onClick={() => setQuery('')} title="Xóa chữ đang tìm" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"><IconX className="w-3.5 h-3.5" /></button>}
                </div>
                <label className="flex items-center gap-1.5">Từ ngày
                    <input type="date" value={dateFrom} max={dateTo || undefined} onChange={e => setDateFrom(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs" />
                </label>
                <label className="flex items-center gap-1.5">đến ngày
                    <input type="date" value={dateTo} min={dateFrom || undefined} onChange={e => setDateTo(e.target.value)} className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs" />
                </label>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 mb-2">
                <span>Hiển thị <b className="text-slate-800">{shown.length}/{inTab.length}</b> yêu cầu</span>
                {searching && <button onClick={clearSearch} className="text-brand-700 font-medium hover:underline">Bỏ tìm và lọc ngày</button>}
            </div>

            {/* Không bọc bằng overflow để hàng tiêu đề ghim được khi cuộn */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm mb-12">
                <table className="w-full table-fixed text-left border-separate border-spacing-0 text-xs">
                    <thead>
                        <tr className="text-slate-700">
                            <th className="sticky -top-2 z-10 bg-slate-50 border-b border-slate-200 p-3 text-sm font-bold whitespace-nowrap pl-4 w-52 rounded-tl-2xl">Thời gian & Trạng thái</th>
                            <th className="sticky -top-2 z-10 bg-slate-50 border-b border-slate-200 p-3 text-sm font-bold whitespace-nowrap w-[22%]">Loại / Đơn vị</th>
                            <th className="sticky -top-2 z-10 bg-slate-50 border-b border-slate-200 p-3 text-sm font-bold whitespace-nowrap">Nội dung yêu cầu</th>
                            <th className="sticky -top-2 z-10 bg-slate-50 border-b border-slate-200 p-3 text-sm font-bold whitespace-nowrap text-center w-40 rounded-tr-2xl">Tùy chỉnh</th>
                        </tr>
                    </thead>
                    <tbody>
                        {sortedLogs.length === 0 && <tr><td colSpan="4" className="p-8 text-center text-slate-500">{searching ? 'Không có yêu cầu nào khớp.' : 'Chưa có yêu cầu hỗ trợ nào.'}</td></tr>}
                        {sortedLogs.map(log => {
                            const t = getSupportType(log.type || 'DNIS');
                            const isMail = t.key === 'MAIL CÔNG VỤ';
                            const cell = 'p-3 border-b border-slate-100 align-top break-words';
                            return (
                                <tr key={log.id} className={t.hoverRow}>
                                    <td className={`${cell} pl-4`}>
                                        <div className="font-semibold text-slate-800 whitespace-nowrap">{formatDate(log.date)}</div>
                                        <div className={`mt-1.5 whitespace-nowrap text-[10px] uppercase font-bold inline-block px-2 py-0.5 rounded-full border ${STATUS_STYLE[log.status] || 'bg-slate-100 text-slate-600 border-slate-200'}`}>{log.status}</div>
                                    </td>
                                    <td className={cell}>
                                        <span className={`whitespace-nowrap text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wide border ${t.badge}`}>{t.label}</span>
                                        <div className={`font-bold mt-1.5 ${t.text}`}>{log.unit}</div>
                                        {!isMail && <div className="text-slate-600 mt-1">LH: {log.contact || 'Không có'}</div>}
                                    </td>
                                    <td className={`${cell} text-slate-700`}>
                                        <div className="whitespace-pre-line">{log.content}</div>
                                        {/* Thông tin kèm theo: chỉ hiện khi có */}
                                        {isMail && (log.email || log.password) && (
                                            <div className="mt-1.5 text-slate-600">
                                                {log.email && <span className="font-medium mr-3 break-all">{log.email}</span>}
                                                {log.password && <span>Pass: <span className="font-mono bg-slate-100 px-1 rounded">{log.password}</span></span>}
                                            </div>
                                        )}
                                        {!isMail && (log.docNumber || log.docDate) && (
                                            <div className="mt-1.5 text-slate-600">
                                                {log.docNumber && <span className="font-medium mr-2">VB: {log.docNumber}</span>}
                                                {log.docDate && <span>Ngày: {log.docDate.split('-').reverse().join('/')}</span>}
                                            </div>
                                        )}
                                    </td>
                                    <td className={cell}>
                                        <div className="flex justify-center gap-1">
                                            <button onClick={() => setSupportLogModalConfig({ isOpen: true, data: log })} className="btn-act btn-edit !px-2 !text-[11px]" title="Sửa"><IconEdit className="w-3 h-3"/> Sửa</button>
                                            <button onClick={() => requestDeleteSupportLog(log.id)} className="btn-act btn-delete !px-2 !text-[11px]" title="Xóa"><IconTrash className="w-3 h-3"/> Xóa</button>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {filter !== 'QLVB V3' && (
                <>
                    <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center justify-between">
                        <span>Hồ Sơ Văn Bản {filter === 'ALL' ? 'DNIS & Mail Công Vụ' : getSupportType(filter).label}</span>
                        <button onClick={() => { setIsCreateModalOpen(true); setTimeout(() => { const sel = document.querySelector('select'); if(sel) sel.value = createCategory; }, 100); }} className="text-sm text-brand-600 font-medium hover:underline flex items-center gap-1"><IconPlus className="w-4 h-4"/> Tạo Hồ sơ {getSupportType(createCategory).label}</button>
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        {shownDossiers.map(dossier => {
                            const t = getSupportType(dossier.category);
                            return (
                                <div key={dossier.id} onClick={() => { setActiveDossierId(dossier.id); setCurrentView('detail'); }} className="bg-white border border-slate-200 hover:border-brand-300 rounded-2xl p-5 cursor-pointer transition-all hover:shadow-md group flex flex-col h-full relative overflow-hidden">
                                    <div className="absolute left-0 top-0 bottom-0 w-1 bg-brand-600"></div>
                                    <div className="flex justify-between items-start mb-3 pl-2">
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wide border ${t.badge}`}>{t.label}</span>
                                        <span className={`text-xs px-2 py-0.5 rounded-full border font-medium ${dossier.status==='active' ? 'bg-blue-50 text-brand-600 border-blue-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>{dossier.status === 'active' ? 'Đang xử lý' : 'Đã kết thúc'}</span>
                                    </div>
                                    <h3 className="font-bold text-slate-800 group-hover:text-brand-600 mb-2 pl-2 text-lg">{dossier.title}</h3>
                                    <div className="pl-2 mb-4 flex-1">
                                        <div className="flex flex-wrap gap-1.5 mb-1.5">
                                            {dossier.originalDoc.number && <span className="text-[11px] font-semibold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded border border-slate-200 flex items-center gap-1"><IconTag className="w-3 h-3"/> {dossier.originalDoc.number}</span>}
                                            {dossier.originalDoc.date && <span className="text-[11px] font-medium bg-slate-50 text-slate-600 px-1.5 py-0.5 rounded border border-slate-200">{dossier.originalDoc.date.split('-').reverse().join('/')}</span>}
                                        </div>
                                        <p className="text-sm text-slate-600 line-clamp-2" title={dossier.originalDoc.summary || dossier.originalDoc.content}>{dossier.originalDoc.summary || dossier.originalDoc.content}</p>
                                    </div>
                                    <div className="text-xs text-slate-500 pl-2 pt-4 border-t border-slate-100 mt-auto flex gap-3">
                                        <span className="flex items-center gap-1 font-medium bg-slate-50 px-2 py-1 rounded"><IconFileText className="w-3.5 h-3.5"/> {1 + dossier.relatedDocs.length} VB</span>
                                        <span className="flex items-center gap-1 font-medium bg-slate-50 px-2 py-1 rounded"><IconCheckCircle className="w-3.5 h-3.5"/> {dossier.tasks.filter(x=>x.isCompleted).length}/{dossier.tasks.length} Task</span>
                                    </div>
                                </div>
                            );
                        })}
                        {shownDossiers.length === 0 && <div className="col-span-2 text-center py-8 text-slate-400 bg-white rounded-xl border border-dashed border-slate-200">Chưa có hồ sơ văn bản nào thuộc chuyên mục này.</div>}
                    </div>
                </>
            )}

            {(filter === 'ALL' || filter === 'DNIS') && (
                <>
                    <h3 className="text-lg font-bold text-slate-800 mt-12 mb-4">Nội Dung Các Cuộc Họp DNIS</h3>
                    <div className="space-y-4">
                        {shownMeetings.map(m => (
                            <div key={m.id} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm relative overflow-hidden">
                                <div className="absolute left-0 top-0 bottom-0 w-1 bg-fuchsia-600"></div>
                                <div className="pl-2 flex flex-wrap items-center gap-x-4 gap-y-1 mb-2 text-sm">
                                    <span className="font-semibold text-fuchsia-700">{formatDate(m.date)}</span>
                                    {m.location && <span className="text-slate-500 text-xs">{m.location}</span>}
                                    {m.host && <span className="text-slate-700 font-medium">Chủ trì: {m.host}</span>}
                                    {m.docRef && <span className="text-slate-500 text-xs">Căn cứ: {m.docRef}</span>}
                                </div>
                                <div className="pl-2 text-sm text-slate-700 whitespace-pre-wrap">{m.content}</div>
                                {m.notes && <div className="pl-2 mt-3 pt-3 border-t border-slate-100 text-sm text-slate-600 whitespace-pre-wrap"><span className="font-semibold">Kết luận: </span>{m.notes}</div>}
                            </div>
                        ))}
                        {shownMeetings.length === 0 && <div className="text-center py-8 text-slate-400 bg-white rounded-xl border border-dashed border-slate-200">Chưa có cuộc họp nào thuộc chuyên mục DNIS.</div>}
                    </div>
                </>
            )}
        </div>
    );
};

export default SupportView;
