import base64
import io
import json
import unittest
from unittest.mock import patch

import server
from speech import UnusableAudio


class GraderTest(unittest.TestCase):
    def setUp(self):
        bands = ["A1", "A2", "B1", "B2", "C1", "C2"]
        items = [{"level": band, "skill": skill, "credit": float(band in bands[:4])}
                 for skill in ("reading", "listening") for band in bands]
        self.payload = {
            "objective": items,
            "writing": [
                {"prompt": "Compare the options.", "sample": "Online lessons are convenient because students can join from home."},
                {"prompt": "Explain your preference.", "sample": "Classroom lessons make conversation easier when a teacher pairs students."},
            ],
            "speaking": [
                {"prompt": "Describe the photograph.", "context": "A public library.", "mimeType": "audio/webm;codecs=opus",
                 "audioBase64": base64.b64encode(b"fixture-one").decode()},
                {"prompt": "Discuss a project.", "mimeType": "audio/mp4",
                 "audioBase64": base64.b64encode(b"fixture-two").decode()},
            ],
        }

    @patch.object(server, "MODEL", "test-model")
    @patch.object(server.RECOGNIZER, "transcribe", side_effect=[
        {"transcript": "At the library people are choosing books to take home.", "recording_seconds": 19, "voice_seconds": 13, "long_gaps": 2},
        {"transcript": "I made a presentation about the neighbourhood with my class.", "recording_seconds": 12, "voice_seconds": 10, "long_gaps": 1},
    ])
    def test_reads_both_recordings_and_uses_structured_ai_rubric(self, transcribe):
        model = {
            "writing": {"level": "C1", "feedback": "Додайте конкретний приклад."},
            "speaking": {"level": "B1", "feedback": "Розвиньте одну з головних думок."},
        }
        response = {"message": {"content": json.dumps(model)}}
        with patch.object(server, "urlopen", return_value=io.BytesIO(json.dumps(response).encode())) as open_url:
            result = server.grade(self.payload)
        self.assertEqual(transcribe.call_args_list[0].args, (b"fixture-one", "audio/webm"))
        self.assertEqual(transcribe.call_args_list[1].args, (b"fixture-two", "audio/mp4"))
        req = json.loads(open_url.call_args.args[0].data)
        self.assertEqual(req["model"], "test-model")
        self.assertEqual(req["format"]["required"], ["writing", "speaking"])
        message = json.loads(req["messages"][1]["content"])
        self.assertEqual(len(message["writing"]), 2)
        self.assertEqual(len(message["speaking"]), 2)
        self.assertEqual(message["speaking"][0]["context"], "A public library.")
        self.assertNotIn("audioBase64", req["messages"][1]["content"])
        self.assertEqual(result["basis"], "ai")
        self.assertEqual(result["level"], "B2")
        self.assertEqual(result["skills"]["reading"]["score"], 67)
        self.assertEqual(result["skills"]["writing"]["level"], "C1")
        self.assertIsNone(result["skills"]["writing"]["score"])
        self.assertEqual(result["skills"]["speaking"]["level"], "B1")

    @patch.object(server, "MODEL", "test-model")
    @patch.object(server, "urlopen", side_effect=TimeoutError)
    @patch.object(server.RECOGNIZER, "transcribe", side_effect=RuntimeError)
    def test_failed_models_keep_objective_results_explicitly_partial(self, *_):
        result = server.grade(self.payload)
        self.assertEqual(result["basis"], "partial")
        self.assertEqual(result["level"], "B2")
        self.assertIsNone(result["skills"]["writing"]["level"])
        self.assertIsNone(result["skills"]["speaking"]["level"])
        self.assertEqual(result["skills"]["listening"]["score"], 67)

    @patch.object(server, "MODEL", "test-model")
    @patch.object(server.RECOGNIZER, "transcribe", side_effect=UnusableAudio)
    def test_unintelligible_speech_stays_ungraded(self, _):
        response = {"message": {"content": json.dumps({"writing": {"level": "B1", "feedback": "Розширте пояснення."}})}}
        with patch.object(server, "urlopen", return_value=io.BytesIO(json.dumps(response).encode())):
            result = server.grade(self.payload)
        self.assertEqual(result["basis"], "partial")
        self.assertIsNone(result["skills"]["speaking"]["level"])
        self.assertEqual(result["skills"]["writing"]["level"], "B1")

    def test_rejects_bad_audio_before_model_call(self):
        self.payload["speaking"][0]["audioBase64"] = "++invalid!"
        with self.assertRaises(ValueError), patch.object(server.RECOGNIZER, "transcribe") as transcribe:
            server.grade(self.payload)
        transcribe.assert_not_called()

    def test_accepts_fractional_dictation_credit(self):
        for item in self.payload["objective"]:
            item["credit"] = 0.5
        skills = server.objective_results(self.payload["objective"])
        self.assertEqual(skills["listening"]["score"], 50)


if __name__ == "__main__":
    unittest.main()
