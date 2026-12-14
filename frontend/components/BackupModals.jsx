import React, { useState } from 'react';
import Modal from './Modal.jsx';
import { BACKUP_GROUPS, previewGroup, missingLinks } from '../partialBackup.js';

const FILES_NOTE = 'File sao lưu chỉ chứa dữ liệu, không chứa file đính kèm trong kho ho-so.';

// Danh sách ô tích theo nhóm, dùng chung cho sao lưu và phục hồi.
const GroupList = ({ groups, picked, setPicked, detail }) => {
    const all = groups.length > 0 && groups.every(g => picked.includes(g.key));
    const toggle = (key) => setPicked(picked.includes(key) ? picked.filter(k => k !== key) : [...picked, key]);
    return (
        <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
            <label className="flex items-center gap-2 px-3 py-2 text-xs font-bold text-slate-800 bg-slate-50 cursor-pointer">
                <input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : groups.map(g => g.key))} /> Chọn tất cả
            </label>
            {groups.map(g => (
                <label key={g.key} className="flex flex-wrap items-center gap-x-2 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50">
                    <input type="checkbox" checked={picked.includes(g.key)} onChange={() => toggle(g.key)} />
                    <span className="font-medium text-slate-800">{g.label}</span>
                    <span className="ml-auto text-slate-600">{detail(g)}</span>
                </label>
            ))}
        </div>
    );
};

const Actions = ({ onClose, onConfirm, disabled, label }) => (
    <div className="flex justify-end gap-2">
        <button onClick={onClose} className="px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 rounded-lg">Hủy</button>
        <button onClick={onConfirm} disabled={disabled} className="px-4 py-1.5 text-sm font-medium text-white bg-brand-600 hover:bg-brand-500 rounded-lg disabled:opacity-50">{label}</button>
    </div>
);

const BackupForm = ({ lists, onClose, onBackup }) => {
    const [picked, setPicked] = useState(BACKUP_GROUPS.map(g => g.key));
    return (
        <div className="space-y-3">
            <p className="text-xs text-slate-600">Chọn phần dữ liệu cần sao lưu. {FILES_NOTE}</p>
            <GroupList groups={BACKUP_GROUPS} picked={picked} setPicked={setPicked} detail={g => `${(lists[g.key] || []).length} bản ghi`} />
            <Actions onClose={onClose} disabled={!picked.length} label="Tải file sao lưu" onConfirm={() => onBackup(picked)} />
        </div>
    );
};

const RestoreForm = ({ current, incoming, fileName, onClose, onRestore }) => {
    const groups = BACKUP_GROUPS.filter(g => incoming[g.key]);
    const [picked, setPicked] = useState(groups.map(g => g.key));
    const missing = picked.some(k => k === 'dossiers' || k === 'legalDocs') ? missingLinks(current, incoming, picked) : 0;
    return (
        <div className="space-y-3">
            <p className="text-xs text-slate-600 break-all">File: <b className="text-slate-800">{fileName}</b></p>
            <p className="text-xs text-slate-600">Gộp vào dữ liệu đang có: mục trùng lấy theo file, mục chỉ có trên máy được giữ nguyên, không xóa gì. Nhóm không tích thì không đổi. {FILES_NOTE}</p>
            <GroupList groups={groups} picked={picked} setPicked={setPicked} detail={g => {
                const p = previewGroup(g, current[g.key], incoming[g.key]);
                return `thêm ${p.added} · cập nhật ${p.updated} · giữ nguyên ${p.kept}`;
            }} />
            {missing > 0 && <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">⚠ Sau khi phục hồi sẽ có {missing} liên kết hồ sơ → văn bản tham khảo không tìm thấy văn bản. Liên kết vẫn được giữ; phục hồi thêm nhóm Văn bản tham khảo để hiện lại.</p>}
            <Actions onClose={onClose} disabled={!picked.length} label="Phục hồi" onConfirm={() => onRestore(picked)} />
        </div>
    );
};

export const BackupModal = ({ isOpen, lists, onClose, onBackup }) => (
    <Modal isOpen={isOpen} onClose={onClose} title="Sao lưu dữ liệu">
        {isOpen && <BackupForm lists={lists} onClose={onClose} onBackup={onBackup} />}
    </Modal>
);

export const RestoreModal = ({ restore, current, onClose, onRestore }) => (
    <Modal isOpen={!!restore} onClose={onClose} title="Phục hồi dữ liệu">
        {restore && <RestoreForm current={current} incoming={restore.lists} fileName={restore.fileName} onClose={onClose} onRestore={onRestore} />}
    </Modal>
);
