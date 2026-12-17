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

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import config  # noqa: E402
from services import assistant, chat, context, conversations, exporter, keypoints, planner  # noqa: E402
from services.plan import OUT_OF_SCOPE_REPLY, PlanError, parse_reply  # noqa: E402


A = "a" * 32
B = "b" * 32


def reply(words, pause=400, transition=450, **extra):
    """pause: satu angka untuk semua celah, atau daftar jeda per kata."""
    pauses = pause if isinstance(pause, list) else [pause] * len(words)
    return json.dumps({
        "action": "generate_video",
        "response": "Baik.",
        # Default: teks koreksi sama dengan ejaan kata, supaya pemeriksaan ejaan backend cocok.
        "corrected": " ".join("".join(c for c, _ in w) for w in words).lower(),
        "words": [{"letters": [{"letter": c, "hold_ms": ms} for c, ms in w], "pause_ms": p}
                  for w, p in zip(words, pauses)],
        "transition_ms": transition,
        **extra,
    })


def hand(facing_front, side):
    """21 titik; normal telapak (wrist, index MCP, pinky MCP) menghadap kamera atau membelakangi."""
    kp = [[0.0, 0.0, 0.0] for _ in range(21)]
    kp[5], kp[17] = ([0, 1, 0], [1, 0, 0]) if facing_front else ([1, 0, 0], [0, 1, 0])
    return {"handedness": side, "keypoints": kp}


class PlanTest(unittest.TestCase):
    def test_letters_come_from_corrected_text_and_llm_spelling_is_logged(self):
        # Model kecil pernah mengeja "selamat" sebagai SELAT; video harus tetap SELAMAT.
        raw = reply([[("S", 600), ("E", 600), ("L", 600), ("A", 600), ("T", 600)], [("P", 800)]],
                    corrected="Selamat, pagi!")
        plan = parse_reply(raw)
        self.assertEqual([w["text"] for w in plan["words"]], ["SELAMAT", "PAGI"])
        self.assertEqual(plan["words"][1]["letters"][0], {"letter": "P", "hold_ms": 800})  # hold LLM dipakai
        self.assertEqual(plan["words"][0]["letters"][4], {"letter": "M", "hold_ms": 600})  # huruf yang LLM lewatkan
        self.assertEqual([w["pause_ms"] for w in plan["words"]], [400, 0])
        self.assertEqual(plan["spelling"], {
            "match": False,
            "llm": ["SELAT", "P"],
            "backend": ["SELAMAT", "PAGI"],
        })

    def test_spelling_match_is_logged(self):
        plan = parse_reply(reply([[("H", 600), ("A", 600)], [("I", 900)]]))
        self.assertIs(plan["spelling"]["match"], True)

    def test_word_count_mismatch_is_rejected(self):
        with self.assertRaisesRegex(PlanError, "jumlah kata"):
            parse_reply(reply([[("H", 600), ("A", 600)]], corrected="halo semua"))

    def test_valid_plan_is_normalized(self):
        plan = parse_reply("```json\n" + reply([[("H", 600), ("A", 600)], [("I", 900)]]) + "\n```")
        self.assertEqual([w["text"] for w in plan["words"]], ["HA", "I"])
        self.assertEqual([w["pause_ms"] for w in plan["words"]], [400, 0])  # kata terakhir tanpa jeda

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
            reply([[("H", 600)], [("I", 600)]], pause=-1),
            reply([[("H", 600)], [("I", 600)]], pause=[None, 0]),  # jeda kata non-terakhir hilang
            reply([[("A", 600)] * 61]),
            json.dumps({"action": "generate_video", "response": "x", "words": [{"letters": [{"letter": "A", "hold_ms": 600}]}],
                        "transition_ms": 450}),  # 'corrected' hilang
        ]
        for raw in bad:
            with self.subTest(raw=raw[:60]), self.assertRaises(PlanError):
                parse_reply(raw)

    def test_word_limit(self):
        word = [("A", 600)]
        self.assertEqual(len(parse_reply(reply([word] * 10))["words"]), 10)
        with self.assertRaisesRegex(PlanError, "maksimal 10"):
            parse_reply(reply([word] * 11))

    def test_out_of_scope_uses_fixed_refusal(self):
        plan = parse_reply(json.dumps({"action": "out_of_scope", "response": "Ibu kota Prancis adalah Paris"}))
        self.assertEqual(plan, {"action": "out_of_scope", "response": OUT_OF_SCOPE_REPLY})
        self.assertEqual(parse_reply('{"action": "out_of_scope"}'), plan)  # response tidak wajib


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

    def test_each_word_gap_follows_its_own_pause(self):
        plan = parse_reply(reply([[("A", 600)], [("B", 600)], [("C", 600)]], pause=[200, 1000, 0]))
        _, _, meta = keypoints.build_frames_from_plan(plan)
        self.assertEqual([m["hold_frames"] for m in meta], [18 + 6, 18 + 30, 18])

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

    def test_user_rejection_drops_current_variant_and_mirrored_photos_are_skipped(self):
        learn_mod = __import__("importlib").import_module(config.LEARN_MODULE)
        bundle = {"letters": {"I": {"variants": [
            {"source": "front", "hands": [hand(True, "Right")]},
            {"source": "side", "hands": [hand(False, "Right")]},
        ]}}}
        with tempfile.TemporaryDirectory() as tmp:
            mem, photos = Path(tmp) / "learned.json", Path(tmp) / "img"
            (photos / "train" / "I").mkdir(parents=True)
            (photos / "train" / "I" / "flip001.jpg").write_bytes(b"")  # cermin: tidak boleh dicoba
            [r] = learn_mod.learn(["I"], bundle, mem, photos, reject_current=True)
            saved = learn_mod.load_memory(mem)
        self.assertEqual(r["rejected"], "front")
        self.assertEqual(r["tried"], 0)
        self.assertEqual(saved["rejected"], {"I": ["front"]})
        left = learn_mod.apply_memory(bundle, saved)["letters"]["I"]["variants"]
        self.assertEqual([v["source"] for v in left], ["side"])


