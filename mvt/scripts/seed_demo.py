"""Create a demo site with realistic experiments and simulated traffic.

    python scripts/seed_demo.py            # uses LIFTLAB_DATABASE_URL (default ./liftlab.db)
"""
import random
import sys
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from liftlab.api.experiments import _regenerate_mvt  # noqa: E402
from liftlab.bucketing import choose_variation  # noqa: E402
from liftlab.db import SessionLocal  # noqa: E402
from liftlab.main import init_db  # noqa: E402
from liftlab.models import Assignment, Conversion, Event, Experiment, Goal, Site, Variation, utcnow  # noqa: E402

rng = random.Random(42)


def simulate(db, exp, rates, days=16, per_day=900, revenue_goal=None):
    goals = list(exp.goals)
    vars_ = list(exp.variations)
    weights = [v.weight for v in vars_]
    start = utcnow() - timedelta(days=days)
    exp.started_at = start
    n = 0
    for d in range(days):
        for _ in range(int(per_day * rng.uniform(0.8, 1.2))):
            n += 1
            vid = f"{rng.getrandbits(64):016x}{n:08d}"
            idx = choose_variation(vid, exp.id, weights)
            v = vars_[idx]
            ts = start + timedelta(days=d, seconds=rng.randint(0, 86399))
            device = rng.choices(["desktop", "mobile", "tablet"], [55, 40, 5])[0]
            browser = rng.choices(["chrome", "safari", "firefox", "edge"], [60, 25, 8, 7])[0]
            db.add(Assignment(experiment_id=exp.id, variation_id=v.id, visitor_id=vid, first_seen=ts, device=device,
                              browser=browser, country="US", source=rng.choice(["google.com", "", "facebook.com"]),
                              is_new=rng.random() < 0.7))
            db.add(Event(site_id=exp.site_id, ts=ts, type="exposure", visitor_id=vid, experiment_id=exp.id,
                         variation_id=v.id, device=device, browser=browser, url="https://acme.example/"))
            for gi, g in enumerate(goals):
                base = rates[gi][idx] * (0.85 if device == "mobile" else 1.0)
                if rng.random() < base:
                    rev = round(rng.uniform(40, 160), 2) if g.type == "revenue" else 0.0
                    db.add(Conversion(experiment_id=exp.id, variation_id=v.id, goal_id=g.id, visitor_id=vid,
                                      first_at=ts + timedelta(minutes=rng.randint(1, 60)), count=1, revenue=rev))
                    if g.type == "click":
                        db.add(Event(site_id=exp.site_id, ts=ts, type="click", visitor_id=vid, selector=g.selector,
                                     element_text=g.name, x=rng.gauss(0.5, 0.05), y=rng.gauss(330, 20),
                                     props={"exps": {str(exp.id): v.id}}))
    db.flush()


DEMO_KEY = "demo"


