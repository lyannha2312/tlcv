// Thư viện văn bản tham khảo (sổ legalDocs): danh mục, tìm kiếm không dấu và gọi API file của Flask (backend/app.py, /api/thu_vien).
//
// Một văn bản: { id, number, docType, issuer, signer, issueDate, effectiveDate, status, summary, topics: [],
//                notes, related, link, files: [{ path, fileName }], starred, createdAt, updatedAt }
// File nằm ở {kho}/Văn bản tham khảo/{Loại văn bản}/{tên file}; `path` là đường dẫn tương đối trong thư mục đó.

// Loại văn bản xếp theo thứ bậc (văn bản QPPL trước, văn bản hành chính sau).
export const LEGAL_DOC_TYPES = [
    'Hiến pháp', 'Bộ luật', 'Luật', 'Pháp lệnh', 'Nghị quyết', 'Nghị định', 'Quyết định', 'Thông tư', 'Thông tư liên tịch',
    'Chỉ thị', 'Kết luận', 'Quy chế', 'Quy định', 'Chương trình', 'Kế hoạch', 'Hướng dẫn', 'Đề án', 'Công văn', 'Thông báo',
    'Báo cáo', 'Tiêu chuẩn / Quy chuẩn', 'Tài liệu khác',
];

export const LEGAL_STATUSES = [
    { key: 'Còn hiệu lực', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
    { key: 'Hết hiệu lực một phần', badge: 'bg-amber-50 text-amber-700 border-amber-200' },
    { key: 'Hết hiệu lực', badge: 'bg-rose-50 text-rose-700 border-rose-200' },
    { key: 'Chưa có hiệu lực', badge: 'bg-sky-50 text-sky-700 border-sky-200' },
    { key: 'Không xác định', badge: 'bg-slate-50 text-slate-500 border-slate-200' },
];
export const statusBadge = (s) => (LEGAL_STATUSES.find(x => x.key === s) || LEGAL_STATUSES[LEGAL_STATUSES.length - 1]).badge;

// Gợi ý ban đầu; danh sách thật lấy thêm từ các văn bản đã nhập.
export const DEFAULT_ISSUERS = [
    'Quốc hội', 'Ủy ban Thường vụ Quốc hội', 'Chính phủ', 'Thủ tướng Chính phủ', 'Bộ Công an', 'Bộ trưởng Bộ Công an',
    'Ban Chấp hành Trung ương', 'Bộ Chính trị', 'Ban Bí thư', 'Đảng ủy Công an Trung ương', 'Văn phòng Trung ương Đảng',
    'Công an thành phố Đồng Nai', 'Thành ủy Đồng Nai', 'UBND thành phố Đồng Nai',
];
export const DEFAULT_TOPICS = [
    'Chuyển đổi số', 'Công nghệ thông tin', 'An ninh mạng', 'Bảo vệ dữ liệu cá nhân', 'Trí tuệ nhân tạo',
    'Công tác văn thư, lưu trữ', 'Công tác tham mưu', 'Công tác Đảng', 'Tổ chức cán bộ', 'Thi đua khen thưởng',
];

// Văn bản sửa đổi / thay thế (không bắt buộc): doc.amendments = [{ kind, docId?, text, url? }].
// docId: văn bản đó cũng có trong thư viện (bấm để nhảy tới); chưa có thì ghi số ký hiệu ở `text`, kèm `url` nếu có.
export const AMEND_KINDS = ['Thay thế bởi', 'Sửa đổi bởi', 'Bãi bỏ bởi'];

export const NO_TOPIC = '__none__';

// Bỏ dấu, chữ thường, mọi ký tự không phải chữ/số thành khoảng trắng: "13/2023/NĐ-CP" -> "13 2023 nd cp".
export const foldText = (s) => String(s || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const searchable = (d) => foldText([
    d.number, d.docType, d.issuer, d.signer, d.summary, d.notes, d.related, (d.topics || []).join(' '), (d.amendments || []).map(a => a.text).join(' '),
    (d.files || []).map(f => f.fileName).join(' '),
].join(' '));

// Mọi từ trong câu tìm đều phải xuất hiện (không phân biệt dấu, thứ tự).
export const matchQuery = (doc, query) => {
    const words = foldText(query).split(' ').filter(Boolean);
    if (!words.length) return true;
    const text = ` ${searchable(doc)} `;
    return words.every(w => text.includes(w));
};

export const fmtDay = (ymd) => (ymd ? ymd.slice(0, 10).split('-').reverse().join('/') : '');
export const docYear = (d) => (d.issueDate || '').slice(0, 4);

export const libraryFileUrl = (path) => `/static/thu-vien/${path.split('/').map(encodeURIComponent).join('/')}`;

// Đoán số ký hiệu và ngày từ tên file, vd "13-2023-ND-CP_bao-ve-du-lieu.pdf" -> "13/2023/ND-CP".
export const guessFromFileName = (fileName) => {
    const base = fileName.replace(/\.[^.]+$/, '');
    const m = base.match(/^(\d+)[-_ ](\d{4})[-_ ]([A-Za-zĐđ]+(?:-[A-Za-zĐđ0-9]+)*)/);
    if (m) return { number: `${m[1]}/${m[2]}/${m[3].toUpperCase()}`, summary: '' };
    const m2 = base.match(/^(\d+)[-_ ]([A-Za-zĐđ]+(?:-[A-Za-zĐđ0-9]+)*)/);
    if (m2) return { number: `${m2[1]}/${m2[2].toUpperCase()}`, summary: '' };
    return { number: '', summary: base.replace(/[-_]+/g, ' ').trim() };
};

const parseError = async (res) => {
    let detail = '';
    try { detail = (await res.json())?.error || ''; } catch (e) { /* bỏ qua */ }
    const err = new Error(detail || `Lỗi máy chủ (${res.status})`);
    err.status = res.status;
    return err;
};

export const listLibraryFiles = async () => {
    const res = await fetch('/api/thu_vien/files', { headers: { Accept: 'application/json' } });
    if (!res.ok) throw await parseError(res);
    return (await res.json()).files;
};

export const uploadLibraryFiles = async (folder, files) => {
    const form = new FormData();
    form.append('folder', folder || 'Tài liệu khác');
    files.forEach(f => form.append('files', f));
    const res = await fetch('/api/thu_vien/upload', { method: 'POST', body: form });
    if (!res.ok) throw await parseError(res);
    return res.json(); // { saved: [{path, fileName, url}], skipped: [], warnings: [] }
};

export const deleteLibraryFile = async (path) => {
    const res = await fetch(`/api/thu_vien/file?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw await parseError(res);
};

export const openLibraryFolder = async (path = '') => {
    const res = await fetch('/api/thu_vien/open_folder', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) });
    if (!res.ok) throw await parseError(res);
};

// ---- Liên kết với hồ sơ ----
// File văn bản pháp luật chỉ nằm ở thư mục Văn bản tham khảo. Văn bản cũ đang có trong hồ sơ thì chép sang (chấp nhận trùng).
// Liên kết hồ sơ ↔ văn bản lưu ở hồ sơ: dossier.legalDocIds = [id văn bản tham khảo].
const encPath = (p) => String(p).split('/').map(encodeURIComponent).join('/');
export const fileKey = (f) => f.path;
export const fileUrl = (f) => libraryFileUrl(f.path);

// Hồ sơ có văn bản cùng số ký hiệu (văn bản gốc hoặc một mốc văn bản), mới nhất trước.
export const findDossierMatches = (number, dossiers) => {
    const key = foldText(number);
    if (!key) return [];
    return (dossiers || []).filter(d => foldText(d.originalDoc?.number) === key || (d.relatedDocs || []).some(r => foldText(r.number) === key))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
};

// Các hồ sơ liên quan tới một văn bản: [{ dossier, linked }] — linked = đã liên kết (bỏ được), còn lại là tự nhận ra theo số ký hiệu.
export const relatedDossiers = (doc, dossiers) => {
    const linked = (dossiers || []).filter(d => (d.legalDocIds || []).includes(doc.id));
    const ids = new Set(linked.map(d => d.id));
    const auto = findDossierMatches(doc.number, dossiers).filter(d => !ids.has(d.id));
    const byDate = (a, b) => (b.dossier.originalDoc?.date || b.dossier.createdAt || '').localeCompare(a.dossier.originalDoc?.date || a.dossier.createdAt || '');
    return [...linked.map(d => ({ dossier: d, linked: true })), ...auto.map(d => ({ dossier: d, linked: false }))].sort(byDate);
};

// Mở ở tab mới (App đọc #dossier= / #legalDoc= khi trang mở).
export const openDossierInNewTab = (id) => window.open(`${window.location.pathname}#dossier=${encodeURIComponent(id)}`, '_blank');
export const openLegalDocInNewTab = (id) => window.open(`${window.location.pathname}#legalDoc=${encodeURIComponent(id)}`, '_blank');

// Danh sách file của một hồ sơ: [{ category, fileName }].
export const listDossierFiles = async (folderPath) => {
    const res = await fetch(`/api/ho_so/${encPath(folderPath)}/files`, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw await parseError(res);
    const { categories } = await res.json();
    return Object.entries(categories || {}).flatMap(([category, list]) => list.map(f => ({ category, fileName: f.fileName })));
};

// Chép một file của hồ sơ sang thư viện, vào thư mục theo loại văn bản. Trả về { path, fileName }.
export const copyFromDossier = async ({ dossierId, category, fileName }, folder, newName = '') => {
    const res = await fetch('/api/thu_vien/copy_from_dossier', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dossierId, category, fileName, folder, newName }),
    });
    if (!res.ok) throw await parseError(res);
    const out = await res.json();
    return { path: out.path, fileName: out.fileName };
};

// ---- Tên file chuẩn khi đính kèm: SỐ-KÝ-HIỆU_trích-yếu-ngắn (không dấu) ----
const asciiSlug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
// Từ nối/lời dẫn không mang nghĩa, bỏ đi để trích yếu ngắn mà vẫn đủ ý.
const FILLER = new Set(['cua', 'va', 've', 'viec', 'mot', 'so', 'cac', 'nhung', 'duoc', 'theo', 'trong', 'nhu', 'cho', 'den', 'la', 'voi', 'khi', 'do', 'tai', 'quy', 'dinh', 'huong', 'dan', 'chi', 'tiet', 'thi', 'hanh', 'dieu']);
export const shortLegalName = (number, summary, docType = '', max = 60) => {
    const num = asciiSlug(number) || 'KO-SO';
    let text = asciiSlug(summary).toLowerCase();
    const type = asciiSlug(docType).toLowerCase();
    if (type && text.startsWith(type + '-')) text = text.slice(type.length + 1);   // bỏ tên loại văn bản ở đầu, số ký hiệu đã nói rõ
    const words = text.split('-').filter(Boolean);
    // Giữ từ khóa (bỏ từ nối); nếu bỏ hết thì dùng nguyên văn.
    let keep = words.filter(w => !FILLER.has(w));
    if (keep.length < 2) keep = words;
    let out = '';
    for (const w of keep) {
        const next = out ? `${out}-${w}` : w;
        if (num.length + 1 + next.length > max) break;   // dừng ở ranh giới từ
        out = next;
    }
    return out ? `${num}_${out}` : num;
};