def fake_post(calls, exc=None):
    async def post(self, url, **kw):
        calls.append({"url": url, "json": kw.get("json")})
        if exc:
            raise exc
        return httpx.Response(200, json={"choices": [{"message": {"content": "{}"}}]}, request=httpx.Request("POST", url))
    return post


class BaseUrlTest(unittest.IsolatedAsyncioTestCase):
    async def _host_for(self, research):
        calls = []
        post = fake_post(calls, exc=RuntimeError("stop"))
        with mock.patch.object(config, "RESEARCH_MODE", research, create=True), \
                mock.patch("httpx.AsyncClient.post", post), self.assertRaises(RuntimeError):
            await chat.ask_llm("halo", "sk-proj-x", "openai", "http://169.254.169.254/x")
        return calls[0]["url"]

    async def test_public_mode_ignores_base_url(self):
        self.assertIn("api.openai.com", await self._host_for(False))

    async def test_research_mode_uses_base_url(self):
        self.assertIn("169.254.169.254", await self._host_for(True))


class RoutesTest(unittest.IsolatedAsyncioTestCase):
    def client(self):
        from fastapi.testclient import TestClient
        from app import app
        return TestClient(app)

    def test_chat_without_key_is_rejected_before_saving(self):
        from api import routes
        handle = mock.AsyncMock()
        with mock.patch.object(routes, "handle_message", handle):
            for body in ({"message": "halo"}, {"message": "halo", "api_key": "  "}):
                resp = self.client().post("/api/chat", json=body, headers={"X-Isyara-Client": A})
                self.assertEqual(resp.status_code, 400)
                self.assertIn("API key belum diisi", resp.json()["detail"])
        handle.assert_not_awaited()

    def test_message_word_limit(self):
        from api import routes
        handle = mock.AsyncMock(return_value={"conversation_id": "x", "messages": []})
        with mock.patch.object(routes, "handle_message", handle):
            send = lambda n: self.client().post(  # noqa: E731
                "/api/chat", json={"message": "kata " * n, "api_key": "k"}, headers={"X-Isyara-Client": A})
            self.assertEqual(send(50).status_code, 200)
            resp = send(51)
        self.assertEqual(resp.status_code, 422)
        self.assertEqual(resp.json()["detail"][0]["msg"], "Pesan maksimal 50 kata, sekarang 51 kata")
        self.assertEqual(handle.await_count, 1)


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

    async def test_render_3d_uses_software_gl_only_on_linux(self):
        for platform, gl in (("linux", "--gl=swangle"), ("win32", "--gl=angle")):
            render = mock.AsyncMock()
            with mock.patch.object(exporter.sys, "platform", platform), mock.patch.object(exporter, "_remotion", render):
                await exporter.render_3d([], "uid")
            self.assertIn(gl, render.call_args.args)


class OwnershipTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dirs = mock.patch.object(config, "CONVERSATIONS_DIR", Path(self.tmp.name))
        self.dirs.start()

    def tearDown(self):
        self.dirs.stop()
        self.tmp.cleanup()

    def new(self, client, title="hai"):
        return conversations.append(None, title, [conversations.message("user", title)], client)

    def test_other_client_conversation_is_hidden(self):
        conv_id = self.new(A)
        self.assertIsNotNone(conversations.get(conv_id, A))
        self.assertIsNone(conversations.get(conv_id, B))
        self.assertEqual(conversations.list_all(B), [])
        # Menulis ke id milik orang lain membuat percakapan baru, bukan menimpa.
        other = conversations.append(conv_id, "x", [conversations.message("user", "x")], B)
        self.assertNotEqual(other, conv_id)
        self.assertEqual(len(conversations.get(conv_id, A)["messages"]), 1)

    def test_delete_only_own_conversation(self):
        from fastapi.testclient import TestClient
        from app import app
        conv_id, kept = self.new(A), self.new(A)
        remove = lambda cid, who: TestClient(app).delete(  # noqa: E731
            f"/api/conversations/{cid}", headers={"X-Isyara-Client": who}).status_code
        self.assertEqual(remove(conv_id, B), 404)
        self.assertIsNotNone(conversations.get(conv_id, A))
        self.assertEqual(remove(conv_id, A), 200)
        self.assertEqual([c["id"] for c in conversations.list_all(A)], [kept])
        self.assertEqual(remove(conv_id, A), 404)
        self.assertEqual(remove("bukan-id", A), 404)

    def test_twenty_one_sessions_keep_newest_twenty(self):
        with mock.patch.object(conversations, "now", return_value="2026-12-10T00:00:00"):
            first = self.new(A, "pertama")
        for i in range(20):
            with mock.patch.object(conversations, "now", return_value=f"2026-12-11T00:00:{i:02d}"):
                self.new(A, f"s{i}")
        self.assertEqual(len(conversations.list_all(A)), 20)
        self.assertIsNone(conversations.get(first, A))

    def test_reads_wait_for_writer_lock(self):
        # Windows: os.replace gagal kalau file sedang dibuka pembaca lain, jadi pembaca ikut mengunci.
        import threading
        self.new(A)
        done = threading.Event()
        with conversations._lock:
            t = threading.Thread(target=lambda: (conversations.list_all(A), done.set()))
            t.start()
            self.assertFalse(done.wait(0.3))
        t.join(2)
        self.assertTrue(done.is_set())

    def test_legacy_conversation_without_client_is_hidden(self):
        legacy = Path(self.tmp.name) / ("c" * 32 + ".json")
        legacy.write_text(json.dumps({"id": "c" * 32, "title": "lama", "messages": []}))
        self.assertEqual(conversations.list_all(A), [])
        self.assertIsNone(conversations.get("c" * 32, A))
        self.assertTrue(legacy.exists())

    def test_bad_client_header_rejected(self):
        from fastapi.testclient import TestClient
        from app import app
        client = TestClient(app)
        self.assertEqual(client.get("/api/conversations", headers={"X-Isyara-Client": "../x"}).status_code, 400)
        self.assertIn(client.get("/api/conversations").status_code, (400, 422))
        self.assertEqual(list(Path(self.tmp.name).iterdir()), [])


