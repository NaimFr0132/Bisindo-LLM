"""
Tes alur ISYARA tanpa jaringan dan tanpa render sungguhan.

    py -3.11 -m unittest discover -s backend/tests
"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import config  # noqa: E402
from services import assistant, chat, conversations, exporter, keypoints, planner  # noqa: E402
from services.plan import PlanError, parse_reply  # noqa: E402


def reply(words, pause=400, transition=450, **extra):
    return json.dumps({
        "action": "generate_video",
        "response": "Baik.",
        "corrected": "hai",
        "words": [{"letters": [{"letter": c, "hold_ms": ms} for c, ms in w]} for w in words],
        "pause_ms": pause,
        "transition_ms": transition,
        **extra,
    })


def hand(facing_front, side):
    """21 titik; normal telapak (wrist, index MCP, pinky MCP) menghadap kamera atau membelakangi."""
    kp = [[0.0, 0.0, 0.0] for _ in range(21)]
    kp[5], kp[17] = ([0, 1, 0], [1, 0, 0]) if facing_front else ([1, 0, 0], [0, 1, 0])
    return {"handedness": side, "keypoints": kp}


class PlanTest(unittest.TestCase):
    def test_valid_plan_is_normalized(self):
        plan = parse_reply("```json\n" + reply([[("H", 600), ("A", 600)], [("I", 900)]]) + "\n```")
        self.assertEqual([w["text"] for w in plan["words"]], ["HA", "I"])
        self.assertEqual(plan["pause_ms"], 400)

    def test_invalid_plans_fail_instead_of_falling_back(self):
        bad = [
            "bukan json",
            json.dumps(["chat"]),
            json.dumps({"action": "dance", "response": "x"}),
            reply([[("1", 600)]]),
            reply([[("a", 600)]]),
            reply([[("AB", 600)]]),
            reply([[("H", 50)]]),
            reply([[("H", True)]]),
            reply([]),
            reply([[("H", 600)]], pause=-1),
            reply([[("A", 600)] * 61]),
            json.dumps({"action": "generate_video", "response": "x", "words": [{"letters": [{"letter": "A", "hold_ms": 600}]}],
                        "pause_ms": 400, "transition_ms": 450}),  # 'corrected' hilang
        ]
        for raw in bad:
            with self.subTest(raw=raw[:60]), self.assertRaises(PlanError):
                parse_reply(raw)


class FramesTest(unittest.TestCase):
    def test_durations_and_word_pause_set_frame_count(self):
        plan = parse_reply(reply([[("H", 600), ("A", 600)], [("I", 900)]], pause=400, transition=450))
        clean, frames, meta = keypoints.build_frames_from_plan(plan)
        self.assertEqual(clean, "HAI")
        # hold: H 18, A 18 + jeda 12, I 27; transisi 2 x 14
        self.assertEqual([m["hold_frames"] for m in meta], [18, 30, 27])
        self.assertEqual(len(frames), 18 + 30 + 27 + 2 * 14)
        for f in frames:
            for side in ("right_hand", "left_hand"):
                self.assertIn(len(f[side] or [0] * 21), (21,))

    def test_best_facing_variant_wins(self):
        bundle = {"letters": {"I": {"variants": [
            {"source": "back", "hands": [hand(False, "Right")]},
            {"source": "front", "hands": [hand(True, "Right")]},
        ]}}}
        self.assertEqual(keypoints.load_letter_from_bundle(bundle, "I")["source"], "front")

    def test_left_hand_is_scored_as_mirror_of_right(self):
        # Tangan kiri telapak-depan = cerminan x dari tangan kanan telapak-depan.
        right_front = hand(True, "Right")["keypoints"]
        left_front = [[-x, y, z] for x, y, z in right_front]
        self.assertEqual(keypoints.hand_score(right_front, "Right"), 10.0)
        self.assertEqual(keypoints.hand_score(left_front, "Left"), 10.0)
        self.assertEqual(keypoints.hand_score(right_front, "Left"), 0.0)  # kiri membelakangi

    def test_mislabeled_hand_scores_zero(self):
        # Tangan kanan telapak-depan dengan jari menekuk ke telapak (ke arah kamera, z negatif).
        kp = [[0.0, 0.0, 0.0] for _ in range(21)]
        kp[5], kp[9], kp[17] = [0.3, -1, 0], [0, -1, 0], [-0.3, -1, 0]  # ibu jari di sisi +x
        for tip, mcp in ((8, 5), (12, 9), (16, 13), (20, 17)):
            kp[tip] = [kp[mcp][0], -1.2, -0.6]
        kp[2], kp[4] = [0.4, -0.3, 0], [0.3, -0.5, -0.5]
        self.assertEqual(keypoints.hand_score(kp, "Right"), 10.0)
        mirrored = [[-x, y, z] for x, y, z in kp]
        self.assertEqual(keypoints.hand_score(mirrored, "Left"), 10.0)
        self.assertEqual(keypoints.hand_score(mirrored, "Right"), 0.0)  # label salah


class MemoryTest(unittest.TestCase):
    def test_learned_variants_join_the_bundle(self):
        with tempfile.TemporaryDirectory() as tmp:
            mem = Path(tmp) / "learned.json"
            learned = {"source": "learned:x.jpg", "hands": [hand(True, "Right")]}
            mem.write_text(json.dumps({"letters": {"I": [learned]}, "experiments": []}))
            with mock.patch.object(keypoints, "MEMORY_PATH", mem):
                keypoints._merged_cache = None
                variants = keypoints.get_bundle()["letters"]["I"]["variants"]
            keypoints._merged_cache = None
        self.assertEqual(variants[-1]["source"], "learned:x.jpg")


class ProviderTest(unittest.IsolatedAsyncioTestCase):
    async def test_auto_sends_key_to_one_provider_only(self):
        hosts = []

        async def fake_post(self, url, **kw):
            hosts.append(url)
            raise RuntimeError("401")

        with mock.patch("httpx.AsyncClient.post", fake_post), self.assertRaises(RuntimeError):
            await chat.ask_llm("halo", "sk-proj-salah", "auto")
        self.assertEqual(len(hosts), 1)
        self.assertIn("api.openai.com", hosts[0])
        self.assertEqual(chat.provider_for_key("AIzaXYZ"), "gemini")


class PlannerTest(unittest.IsolatedAsyncioTestCase):
    async def test_llm_failure_is_raised_not_replaced(self):
        with mock.patch.object(planner, "ask_llm", mock.AsyncMock(side_effect=RuntimeError("HTTP 401"))):
            with self.assertRaises(RuntimeError):
                await planner.plan_gesture("halo", "k", "auto")
        for raw in ("bukan json", json.dumps({"corrected": "halo"})):
            with mock.patch.object(planner, "ask_llm", mock.AsyncMock(return_value=(raw, "groq", "m"))):
                with self.subTest(raw=raw), self.assertRaises(PlanError):
                    await planner.plan_gesture("halo", "k", "auto")

    async def test_any_provider_key_is_routed_by_ask_llm(self):
        hosts = []

        async def fake_post(self, url, **kw):
            hosts.append(url)
            raise RuntimeError("stop")

        for key, host in (("sk-ant-x", "api.anthropic.com"), ("gsk_x", "api.groq.com"),
                          ("AIzaX", "generativelanguage"), ("sk-or-x", "openrouter.ai")):
            with mock.patch("httpx.AsyncClient.post", fake_post), self.assertRaises(RuntimeError):
                await planner.plan_gesture("halo", key, "auto")
            self.assertIn(host, hosts[-1])


class ExporterTest(unittest.IsolatedAsyncioTestCase):
    async def test_export_uses_props_and_never_touches_root_jsx(self):
        before = config.ROOT_JSX.read_text(encoding="utf-8")
        calls = []

        def fake_run(cmd, **kw):
            calls.append(cmd)
            Path(cmd[5]).write_bytes(b"mp4")  # cmd[5] = file keluaran
            return mock.Mock(returncode=0, stdout="", stderr="")

        with tempfile.TemporaryDirectory() as tmp, \
                mock.patch.multiple(exporter, EXPORTS_DIR=Path(tmp), RENDERER_PUBLIC=Path(tmp) / "pub", TEMP_DIR=Path(tmp)), \
                mock.patch.object(config, "BASE_DIR", Path(tmp).parent), \
                mock.patch.object(exporter.subprocess, "run", fake_run):
            out = await exporter.export_video("HAI")
            self.assertTrue((Path(tmp) / Path(out["video_path"]).name).exists())
        self.assertEqual(config.ROOT_JSX.read_text(encoding="utf-8"), before)
        self.assertEqual(calls[0][4], "SignLLM")
        self.assertTrue(any(a.startswith("--props=") for a in calls[0]))
        self.assertTrue(out["video_path"].endswith(".mp4"))
        self.assertNotEqual(exporter.make_uid("HAI"), exporter.make_uid("HAI"))


class ConversationFlowTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dirs = mock.patch.multiple(config, CONVERSATIONS_DIR=Path(self.tmp.name), BASE_DIR=Path(self.tmp.name))
        self.dirs.start()

    def tearDown(self):
        self.dirs.stop()
        self.tmp.cleanup()

    async def run_message(self, raw, conv_id=None):
        with mock.patch.object(assistant, "ask_llm", mock.AsyncMock(return_value=(raw, "openai", "m1"))):
            return await assistant.handle_message(conv_id, "buatkan video hai", "k", "openai", "", "")

    async def test_invalid_plan_is_reported_and_logged_without_render(self):
        render = mock.AsyncMock()
        with mock.patch.object(assistant, "render_3d", render):
            out = await self.run_message(reply([[("1", 600)]]))
        render.assert_not_called()
        msg = out["messages"][1]
        self.assertEqual(msg["role"], "notice")
        self.assertEqual(msg["log"]["status"], "invalid_plan")
        self.assertIn('"1"', msg["log"]["raw_llm"])

    async def test_weak_letter_is_relearned_before_render(self):
        async def fake_render(frames, uid):
            return Path(self.tmp.name) / f"{uid}.mp4"

        async def fake_learn(letters, log):
            log["learning"] = [{"letter": "H", "tried": 3}]
            return "Hasil belajar"

        def meta(score):
            return ("H", [[]], [{"letter": "H", "facing_score": score}])

        learn = mock.AsyncMock(side_effect=fake_learn)
        builds = mock.Mock(side_effect=[meta(5.0), meta(10.0), meta(5.0), meta(5.0)])
        with mock.patch.object(assistant, "render_3d", fake_render), \
                mock.patch.object(assistant, "_learn", learn), \
                mock.patch.object(assistant, "build_frames_from_plan", builds):
            fixed = (await self.run_message(reply([[("H", 600)]])))["messages"][1]["content"]
            still = (await self.run_message(reply([[("H", 600)]])))["messages"][1]["content"]

        self.assertEqual(learn.await_args_list[0].args[0], ["H"])
        self.assertIn("Hasil belajar", fixed)
        self.assertNotIn("tetap memakai", fixed)
        self.assertIn("huruf H tetap memakai", still)

    async def test_video_message_is_saved_with_log_and_reloaded(self):
        async def fake_render(frames, uid):
            path = Path(self.tmp.name) / f"{uid}.mp4"
            path.write_bytes(b"mp4")
            return path

        with mock.patch.object(assistant, "render_3d", fake_render):
            out = await self.run_message(reply([[("H", 600), ("A", 600), ("I", 600)]]))
            again = await self.run_message(json.dumps({"action": "chat", "response": "Sama-sama"}), out["conversation_id"])

        msg = out["messages"][1]
        self.assertEqual(msg["video"]["word"], "HAI")
        log = msg["log"]
        self.assertEqual((log["status"], log["model"], log["original_text"]), ("ok", "m1", "buatkan video hai"))
        self.assertEqual([m["letter"] for m in log["dataset"]["letters"]], ["H", "A", "I"])
        self.assertTrue(log["video_path"].endswith(".mp4"))

        conv = conversations.get(out["conversation_id"])
        self.assertEqual(again["conversation_id"], out["conversation_id"])
        self.assertEqual([m["role"] for m in conv["messages"]], ["user", "assistant", "user", "assistant"])
        self.assertEqual(conversations.list_all()[0]["id"], out["conversation_id"])
        self.assertIsNone(conversations.get("../../etc"))


if __name__ == "__main__":
    unittest.main()
