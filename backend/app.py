# -*- coding: utf-8 -*-
"""
Trợ lý công việc - máy chủ Flask chạy trên máy cá nhân (PV01, Công an thành phố Đồng Nai).

- Phục vụ giao diện React đã build (qlcv_dist/) và lưu dữ liệu: dossiers.json (hồ sơ), data.json (các sổ ghi chép).
- Quản lý tài liệu của từng hồ sơ trong kho (HOSO_ROOT trong config.json), theo cấu trúc:
      {năm}/{chuyên đề}/{tên thư mục hồ sơ}/{1_Chỉ đạo|2_Phụ lục|3_Triển khai|4_Báo cáo đơn vị|5_Bản nháp}/
  Đường dẫn của hồ sơ được lưu cố định (storagePath); đổi chuyên đề/năm/tên thì thư mục chuyển theo.

Cài đặt:  pip install -r requirements.txt
Chạy:     python app.py     (hoặc bấm đúp Mo_KhoHoSo.bat)
Mở web:   http://localhost:5001
"""

import functools
import json
import mimetypes
import os
import unicodedata
import shutil
import threading
import time
import webbrowser
from datetime import datetime

from flask import Flask, jsonify, request, send_from_directory, abort


def fix_mime_types():
    """Python lấy kiểu file từ registry Windows; máy nào khai .js là text/plain thì trình duyệt từ chối chạy module."""
    for ext, mime in ((".js", "text/javascript"), (".mjs", "text/javascript"),
                      (".css", "text/css"), (".svg", "image/svg+xml")):
        mimetypes.add_type(mime, ext)


fix_mime_types()

app = Flask(__name__, static_folder=None)  # không có thư mục static riêng; file hồ sơ phục vụ ở serve_pdf

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# Cấu hình riêng của từng máy (không đưa lên GitHub) - xem config.example.json.
# HOSO_ROOT: thư mục gốc chứa hồ sơ (vd. thư mục nằm trong Google Drive).
CONFIG_PATH = os.path.join(BASE_DIR, "config.json")


def load_config():
    if not os.path.exists(CONFIG_PATH):
        return {}
    with open(CONFIG_PATH, encoding="utf-8") as f:
        return json.load(f)


CONFIG = load_config()

if CONFIG.get("HOSO_ROOT"):
    HOSO_ROOT = os.path.normpath(CONFIG["HOSO_ROOT"])
    if not os.path.isdir(HOSO_ROOT):
        # Không tự tạo: đường dẫn gõ sai sẽ sinh ra một thư mục hồ sơ rỗng ở sai chỗ.
        raise SystemExit(f"[LOI] HOSO_ROOT trong config.json khong ton tai: {HOSO_ROOT}")
    # URL xem file luon la /static/ho-so/... (route serve_pdf), khong phu thuoc ten thu muc that.
    HOSO_FOLDER_NAME = "ho-so"
else:
    # Tự động đổi tên thư mục từ ho_so sang ho-so nếu có
    old_hoso_root = os.path.join(BASE_DIR, "static", "ho_so")
    new_hoso_root = os.path.join(BASE_DIR, "static", "ho-so")
    HOSO_ROOT = new_hoso_root

    if os.path.isdir(old_hoso_root):
        if not os.path.exists(new_hoso_root):
            try:
                os.rename(old_hoso_root, new_hoso_root)
                print("Da doi ten thu muc static/ho_so thanh static/ho-so thanh cong.")
            except Exception as e:
                print(f"Loi khi doi ten thu muc static/ho_so sang static/ho-so: {e}")
                print("He thong se tiep tuc su dung thu muc ho_so cu.")
                HOSO_ROOT = old_hoso_root
        else:
            HOSO_ROOT = new_hoso_root
    else:
        HOSO_ROOT = new_hoso_root

    os.makedirs(HOSO_ROOT, exist_ok=True)
    HOSO_FOLDER_NAME = os.path.basename(HOSO_ROOT)

# Bản chạy thử (xem README): đặt QLCV_HOSO_ROOT, QLCV_DATA_DIR, QLCV_DIST, QLCV_PORT để chạy tách khỏi dữ liệu thật.
if os.environ.get("QLCV_HOSO_ROOT"):
    HOSO_ROOT = os.path.normpath(os.environ["QLCV_HOSO_ROOT"])
    if not os.path.isdir(HOSO_ROOT):
        raise SystemExit(f"[LOI] QLCV_HOSO_ROOT khong ton tai: {HOSO_ROOT}")
    HOSO_FOLDER_NAME = "ho-so"

PORT = int(os.environ.get("QLCV_PORT", "5001"))




# Các loại tài liệu gắn với mỗi hồ sơ - đây cũng là tên các thư mục con trong thư mục tài liệu của hồ sơ đó.
# Số đứng đầu để Explorer/Drive sắp xếp đúng quy trình; tên ngắn để đường dẫn trên Drive không quá dài.
FOLDER_DIRECTIVE = "1_Chỉ đạo"          # văn bản chỉ đạo (văn bản đến)
FOLDER_APPENDIX = "2_Phụ lục"           # phụ lục kèm văn bản chỉ đạo
FOLDER_RESULT = "3_Triển khai"          # văn bản triển khai (kết quả công việc), kèm phụ lục của nó
FOLDER_REPORTS = "4_Báo cáo đơn vị"     # mọi báo cáo, ý kiến, danh sách do CA đơn vị, địa phương gửi về (chỉ lưu file)
FOLDER_DRAFT = "5_Bản nháp"             # bản nháp, trao đổi, xin ý kiến
CATEGORIES = [FOLDER_DIRECTIVE, FOLDER_APPENDIX, FOLDER_RESULT, FOLDER_REPORTS, FOLDER_DRAFT]
DEFAULT_FOLDERS = [FOLDER_DIRECTIVE, FOLDER_APPENDIX, FOLDER_RESULT]  # tạo sẵn cho hồ sơ mới
# Tên cũ: vẫn nhận ra để hồ sơ chưa đổi tên thư mục không bị hỏng.
OLD_FOLDER_NAMES = {
    "Văn bản chỉ đạo": FOLDER_DIRECTIVE,
    "Phụ lục": FOLDER_APPENDIX,
    "Báo cáo của các đơn vị": FOLDER_REPORTS,
    "Văn bản triển khai": FOLDER_RESULT,
    # Số thứ tự cũ (trước 13/11/2026: 3 là báo cáo, 4 là triển khai).
    "3_Báo cáo đơn vị": FOLDER_REPORTS,
    "4_Triển khai": FOLDER_RESULT,
}