class ContextTest(unittest.IsolatedAsyncioTestCase):
    @staticmethod
    def conv(n, size=80):
        msgs = [{"role": "user" if i % 2 == 0 else "assistant", "content": f"{i:02d}" + "x" * (size - 2)}
                for i in range(n)]
        return {"messages": msgs}

    @staticmethod
    def tokens(history):
        return sum(len(m["content"]) // 4 for m in history)

    def test_summary_reply_in_code_fence_is_parsed(self):
        # Penyedia API sering membungkus JSON dengan pagar ```json.
        self.assertEqual(assistant.parse_summary('```json\n{"summary": "RINGKAS"}\n```'), "RINGKAS")
        with self.assertRaises(ValueError):
            assistant.parse_summary('{"summary": ""}')

    def test_history_skips_notices_and_marks_videos(self):
        out = context.as_history([
            {"role": "user", "content": "halo"},
            {"role": "assistant", "content": "Baik.", "video": {"word": "HALO"}},
            {"role": "notice", "content": "err"},
        ])
        self.assertEqual(out, [
            {"role": "user", "content": "halo"},
            {"role": "assistant", "content": "Baik.\n[video dibuat: HALO]"},
        ])

    def test_failed_exchange_is_dropped_whole(self):
        # Pesan pengguna yang dibalas error tidak boleh tersisa: LLM akan menjawabnya lagi.
        out = context.as_history([
            {"role": "user", "content": "buatkan video halo"},
            {"role": "notice", "content": "Balasan LLM tidak sesuai format"},
            {"role": "user", "content": "apa itu BISINDO?"},
            {"role": "assistant", "content": "Bahasa isyarat."},
        ])
        self.assertEqual([m["content"] for m in out], ["apa itu BISINDO?", "Bahasa isyarat."])

    async def test_short_conversation_sent_whole(self):
        summarize = mock.AsyncMock()
        history, info = await context.build(self.conv(4, 20), "x", 1000, summarize)
        summarize.assert_not_awaited()
        self.assertEqual(len(history), 4)
        self.assertEqual(info, {})

    async def test_current_user_message_not_duplicated(self):
        conv = {"messages": [{"role": "user", "content": "lama"}, {"role": "user", "content": "baru"}]}
        history, _ = await context.build(conv, "baru", 1000, mock.AsyncMock())
        self.assertEqual(history, [{"role": "user", "content": "lama"}])

    async def test_long_conversation_is_summarized(self):
        summarize = mock.AsyncMock(return_value="RINGKAS")
        history, info = await context.build(self.conv(10), "x", 100, summarize)
        summarize.assert_awaited_once()
        self.assertIn("RINGKAS", history[0]["content"])
        self.assertEqual(history[0]["role"], "system")
        self.assertGreater(info["summary_upto"], 0)
        self.assertLessEqual(self.tokens(history), 100)
        self.assertEqual(history[-1]["content"][:2], "09")  # pesan terbaru tetap utuh

    async def test_existing_summary_is_reused(self):
        conv = self.conv(4, 20) | {"summary": "LAMA", "summary_upto": 2}
        history, _ = await context.build(conv, "x", 1000, mock.AsyncMock())
        self.assertIn("LAMA", history[0]["content"])
        self.assertEqual([m["content"][:2] for m in history[1:]], ["02", "03"])

    async def test_summary_failure_is_logged_and_reply_continues(self):
        history, info = await context.build(self.conv(10), "x", 100, mock.AsyncMock(side_effect=RuntimeError("x")))
        self.assertEqual(info, {"summary_error": "x"})
        self.assertTrue(history)
        self.assertLessEqual(self.tokens(history), 100)

    async def test_current_message_always_sent(self):
        self.assertEqual(await context.build(self.conv(4), "y" * 400, 10, mock.AsyncMock()), ([], {}))

    async def test_ask_llm_sends_history(self):
        calls = []
        with mock.patch("httpx.AsyncClient.post", fake_post(calls)):
            await chat.ask_llm("x", "k", history=[{"role": "user", "content": "a"}])
        msgs = calls[0]["json"]["messages"]
        self.assertEqual(msgs[1], {"role": "user", "content": "a"})
        self.assertEqual(msgs[-1], {"role": "user", "content": "x"})


class AdminServiceTest(unittest.TestCase):
    PW = "rahasia-panjang-1"

    def setUp(self):
        from services import admin
        self.admin = admin
        self.tmp = tempfile.TemporaryDirectory()
        self.dirs = mock.patch.object(config, "ADMIN_DIR", Path(self.tmp.name) / "admin", create=True)
        self.dirs.start()
        admin._failures.clear()

    def tearDown(self):
        self.dirs.stop()
        self.tmp.cleanup()

    def owner_and_admin(self):
        self.admin.create_owner("pemilik", self.PW)
        self.admin.create_admin("pemilik", "rekan", self.PW)

    def test_owner_login_and_session(self):
        self.admin.create_owner("pemilik", self.PW)
        token = self.admin.login("pemilik", self.PW)
        self.assertEqual(self.admin.session_user(token), {"username": "pemilik", "role": "owner"})
        self.admin.logout(token)
        self.assertIsNone(self.admin.session_user(token))
        self.assertIsNone(self.admin.session_user(None))
        with self.assertRaises(self.admin.AdminError):
            self.admin.create_owner("kedua", self.PW)  # owner hanya satu, dari CLI

    def test_owner_creates_admin_account(self):
        self.owner_and_admin()
        self.assertEqual([(u["username"], u["role"]) for u in self.admin.list_users()],
                         [("pemilik", "owner"), ("rekan", "admin")])
        self.assertEqual(self.admin.session_user(self.admin.login("rekan", self.PW))["role"], "admin")
        for user, pw in (("rekan", self.PW), ("baru", "pendek"), ("Bad Name", self.PW)):
            with self.subTest(user=user), self.assertRaises(self.admin.AdminError):
                self.admin.create_admin("pemilik", user, pw)

    def test_owner_cannot_be_removed(self):
        self.owner_and_admin()
        with self.assertRaises(self.admin.AdminError):
            self.admin.remove_user("pemilik", "pemilik")
        self.assertIn("pemilik", [u["username"] for u in self.admin.list_users()])

    def test_removed_admin_session_dies(self):
        self.owner_and_admin()
        token = self.admin.login("rekan", self.PW)
        self.assertEqual(self.admin.session_user(token)["role"], "admin")
        self.admin.remove_user("pemilik", "rekan")
        self.assertIsNone(self.admin.session_user(token))

    def test_login_throttled(self):
        self.admin.create_owner("pemilik", self.PW)
        for _ in range(5):
            with self.assertRaises(self.admin.AdminError):
                self.admin.login("pemilik", "salah-salah-salah")
        with self.assertRaises(self.admin.AdminError) as ctx:
            self.admin.login("pemilik", self.PW)
        self.assertTrue(getattr(ctx.exception, "throttled", False))

    def test_secrets_not_stored_in_plaintext(self):
        self.owner_and_admin()
        session = self.admin.login("pemilik", self.PW)
        blob = "".join(p.read_text(encoding="utf-8") for p in config.ADMIN_DIR.iterdir())
        for secret in (self.PW, session):
            self.assertNotIn(secret, blob)

    def test_short_password_and_bad_username_rejected(self):
        for user, pw in (("pemilik", "pendek"), ("Bad Name!", self.PW), ("ab", self.PW)):
            with self.subTest(user=user), self.assertRaises(self.admin.AdminError):
                self.admin.create_owner(user, pw)

    def test_reads_wait_for_writer_lock(self):
        # Windows: os.replace gagal kalau file sedang dibuka pembaca lain.
        import threading
        self.admin.create_owner("pemilik", self.PW)
        done = threading.Event()
        with self.admin._lock:
            t = threading.Thread(target=lambda: (self.admin.list_users(), done.set()))
            t.start()
            self.assertFalse(done.wait(0.3))
        t.join(2)
        self.assertTrue(done.is_set())

    def test_parallel_logins_cannot_bypass_throttle(self):
        import threading, time as _time
        self.admin.create_owner("pemilik", self.PW)
        real = self.admin._hash_password
        def slow(pw, salt):
            _time.sleep(0.05)
            return real(pw, salt)
        results = []
        def attempt():
            try:
                self.admin.login("pemilik", "salah-salah-salah")
            except self.admin.AdminError as exc:
                results.append(exc.throttled)
        with mock.patch.object(self.admin, "_hash_password", slow):
            threads = [threading.Thread(target=attempt) for _ in range(12)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
        self.assertEqual(results.count(False), 5)  # hanya 5 tebakan sungguhan

    def test_unknown_user_still_hashes(self):
        # Waktu respons sama untuk username ada atau tidak (tidak bisa ditebak lewat timing).
        with mock.patch.object(self.admin, "_hash_password", wraps=self.admin._hash_password) as h:
            with self.assertRaises(self.admin.AdminError):
                self.admin.login("tidakada", "salah-salah-salah")
        self.assertEqual(h.call_count, 1)

    def test_junk_usernames_do_not_grow_state(self):
        self.admin.create_owner("pemilik", self.PW)
        for i in range(30):
            with self.assertRaises(self.admin.AdminError):
                self.admin.login(f"acak{i}", "salah-salah-salah")
        self.assertNotIn("login_failed", [e["action"] for e in self.admin.read_audit()])
        with mock.patch.object(self.admin.time, "monotonic", return_value=self.admin.time.monotonic() + 3600):
            with self.assertRaises(self.admin.AdminError):
                self.admin.login("acak-baru", "salah-salah-salah")
        self.assertEqual(list(self.admin._failures), ["acak-baru"])  # yang kedaluwarsa dibuang

    def test_audit_records_actions(self):
        self.owner_and_admin()
        self.admin.remove_user("pemilik", "rekan")
        actions = [e["action"] for e in self.admin.read_audit()]
        self.assertEqual(actions[0], "remove_user")  # terbaru di depan
        for a in ("create_owner", "create_admin"):
            self.assertIn(a, actions)


class AdminApiTest(unittest.TestCase):
    PW = "rahasia-panjang-1"

    def setUp(self):
        from fastapi.testclient import TestClient
        from app import app
        from services import admin
        self.admin = admin
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.dirs = mock.patch.multiple(config, ADMIN_DIR=root / "admin", CONVERSATIONS_DIR=root)
        self.dirs.start()
        admin._failures.clear()
        admin.create_owner("pemilik", self.PW)
        self.app = app
        self.client = TestClient(app)

    def tearDown(self):
        self.dirs.stop()
        self.tmp.cleanup()

    def login(self, client, user="pemilik"):
        return client.post("/api/admin/login", json={"username": user, "password": self.PW})

    def make_admin(self):
        from fastapi.testclient import TestClient
        self.login(self.client)
        self.assertEqual(self.client.post("/api/admin/users", json={"username": "rekan", "password": self.PW}).status_code, 200)
        other = TestClient(self.app)
        self.assertEqual(self.login(other, "rekan").status_code, 200)
        return other

    def test_login_sets_httponly_cookie(self):
        resp = self.login(self.client)
        self.assertEqual(resp.json(), {"username": "pemilik", "role": "owner"})
        cookie = resp.headers["set-cookie"].lower()
        self.assertIn("isyara_admin=", cookie)
        self.assertIn("httponly", cookie)
        self.assertIn("samesite=strict", cookie)
        self.assertEqual(self.client.get("/api/admin/me").json()["permissions"],
                         sorted(self.admin.ROLES["owner"]))

    def test_wrong_password_401(self):
        resp = self.client.post("/api/admin/login", json={"username": "pemilik", "password": "salah-salah-1"})
        self.assertEqual(resp.status_code, 401)

    def test_anonymous_gets_401(self):
        for path in ("/api/admin/me", "/api/admin/users", "/api/admin/conversations", "/api/admin/audit"):
            self.assertEqual(self.client.get(path).status_code, 401, path)

    def test_admin_cannot_manage_admins(self):
        other = self.make_admin()
        self.assertEqual(other.get("/api/admin/conversations").status_code, 200)
        for method, path in (("get", "/api/admin/users"), ("post", "/api/admin/users"),
                             ("get", "/api/admin/audit"),
                             ("delete", "/api/admin/users/pemilik")):
            self.assertEqual(getattr(other, method)(path).status_code, 403, path)

    def test_full_admin_flow(self):
        other = self.make_admin()
        self.assertEqual(other.get("/api/admin/me").json()["role"], "admin")
        self.assertEqual(self.client.delete("/api/admin/users/rekan").status_code, 200)
        self.assertEqual(other.get("/api/admin/me").status_code, 401)
        self.assertEqual(self.client.delete("/api/admin/users/pemilik").status_code, 400)

    def test_duplicate_admin_400(self):
        self.login(self.client)
        resp = self.client.post("/api/admin/users", json={"username": "pemilik", "password": self.PW})
        self.assertEqual(resp.status_code, 400)

    @unittest.skipUnless((config.FRONTEND_DIR / "dist" / "index.html").exists(), "frontend belum di-build")
    def test_admin_pages_served(self):
        for path in ("/admin", "/superadmin"):
            resp = self.client.get(path)
            self.assertEqual(resp.status_code, 200, path)
            self.assertIn('id="root"', resp.text)

    def test_admin_sees_legacy_conversation(self):
        legacy = {"id": "c" * 32, "title": "lama", "messages": [{"role": "user", "content": "hai"}]}
        (Path(self.tmp.name) / ("c" * 32 + ".json")).write_text(json.dumps(legacy))
        self.login(self.client)
        listed = self.client.get("/api/admin/conversations").json()
        self.assertEqual([(c["id"], c["client_id"]) for c in listed], [("c" * 32, None)])
        self.assertEqual(self.client.get(f"/api/admin/conversations/{'c' * 32}").json()["title"], "lama")
        self.assertEqual(self.client.get(f"/api/admin/conversations/{'d' * 32}").status_code, 404)
        self.assertEqual(self.admin.read_audit()[0]["action"], "view_conversation")

    def test_logout_clears_session(self):
        self.login(self.client)
        self.assertEqual(self.client.post("/api/admin/logout").status_code, 200)
        self.assertEqual(self.client.get("/api/admin/me").status_code, 401)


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
            return await assistant.handle_message(conv_id, "buatkan video hai", "k", "openai", "", "", A)

    async def test_invalid_plan_is_reported_and_logged_without_render(self):
        render = mock.AsyncMock()
        with mock.patch.object(assistant, "render_3d", render):
            out = await self.run_message(reply([[("1", 600)]]))
        render.assert_not_called()
        msg = out["messages"][1]
        self.assertEqual(msg["role"], "notice")
        self.assertEqual(msg["log"]["status"], "invalid_plan")
        self.assertIn('"1"', msg["log"]["raw_llm"])

    async def test_out_of_scope_reply_is_fixed_text(self):
        out = await self.run_message(json.dumps({"action": "out_of_scope", "response": "Paris"}))
        msg = out["messages"][1]
        self.assertEqual((msg["role"], msg["content"], msg["log"]["status"]), ("assistant", OUT_OF_SCOPE_REPLY, "ok"))

    async def test_weak_letter_is_relearned_before_render(self):
        async def fake_render(frames, uid):
            return Path(self.tmp.name) / f"{uid}.mp4"

        async def fake_learn(letters, log, reject_current=False):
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

    def test_photo_landmarks_and_transitions(self):
        letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
        clean, frames, meta = keypoints.build_frames_from_text(letters, 1, 5)
        self.assertEqual(clean, letters)
        self.assertEqual(len(frames), 26 + 25 * 5)
        self.assertEqual(keypoints.TWO_HAND_LETTERS, set("ABDEFGHKMNPQSTWXY"))
        bundle = keypoints.get_bundle()
        for frame in frames:
            letter = frame["letter"]
            variant = next(v for v in bundle["letters"][letter]["variants"]
                           if v["source"] == frame["photo"])
            self.assertEqual(frame["photo"], meta[letters.index(letter)]["source"])
            expected = 2 if letter in keypoints.TWO_HAND_LETTERS else 1
            self.assertEqual(sum(frame[k] is not None for k in ("right_hand", "left_hand")), expected)
            for hand in variant["hands"]:
                key = hand["handedness"].lower() + "_hand"
                if frame[key] is not None:
                    self.assertEqual(frame[key], keypoints._interp._valid_hand(hand["keypoints"]).tolist())
        self.assertEqual(frames[3]["release"], 1)

    async def test_edit_video_preserves_later_messages_and_rolls_back_on_failure(self):
        user = conversations.message("user", "buat video hai")
        video = conversations.message("assistant", "hai", video={"word": "HAI"})
        later = [conversations.message("user", "terima kasih"), conversations.message("assistant", "ya")]
        cid = conversations.append(None, user["content"], [user, video] + later, A)
        conversations.set_summary(cid, "hai", 2)

        async def edit(client):
            return await assistant.handle_message(cid, "buat video aku", "k", "openai", "", "",
                                                  client, user["id"], video["id"])

        with self.assertRaises(conversations.EditConflict):
            await edit(B)
        plan = reply([[("A", 600), ("K", 600), ("U", 600)]])
        with mock.patch.object(assistant, "ask_llm", new=mock.AsyncMock(return_value=(plan, "openai", "m"))) as llm:
            with mock.patch.object(assistant, "render_3d", side_effect=RuntimeError("gagal")):
                self.assertIn("error", await edit(A))
                self.assertEqual(conversations.get(cid, A)["messages"], [user, video] + later)
            with mock.patch.object(assistant, "render_3d", new=mock.AsyncMock(return_value=Path(self.tmp.name) / "aku.mp4")) as render:
                await edit(A)
                self.assertEqual(llm.await_args.args[0], "buat video aku")
                self.assertEqual(llm.await_args.kwargs["history"], [])
                self.assertEqual({f["letter"] for f in render.await_args.args[0]}, set("AKU"))
        conv = conversations.get(cid, A)
        self.assertNotIn("summary", conv)
        self.assertEqual(conv["title"], "buat video aku")
        self.assertEqual(conv["messages"][2:], later)
        self.assertEqual(conv["messages"][0]["id"], user["id"])
        self.assertIn("edited_at", conv["messages"][0])
        self.assertEqual(conv["messages"][1]["video"]["word"], "AKU")
        with self.assertRaises(conversations.EditConflict):
            await edit(A)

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

        conv = conversations.get(out["conversation_id"], A)
        self.assertEqual(again["conversation_id"], out["conversation_id"])
        self.assertEqual([m["role"] for m in conv["messages"]], ["user", "assistant", "user", "assistant"])
        self.assertEqual(conversations.list_all(A)[0]["id"], out["conversation_id"])
        self.assertIsNone(conversations.get("../../etc"))


if __name__ == "__main__":
    unittest.main()
