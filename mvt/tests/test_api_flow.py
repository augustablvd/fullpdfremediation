import random
import re
import uuid

from liftlab import ai


def _setup_experiment(client, exp_type="ab"):
    site = client.post("/api/sites", json={"name": "Acme", "domains": ["https://www.acme.test/"]}).json()
    assert site["domains"] == ["acme.test"]
    exp = client.post(f"/api/sites/{site['id']}/experiments", json={
        "name": "Hero test", "type": exp_type, "hypothesis": "Clearer CTA lifts signups",
        "url_rules": [{"type": "contains", "value": "acme.test/"}]}).json()
    return site, exp


def test_end_to_end(client):
    site, exp = _setup_experiment(client)
    assert [v["key"] for v in exp["variations"]] == ["control", "b"]
    b = exp["variations"][1]
    client.patch(f"/api/variations/{b['id']}", json={"css": ".hero{color:red}", "changes": [
        {"selector": "h1", "action": "text", "value": "New headline"}]})

    # Cannot launch without goals
    r = client.post(f"/api/experiments/{exp['id']}/start")
    assert r.status_code == 400 and "goal" in r.json()["detail"].lower()

    # Multiple click goals at once (e.g. from element picker)
    goals = client.post(f"/api/experiments/{exp['id']}/goals/bulk-click", json={"elements": [
        {"selector": "#signup", "text": "Sign up"}, {"selector": ".nav a.pricing", "text": "Pricing"}]}).json()
    assert len(goals) == 2 and goals[0]["is_primary"]
    rev = client.post(f"/api/experiments/{exp['id']}/goals", json={
        "name": "Revenue", "type": "revenue", "event_name": "purchase"}).json()

    started = client.post(f"/api/experiments/{exp['id']}/start").json()
    assert started["status"] == "running" and started["warning"]  # site not active yet

    # Inactive site ships no experiments: the client's normal site is the control.
    js = client.get(f"/s/{site['site_key']}.js").text
    assert '"experiments":[]' in js

    client.post(f"/api/sites/{site['id']}/activate", json={"active": True})
    js = client.get(f"/s/{site['site_key']}.js").text
    assert "Hero test" in js and "/*__LIFTLAB_CONFIG__*/" not in js

    # Simulate traffic: variation B converts better.
    random.seed(1)
    headers = {"Origin": "https://www.acme.test", "User-Agent": "Mozilla/5.0 Chrome/120"}
    ctrl_id, b_id = exp["variations"][0]["id"], b["id"]
    from liftlab.bucketing import choose_variation
    for i in range(3000):
        vid = uuid.UUID(int=random.getrandbits(128)).hex
        idx = choose_variation(vid, exp["id"], [50, 50])
        var_id = [ctrl_id, b_id][idx]
        events = [{"type": "exposure", "e": exp["id"], "v": var_id},
                  {"type": "click", "sel": "#signup", "text": "Sign up", "x": 0.5, "y": 300,
                   "exps": {str(exp["id"]): var_id}}]
        p = 0.10 if idx == 0 else 0.16
        if random.random() < p:
            events.append({"type": "goal", "e": exp["id"], "g": goals[0]["id"]})
            events.append({"type": "goal", "e": exp["id"], "g": rev["id"], "value": 50.0})
        r = client.post(f"/t/{site['site_key']}", headers=headers, json={
            "vid": vid, "sid": "s" + vid[:10], "device": "desktop", "browser": "chrome", "isNew": True,
            "events": events})
        assert r.status_code == 204

    # A conversion without prior exposure is not attributed
    client.post(f"/t/{site['site_key']}", headers=headers, json={
        "vid": "neverexposed1", "events": [{"type": "goal", "e": exp["id"], "g": goals[0]["id"]}]})
    # Bots are dropped
    client.post(f"/t/{site['site_key']}", headers={**headers, "User-Agent": "Googlebot/2.1"}, json={
        "vid": "botvisitor01", "events": [{"type": "exposure", "e": exp["id"], "v": ctrl_id}]})

    res = client.get(f"/api/experiments/{exp['id']}/results").json()
    assert res["total_visitors"] == 3000
    primary = next(g for g in res["goals"] if g["goal_id"] == goals[0]["id"])
    ctrl, var = primary["variations"]
    assert ctrl["is_control"] and var["lift"] > 0.3
    assert var["significant"] and var["p_value"] < 0.01
    assert not res["srm"]["mismatch"]
    revenue = next(g for g in res["goals"] if g["goal_id"] == rev["id"])
    assert revenue["variations"][1]["revenue"]["p_value"] < 0.05
    # Too early to call (min runtime 7 days) -> trending winner
    assert res["recommendation"]["status"] == "trending_winner"
    assert res["timeseries"]["series"][0]["points"]
    assert {s["segment"] for s in res["segments"]["device"]} == {"desktop"}

    clicks = client.get(f"/api/experiments/{exp['id']}/clicks").json()
    assert clicks["variations"][0]["top_elements"][0]["selector"] == "#signup"

    # Raw data export
    csv_text = client.get(f"/api/export/events?site_id={site['id']}&type=goal&format=csv").text
    assert csv_text.splitlines()[0].startswith("id,ts,type")
    assert len(csv_text.splitlines()) > 300
    nd = client.get(f"/api/experiments/{exp['id']}/export/assignments?format=ndjson").text
    assert len(nd.strip().splitlines()) == 3000
    summary = client.get(f"/api/experiments/{exp['id']}/export/summary?format=csv").text
    assert "Revenue" in summary

    # API key access for programmatic pulls
    key = client.post("/api/keys", json={"name": "warehouse"}).json()["key"]
    client.cookies.clear()
    r = client.get(f"/api/experiments/{exp['id']}/export/conversions?format=json",
                   headers={"Authorization": f"Bearer {key}"})
    assert r.status_code == 200 and isinstance(r.json(), list)