def canonical_category(name):
    """Tên chuẩn của một loại thư mục (nhận cả tên cũ), hoặc None nếu không phải thư mục chuẩn."""
    if name in CATEGORIES:
        return name
    return OLD_FOLDER_NAMES.get(name)


def category_dir(folder, canonical):
    """Thư mục thật của loại tài liệu: tên mới nếu có, không thì tên cũ còn tồn tại, không thì tên mới (sẽ tạo)."""
    new_path = os.path.join(folder, canonical)
    if os.path.isdir(new_path):
        return new_path
    for old, new in OLD_FOLDER_NAMES.items():
        if new == canonical and os.path.isdir(os.path.join(folder, old)):
            return os.path.join(folder, old)
    return new_path

# Các đuôi file được phép đính kèm - khớp với danh sách "accept" trên giao diện web.
# PDF xem trước được ngay trên web; các loại còn lại chỉ tải về/mở bằng ứng dụng
# tương ứng trên máy.
ALLOWED_UPLOAD_EXTS = {
    ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
    ".jpg", ".jpeg", ".png", ".gif", ".txt", ".rtf", ".zip", ".rar",
}

UNCLASSIFIED = "CHƯA PHÂN LOẠI"



DATA_DIR = os.environ.get("QLCV_DATA_DIR") or BASE_DIR
BACKUP_DIR = os.path.join(DATA_DIR, "backups")

# Bản build của giao diện QLCV (tạo bằng `npm run build:flask` trong thư mục frontend).
QLCV_DIST_DIR = os.environ.get("QLCV_DIST") or os.path.join(BASE_DIR, "qlcv_dist")

JSON_PATH = os.path.join(DATA_DIR, "dossiers.json")

# data.json giữ các nhóm dữ liệu ngoài hồ sơ (hồ sơ vẫn nằm ở dossiers.json).
# Tên nhóm khớp với payload của nút "Lưu lên Drive" (QLCV_Cloud_Backup.json).
DATA_PATH = os.path.join(DATA_DIR, "data.json")
DATA_COLLECTIONS = ["supportLogs", "coordLogs", "schedules", "meetings", "legalDocs"]


def collect_support_logs(data):
    """Lấy danh sách sổ Hỗ trợ từ `data`; hai sổ cũ dnisLogs/mailLogs được chuyển thành bản ghi Hỗ trợ
    (dnisLogs -> type DNIS; mailLogs -> type MAIL CÔNG VỤ, trường entity đổi thành unit).
    Trả về None nếu `data` không có nhóm nào trong ba nhóm trên."""
    if not isinstance(data, dict) or not any(isinstance(data.get(k), list) for k in ("supportLogs", "dnisLogs", "mailLogs")):
        return None

    def items(key):
        return [x for x in data.get(key, []) if isinstance(x, dict)] if isinstance(data.get(key), list) else []

    from_mail = []
    for log in items("mailLogs"):
        log = dict(log)
        entity = log.pop("entity", "")
        log["unit"] = log["unit"] if log.get("unit") is not None else entity
        log["type"] = "MAIL CÔNG VỤ"
        from_mail.append(log)
    from_dnis = [{**log, "type": "DNIS"} for log in items("dnisLogs")]
    return items("supportLogs") + from_mail + from_dnis










