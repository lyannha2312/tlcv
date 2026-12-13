# -*- coding: utf-8 -*-
"""Kiểm thử thư mục tài liệu cuộc họp (API /api/hop) trên thư mục tạm, không đụng kho thật."""
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app as server  # noqa: E402


class HopThuMucTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="qlcv_hop_")
        self.old = server.HOSO_ROOT
        server.HOSO_ROOT = self.tmp
        os.makedirs(os.path.join(self.tmp, "2026", "TẬP HUẤN", "2026-11-25_AI"))
        open(os.path.join(self.tmp, "2026", "TẬP HUẤN", "2026-11-25_AI", "13990-UBND.pdf"), "wb").close()
        os.makedirs(os.path.join(self.tmp, "2026", "TRIỂN KHAI", "ho-so-khac"))
        self.client = server.app.test_client()

    def tearDown(self):
        server.HOSO_ROOT = self.old
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_liet_ke_chi_thu_muc_cuoc_hop(self):
        folders = self.client.get("/api/hop/thu_muc").get_json()["folders"]
        self.assertEqual([f["path"] for f in folders], ["2026/TẬP HUẤN/2026-11-25_AI"])
        self.assertEqual(folders[0]["files"], ["13990-UBND.pdf"])

    def test_tao_va_mo_thu_muc(self):
        with mock.patch("subprocess.Popen") as popen:
            res = self.client.post("/api/hop/open_folder", json={"path": "2026/HỌP/2026-12-01_giao-ban", "create": True})
        self.assertEqual(res.status_code, 200)
        self.assertTrue(os.path.isdir(os.path.join(self.tmp, "2026", "HỌP", "2026-12-01_giao-ban")))
        popen.assert_called_once()

    def test_tu_choi_duong_dan_la(self):
        for path in ["../x", "2026/TRIỂN KHAI/ho-so-khac", "2026/TẬP HUẤN/..", "2026/TẬP HUẤN/a/b", "C:/Windows"]:
            res = self.client.post("/api/hop/open_folder", json={"path": path, "create": True})
            self.assertEqual(res.status_code, 400, path)

    def test_thu_muc_khong_con_thi_bao(self):
        res = self.client.post("/api/hop/open_folder", json={"path": "2026/TẬP HUẤN/khong-co"})
        self.assertEqual(res.status_code, 404)


if __name__ == "__main__":
    unittest.main()