def test_preview_link_and_force(client):
    site, exp = _setup_experiment(client)
    client.post(f"/api/sites/{site['id']}/activate", json={"active": True})
    link = client.post(f"/api/experiments/{exp['id']}/preview",
                       json={"variation_key": "b", "url": "https://acme.test/pricing"}).json()
    assert "ll_preview=" in link["url"]
    token = re.search(r"ll_preview=([^&#]+)", link["url"]).group(1)
    js = client.get(f"/s/{site['site_key']}.js?preview={token}").text
    assert '"preview":{"experimentId":%d,"variationKey":"b"}' % exp["id"] in js  # draft visible in preview
    assert "expired" in client.get(f"/s/{site['site_key']}.js?preview=bogus.b.1.x").text


def test_mvt_full_factorial(client):
    site, exp = _setup_experiment(client, "mvt")
    assert len(exp["variations"]) == 4
    r = client.put(f"/api/experiments/{exp['id']}/factors", json={"factors": [
        {"name": "Headline", "levels": [{"name": "Original"}, {"name": "Benefit", "css": "h1{color:blue}"},
                                        {"name": "Urgency"}]},
        {"name": "CTA", "levels": [{"name": "Original"}, {"name": "Green", "css": ".cta{background:green}"}]},
    ]}).json()
    assert len(r["variations"]) == 6
    ctrl = [v for v in r["variations"] if v["is_control"]]
    assert len(ctrl) == 1 and ctrl[0]["factor_levels"] == [0, 0]
    combo = next(v for v in r["variations"] if v["factor_levels"] == [1, 1])
    assert "h1{color:blue}" in combo["css"] and ".cta{background:green}" in combo["css"]
    res = client.get(f"/api/experiments/{exp['id']}/results").json()
    assert res["recommendation"]["status"] == "no_goal"


