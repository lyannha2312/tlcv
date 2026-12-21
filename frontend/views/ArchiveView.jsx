import React, { useState } from 'react';
import { CATEGORY_COLORS, CATEGORIES, hasDucatpDoc } from '../helpers.js';
import dangIcon from '../assets/dang-icon.png';
import { IconSearch, IconDownload, IconTag, IconCalendar, IconTrash, IconFolder, IconGrid, IconList } from '../Icons.jsx';
import { openDossierFolder } from '../components/DossierFiles.jsx';

// Chuyên mục ít dùng, gom vào ô "Thêm (n)" để hàng chuyên mục gọn một dòng.
const MORE_CATEGORIES = ['MAIL CÔNG VỤ', 'ĐẢNG', 'KHÁC'];

const viDate = (ymd) => ymd.slice(0, 10).split('-').reverse().join('/');
const deadlineNote = (ymd) => {
    const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
    const now = new Date();
    const days = Math.round((new Date(y, m - 1, d) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    return days > 0 ? `Còn ${days} ngày` : days === 0 ? 'Đến hạn hôm nay' : `Quá hạn ${-days} ngày`;
};
const plain = (t) => (t || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').replace(/[\s.…]+$/, '').trim();

const summaryOf = (d) => d.originalDoc.summary || d.originalDoc.content || '';

const ArchiveView = ({
    serverMode,
    filteredDossiers,
    searchQuery,
    setSearchQuery,
    activeCategory,
    setActiveCategory,
    activeStatus,
    setActiveStatus,
    setActiveDossierId,
    setCurrentView,
    exportToExcel,
    requestDeleteDossier,
}) => {
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [moreOpen, setMoreOpen] = useState(false);
    const [layout, setLayout] = useState(() => { try { return localStorage.getItem('archiveLayout') === 'list' ? 'list' : 'cards'; } catch { return 'cards'; } });
    const chooseLayout = (v) => { setLayout(v); try { localStorage.setItem('archiveLayout', v); } catch { /* bỏ qua */ } };

    const matchesCategory = d => !activeCategory || d.category === activeCategory;
    const matchesStatus = d => !activeStatus || d.status === activeStatus;
    const matchesDate = d =>
        (!dateFrom || (d.originalDoc.date && d.originalDoc.date >= dateFrom)) &&
        (!dateTo || (d.originalDoc.date && d.originalDoc.date <= dateTo));

    const displayDossiers = filteredDossiers.filter(d => matchesCategory(d) && matchesStatus(d) && matchesDate(d));

    // Base lists used to compute live counts per filter, each excluding its own dimension
    // so a filter's own count reflects the OTHER active filters, not itself.
    const categoryCountBase = filteredDossiers.filter(d => matchesStatus(d) && matchesDate(d));
    const statusCountBase = filteredDossiers.filter(d => matchesCategory(d) && matchesDate(d));

    const availableCategories = CATEGORIES.filter(cat =>
        categoryCountBase.some(d => d.category === cat)
    );

    const mainCategories = availableCategories.filter(c => !MORE_CATEGORIES.includes(c));
    const moreCategories = availableCategories.filter(c => MORE_CATEGORIES.includes(c));
    const countOf = (cat) => categoryCountBase.filter(d => d.category === cat).length;
    const moreCount = moreCategories.reduce((n, c) => n + countOf(c), 0);
    const moreActive = MORE_CATEGORIES.includes(activeCategory);

    const isFiltered = searchQuery || activeCategory || activeStatus || dateFrom || dateTo;

    return (
        <div className="max-w-6xl mx-auto pb-10">
            {/* Header: tiêu đề, số hồ sơ và Xuất Excel cùng một dòng */}
            <div className="flex items-center gap-3 mb-3">
                <h2 className="text-xl font-bold text-slate-800">Kho Hồ Sơ & Tra Cứu</h2>
                <p className="text-xs text-slate-600">
                    {isFiltered
                        ? <span><span className="font-semibold text-slate-800">{displayDossiers.length}</span> / {filteredDossiers.length} hồ sơ</span>
                        : <span><span className="font-semibold text-slate-800">{filteredDossiers.length}</span> hồ sơ</span>
                    }
                </p>
                <div className="ml-auto shrink-0 flex rounded-lg border border-slate-200 bg-white overflow-hidden" role="group" aria-label="Kiểu hiển thị">
                    {[{ key: 'cards', label: 'Thẻ', Icon: IconGrid }, { key: 'list', label: 'Danh sách', Icon: IconList }].map(({ key, label, Icon }) => (
                        <button key={key} onClick={() => chooseLayout(key)} title={`Xem dạng ${label.toLowerCase()}`} aria-pressed={layout === key}
                            className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium ${layout === key ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}>
                            <Icon className="w-4 h-4" /><span className="hidden sm:inline">{label}</span>
                        </button>
                    ))}
                </div>
                <button onClick={exportToExcel} className="shrink-0 flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1.5 rounded-lg text-xs font-medium shadow-sm">
                    <IconDownload className="w-4 h-4" /> Xuất Excel
                </button>
            </div>

            {/* Search */}
            <div className="relative mb-3">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500"><IconSearch className="w-4 h-4" /></div>
                <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Tra cứu theo tên hồ sơ, số hiệu, chuyên mục..."
                    className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-1.5 text-xs placeholder:text-slate-500 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 shadow-sm"
                />
            </div>

            {/* Category tags */}
            <div className="flex flex-wrap gap-1 mb-3">
                <button
                    onClick={() => setActiveCategory(null)}
                    className={`whitespace-nowrap px-2 py-1 rounded-full text-[10px] font-semibold border transition-colors ${!activeCategory ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400 hover:text-slate-800'}`}
                >
                    Tất cả ({categoryCountBase.length})
                </button>
                {mainCategories.map(cat => {
                    const isActive = activeCategory === cat;
                    return (
                        <button
                            key={cat}
                            onClick={() => setActiveCategory(isActive ? null : cat)}
                            className={`whitespace-nowrap px-2 py-1 rounded-full text-[10px] font-semibold border transition-colors ${isActive ? 'bg-brand-50 text-brand-700 border-brand-300' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400 hover:text-slate-800'}`}
                        >
                            {cat} ({countOf(cat)})
                        </button>
                    );
                })}
                {(moreCategories.length > 0 || moreActive) && (
                    <div className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMoreOpen(false); }}>
                        <button
                            onClick={() => setMoreOpen(v => !v)}
                            aria-expanded={moreOpen}
                            className={`whitespace-nowrap px-2 py-1 rounded-full text-[10px] font-semibold border transition-colors ${moreActive ? 'bg-brand-50 text-brand-700 border-brand-300' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400 hover:text-slate-800'}`}
                        >
                            {moreActive ? `${activeCategory} (${countOf(activeCategory)})` : `Thêm (${moreCount})`} ▾
                        </button>
                        {moreOpen && (
                            <div className="absolute right-0 top-full mt-1 z-20 bg-white border border-slate-200 rounded-lg shadow-lg py-1">
                                {moreCategories.map(cat => (
                                    <button
                                        key={cat}
                                        onClick={() => { setActiveCategory(activeCategory === cat ? null : cat); setMoreOpen(false); }}
                                        className={`block w-full whitespace-nowrap text-left px-3 py-1.5 text-[11px] font-semibold ${activeCategory === cat ? 'bg-brand-50 text-brand-700' : 'text-slate-700 hover:bg-slate-50'}`}
                                    >
                                        {cat} ({countOf(cat)})
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Status filter + date range */}
            <div className="flex flex-wrap items-center gap-3 mb-4">
                <div className="flex flex-wrap gap-2">
                    {[
                        { key: null, label: 'Tất cả trạng thái' },
                        { key: 'active', label: 'Đang xử lý' },
                        { key: 'archived', label: 'Hoàn thành' },
                    ].map(opt => {
                        const isActive = activeStatus === opt.key;
                        const count = opt.key ? statusCountBase.filter(d => d.status === opt.key).length : statusCountBase.length;
                        return (
                            <button
                                key={opt.label}
                                onClick={() => setActiveStatus(isActive ? null : opt.key)}
                                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${isActive ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400 hover:text-slate-800'}`}
                            >
                                {opt.label} ({count})
                            </button>
                        );
                    })}
                </div>
                <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-600 ml-auto">
                    <span className="font-medium shrink-0">Từ ngày</span>
                    <input
                        type="date"
                        value={dateFrom}
                        onChange={e => setDateFrom(e.target.value)}
                        max={dateTo || undefined}
                        className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-[11px] text-slate-600 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                    />
                    <span className="font-medium shrink-0">đến ngày</span>
                    <input
                        type="date"
                        value={dateTo}
                        onChange={e => setDateTo(e.target.value)}
                        min={dateFrom || undefined}
                        className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-[11px] text-slate-600 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                    />
                    {(dateFrom || dateTo) && (
                        <button
                            onClick={() => { setDateFrom(''); setDateTo(''); }}
                            className="text-slate-400 hover:text-slate-600 font-medium underline underline-offset-2"
                        >
                        </button>
                    )}
                </div>
            </div>

            {/* Results */}
            {displayDossiers.length === 0 ? (
                <div className="text-center py-16 text-slate-500">
                    <IconSearch className="w-10 h-10 mx-auto mb-3 opacity-30" />
                    <p className="font-medium">Không tìm thấy hồ sơ nào</p>
                </div>
            ) : layout === 'list' ? (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                    <div className="hidden md:grid grid-cols-[2.5rem_minmax(0,1fr)_11rem_6.5rem_4.5rem] gap-4 px-4 py-2 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        <span>STT</span><span>Hồ sơ</span><span>Số hiệu / Ngày ban hành</span><span>Trạng thái</span><span></span>
                    </div>
                    {displayDossiers.map((dossier, idx) => {
                        const catTheme = CATEGORY_COLORS[dossier.category] || CATEGORY_COLORS['KHÁC'];
                        const isActiveStatus = dossier.status === 'active';
                        return (
                            <div key={dossier.id} onClick={() => { setActiveDossierId(dossier.id); setCurrentView('detail'); }}
                                className="group grid grid-cols-1 md:grid-cols-[2.5rem_minmax(0,1fr)_11rem_6.5rem_4.5rem] gap-x-4 gap-y-1 px-4 py-3 items-start cursor-pointer hover:bg-slate-50">
                                <span className="text-[11px] font-semibold text-slate-500 md:pt-0.5">{idx + 1}</span>
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                        <span className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded text-white ${catTheme.dot || 'bg-brand-500'}`}>{dossier.category || 'KHÁC'}</span>
                                        {isActiveStatus && dossier.priority === 'Cao' && <span className="text-[10px] font-semibold text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">🔴 Khẩn</span>}
                                        {hasDucatpDoc(dossier) && <img src={dangIcon} alt="Cờ Đảng" title="Có văn bản của Đảng ủy Công an thành phố (ĐUCATP)" className="h-4 w-auto rounded-sm shadow-sm" />}
                                        {isActiveStatus && dossier.deadline && <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded"><IconCalendar className="w-3 h-3"/> Hạn {viDate(dossier.deadline)} · {deadlineNote(dossier.deadline)}</span>}
                                    </div>
                                    <h3 className="font-semibold text-slate-800 group-hover:text-brand-600 text-[13px] leading-snug">{dossier.title}</h3>
                                </div>
                                <div className="min-w-0 text-[11px] leading-snug">
                                    <div className="font-medium text-slate-700 break-words">{dossier.originalDoc.number || '—'}</div>
                                    {dossier.originalDoc.date && <div className="text-slate-500">{viDate(dossier.originalDoc.date)}</div>}
                                </div>
                                <span><span className={`text-[10px] px-2 py-0.5 rounded border font-medium whitespace-nowrap ${isActiveStatus ? 'bg-brand-50 text-brand-700 border-brand-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>{isActiveStatus ? 'Đang xử lý' : 'Đã kết thúc'}</span></span>
                                <div className="flex items-center md:justify-end gap-1.5">
                                    {dossier.folderPath && (
                                        <button onClick={e => { e.stopPropagation(); openDossierFolder(dossier.folderPath, serverMode === true); }} title="Mở thư mục hồ sơ trên máy" className="btn-act btn-folder !px-1.5"><IconFolder className="w-3.5 h-3.5"/></button>
                                    )}
                                    <button onClick={e => { e.stopPropagation(); requestDeleteDossier(dossier); }} title="Xóa hồ sơ" className="btn-act btn-delete !px-1.5"><IconTrash className="w-3.5 h-3.5"/></button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {displayDossiers.map(dossier => {
                        const catTheme = CATEGORY_COLORS[dossier.category] || CATEGORY_COLORS['KHÁC'];
                        return (
                            <div key={dossier.id} onClick={() => { setActiveDossierId(dossier.id); setCurrentView('detail'); }}
                                className="bg-white border border-slate-200 hover:border-brand-300 rounded-xl p-4 cursor-pointer transition-all hover:shadow-md group flex flex-col h-full relative overflow-hidden">
                                <div className="flex justify-between items-start mb-2.5">
                                    <div className="flex gap-1.5 flex-wrap">
                                        <span className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded text-white ${catTheme.dot || 'bg-brand-500'}`}>
                                            {dossier.category || 'KHÁC'}
                                        </span>
                                        {dossier.status === 'active' && dossier.priority === 'Cao' && <span className="text-[10px] font-semibold text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">🔴 Khẩn</span>}
                                        {hasDucatpDoc(dossier) && <img src={dangIcon} alt="Cờ Đảng" title="Có văn bản của Đảng ủy Công an thành phố (ĐUCATP)" className="h-4 w-auto rounded-sm shadow-sm" />}
                                    </div>
                                    <span className={`text-[10px] px-2 py-0.5 rounded border font-medium shrink-0 ${dossier.status === 'active' ? 'bg-brand-50 text-brand-700 border-brand-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                                        {dossier.status === 'active' ? 'Đang xử lý' : 'Đã kết thúc'}
                                    </span>
                                </div>
                                {dossier.status === 'active' && dossier.deadline && (
                                    <div className="mb-2"><span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded"><IconCalendar className="w-3 h-3"/> Hạn: {viDate(dossier.deadline)} · {deadlineNote(dossier.deadline)}</span></div>
                                )}
                                <h3 className="font-semibold text-slate-800 group-hover:text-brand-600 mb-1.5 text-[13px] leading-snug line-clamp-3" title={dossier.title}>{dossier.title}</h3>
                                <div className="mb-3 flex-1">
                                    <div className="flex flex-wrap gap-1 mb-1.5">
                                        {dossier.originalDoc.number && <span className="text-[10px] font-semibold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded border border-slate-200 flex items-center gap-1"><IconTag className="w-3 h-3"/> {dossier.originalDoc.number}</span>}
                                        {dossier.originalDoc.date && <span className="text-[10px] font-medium bg-slate-50 text-slate-600 px-1.5 py-0.5 rounded border border-slate-200">Ban hành: {viDate(dossier.originalDoc.date)}</span>}
                                        {dossier.createdAt && <span className="text-[10px] font-medium bg-slate-50 text-slate-600 px-1.5 py-0.5 rounded border border-slate-200">Giao: {new Date(dossier.createdAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>}
                                    </div>
                                    {/* Trích yếu trùng nguyên văn tiêu đề thì không hiện lại */}
                                    {!plain(dossier.title).includes(plain(summaryOf(dossier))) && <p className="text-xs text-slate-600 line-clamp-2" title={summaryOf(dossier)}>{summaryOf(dossier)}</p>}
                                </div>
                                <div className="flex items-center gap-2 pt-3 border-t border-slate-100 mt-auto">
                                    {dossier.folderPath && (
                                        <button
                                            onClick={e => { e.stopPropagation(); openDossierFolder(dossier.folderPath, serverMode === true); }}
                                            title="Mở thư mục hồ sơ trên máy"
                                            className="btn-act btn-folder !text-[11px]"
                                        >
                                            <IconFolder className="w-3.5 h-3.5"/> Mở thư mục
                                        </button>
                                    )}
                                    <button
                                        onClick={e => { e.stopPropagation(); requestDeleteDossier(dossier); }}
                                        title="Xóa hồ sơ"
                                        className="btn-act btn-delete ml-auto !text-[11px]"
                                    >
                                        <IconTrash className="w-3.5 h-3.5"/> Xóa
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default ArchiveView;