def load_dossiers():
    import json
    if not os.path.exists(JSON_PATH):
        return []  # chạy lần đầu: chưa có dữ liệu
    try:
        with open(JSON_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data.get("dossiers", [])
    except Exception as e:
        print(f"Error loading dossiers.json: {e}")
        return []


# Một lần chỉ một yêu cầu được đọc-sửa-ghi dossiers.json / data.json. Giao diện lưu từng sổ riêng và có thể gửi nhiều
# yêu cầu cùng lúc; Flask xử lý song song nên không khóa thì các lần ghi đè lên nhau và làm hỏng file.
DATA_LOCK = threading.RLock()


def locked(view):
    """Bọc một route ghi dữ liệu trong DATA_LOCK."""
    @functools.wraps(view)
    def wrapper(*args, **kwargs):
        with DATA_LOCK:
            return view(*args, **kwargs)
    return wrapper


def temp_file_for(path):
    """Tên file tạm riêng cho từng lần ghi (không dùng chung một tên giữa các luồng)."""
    return f"{path}.{os.getpid()}.{threading.get_ident()}.tmp"


def save_dossiers(dossiers):
    import json
    if os.path.exists(JSON_PATH):
        os.makedirs(BACKUP_DIR, exist_ok=True)
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        backup_file = os.path.join(BACKUP_DIR, f"dossiers_{timestamp}.json")
        try:
            shutil.copy2(JSON_PATH, backup_file)
        except Exception as e:
            print(f"Warning: Could not create JSON backup: {e}")
            
        try:
            backups = sorted(
                [os.path.join(BACKUP_DIR, f) for f in os.listdir(BACKUP_DIR) if f.startswith("dossiers_") and f.endswith(".json")],
                key=os.path.getmtime
            )
            while len(backups) > 10:
                oldest = backups.pop(0)
                try:
                    os.remove(oldest)
                except Exception:
                    pass
        except Exception as e:
            print(f"Warning: Could not clean up old backups: {e}")
            
    temp_path = temp_file_for(JSON_PATH)
    try:
        with open(temp_path, "w", encoding="utf-8") as f:
            json.dump({"version": 2, "dossiers": dossiers}, f, ensure_ascii=False, indent=4)
        os.replace(temp_path, JSON_PATH)  # thay nguyên tử, không có lúc file không tồn tại
    except Exception as e:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except Exception:
                pass
        raise Exception(f"Không thể ghi file JSON: {e}")


def load_data():
    """Đọc data.json; thiếu file hoặc thiếu nhóm nào thì trả về danh sách rỗng cho nhóm đó."""
    import json
    data = {}
    if os.path.exists(DATA_PATH):
        try:
            with open(DATA_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
        except Exception as e:
            # Không trả rỗng âm thầm: lần ghi sau sẽ đè mất dữ liệu đang có trong file hỏng.
            raise Exception(f"Không đọc được data.json: {e}")
    result = {name: data.get(name) if isinstance(data.get(name), list) else [] for name in DATA_COLLECTIONS}
    # data.json của bản cũ còn hai nhóm dnisLogs/mailLogs: chuyển sang sổ Hỗ trợ (lần ghi sau sẽ lưu theo cấu trúc mới).
    result["supportLogs"] = collect_support_logs(data) or []
    return result


def save_data(data):
    import json
    if os.path.exists(DATA_PATH):
        os.makedirs(BACKUP_DIR, exist_ok=True)
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
        try:
            shutil.copy2(DATA_PATH, os.path.join(BACKUP_DIR, f"data_{timestamp}.json"))
            backups = sorted(
                [os.path.join(BACKUP_DIR, f) for f in os.listdir(BACKUP_DIR) if f.startswith("data_") and f.endswith(".json")],
                key=os.path.getmtime
            )
            while len(backups) > 10:
                os.remove(backups.pop(0))
        except Exception as e:
            print(f"Warning: Could not back up data.json: {e}")

    payload = {"version": 2}
    payload.update({name: data.get(name, []) for name in DATA_COLLECTIONS})
    temp_path = temp_file_for(DATA_PATH)
    try:
        with open(temp_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=4)
        os.replace(temp_path, DATA_PATH)
    except Exception as e:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except Exception:
                pass
        raise Exception(f"Không thể ghi file data.json: {e}")


def merge_by_id(current, incoming, prepend=False):
    """Gộp theo id như mergeById ở frontend: mục trùng id được cập nhật, mục mới được thêm, mục cũ không bị xóa."""
    inc_map = {x["id"]: x for x in incoming if isinstance(x, dict) and x.get("id")}
    cur_ids = {x.get("id") for x in current if isinstance(x, dict)}
    updated = 0
    merged = []
    for item in current:
        other = inc_map.get(item.get("id")) if isinstance(item, dict) else None
        if other is not None:
            updated += 1
            merged.append({**item, **other})
        else:
            merged.append(item)
    new_items = [x for x in incoming if not (isinstance(x, dict) and x.get("id") and x["id"] in cur_ids)]
    items = new_items + merged if prepend else merged + new_items
    return items, {"added": len(new_items), "updated": updated, "kept": len(current) - updated}








def folder_path_for(d):
    """Thư mục tài liệu của hồ sơ d: (đường dẫn đầy đủ, năm, chuyên đề, tên thư mục).

    Hồ sơ đã có storagePath thì dùng đúng đường dẫn đó, không tính lại từ chuyên đề/ngày, để đổi chuyên đề
    trong dữ liệu không làm mất liên kết với thư mục trên đĩa. Chưa có thì tính từ dữ liệu hiện tại.
    Hồ sơ chưa có tên thư mục thì trả về bốn chuỗi rỗng.
    """
    path = str(d.get("storagePath") or "").strip("/") or derive_storage_path(d)
    parts = path.split("/") if path else []
    if len(parts) != 3 or not all(parts):
        return "", "", "", ""
    year, linh_vuc, folder_name = parts
    return os.path.join(HOSO_ROOT, year, linh_vuc, folder_name), year, linh_vuc, folder_name


# ---------------------------------------------------------------------------
# Đường dẫn lưu trữ cố định (storagePath) và di chuyển thư mục khi đổi chuyên đề/tên
# ---------------------------------------------------------------------------
FORBIDDEN_NAME_CHARS = set('\\/:*?"<>|')
MAX_FOLDER_NAME = 150
OTHER_GROUP = "Khác"  # nhóm hiển thị cho file nằm lẻ ở gốc thư mục hồ sơ
JUNK_FILE_PREFIXES = (".~lock.", "~$")
JUNK_FILE_NAMES = {"thumbs.db", "desktop.ini", ".ds_store"}


def dossier_year(d):
    orig = d.get("originalDoc") or {}
    for val in (orig.get("date"), (d.get("createdAt") or "")[:10]):
        val = str(val or "").strip()
        if len(val) >= 4 and val[:4].isdigit():
            return val[:4]
    return str(datetime.now().year)


def derive_storage_path(d):
    """năm/chuyên đề/tên thư mục hồ sơ theo dữ liệu hiện tại; rỗng nếu hồ sơ chưa có tên thư mục."""
    name = str(d.get("folderPath") or d.get("folderName") or "").strip()
    if not name:
        return ""
    topic = str(d.get("category") or "").strip() or UNCLASSIFIED
    return f"{dossier_year(d)}/{topic}/{name}"


def name_problem(label, value):
    """Trả về mô tả lỗi nếu value không dùng được làm tên thư mục, ngược lại None."""
    if value in (".", ".."):
        return f"{label} không hợp lệ"
    bad = sorted(c for c in set(value) if c in FORBIDDEN_NAME_CHARS)
    if bad:
        return f'{label} "{value}" chứa ký tự không được dùng: {" ".join(bad)}'
    if value != value.strip() or value.endswith("."):
        return f'{label} "{value}" không được bắt đầu/kết thúc bằng khoảng trắng hoặc dấu chấm'
    if len(value) > MAX_FOLDER_NAME:
        return f"{label} dài quá {MAX_FOLDER_NAME} ký tự"
    return None


def storage_dir(path):
    return os.path.join(HOSO_ROOT, *path.split("/"))


def tree_has_files(path):
    return any(files for _, _, files in os.walk(path))


def plan_storage_changes(items, previous):
    """Duyệt danh sách hồ sơ định ghi: gán storagePath và lập kế hoạch di chuyển thư mục.

    Trả về (errors, moves, creates). Chưa thay đổi gì trên đĩa.
    - Hồ sơ mới: storagePath = đường dẫn tính từ dữ liệu, cần tạo thư mục chuẩn.
    - Hồ sơ cũ đổi chuyên đề/năm/tên: thư mục được chuyển theo (từ chối nếu đích đã có file).
    - storagePath do máy khách gửi lên bị bỏ qua; luôn lấy theo bản đã lưu trên máy chủ.
    """
    prev_by_id = {d.get("id"): d for d in previous if d.get("id")}
    errors, moves, creates = [], [], []
    seen = {}
    for item in items:
        title = (item.get("title") or item.get("id") or "")[:50]
        prev = prev_by_id.get(item["id"])
        intended = derive_storage_path(item)
        current = ""
        if prev is not None:
            current = (prev.get("storagePath") or derive_storage_path(prev)).strip("/")

        changed = prev is None or intended != current
        if changed:
            problems = [name_problem("Tên thư mục hồ sơ", str(item.get("folderPath") or "").strip()),
                        name_problem("Chuyên đề", str(item.get("category") or "").strip())] if intended else []
            problems = [p for p in problems if p]
            if prev is not None and current and not intended:
                problems.append("không được xóa trống Tên thư mục hồ sơ của hồ sơ đã có thư mục")
            if problems:
                errors.append(f'Hồ sơ "{title}": ' + "; ".join(problems))
                continue

        final = intended if (changed and intended) else current
        if final:
            if final in seen:
                errors.append(f'Hồ sơ "{title}" dùng trùng thư mục với hồ sơ "{seen[final]}": {final}')
                continue
            seen[final] = title
            item["storagePath"] = final
        else:
            item.pop("storagePath", None)

        if not changed or not intended:
            continue
        if prev is None:
            creates.append(final)
            continue
        src, dst = storage_dir(current), storage_dir(final)
        if not os.path.isdir(src):
            continue  # chưa có thư mục để chuyển
        if os.path.exists(dst):
            if os.path.samefile(src, dst):
                moves.append((src, dst, "case"))  # chỉ đổi hoa/thường
            elif tree_has_files(dst):
                errors.append(f'Hồ sơ "{title}": thư mục đích đã có file nên không chuyển được: {final}')
            else:
                moves.append((src, dst, "replace_empty"))
        else:
            moves.append((src, dst, ""))
    return errors, moves, creates


def rename_with_retry(src, dst, attempts=6):
    """os.rename có thử lại: trên Windows thư mục có thể bị chương trình khác (diệt virus, Drive, Explorer) giữ vài trăm ms."""
    for i in range(attempts):
        try:
            os.rename(src, dst)
            return
        except PermissionError:
            if i == attempts - 1:
                raise
            time.sleep(0.2 * (i + 1))


def execute_moves(moves):
    """Thực hiện các lần chuyển thư mục; nếu một lần lỗi thì hoàn lại các lần đã làm."""
    done = []
    try:
        for src, dst, mode in moves:
            if mode == "replace_empty":
                shutil.rmtree(dst)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            if mode == "case":
                tmp = dst + ".doi-ten-tam"
                rename_with_retry(src, tmp)
                rename_with_retry(tmp, dst)
            else:
                rename_with_retry(src, dst)
            done.append((src, dst))
    except Exception:
        undo_moves(done)
        raise
    return done


def undo_moves(done):
    for src, dst in reversed(done):
        try:
            os.makedirs(os.path.dirname(src), exist_ok=True)
            rename_with_retry(dst, src)
        except Exception as e:
            print(f"Warning: không hoàn lại được {dst} -> {src}: {e}")






# Đường dẫn kho khi xem qua Drive (vd. H:\Other computers\My Laptop\ho-so): chỉ dùng để tính độ dài đường dẫn.
DRIVE_PREFIX = str(CONFIG.get("DRIVE_PREFIX") or "").strip()
LONG_PATH_WARN = 230  # Windows lỗi quanh 260; Drive for Desktop/Office dễ lỗi từ ~240
LONG_NAME_WARN = 70


def path_warnings(dest):
    """Cảnh báo (không chặn) khi file có tên hoặc đường dẫn quá dài trên Drive."""
    name = os.path.basename(dest)
    prefix = (DRIVE_PREFIX or HOSO_ROOT).rstrip("\\/")
    total = len(prefix) + 1 + len(os.path.relpath(dest, HOSO_ROOT))
    if total > LONG_PATH_WARN:
        return [f'"{name}": đường dẫn dài {total} ký tự (nên dưới {LONG_PATH_WARN})']
    if len(name) > LONG_NAME_WARN:
        return [f'"{name}": tên file dài {len(name)} ký tự (nên dưới {LONG_NAME_WARN})']
    return []


def is_junk_file(name):
    low = name.lower()
    return low in JUNK_FILE_NAMES or low.startswith(JUNK_FILE_PREFIXES)


def collect_files(group_dir):
    """Tên file (đường dẫn tương đối, dấu /) trong một nhóm, bỏ file tạm của Office/Windows."""
    out = []
    for root, dirs, files in os.walk(group_dir):
        dirs.sort()
        for f in sorted(files):
            if not is_junk_file(f):
                out.append(os.path.relpath(os.path.join(root, f), group_dir).replace(os.sep, "/"))
    return out


def list_dossier_groups(folder, storage_path):
    """Mọi file của một hồ sơ, chia nhóm theo thư mục con đúng tên của nó.

    Luôn có 3 nhóm chuẩn (1_Chỉ đạo, 2_Phụ lục, 3_Triển khai); báo cáo đơn vị và bản nháp chỉ khi thư mục đó
    tồn tại; các thư mục con khác (vd. "Xin ý kiến BTV") hiện đúng tên; file nằm lẻ ở gốc hồ sơ vào nhóm "Khác".
    Thư mục còn mang tên cũ ("Văn bản chỉ đạo"...) được gộp vào nhóm tên mới tương ứng.
    """
    def make(dir_name):
        group_dir = os.path.join(folder, dir_name)
        base = f"/static/{HOSO_FOLDER_NAME}/{storage_path}/{dir_name}"
        return [{"fileName": f, "url": f"{base}/{f}"} for f in collect_files(group_dir)]

    entries = sorted(os.listdir(folder)) if os.path.isdir(folder) else []
    is_dir = lambda n: os.path.isdir(os.path.join(folder, n))
    groups = {}
    for cat in CATEGORIES:
        names = [n for n in [cat] + [o for o, c in OLD_FOLDER_NAMES.items() if c == cat] if n in entries and is_dir(n)]
        if names or cat in DEFAULT_FOLDERS:
            groups[cat] = [item for n in names for item in make(n)]
    known = set(CATEGORIES) | set(OLD_FOLDER_NAMES)
    for name in entries:
        if name not in known and is_dir(name):
            groups[name] = make(name)
    loose = [n for n in entries if os.path.isfile(os.path.join(folder, n)) and not is_junk_file(n)]
    if loose:
        groups[OTHER_GROUP] = [{"fileName": n, "url": f"/static/{HOSO_FOLDER_NAME}/{storage_path}/{n}"} for n in loose]
    return groups


def resolve_group_dir(folder, category):
    """Thư mục thật ứng với tên nhóm gửi từ giao diện, hoặc None nếu không hợp lệ."""
    canonical = canonical_category(category)
    if canonical:
        return category_dir(folder, canonical)
    if not category or category in (".", "..") or any(c in category for c in "\\/:"):
        return None
    path = os.path.join(folder, category)
    if os.path.isdir(path):
        return path
    return folder if category == OTHER_GROUP else None


def ensure_category_dirs(base_folder):
    # Chỉ tự động tạo 3 thư mục mặc định khi tạo mới/import (nếu đã có thư mục tên cũ thì giữ nguyên, không tạo thêm)
    for cat in DEFAULT_FOLDERS:
        os.makedirs(category_dir(base_folder, cat), exist_ok=True)


# Trang GitHub Pages của bạn (và bản dev) được gọi RIÊNG ba việc trên Flask chạy ở máy này, đều không ghi/xóa gì:
#   mở thư mục hồ sơ (POST), xem danh sách file của hồ sơ (GET), xem nội dung file trong kho (GET).
# Tải lên, xóa, ghi dữ liệu, danh sách hồ sơ... không mở cho trang ngoài. Origin lạ không được thêm header nào.
PAGES_ORIGINS = {"https://lyannha2312.github.io", "http://localhost:5173"}


def pages_allowed_methods(path):
    if path.startswith("/api/ho_so/") and path.endswith("/open_folder"):
        return "POST, OPTIONS"
    if path.startswith("/api/ho_so/") and path.endswith("/files"):
        return "GET, OPTIONS"
    if path.startswith(("/static/ho-so/", "/static/ho_so/")):
        return "GET, OPTIONS"
    return None


@app.after_request
def allow_pages_read_only(response):
    methods = pages_allowed_methods(request.path)
    origin = request.headers.get("Origin", "")
    if methods and origin in PAGES_ORIGINS and (request.method == "OPTIONS" or request.method in methods):
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Methods"] = methods
        response.headers["Access-Control-Allow-Private-Network"] = "true"  # Chrome: trang công khai gọi localhost
        response.headers["Vary"] = "Origin"
    return response


@app.route("/")
def index():
    """Giao diện QLCV (bản build của frontend). Chưa build thì hướng dẫn cách build."""
    if os.path.isfile(os.path.join(QLCV_DIST_DIR, "index.html")):
        return send_from_directory(QLCV_DIST_DIR, "index.html")
    return (
        "<meta charset='utf-8'><title>Chưa có giao diện QLCV</title>"
        "<body style='font-family:sans-serif;max-width:640px;margin:48px auto;line-height:1.6'>"
        "<h2>Chưa có giao diện QLCV</h2>"
        "<p>Mở PowerShell, chạy trong thư mục <code>frontend</code>:</p>"
        "<pre>npm install\nnpm run build:flask</pre>"
        "<p>Rồi tải lại trang. Trong lúc chờ, vẫn dùng được <a href='/kho'>Kho hồ sơ</a>.</p></body>",
        503,
    )


@app.route("/assets/<path:filename>")
def qlcv_assets(filename):
    return send_from_directory(os.path.join(QLCV_DIST_DIR, "assets"), filename)




@app.route("/api/dossiers", methods=["GET"])
def api_dossiers_get():
    """Danh sách hồ sơ dạng gốc (cùng cấu trúc QLCV dùng), khác /api/ho_so là dạng bản ghi Excel."""
    return jsonify(load_dossiers())


@app.route("/api/dossiers", methods=["PUT"])
@locked
def api_dossiers_put():
    """QLCV ghi cả danh sách hồ sơ.

    Đổi chuyên đề / năm văn bản / tên thư mục của hồ sơ thì thư mục tài liệu được chuyển theo
    (xem plan_storage_changes). Có lỗi thì không ghi gì và không chuyển gì.
    """
    items = request.get_json(silent=True)
    if not isinstance(items, list) or not all(isinstance(x, dict) and x.get("id") for x in items):
        return jsonify({"error": "Dữ liệu gửi lên phải là danh sách hồ sơ, mỗi hồ sơ có id."}), 400
    if len({x["id"] for x in items}) != len(items):
        return jsonify({"error": "Danh sách hồ sơ có id trùng nhau."}), 400
    previous = load_dossiers()
    if not items and previous:
        # Chặn ghi rỗng đè lên dữ liệu đang có (lỗi giao diện hoặc tải dữ liệu chưa xong).
        return jsonify({"error": "Không ghi danh sách rỗng đè lên dữ liệu hiện có."}), 400

    errors, moves, creates = plan_storage_changes(items, previous)
    if errors:
        return jsonify({"error": " | ".join(errors)}), 409

    try:
        done = execute_moves(moves)
    except Exception as e:
        return jsonify({"error": f"Không chuyển được thư mục hồ sơ (file đang mở?): {e}"}), 500
    try:
        save_dossiers(items)
    except Exception as e:
        undo_moves(done)
        return jsonify({"error": str(e)}), 500

    for path in creates:
        try:
            ensure_category_dirs(storage_dir(path))
        except Exception as e:
            print(f"Warning: không tạo được thư mục {path}: {e}")
    return jsonify({"ok": True, "count": len(items), "moved": [m[1] for m in moves]})












@app.route("/api/ho_so/<path:key>/files", methods=["GET"])
def api_dossier_files(key):
    """Danh sách file đính kèm của một hồ sơ, để giao diện QLCV hiện ngay trong hồ sơ."""
    target_dossier = next((d for d in load_dossiers() if (d.get("folderPath") or d.get("folderName", "")) == key), None)
    if not target_dossier:
        return jsonify({"error": "Không tìm thấy hồ sơ"}), 404
    folder, year, linh_vuc, folder_name = folder_path_for(target_dossier)
    if not folder_name:
        return jsonify({"categories": {cat: [] for cat in DEFAULT_FOLDERS}})
    return jsonify({"categories": list_dossier_groups(folder, f"{year}/{linh_vuc}/{folder_name}")})


@app.route("/api/ho_so/<path:key>/open_folder", methods=["POST"])
def api_open_folder(key):
    dossiers = load_dossiers()
    target_dossier = None
    for d in dossiers:
        if (d.get("folderPath") or d.get("folderName", "")) == key:
            target_dossier = d
            break
            
    if not target_dossier:
        return jsonify({"error": "Không tìm thấy hồ sơ"}), 404
        
    folder, _, _, _ = folder_path_for(target_dossier)
    if not folder:
        return jsonify({"error": "Hồ sơ chưa có thư mục"}), 400
    os.makedirs(folder, exist_ok=True)
    try:
        import subprocess
        subprocess.Popen(["explorer.exe", os.path.normpath(folder)])
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"error": f"Không thể mở thư mục hồ sơ: {e}"}), 500