def main(site_key: str = DEMO_KEY) -> str:
    init_db()
    with SessionLocal() as db:
        if db.query(Site).filter_by(site_key=site_key).first():
            print(f"Demo site already exists (key {site_key}) — skipping seed")
            return site_key
        # No domain lock, so the demo also works through a tunnel or on a temporary host.
        site = Site(name="Acme Analytics (demo)", site_key=site_key,
                    domains=[], active=True, settings={"clickTracking": True})
        db.add(site)
        db.flush()

        # 1) A/B/n test with clear winner
        ab = Experiment(site_id=site.id, name="Homepage hero: benefit-led headline", type="ab", status="running",
                        hypothesis="Because session recordings show visitors skim past a generic headline, a concrete "
                                   "benefit-led headline and a stronger CTA will increase sign-up clicks.",
                        url_rules=[{"type": "contains", "value": "/demo/", "include": True},
                                   {"type": "contains", "value": "pricing", "include": False}],
                        settings={"stats_engine": "sequential", "mde": 0.1})
        db.add(ab)
        db.flush()
        db.add_all([
            Variation(experiment_id=ab.id, key="control", name="Control (original)", is_control=True, weight=34),
            Variation(experiment_id=ab.id, key="b", name="B: Benefit headline", weight=33,
                      changes=[{"selector": "#headline", "action": "text", "name": "",
                                "value": "Find out why customers churn — in 5 minutes"}]),
            Variation(experiment_id=ab.id, key="c", name="C: Benefit + green CTA", weight=33,
                      css="#signup{background:#16a34a!important;font-size:18px;padding:16px 34px}",
                      changes=[{"selector": "#headline", "action": "text", "name": "",
                                "value": "Find out why customers churn — in 5 minutes"},
                               {"selector": "#signup", "action": "text", "name": "", "value": "Start free trial"}]),
        ])
        g1 = Goal(experiment_id=ab.id, name="Clicked sign-up CTA", type="click", selector="#signup", is_primary=True)
        g2 = Goal(experiment_id=ab.id, name="Clicked pricing", type="click", selector="nav a.pricing")
        g3 = Goal(experiment_id=ab.id, name="Purchase revenue", type="revenue", event_name="purchase")
        db.add_all([g1, g2, g3])
        db.flush()
        ab.primary_goal_id = g1.id
        db.refresh(ab)
        simulate(db, ab, rates=[[0.080, 0.088, 0.101], [0.05, 0.048, 0.047], [0.020, 0.021, 0.024]])

        # 2) MVT
        mvt = Experiment(site_id=site.id, name="Pricing page MVT: headline × CTA × social proof", type="mvt",
                         status="running", hypothesis="Testing three page elements together reveals which drives "
                                                      "plan selection and whether they interact.",
                         url_rules=[{"type": "contains", "value": "/pricing", "include": True}],
                         factors=[
                             {"name": "Headline", "levels": [{"name": "Original"}, {"name": "Value-led",
                                                                                     "js": "ll.waitFor('h1', e => e.textContent = 'Plans that pay for themselves');"}]},
                             {"name": "CTA", "levels": [{"name": "Original"}, {"name": "Orange",
                                                                                "css": ".cta{background:#ea580c!important}"}]},
                             {"name": "Social proof", "levels": [{"name": "None"}, {"name": "Logos bar",
                                                                                     "js": "ll.waitFor('.hero', e => e.insertAdjacentHTML('beforeend', '<p class=ll-logos>Trusted by 4,000 teams</p>'));"}]},
                         ])
        db.add(mvt)
        db.flush()
        _regenerate_mvt(db, mvt)
        gm = Goal(experiment_id=mvt.id, name="Selected a plan", type="click", selector=".plan .cta", is_primary=True)
        db.add(gm)
        db.flush()
        mvt.primary_goal_id = gm.id
        db.refresh(mvt)
        rates = []
        for v in mvt.variations:
            h, c, s = v.factor_levels
            rates.append(0.05 * (1 + 0.04 * h) * (1 + 0.01 * c) * (1 + 0.12 * s))
        simulate(db, mvt, rates=[rates], days=21, per_day=1400)

        # 3) Draft split-URL test
        split = Experiment(site_id=site.id, name="Long-form vs short-form landing page", type="split_url",
                           status="draft", hypothesis="A shorter page reduces friction for paid-search visitors.",
                           url_rules=[{"type": "simple", "value": "https://acme.example/lp", "include": True}],
                           audience={"query": [{"key": "utm_medium", "value": "cpc"}]})
        db.add(split)
        db.flush()
        db.add_all([Variation(experiment_id=split.id, key="control", name="Long-form (original)", is_control=True, weight=50),
                    Variation(experiment_id=split.id, key="short", name="Short-form", weight=50,
                              redirect_url="https://acme.example/lp-short")])
        db.commit()
        print(f"Seeded site '{site.name}' with key {site.site_key}")
        return site.site_key


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else DEMO_KEY)
