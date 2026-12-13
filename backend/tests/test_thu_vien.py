# -*- coding: utf-8 -*-
"""Kiểm thử thư viện văn bản tham khảo (API /api/thu_vien, sổ legalDocs) trên thư mục tạm, không đụng kho thật.

Chạy:  python -m unittest discover -s tests -v   (trong thư mục backend)
"""
import io
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app as server  # noqa: E402


class ThuVienTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="qlcv_tv_")
        self.old = (server.HOSO_ROOT, server.DATA_PATH, server.BACKUP_DIR, os.environ.pop("QLCV_THU_VIEN_ROOT", None))
        server.HOSO_ROOT = os.path.join(self.tmp, "ho-so")
        server.DATA_PATH = os.path.join(self.tmp, "data.json")
        server.BACKUP_DIR = os.path.join(self.tmp, "backups")
        os.makedirs(server.HOSO_ROOT)
        self.lib = os.path.join(server.HOSO_ROOT, server.LIBRARY_FOLDER_NAME)
        self.client = server.app.test_client()

    def tearDown(self):
        server.HOSO_ROOT, server.DATA_PATH, server.BACKUP_DIR, env = self.old
        if env is not None:
            os.environ["QLCV_THU_VIEN_ROOT"] = env
        shutil.rmtree(self.tmp, ignore_errors=True)

    def upload(self, folder, *names):
        data = {"folder": folder, "files": [(io.BytesIO(b"%PDF-1.4 test"), n) for n in names]}
        return self.client.post("/api/thu_vien/upload", data=data, content_type="multipart/form-data")

    def test_upload_vao_thu_muc_loai_van_ban(self):
        res = self.upload("Nghị định", "13-2023-ND-CP.pdf")
        self.assertEqual(res.status_code, 200)
        saved = res.get_json()["saved"]
        self.assertEqual(saved[0]["path"], "Nghị định/13-2023-ND-CP.pdf")
        self.assertTrue(os.path.isfile(os.path.join(self.lib, "Nghị định", "13-2023-ND-CP.pdf")))

    def test_trung_ten_thi_doi_ten_khong_ghi_de(self):
        self.upload("Luật", "a.pdf")
        saved = self.upload("Luật", "a.pdf").get_json()["saved"]
        self.assertEqual(saved[0]["fileName"], "a(1).pdf")

    def test_bo_qua_duoi_khong_cho_phep_va_ten_thu_muc_bi_cam(self):
        res = self.upload("../ngoai:kho", "x.exe", "ok.pdf").get_json()
        self.assertEqual(res["skipped"], ["x.exe"])
        self.assertEqual(res["saved"][0]["path"], "ngoaikho/ok.pdf")
        self.assertTrue(os.path.isfile(os.path.join(self.lib, "ngoaikho", "ok.pdf")))

    def test_liet_ke_xem_va_xoa_file(self):
        self.upload("Thông tư", "tt.pdf")
        os.makedirs(os.path.join(self.lib, "Khác"))
        open(os.path.join(self.lib, "Khác", "Thumbs.db"), "w").close()
        files = self.client.get("/api/thu_vien/files").get_json()["files"]
        self.assertEqual([f["path"] for f in files], ["Thông tư/tt.pdf"])
        self.assertEqual(self.client.get(files[0]["url"]).status_code, 200)
        self.assertEqual(self.client.delete("/api/thu_vien/file?path=Thông tư/tt.pdf").status_code, 200)
        self.assertFalse(os.path.exists(os.path.join(self.lib, "Thông tư", "tt.pdf")))

    def test_chan_duong_dan_ra_ngoai_thu_vien(self):
        secret = os.path.join(server.HOSO_ROOT, "bi-mat.pdf")
        open(secret, "w").close()
        self.assertEqual(self.client.delete("/api/thu_vien/file?path=../bi-mat.pdf").status_code, 404)
        self.assertTrue(os.path.exists(secret))
        self.assertEqual(self.client.get("/static/thu-vien/../bi-mat.pdf").status_code, 404)
        self.assertEqual(self.client.get("/static/thu-vien/%2E%2E/bi-mat.pdf").status_code, 404)

    def test_so_legalDocs_luu_trong_data_json(self):
        docs = [{"id": "a1", "number": "13/2023/NĐ-CP", "topics": ["Dữ liệu cá nhân"]}]
        self.assertEqual(self.client.put("/api/data/legalDocs", json=docs).status_code, 200)
        self.assertEqual(self.client.get("/api/data").get_json()["legalDocs"], docs)
        res = self.client.post("/api/data/import", json={"legalDocs": [{"id": "b2", "number": "1/2024"}]}).get_json()
        self.assertEqual(res["stats"]["legalDocs"]["added"], 1)
        self.assertEqual([d["id"] for d in self.client.get("/api/data").get_json()["legalDocs"]], ["b2", "a1"])


if __name__ == "__main__":
    unittest.main()