@app.route("/api/ho_so/<path:key>/folder", methods=["POST"])
def api_create_group_folder(key):
    """Tạo thư mục con chuẩn (vd. 4_Báo cáo đơn vị) cho hồ sơ; có sẵn rồi (kể cả tên cũ) thì giữ nguyên."""
    target_dossier = next((d for d in load_dossiers() if (d.get("folderPath") or d.get("folderName", "")) == key), None)
    if not target_dossier:
        return jsonify({"error": "Không tìm thấy hồ sơ"}), 404
    body = request.get_json(silent=True) or {}
    canonical = canonical_category(str(body.get("category", "")).strip())
    if not canonical:
        return jsonify({"error": "Chỉ tạo được các thư mục chuẩn của hồ sơ"}), 400
    folder, _, _, _ = folder_path_for(target_dossier)
    if not folder:
        return jsonify({"error": "Hồ sơ chưa có thư mục"}), 400
    path = category_dir(folder, canonical)
    created = not os.path.isdir(path)
    os.makedirs(path, exist_ok=True)
    return jsonify({"ok": True, "created": created, "folder": os.path.basename(path)})


def safe_pdf_filename(raw):
    return os.path.basename(str(raw or "").strip())




@app.route("/api/ho_so/<path:key>/upload", methods=["POST"])
def api_upload_pdf(key):
    dossiers = load_dossiers()
    target_dossier = None
    for d in dossiers:
        if (d.get("folderPath") or d.get("folderName", "")) == key:
            target_dossier = d
            break
            
    if not target_dossier:
        return jsonify({"error": "Không tìm thấy hồ sơ"}), 404

    category = str(request.form.get("category", "")).strip()
    folder, _, _, _ = folder_path_for(target_dossier)
    if not folder:
        return jsonify({"error": "Hồ sơ chưa có thư mục"}), 400
    cat_dir = resolve_group_dir(folder, category)
    if not cat_dir:
        return jsonify({"error": "Loại tài liệu không hợp lệ"}), 400
    os.makedirs(cat_dir, exist_ok=True)

    files = request.files.getlist("files")
    if not files:
        return jsonify({"error": "Chưa chọn file"}), 400

    saved = []
    skipped = []
    warnings = []
    for f in files:
        if not f or not f.filename:
            continue
        filename = safe_pdf_filename(f.filename)
        base, ext = os.path.splitext(filename)
        if ext.lower() not in ALLOWED_UPLOAD_EXTS:
            skipped.append(filename)
            continue
        dest = os.path.join(cat_dir, filename)
        i = 1
        while os.path.exists(dest):
            dest = os.path.join(cat_dir, f"{base}({i}){ext}")
            i += 1
        f.save(dest)
        saved.append(os.path.basename(dest))
        warnings.extend(path_warnings(dest))

    if not saved and not skipped:
        return jsonify({"error": "Chưa chọn file"}), 400

    return jsonify({"ok": True, "saved": saved, "skipped": skipped, "warnings": warnings})


