import React, { useState, useEffect } from 'react';
import { CATEGORY_COLORS, CATEGORIES, meetingDays, meetingStartDay, meetingEndDay, meetingKind } from '../helpers.js';
import { IconUsers, IconPlus, IconEdit, IconTrash, IconFolder, IconSearch, IconX } from '../Icons.jsx';
import { foldText } from '../library.js';
import { meetingMode, meetingPlatform, shortPlace, matchFolders, suggestFolderPath, listMeetingFolders, openMeetingFolder } from '../meetings.js';
import Modal from '../components/Modal.jsx';

const KIND_STYLE = {
    'Họp': 'bg-blue-600 text-white',
    'Tập huấn': 'bg-amber-500 text-white',
    'Công tác': 'bg-violet-600 text-white',
};

const MODE_STYLE = {
    'Trực tiếp': 'bg-emerald-50 text-emerald-700',
    'Trực tuyến': 'bg-sky-50 text-sky-700',
};

// "TRÍ TUỆ NHÂN TẠO AI" -> "Trí tuệ nhân tạo AI"
const categoryLabel = (cat) => {
    if (cat === 'DNIS') return cat;
    const low = cat.toLocaleLowerCase('vi').replace(/(^|\s)ai(?=\s|$)/g, '$1AI');
    return low.charAt(0).toLocaleUpperCase('vi') + low.slice(1);
};

const dayMonth = (ymd) => ymd.split('-').reverse().slice(0, 2).join('/');
const fullDay = (ymd) => ymd.split('-').reverse().join('/');
const timeOf = (iso) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

