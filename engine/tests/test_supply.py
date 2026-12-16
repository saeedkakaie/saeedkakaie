from ibp_engine import supply

T = 6


def _payload(cap=100.0, demand=(80, 80, 80, 150, 150, 80), shelf_carry=3):
    return {
        "periods": [140508 + i for i in range(T)], "overtimePct": 0.1,
        "products": [{"id": "p", "demand": list(demand), "ss": [10] * T, "open": 10, "maxCarry": shelf_carry,
                      "unitCost": 100, "unitPrice": 150, "priority": "A",
                      "routes": [{"resourceId": "r1", "unitsPerHour": 1.0, "alt": False}]}],
        "resources": [{"id": "r1", "capacity": cap, "costPerHour": 0}],
    }


def _prod(out, kind=None):
    q = [0.0] * T
    for a in out["allocations"]:
        if kind is None or a["kind"] == kind:
            q[a["t"]] += a["qty"]
    return q


def test_prebuild_covers_peak_without_shortage():
    out = supply.optimize(_payload())
    assert out["status"] == "optimal"
    prod = _prod(out)
    # ظرفیت هر ماه رعایت می‌شود (ظرفیت عادی + ۱۰٪ اضافه‌کاری)
    assert all(q <= 110 + 1e-6 for q in prod)
    assert out["summary"]["shortage"] < 1e-6
    # اوج ماه‌های ۴ و ۵ با پیش‌ساخت در ماه‌های قبل پوشش داده شده است
    assert sum(_prod(out, "prebuild")) > 50


def test_shelf_life_limits_prebuild_and_creates_shortage():
    out = supply.optimize(_payload(cap=90, demand=(10, 10, 10, 300, 10, 10), shelf_carry=1))
    assert out["status"] == "optimal"
    assert out["summary"]["shortage"] > 50  # بدون امکان نگهداری طولانی، اوج ناگهانی قابل پوشش نیست


def test_high_opening_stock_is_not_infeasible():
    """ایراد ۱۳: موجودی اول دوره بیش از سقف نگهداری نباید مسئله را غیرممکن کند."""
    p = _payload(demand=(10, 10, 10, 10, 10, 10), shelf_carry=1)
    p["products"][0]["open"] = 5000
    out = supply.optimize(p)
    assert out["status"] == "optimal"
    assert out["summary"]["excess"] > 0


def test_setup_hours_consume_capacity():
    """ایراد ۱۱: ساعت راه‌اندازی هر ماه تولید از ظرفیت خط کم شود."""
    p = _payload(cap=100, demand=(100, 100, 100, 100, 100, 100))
    p["products"][0]["open"] = 0
    p["products"][0]["ss"] = [0] * T
    p["overtimePct"] = 0.0
    p["products"][0]["routes"][0]["setupHours"] = 20
    out = supply.optimize(p)
    assert out["status"] == "optimal"
    prod = _prod(out)
    # با ۲۰ ساعت راه‌اندازی، حداکثر ۸۰ واحد در هر ماه تولیدی ممکن است
    assert all(q <= 80 + 1e-6 for q in prod)
    assert out["summary"]["shortage"] > 100


def test_capacity_by_month():
    """ظرفیت ماهانه (تقویم کاری) رعایت شود."""
    p = _payload(cap=100, demand=(50,) * T)
    p["overtimePct"] = 0.0
    p["products"][0]["open"] = 0
    p["products"][0]["ss"] = [0] * T
    p["resources"][0]["capacityByMonth"] = [10, 100, 100, 100, 100, 100]
    out = supply.optimize(p)
    assert _prod(out)[0] <= 10 + 1e-6