def test_ai_generation_requires_approval(client, monkeypatch):
    site, exp = _setup_experiment(client)
    fake = {"summary": "Bigger CTA", "css": ".ll-v .cta{font-size:20px}", "js": "document.documentElement.classList.add('ll-v');",
            "changes": [{"selector": "h1", "action": "text", "name": "", "value": "Ship faster"}],
            "selectors_used": ["h1", ".cta"], "suggested_goals": [], "qa_checklist": ["Check mobile"], "risks": []}
    captured = {}

    def fake_design(**kwargs):
        captured.update(kwargs)
        return fake
    monkeypatch.setattr(ai, "design_to_code", fake_design)
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 100
    r = client.post(f"/api/experiments/{exp['id']}/ai/generate",
                    data={"instructions": "Make the CTA bigger", "page_html": "<h1>Hi</h1><a class='cta'>Go</a>"},
                    files={"images": ("design.png", png, "image/png")})
    assert r.status_code == 200, r.text
    var = r.json()["variation"]
    assert var["ai_generated"] and not var["approved"]
    assert captured["images"][0][0] == "image/png" and "<h1>Hi</h1>" in captured["page_html"]

    client.post(f"/api/experiments/{exp['id']}/goals", json={"name": "CTA", "type": "click", "selector": ".cta"})
    r = client.post(f"/api/experiments/{exp['id']}/start")
    assert r.status_code == 400 and "approve" in r.json()["detail"].lower()
    client.post(f"/api/variations/{var['id']}/approve")
    assert client.post(f"/api/experiments/{exp['id']}/start").status_code == 200


def test_case_study(client, monkeypatch):
    site, exp = _setup_experiment(client)
    g = client.post(f"/api/experiments/{exp['id']}/goals", json={"name": "Signup", "type": "click", "selector": "#s"}).json()
    client.post(f"/api/experiments/{exp['id']}/start")
    client.post(f"/api/sites/{site['id']}/activate", json={"active": True})
    assert client.post(f"/api/experiments/{exp['id']}/case-study").status_code == 400
    from liftlab.api.public import ingest
    from liftlab.db import SessionLocal
    from liftlab.models import Site
    with SessionLocal() as db:
        s = db.get(Site, site["id"])
        for i in range(200):
            v = exp["variations"][i % 2]["id"]
            ev = [{"type": "exposure", "e": exp["id"], "v": v}]
            if i % 5 == 0:
                ev.append({"type": "goal", "e": exp["id"], "g": g["id"]})
            ingest(db, s, {"vid": f"visitor{i:04d}", "events": ev})
    seen = {}
    monkeypatch.setattr(ai, "case_study", lambda payload: seen.setdefault("p", payload) and "# Case study\n\nResult.")
    r = client.post(f"/api/experiments/{exp['id']}/case-study").json()
    assert r["markdown"].startswith("# Case study")
    assert seen["p"]["results"]["total_visitors"] == 200
    assert "js" not in seen["p"]["experiment"]["variations"][0]
    assert len(client.get(f"/api/experiments/{exp['id']}/case-studies").json()) == 1


def test_auth_and_csrf(client):
    r = client.post("/api/sites", json={"name": "x"}, headers={"X-LiftLab": ""})
    assert r.status_code == 403
    client.cookies.clear()
    assert client.get("/api/sites").status_code == 401


def test_calculators(client):
    plan = client.post("/api/tools/sample-size", json={"baseline_rate": 0.03, "mde": 0.15, "daily_visitors": 4000,
                                                       "variations": 3}).json()
    assert plan["per_variant"] > 0 and plan["comparisons"] == 2 and len(plan["mde_by_duration"]) == 4
    sig = client.post("/api/tools/significance", json={"control_visitors": 10000, "control_conversions": 300,
                                                       "variant_visitors": 10000, "variant_conversions": 360}).json()
    assert 0 < sig["p_value"] < 0.05 and sig["significant"]