// Chọn thư mục tài liệu có sẵn, hoặc tạo thư mục mới cho cuộc họp.
const FolderChooser = ({ meeting, folders, onPick, onCreate }) => {
    const suggestion = suggestFolderPath(meeting);
    const [picked, setPicked] = useState(meeting.folderPath || matchFolders(meeting, folders)[0]?.path || '');
    const [name, setName] = useState(suggestion.name);
    return (
        <div className="space-y-4 text-sm">
            <p className="text-slate-700">{meeting.content}</p>
            <div>
                <label className="block font-medium text-slate-700 mb-1">Thư mục đã có</label>
                <div className="flex gap-2">
                    <select value={picked} onChange={e => setPicked(e.target.value)} className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-3 py-2">
                        <option value="">— Chọn thư mục —</option>
                        {folders.map(f => <option key={f.path} value={f.path}>{f.path}</option>)}
                    </select>
                    <button disabled={!picked} onClick={() => onPick(picked)} className="btn-act btn-folder btn-act-lg disabled:opacity-50"><IconFolder className="w-4 h-4" /> Dùng và mở</button>
                </div>
            </div>
            <div className="border-t border-slate-100 pt-3">
                <label className="block font-medium text-slate-700 mb-1">Hoặc tạo thư mục mới trong {suggestion.base}</label>
                <div className="flex gap-2">
                    <input value={name} onChange={e => setName(e.target.value.replace(/[\\/:*?"<>|]/g, ''))} className="flex-1 min-w-0 bg-white border border-slate-300 rounded-lg px-3 py-2" />
                    <button disabled={!name.trim()} onClick={() => onCreate(`${suggestion.base}/${name.trim().replace(/\.+$/, '')}`)} className="btn-act btn-folder btn-act-lg disabled:opacity-50"><IconPlus className="w-4 h-4" /> Tạo và mở</button>
                </div>
            </div>
        </div>
    );
};

const MeetingsView = ({
    meetings,
    serverMode,
    saveMeeting,
    setMeetingModalConfig,
    requestDeleteMeeting,
}) => {
    const [query, setQuery] = useState('');
    const [month, setMonth] = useState('');
    const [category, setCategory] = useState('');
    const [folders, setFolders] = useState([]);
    const [choosing, setChoosing] = useState(null);

    const reloadFolders = () => listMeetingFolders().then(list => { setFolders(list); return list; }).catch(() => []);
    useEffect(() => { if (serverMode === true) reloadFolders(); }, [serverMode]);

    const monthsOf = (m) => [meetingStartDay(m).slice(0, 7), meetingEndDay(m).slice(0, 7)];
    const months = [...new Set(meetings.flatMap(monthsOf))].sort().reverse();
    const usedCategories = CATEGORIES.filter(c => meetings.some(m => (m.category || 'KHÁC') === c));
    const words = foldText(query).split(/\s+/).filter(Boolean);
    const shown = meetings.filter(m => {
        if (month && !monthsOf(m).includes(month)) return false;
        if (category && (m.category || 'KHÁC') !== category) return false;
        if (!words.length) return true;
        const text = foldText([m.content, m.host, m.docRef, m.location, m.notes, ...Object.values(m.dayNotes || {})].filter(Boolean).join(' '));
        return words.every(w => text.includes(w));
    }).sort((a, b) => new Date(b.date) - new Date(a.date));
    const filtering = !!(query || month || category);

    const folderOf = (m) => {
        if (m.folderPath) return m.folderPath;
        const found = matchFolders(m, folders);
        return found.length === 1 ? found[0].path : '';
    };
    const openFolder = async (m) => {
        const path = folderOf(m);
        if (!path) { await reloadFolders(); setChoosing(m); return; }
        try { await openMeetingFolder(path); }
        catch (e) { alert(e.message); await reloadFolders(); setChoosing(m); }
    };
    const linkFolder = async (path, create) => {
        try {
            await openMeetingFolder(path, create);
            saveMeeting({ folderPath: path }, choosing.id);
            setChoosing(null);
            reloadFolders();
        } catch (e) { alert(e.message); }
    };

    const select = 'bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700';
    const th = 'sticky -top-2 z-10 bg-slate-50 border-b border-slate-200 p-2.5 text-sm font-bold';

    return (
        <div className="max-w-7xl mx-auto pb-10">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div>
                    <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2"><IconUsers className="text-brand-600 w-5 h-5"/> Sổ Tay Cuộc Họp</h2>
                    <p className="text-xs text-slate-600 mt-0.5">Lưu trữ biên bản, nội dung và các kết luận từ các cuộc họp đã tham dự.</p>
                </div>
                <button onClick={() => setMeetingModalConfig({ isOpen: true, data: null })} className="bg-brand-600 hover:bg-brand-500 text-white px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm flex items-center gap-1.5"><IconPlus className="w-4 h-4"/> Thêm Cuộc Họp Mới</button>
            </div>

            <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="relative flex-1 min-w-[16rem]">
                    <IconSearch className="w-4 h-4 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm nội dung, đơn vị chủ trì, số văn bản..."
                        className="w-full pl-8 pr-8 py-1.5 text-xs bg-white border border-slate-200 rounded-lg placeholder:text-slate-500 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20" />
                    {query && <button onClick={() => setQuery('')} title="Xóa chữ đang tìm" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"><IconX className="w-3.5 h-3.5" /></button>}
                </div>
                <select value={month} onChange={e => setMonth(e.target.value)} className={select}>
                    <option value="">Tất cả các tháng</option>
                    {months.map(k => <option key={k} value={k}>Tháng {k.slice(5)}/{k.slice(0, 4)}</option>)}
                </select>
                <select value={category} onChange={e => setCategory(e.target.value)} className={select}>
                    <option value="">Tất cả chuyên mục</option>
                    {usedCategories.map(c => <option key={c} value={c}>{categoryLabel(c)}</option>)}
                </select>
                {filtering && <span className="text-xs text-slate-600">{shown.length}/{meetings.length} cuộc họp · <button onClick={() => { setQuery(''); setMonth(''); setCategory(''); }} className="text-brand-700 font-medium hover:underline">Bỏ lọc</button></span>}
            </div>

            {/* Không bọc bằng overflow để hàng tiêu đề ghim được khi cuộn */}
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm mb-12">
                    <table className="w-full table-fixed text-left border-separate border-spacing-0 text-xs">
                        <thead>
                            <tr className="text-slate-700">
                                <th className={`${th} pl-4 w-[18%] rounded-tl-2xl`}>Thời gian & Địa điểm</th>
                                <th className={`${th} w-[17%]`}>Đơn vị chủ trì & Căn cứ</th>
                                <th className={`${th} w-[12%]`}>Chuyên mục</th>
                                <th className={th}>Nội dung họp</th>
                                <th className={`${th} w-[14%]`}>Ghi chú / Kết luận</th>
                                <th className={`${th} w-[20%] rounded-tr-2xl`}>Tùy chỉnh</th>
                            </tr>
                        </thead>
                        <tbody className="[&_td]:border-b [&_td]:border-slate-100">
                            {shown.length === 0 && <tr><td colSpan="6" className="p-8 text-center text-slate-500">{filtering ? 'Không có cuộc họp nào khớp.' : 'Chưa có bản ghi cuộc họp nào.'}</td></tr>}
                            {shown.map(meeting => {
                                const start = meetingStartDay(meeting);
                                const end = meetingEndDay(meeting);
                                const days = meetingDays(meeting);
                                const cat = meeting.category || 'KHÁC';
                                const theme = CATEGORY_COLORS[cat] || CATEGORY_COLORS['KHÁC'];
                                const mode = meetingMode(meeting);
                                const platform = mode === 'Trực tuyến' ? meetingPlatform(meeting) : '';
                                const dayNotes = Object.entries(meeting.dayNotes || {}).sort(([a], [b]) => a.localeCompare(b));
                                const folder = serverMode === true ? folderOf(meeting) : '';
                                return (
                                <tr key={meeting.id} className="hover:bg-teal-50/30 align-top break-words">
                                    <td className="p-2.5 pl-4">
                                        <div className="font-bold text-teal-700">
                                            {days > 1 ? `${start.slice(0, 4) === end.slice(0, 4) ? dayMonth(start) : fullDay(start)} → ${fullDay(end)} · ${days} ngày` : fullDay(start)}
                                        </div>
                                        <div className="text-slate-600 mt-1">Bắt đầu {timeOf(meeting.date)}</div>
                                        {/* Hình thức đứng cạnh địa điểm; địa điểm chỉ ghi "Internet" thì khỏi lặp lại */}
                                        <div className="text-slate-600 mt-1 leading-5" title={meeting.location || ''}>
                                            {mode && <span className={`mr-1.5 text-[10px] font-semibold rounded-full px-2 py-0.5 ${MODE_STYLE[mode]}`}>{platform ? `${mode} · ${platform}` : mode}</span>}
                                            {/^\s*(internet|online|trực tuyến)\s*\.?\s*$/i.test(meeting.location || '') ? '' : shortPlace(meeting.location) || (mode ? '' : 'Chưa có địa điểm')}
                                        </div>
                                        {mode === 'Trực tuyến' && !platform && <button onClick={() => setMeetingModalConfig({ isOpen: true, data: meeting })} className="mt-1 text-[10px] text-amber-700 hover:underline">⚠ Chưa ghi phần mềm họp</button>}
                                    </td>
                                    <td className="p-2.5">
                                        <div className="font-medium text-slate-800">{meeting.host || '-'}</div>
                                        <div className="text-slate-600 mt-1">{meeting.docRef || '-'}</div>
                                    </td>
                                    <td className="p-2.5">
                                        <div className="flex flex-col items-start gap-1">
                                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded text-white ${theme.dot}`}>{categoryLabel(cat)}</span>
                                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${KIND_STYLE[meetingKind(meeting)]}`}>{meetingKind(meeting)}</span>
                                        </div>
                                    </td>
                                    <td className="p-2.5 text-slate-800 whitespace-pre-wrap">{meeting.content}</td>
                                    <td className="p-2.5 text-slate-700 whitespace-pre-wrap">
                                        {meeting.notes}
                                        {!meeting.notes && !dayNotes.length && <button onClick={() => setMeetingModalConfig({ isOpen: true, data: meeting })} className="text-brand-700 hover:underline">+ Thêm kết luận</button>}
                                        {dayNotes.length > 0 && (
                                            <details className={meeting.notes ? 'mt-1' : ''}>
                                                <summary className="cursor-pointer select-none font-semibold text-teal-700 hover:text-teal-800">Ghi chú theo ngày ({dayNotes.length})</summary>
                                                {dayNotes.map(([d, t]) => <div key={d} className="mt-1"><span className="font-semibold text-teal-700">{dayMonth(d)}:</span> {t}</div>)}
                                            </details>
                                        )}
                                    </td>
                                    <td className="p-2.5">
                                        <div className="flex flex-wrap gap-1">
                                            {serverMode === true && <button onClick={() => openFolder(meeting)} title={folder || 'Chưa gắn thư mục — bấm để chọn hoặc tạo'} className="btn-act btn-folder !px-2 !text-[11px]"><IconFolder className="w-3 h-3"/> Mở thư mục</button>}
                                            <button onClick={() => setMeetingModalConfig({ isOpen: true, data: meeting })} className="btn-act btn-edit !px-2 !text-[11px]" title="Sửa"><IconEdit className="w-3 h-3"/> Sửa</button>
                                            <button onClick={() => requestDeleteMeeting(meeting.id)} className="btn-act btn-delete !px-2 !text-[11px]" title="Xóa"><IconTrash className="w-3 h-3"/> Xóa</button>
                                        </div>
                                        {serverMode === true && (
                                            <button onClick={async () => { await reloadFolders(); setChoosing(meeting); }} title={folder} className="mt-1 text-[10px] text-slate-600 hover:text-brand-700 hover:underline">
                                                {folder ? 'Đổi thư mục' : 'Chưa gắn thư mục'}
                                            </button>
                                        )}
                                    </td>
                                </tr>
                                );
                            })}
                        </tbody>
                    </table>
            </div>

            <Modal isOpen={!!choosing} onClose={() => setChoosing(null)} title="Thư mục tài liệu của cuộc họp" maxWidth="max-w-2xl">
                {choosing && <FolderChooser meeting={choosing} folders={folders} onPick={path => linkFolder(path, false)} onCreate={path => linkFolder(path, true)} />}
            </Modal>
        </div>
    );
};

export default MeetingsView;
