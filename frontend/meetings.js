// Tiện ích cho Sổ Tay Cuộc Họp: hình thức họp, địa điểm rút gọn, thư mục tài liệu.
import { meetingStartDay, meetingKind } from './helpers.js';
import { foldText } from './library.js';

export const MEETING_MODES = ['Trực tiếp', 'Trực tuyến'];
export const MEETING_PLATFORMS = ['Zoom', 'Google Meet', 'Microsoft Teams', 'Hội nghị truyền hình'];

const remoteText = (m) => foldText([m.location, m.notes, ...Object.values(m.dayNotes || {})].filter(Boolean).join(' '));

// Chỉ có hai hình thức. Chưa chọn thì suy từ địa điểm và ghi chú.
export const meetingMode = (m) => {
    if (MEETING_MODES.includes(m.mode)) return m.mode;
    if (/internet|truc tuyen|online|zoom|google meet|microsoft teams|ms teams/.test(remoteText(m))) return 'Trực tuyến';
    return m.location ? 'Trực tiếp' : '';
};

// Trực tuyến qua phần mềm gì: lấy ô đã ghi, chưa ghi thì nhận từ địa điểm / ghi chú.
export const meetingPlatform = (m) => {
    if (m.platform !== undefined) return m.platform.trim();
    const text = remoteText(m);
    return /zoom/.test(text) ? 'Zoom' : /google meet/.test(text) ? 'Google Meet' : /(microsoft|ms) teams/.test(text) ? 'Microsoft Teams' : '';
};

// "Sảnh Rose (Tầng 1), Khách sạn Đồng Nai, số 57, đường..." -> "Sảnh Rose, Khách sạn Đồng Nai"
export const shortPlace = (location) => String(location || '').replace(/\([^)]*\)/g, '').split(',')
    .map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 2).join(', ');

const KIND_DIRS = { 'Tập huấn': 'TẬP HUẤN', 'Họp': 'HỌP', 'Công tác': 'CÔNG TÁC' };
const tokens = (s) => foldText(s).split(/[^a-z0-9]+/).filter(Boolean);

// Thư mục đã có ứng với cuộc họp: tên thư mục hoặc tên file bên trong chứa đủ số ký hiệu của văn bản căn cứ.
export const matchFolders = (meeting, folders) => {
    const ref = String(meeting.docRef || '').match(/\d+(?:-[A-Za-zĐđ]+)?\s*\/\s*[^\s,;]+/);
    if (!ref) return [];
    const need = tokens(ref[0]);
    return folders.filter(f => [f.name, ...f.files].some(n => { const has = new Set(tokens(n)); return need.every(t => has.has(t)); }));
};

export const suggestFolderPath = (meeting) => {
    const day = meetingStartDay(meeting);
    const slug = String(meeting.content || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
        .replace(/[^A-Za-z0-9]+/g, '-').slice(0, 50).replace(/^-+|-+$/g, '');
    return { base: `${day.slice(0, 4)}/${KIND_DIRS[meetingKind(meeting)]}`, name: slug ? `${day}_${slug}` : day };
};

const request = async (url, options) => {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Lỗi máy chủ (${res.status}). Hãy tắt rồi mở lại Mo_KhoHoSo.bat.`);
    return data;
};
export const listMeetingFolders = () => request('/api/hop/thu_muc').then(d => d.folders || []);
export const openMeetingFolder = (path, create = false) => request('/api/hop/open_folder', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path, create }),
});
