"""Faz G: time weighting of video chunks (pure functions)."""

from knot_rag import video_time as vt

S = vt.VideoTimeSettings(enabled=True)  # behind 180 s, ahead 20 s, boost .12, decay 120 s


def loc(a, b):
    return {"kind": "video", "start_ms": a * 1000, "end_ms": b * 1000}


def test_defaults_are_off_and_documented_values():
    d = vt.VideoTimeSettings.from_env({})
    assert d.enabled is False
    assert (d.behind_s, d.ahead_s, d.boost, d.decay_s, d.extra_candidates, d.moment_radius_s) == (180, 20, 0.12, 120, 5, 60)


def test_env_parsing_ignores_garbage():
    s = vt.VideoTimeSettings.from_env({"VIDEO_TIME_WEIGHT": "on", "VIDEO_TIME_BOOST": "abc", "VIDEO_TIME_DECAY_S": "-5"})
    assert s.enabled and s.boost == 0.12 and s.decay_s == 120


def test_window_is_180_back_20_ahead():
    assert vt.window_ms(S, 600_000) == (420_000, 620_000)
    assert vt.window_ms(S, 30_000) == (0, 50_000)  # never negative


def test_range_intersection_inside_window_gets_full_boost():
    now = 600_000
    assert vt.time_bonus(S, loc(500, 520), now) == 0.12
    assert vt.time_bonus(S, loc(415, 425), now) == 0.12  # touches the left edge (420 s)
    assert vt.time_bonus(S, loc(615, 700), now) == 0.12  # starts before the right edge (620 s)


def test_linear_decay_outside_window():
    now = 600_000
    # chunk ends 60 s before the window start (420 s): gap 60 s of 120 s -> half the boost
    assert abs(vt.time_bonus(S, loc(300, 360), now) - 0.06) < 1e-9
    # chunk starts 30 s after the window end: gap 30 s -> 0.75 of boost
    assert abs(vt.time_bonus(S, loc(650, 700), now) - 0.09) < 1e-9
    assert vt.time_bonus(S, loc(0, 100), now) == 0.0          # gap 320 s >= decay
    assert vt.time_bonus(S, loc(740, 800), now) == 0.0        # gap 120 s -> exactly 0


def test_chunk_without_time_range_gets_nothing():
    assert vt.time_bonus(S, {"kind": "page", "page": 3}, 600_000) == 0.0


def test_moment_is_plus_minus_60_seconds():
    now = 300_000
    assert vt.in_moment(S, loc(240, 250), now)       # 50 s before
    assert vt.in_moment(S, loc(355, 400), now)       # starts 55 s after
    assert not vt.in_moment(S, loc(100, 200), now)
    assert not vt.in_moment(S, loc(361, 400), now)   # 61 s after
    assert not vt.in_moment(S, {"kind": "page", "page": 1}, now)


def test_boost_only_for_same_video():
    pool = {
        "a": {"material_id": "video_1", "location": loc(590, 600), "rank_score": 0.5},
        "b": {"material_id": "video_2", "location": loc(590, 600), "rank_score": 0.5},
        "c": {"material_id": "pdf_1", "location": {"kind": "page", "page": 4}, "rank_score": 0.5},
    }
    vt.apply_time_weight(pool, S, "video_1", 600_000)
    assert pool["a"]["time_boost"] == 0.12
    assert "time_boost" not in pool["b"] and "time_boost" not in pool["c"]
    assert all(e["rank_score"] == 0.5 for e in pool.values())  # rank_score untouched
    assert vt.sort_key(pool["a"]) == 0.62 and vt.sort_key(pool["b"]) == 0.5
