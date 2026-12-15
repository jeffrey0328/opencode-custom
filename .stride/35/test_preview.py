import unittest
from pathlib import Path

from preview import clean_environment, endpoint
from requests_check import check_pending


class PreviewContracts(unittest.TestCase):
    def test_only_authenticated_loopback_is_accepted(self):
        good = {"url": "http://127.0.0.1:41234", "password": "secret"}
        self.assertEqual(endpoint(good), ("http://127.0.0.1:41234", 41234))
        for url in ("http://localhost:41234", "http://192.168.1.2:41234", "https://127.0.0.1:41234",
                    "http://127.0.0.1:41234/path", "http://example.com@127.0.0.1:41234"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                endpoint({**good, "url": url})
        with self.assertRaises(ValueError):
            endpoint({**good, "password": ""})

    def test_child_environment_has_no_inherited_credentials(self):
        from unittest.mock import patch
        with patch.dict("os.environ", {"SystemRoot": r"C:\Windows", "API_KEY": "secret",
                                        "OPENCODE_SERVER_URL": "http://example.com",
                                        "HTTPS_PROXY": "http://example.com"}, clear=True):
            env = clean_environment(Path(r"D:\trial"))
        self.assertNotIn("API_KEY", env)
        self.assertNotIn("OPENCODE_SERVER_URL", env)
        self.assertNotIn("HTTPS_PROXY", env)
        self.assertEqual(env["OPENCODE_DESKTOP_TEST_ROOT"], str(Path(r"D:\trial")))
        self.assertEqual(env["ProgramData"], str(Path(r"D:\trial") / "programdata"))

    def test_pending_checks_detect_processed_request(self):
        form = {"id": "f", "sessionID": "s", "metadata": {"kind": "question"}, "fields": [{
            "key": "q0", "type": "multiselect", "title": "周报重点", "description": "这份周报想突出哪些内容？",
            "options": [{"value": "进展", "label": "进展"}, {"value": "风险", "label": "风险"}], "custom": True,
        }]}
        permission = {"id": "p", "sessionID": "s", "action": "read", "resources": ["sample"],
                      "metadata": {"input": {"filePath": "sample"}}}
        check_pending("s", "f", "p", "sample", [form], [permission])
        with self.assertRaises(ValueError):
            check_pending("s", "f", "p", "sample", [form], [])


if __name__ == "__main__":
    unittest.main()