@app.route("/api/ho_so/<path:key>/pdf/<string:category>/<path:filename>", methods=["DELETE"])
def api_delete_pdf(key, category, filename):
    dossiers = load_dossiers()
    target_dossier = None
    for d in dossiers:
        if (d.get("folderPath") or d.get("folderName", "")) == key:
            target_dossier = d
            break
            
    if not target_dossier:
        return jsonify({"error": "Không tìm thấy hồ sơ"}), 404

    folder, _, _, _ = folder_path_for(target_dossier)
    if not folder:
        return jsonify({"error": "Hồ sơ chưa có thư mục"}), 400
    group_dir = resolve_group_dir(folder, category)
    if not group_dir:
        return jsonify({"error": "Loại tài liệu không hợp lệ"}), 400
    safe_name = safe_pdf_filename(filename)
    target = os.path.join(group_dir, safe_name)

    if not os.path.isfile(target):
        return jsonify({"error": "Không tìm thấy file"}), 404

    os.remove(target)
    return jsonify({"ok": True})




@app.route("/api/data", methods=["GET"])
def api_data_get():
    try:
        return jsonify(load_data())
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/data/<name>", methods=["PUT"])
@locked
def api_data_put(name):
    """Thay toàn bộ một nhóm (supportLogs, coordLogs, ...) bằng danh sách gửi lên."""
    if name not in DATA_COLLECTIONS:
        return jsonify({"error": f"Nhóm dữ liệu không hợp lệ: {name}"}), 404
    items = request.get_json(silent=True)
    if not isinstance(items, list) or not all(isinstance(x, dict) for x in items):
        return jsonify({"error": "Dữ liệu gửi lên phải là danh sách các đối tượng JSON."}), 400
    try:
        data = load_data()
        data[name] = items
        save_data(data)
        return jsonify({"ok": True, "count": len(items)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/data/import", methods=["POST"])
@locked
def api_data_import():
    """Gộp các nhóm dữ liệu từ một file Backup_QLCV / QLCV_Cloud_Backup.json theo id, không ghi đè mục đang có."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "File sao lưu không hợp lệ."}), 400
    try:
        data = load_data()
        stats = {}
        for name in DATA_COLLECTIONS:
            # File sao lưu cũ còn dnisLogs/mailLogs thay cho supportLogs.
            incoming = collect_support_logs(body) if name == "supportLogs" else body.get(name)
            if not isinstance(incoming, list):
                continue
            # Danh sách hiển thị mục mới nhất ở đầu nên mục mới phải chèn lên đầu.
            data[name], stats[name] = merge_by_id(data[name], incoming, prepend=True)
        save_data(data)
        return jsonify({"ok": True, "stats": stats})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ---- Thư viện văn bản tham khảo (sổ legalDocs trong data.json) ----
# File nằm trong {THU_VIEN_ROOT}/{Loại văn bản}/{tên file}; mỗi văn bản lưu đường dẫn tương đối của file của nó,
# nên đổi loại văn bản về sau không cần chuyển file. Mặc định thư viện nằm trong kho để cùng lên Drive.
LIBRARY_FOLDER_NAME = "Văn bản tham khảo"


def library_root():
    """Thư mục gốc của thư viện: THU_VIEN_ROOT (config.json / QLCV_THU_VIEN_ROOT) hoặc {HOSO_ROOT}/Văn bản tham khảo."""
    custom = os.environ.get("QLCV_THU_VIEN_ROOT") or CONFIG.get("THU_VIEN_ROOT")
    return os.path.normpath(custom) if custom else os.path.join(HOSO_ROOT, LIBRARY_FOLDER_NAME)


def library_path(rel):
    """Đường dẫn thật của một file trong thư viện, hoặc None nếu rel trỏ ra ngoài thư viện."""
    root = os.path.realpath(library_root())
    full = os.path.realpath(os.path.join(root, str(rel or "").replace("\\", "/")))
    if full == root or os.path.commonpath([root, full]) != root:
        return None
    return full


def library_url(rel):
    from urllib.parse import quote
    return "/static/thu-vien/" + quote(rel.replace(os.sep, "/"))


def library_folder_name(raw):
    """Tên thư mục con (theo loại văn bản) an toàn cho Windows; rỗng thì vào "Khác"."""
    name = "".join(c for c in str(raw or "") if c not in '\\/:*?"<>|').strip().strip(".")
    return name[:60] or "Khác"


@app.route("/api/thu_vien/files", methods=["GET"])
def api_library_files():
    """Mọi file trong thư viện (kể cả file người dùng tự chép vào thư mục), để giao diện tìm file chưa nhập thông tin."""
    root = library_root()
    out = []
    if os.path.isdir(root):
        for r, dirs, files in os.walk(root):
            dirs.sort()
            for f in sorted(files):
                if is_junk_file(f):
                    continue
                rel = os.path.relpath(os.path.join(r, f), root).replace(os.sep, "/")
                out.append({"path": rel, "fileName": f, "url": library_url(rel)})
    return jsonify({"root": root, "files": out})


@app.route("/api/thu_vien/upload", methods=["POST"])
def api_library_upload():
    folder = library_folder_name(request.form.get("folder"))
    target_dir = os.path.join(library_root(), folder)
    files = [f for f in request.files.getlist("files") if f and f.filename]
    if not files:
        return jsonify({"error": "Chưa chọn file"}), 400
    os.makedirs(target_dir, exist_ok=True)
    saved, skipped, warnings = [], [], []
    prefix = (DRIVE_PREFIX or HOSO_ROOT).rstrip("\\/")
    for f in files:
        filename = safe_pdf_filename(f.filename)
        base, ext = os.path.splitext(filename)
        if not base or ext.lower() not in ALLOWED_UPLOAD_EXTS:
            skipped.append(filename)
            continue
        dest = os.path.join(target_dir, filename)
        i = 1
        while os.path.exists(dest):
            dest = os.path.join(target_dir, f"{base}({i}){ext}")
            i += 1
        f.save(dest)
        rel = os.path.relpath(dest, library_root()).replace(os.sep, "/")
        saved.append({"path": rel, "fileName": os.path.basename(dest), "url": library_url(rel)})
        # Thư viện nằm trong kho thì tính độ dài đường dẫn như khi xem qua Drive.
        inside_kho = os.path.commonpath([os.path.realpath(HOSO_ROOT), os.path.realpath(dest)]) == os.path.realpath(HOSO_ROOT)
        total = len(prefix) + 1 + len(os.path.relpath(dest, HOSO_ROOT)) if inside_kho else len(dest)
        if total > LONG_PATH_WARN:
            warnings.append(f'"{os.path.basename(dest)}": đường dẫn dài {total} ký tự (nên dưới {LONG_PATH_WARN})')
    return jsonify({"ok": True, "saved": saved, "skipped": skipped, "warnings": warnings})


@app.route("/api/thu_vien/file", methods=["DELETE"])
def api_library_delete():
    full = library_path(request.args.get("path"))
    if not full or not os.path.isfile(full):
        return jsonify({"error": "Không tìm thấy file"}), 404
    os.remove(full)
    return jsonify({"ok": True})


@app.route("/api/thu_vien/open_folder", methods=["POST"])
def api_library_open_folder():
    body = request.get_json(silent=True) or {}
    target = library_root()
    if body.get("path"):
        full = library_path(body["path"])
        if not full:
            return jsonify({"error": "Đường dẫn không hợp lệ"}), 400
        target = full if os.path.isdir(full) else os.path.dirname(full)
    os.makedirs(target, exist_ok=True)
    try:
        import subprocess
        subprocess.Popen(["explorer.exe", os.path.normpath(target)])
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"error": f"Không mở được thư mục: {e}"}), 500


# ---- Thư mục tài liệu của cuộc họp / tập huấn: {HOSO_ROOT}/{năm}/{TẬP HUẤN | HỌP | CÔNG TÁC}/{tên} ----
MEETING_DIRS = ("TẬP HUẤN", "HỌP", "CÔNG TÁC")


def meeting_folder_path(rel):
    """Đường dẫn thật của thư mục cuộc họp (rel = "2026/TẬP HUẤN/ten"), hoặc None nếu rel không đúng dạng."""
    parts = str(rel or "").replace("\\", "/").split("/")
    if len(parts) != 3 or not (len(parts[0]) == 4 and parts[0].isdigit()):
        return None
    if unicodedata.normalize("NFC", parts[1]) not in MEETING_DIRS:
        return None
    name = parts[2]
    if not name or name != name.strip().strip(".") or any(c in FORBIDDEN_NAME_CHARS for c in name):
        return None
    full = os.path.join(HOSO_ROOT, *parts)
    root = os.path.realpath(HOSO_ROOT)
    return full if os.path.commonpath([root, os.path.realpath(full)]) == root else None


@app.route("/api/hop/thu_muc", methods=["GET"])
def api_meeting_folders():
    """Các thư mục tài liệu đã có, kèm tên file bên trong để giao diện tự khớp theo số văn bản."""
    out = []
    years = sorted(os.listdir(HOSO_ROOT), reverse=True) if os.path.isdir(HOSO_ROOT) else []
    for year in years:
        year_dir = os.path.join(HOSO_ROOT, year)
        if not (len(year) == 4 and year.isdigit() and os.path.isdir(year_dir)):
            continue
        for topic in sorted(os.listdir(year_dir)):
            topic_dir = os.path.join(year_dir, topic)
            if unicodedata.normalize("NFC", topic) not in MEETING_DIRS or not os.path.isdir(topic_dir):
                continue
            for name in sorted(os.listdir(topic_dir), reverse=True):
                folder = os.path.join(topic_dir, name)
                if not os.path.isdir(folder):
                    continue
                files = [f for f in sorted(os.listdir(folder)) if not is_junk_file(f)]
                out.append({"path": f"{year}/{topic}/{name}", "name": name, "files": files[:60]})
    return jsonify({"folders": out})


@app.route("/api/hop/open_folder", methods=["POST"])
def api_meeting_open_folder():
    body = request.get_json(silent=True) or {}
    full = meeting_folder_path(body.get("path"))
    if not full:
        return jsonify({"error": "Đường dẫn không hợp lệ"}), 400
    if body.get("create"):
        os.makedirs(full, exist_ok=True)
    if not os.path.isdir(full):
        return jsonify({"error": "Không tìm thấy thư mục (có thể đã đổi tên). Hãy chọn lại thư mục."}), 404
    try:
        import subprocess
        subprocess.Popen(["explorer.exe", os.path.normpath(full)])
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"error": f"Không mở được thư mục: {e}"}), 500


def dossier_file_path(dossier_id, category, filename):
    """Đường dẫn thật của một file trong hồ sơ (tìm theo mã hồ sơ), hoặc None nếu không có / trỏ ra ngoài hồ sơ."""
    d = next((x for x in load_dossiers() if x.get("id") == dossier_id), None)
    if not d:
        return None
    folder, _, _, folder_name = folder_path_for(d)
    group_dir = resolve_group_dir(folder, category) if folder_name else None
    if not group_dir:
        return None
    root = os.path.realpath(folder)
    full = os.path.realpath(os.path.join(group_dir, str(filename or "")))
    if os.path.commonpath([root, full]) != root or not os.path.isfile(full):
        return None
    return full


@app.route("/api/thu_vien/copy_from_dossier", methods=["POST"])
def api_library_copy_from_dossier():
    """Chép một file đang nằm trong hồ sơ sang thư viện (văn bản cũ: chấp nhận lưu trùng). File trong hồ sơ giữ nguyên."""
    body = request.get_json(silent=True) or {}
    src = dossier_file_path(str(body.get("dossierId", "")), str(body.get("category", "")), body.get("fileName"))
    if not src:
        return jsonify({"error": "Không tìm thấy file trong hồ sơ"}), 404
    target_dir = os.path.join(library_root(), library_folder_name(body.get("folder")))
    os.makedirs(target_dir, exist_ok=True)
    base, ext = os.path.splitext(os.path.basename(src))
    # Tên mới (tùy chọn): bỏ ký tự cấm, luôn giữ đuôi file gốc.
    new_name = safe_pdf_filename(body.get("newName"))
    new_name = "".join(c for c in new_name if c not in FORBIDDEN_NAME_CHARS).strip().strip(".")
    if new_name:
        nbase, next_ = os.path.splitext(new_name)
        base = nbase if next_.lower() == ext.lower() else new_name
    dest = os.path.join(target_dir, base + ext)
    i = 1
    while os.path.exists(dest):
        dest = os.path.join(target_dir, f"{base}({i}){ext}")
        i += 1
    shutil.copy2(src, dest)
    rel = os.path.relpath(dest, library_root()).replace(os.sep, "/")
    return jsonify({"ok": True, "path": rel, "fileName": os.path.basename(dest), "url": library_url(rel)})


@app.route("/static/thu-vien/<path:subpath>")
def serve_library_file(subpath):
    full = library_path(subpath)
    if not full or not os.path.isfile(full):
        abort(404)
    return send_from_directory(os.path.dirname(full), os.path.basename(full))


@app.route("/static/ho-so/<path:subpath>")
@app.route("/static/ho_so/<path:subpath>")
def serve_pdf(subpath):
    # Chỉ phục vụ file nằm TRONG kho hồ sơ: chặn "../" và liên kết thư mục trỏ ra ngoài.
    root = os.path.realpath(HOSO_ROOT)
    full_path = os.path.realpath(os.path.join(HOSO_ROOT, subpath))
    if os.path.commonpath([root, full_path]) != root:
        abort(404)
    directory = os.path.dirname(full_path)
    filename = os.path.basename(full_path)
    if not os.path.isfile(full_path):
        abort(404)
    return send_from_directory(directory, filename)


def open_browser():
    time.sleep(1.2)
    webbrowser.open(f"http://localhost:{PORT}")


if __name__ == "__main__":
    if not os.environ.get("QLCV_NO_BROWSER"):
        threading.Thread(target=open_browser).start()
    # Mặc định chỉ máy này truy cập được (không mật khẩu nên không mở cho mạng LAN).
    # Muốn dùng từ máy khác trong mạng: đặt "HOST": "0.0.0.0" trong config.json (hoặc biến môi trường QLCV_HOST).
    app.run(host=os.environ.get("QLCV_HOST") or CONFIG.get("HOST") or "127.0.0.1", port=PORT, debug=False)
