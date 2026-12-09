import io
import json
import unittest
from unittest.mock import patch

import server


class GraderTest(unittest.TestCase):
    def setUp(self):
        bands = ["A1", "A2", "B1", "B2", "B1", "B2", "B2", "C1", "C1", "C2"]
        self.payload = {
            "objective": [{"level": band, "skill": "language", "correct": band not in ("C1", "C2")} for band in bands],
            "prompt": "Compare the options.",
            "sample": "Online lessons are convenient because students can join from home, while classroom lessons make conversation easier.",
        }

    @patch.object(server, "MODEL", "test-model")
    def test_model_result_contributes_to_cefr_score(self):
        response = {"message": {"content": json.dumps({"level": "C1", "feedback": "Додайте конкретний приклад."})}}
        with patch.object(server, "urlopen", return_value=io.BytesIO(json.dumps(response).encode())) as open_url:
            result = server.grade(self.payload)
        request = open_url.call_args.args[0]
        self.assertIn(b"test-model", request.data)
        self.assertEqual(result["basis"], "ai")
        self.assertEqual(result["objectiveLevel"], "B2")
        self.assertEqual(result["level"], "C1")

    @patch.object(server, "MODEL", "test-model")
    @patch.object(server, "urlopen", side_effect=TimeoutError)
    def test_model_failure_keeps_objective_result(self, _):
        result = server.grade(self.payload)
        self.assertEqual(result["basis"], "objective")
        self.assertIsNone(result["writingLevel"])
        self.assertEqual(result["level"], "B2")


if __name__ == "__main__":
    unittest.main()
