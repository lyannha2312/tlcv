// Sao lưu và phục hồi từng phần: chọn theo nhóm dữ liệu. Chỉ gồm hàm thuần để kiểm thử được bằng Node.
import { mergeById, collectSupportLogs } from './helpers.js';

export const BACKUP_GROUPS = [
    { key: 'dossiers', label: 'Hồ sơ', slug: 'ho-so', nested: ['relatedDocs', 'tasks'] },
    // prepend: danh sách hiển thị theo thứ tự lưu (mới nhất ở đầu) nên mục phục hồi mới cũng chèn lên đầu.
    { key: 'supportLogs', label: 'Hỗ trợ', slug: 'ho-tro', prepend: true },
    { key: 'coordLogs', label: 'Phối hợp', slug: 'phoi-hop', prepend: true },
    { key: 'schedules', label: 'Kế hoạch', slug: 'ke-hoach' },
    { key: 'meetings', label: 'Cuộc họp', slug: 'cuoc-hop', prepend: true },
    { key: 'legalDocs', label: 'Văn bản tham khảo', slug: 'van-ban-tham-khao', prepend: true },
];

export const buildBackup = (lists, keys) => {
    const chosen = BACKUP_GROUPS.filter(g => keys.includes(g.key));
    return { ...Object.fromEntries(chosen.map(g => [g.key, lists[g.key] || []])), version: 2, groups: chosen.map(g => g.key) };
};

export const backupFileName = (keys, day) => {
    const chosen = BACKUP_GROUPS.filter(g => keys.includes(g.key));
    const scope = chosen.length === BACKUP_GROUPS.length ? 'day-du' : chosen.length > 3 ? 'mot-phan' : chosen.map(g => g.slug).join('+');
    return `Backup_QLCV_${scope}_${day}.json`;
};

// Đọc file sao lưu (kể cả file cũ: mảng hồ sơ, dnisLogs/mailLogs). Trả về { nhóm: danh sách } hoặc null nếu sai định dạng.
export const readBackup = (data) => {
    if (Array.isArray(data)) return { dossiers: data };
    if (!data || typeof data !== 'object' || !data.version) return null;
    const lists = {};
    BACKUP_GROUPS.forEach(g => {
        const list = g.key === 'supportLogs' ? collectSupportLogs(data) : data[g.key];
        if (Array.isArray(list)) lists[g.key] = list;
    });
    return Object.keys(lists).length ? lists : null;
};

export const mergeGroup = (group, current, incoming) => mergeById(current, incoming, group.nested || [], { prepend: !!group.prepend });

// Số mục sẽ thêm / sẽ cập nhật (nội dung khác bản trên máy) / giữ nguyên.
export const previewGroup = (group, current = [], incoming = []) => {
    const merged = mergeGroup(group, current, incoming);
    const after = new Map(merged.items.filter(x => x && x.id).map(x => [x.id, x]));
    const updated = current.filter(x => x && x.id && JSON.stringify(after.get(x.id)) !== JSON.stringify(x)).length;
    return { added: merged.added, updated, kept: current.length - updated };
};

// Số liên kết hồ sơ → văn bản tham khảo không tìm thấy văn bản, tính trên dữ liệu SAU khi phục hồi các nhóm đã chọn.
export const missingLinks = (current, incoming, keys) => {
    const result = (key) => {
        const group = BACKUP_GROUPS.find(g => g.key === key);
        return keys.includes(key) && incoming[key] ? mergeGroup(group, current[key], incoming[key]).items : current[key] || [];
    };
    const have = new Set(result('legalDocs').map(d => d.id));
    return result('dossiers').reduce((n, d) => n + (d.legalDocIds || []).filter(id => !have.has(id)).length, 0);
};
