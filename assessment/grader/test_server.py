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
        items = [{"level": band, "skill": skill, "credit": float(band in bands[:4]),
                  "format": "dictation" if skill == "listening" else "choice"}
                 for skill in ("reading", "listening") for band in bands]
        self.payload = {
            "objective": items,
            "writing": [
                {"prompt": "Compare the options.", "sample": "Online lessons are convenient because students can join from home."},
                {"prompt": "Explain your preference.", "sample": "Classroom lessons make conversation easier when a teacher pairs students."},
                {"prompt": "Describe what is happening in the photograph.", "context": "Passengers are waiting on a railway platform.",
                 "sample": "Several passengers with bags are waiting beside the tracks."},
            ],
            "speaking": [
                {"prompt": "Describe the photograph.", "context": "A public library.", "mimeType": "audio/webm;codecs=opus",
                 "audioBase64": base64.b64encode(b"fixture-one").decode()},
                {"prompt": "Discuss a project.", "mimeType": "audio/mp4",
                 "audioBase64": base64.b64encode(b"fixture-two").decode()},
            ],
            "attention": {"observedMs": 25_000, "sideways": {"count": 2, "durationMs": 5100}},
        }
        self.analysis = {
            "strengths": "Ви чітко описали, що роблять люди на фото.",
            "priority": "Потренуйте розпізнавання слів на слух під час диктанту.",
            "practice": "Запишіть коротке речення на слух і звірте його з транскриптом.",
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
            "analysis": self.analysis,
        }
        response = {"message": {"content": json.dumps(model)}}
        with patch.object(server, "urlopen", return_value=io.BytesIO(json.dumps(response).encode())) as open_url:
            result = server.grade(self.payload)
        self.assertEqual(transcribe.call_args_list[0].args, (b"fixture-one", "audio/webm"))
        self.assertEqual(transcribe.call_args_list[1].args, (b"fixture-two", "audio/mp4"))
        req = json.loads(open_url.call_args.args[0].data)
        self.assertEqual(req["model"], "test-model")
        self.assertEqual(req["format"]["required"], ["writing", "speaking", "analysis"])
        message = json.loads(req["messages"][1]["content"])
        self.assertEqual(len(message["writing"]), 3)
        self.assertEqual(len(message["speaking"]), 2)
        self.assertEqual(message["writing"][2]["context"], "Passengers are waiting on a railway platform.")
        self.assertEqual(message["speaking"][0]["context"], "A public library.")
        self.assertEqual(message["listening"]["formats"]["dictation"], {"tasks": 6, "credit": 4})
        self.assertEqual(message["reading"]["score"], 67)
        self.assertNotIn("attention", message)
        self.assertNotIn("audioBase64", req["messages"][1]["content"])
        self.assertEqual(result["analysis"], self.analysis)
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
        self.assertIsNone(result["analysis"])

    @patch.object(server, "MODEL", "test-model")
    @patch.object(server.RECOGNIZER, "transcribe", side_effect=UnusableAudio)
    def test_unintelligible_speech_stays_ungraded(self, _):
        model = {"writing": {"level": "B1", "feedback": "Розширте пояснення."}, "analysis": self.analysis}
        response = {"message": {"content": json.dumps(model)}}
        with patch.object(server, "urlopen", return_value=io.BytesIO(json.dumps(response).encode())):
            result = server.grade(self.payload)
        self.assertEqual(result["basis"], "partial")
        self.assertIsNone(result["skills"]["speaking"]["level"])
        self.assertEqual(result["skills"]["writing"]["level"], "B1")
        self.assertEqual(result["analysis"], self.analysis)

    @patch.object(server, "MODEL", "test-model")
    def test_bad_analysis_field_does_not_discard_valid_grade(self):
        self.payload["speaking"] = []
        model = {"writing": {"level": "B1", "feedback": "Розширте пояснення."},
                 "analysis": {**self.analysis, "practice": " "}}
        response = {"message": {"content": json.dumps(model)}}
        with patch.object(server, "urlopen", return_value=io.BytesIO(json.dumps(response).encode())):
            result = server.grade(self.payload)
        self.assertIsNone(result["analysis"])
        self.assertEqual(result["skills"]["writing"]["level"], "B1")

    @patch.object(server, "MODEL", "test-model")
    def test_analysis_without_usable_writing_or_speech(self):
        self.payload.update(writing=[], speaking=[])
        analysis = {**self.analysis, "strengths": "Ви впізнали більшість почутих слів."}
        response = {"message": {"content": json.dumps({"analysis": analysis})}}
        with patch.object(server, "urlopen", return_value=io.BytesIO(json.dumps(response).encode())) as open_url:
            result = server.grade(self.payload)
        req = json.loads(open_url.call_args.args[0].data)
        self.assertEqual(req["format"]["required"], ["analysis"])
        self.assertEqual(result["analysis"], analysis)
        self.assertIsNone(result["skills"]["writing"]["level"])
        self.assertIsNone(result["skills"]["speaking"]["level"])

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
